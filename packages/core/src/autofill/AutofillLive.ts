import type { AutofillAction, AutofillLogin, AutofillRequest } from '@aperture-login/sdk/autofill';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Redacted from 'effect/Redacted';
import { Playwright } from 'effect-playwright';

import { Aperture } from '../aperture/Aperture.ts';
import type { Session } from '../aperture/Aperture.ts';
import type { SnapshotEntry } from '../config/entry.ts';
import type { DecodedAutofillConfig } from '../config/schema.ts';
import { signInToSession } from '../session/sign-in.ts';
import { Report } from '../report/Report.ts';
import { Autofill } from './Autofill.ts';
import type { Confirm, FillInput } from './Autofill.ts';
import { checkRules, stricter } from './decide.ts';
import type { Verdict } from './decide.ts';
import { AutofillRefusedError, AutofillTargetError } from './error.ts';
import { fillLogin, fillOneTimeCode } from './fields.ts';
import { matchesOrigin } from './origin.ts';

export interface AutofillOptions {
  readonly config: DecodedAutofillConfig;
  readonly entries: ReadonlyArray<SnapshotEntry>;
}

const sessionOf = (session: Session): AutofillRequest['session'] => ({
  id: session.id,
  label: session.label,
  workspaceId: session.workspaceId,
  tags: session.tags,
});

const withoutCredentials = (login: AutofillLogin): AutofillRequest['login'] => ({
  id: login.id,
  name: login.name,
  origins: login.origins,
  folder: login.folder,
  collections: login.collections,
  fields: login.fields,
  hasOneTimeCode: login.hasOneTimeCode,
});

const requestFor = (
  action: AutofillAction,
  submit: boolean,
  login: AutofillLogin,
  url: string,
  session: Session,
): AutofillRequest => ({
  action,
  submit,
  login: withoutCredentials(login),
  page: { url, origin: URL.parse(url)?.origin ?? '' },
  session: sessionOf(session),
});

// The request's identity for confirmations: what it does, with which login, where.
const fingerprintOf = (request: AutofillRequest) =>
  [
    request.action,
    String(request.submit),
    request.login.id,
    request.page.origin,
    request.session.id,
  ].join('\n');

/** One log record per request outcome, annotated with everything but the credentials. */
const record = (
  request: AutofillRequest,
  verdict: Verdict,
  outcome: 'done' | 'refused' | 'failed',
) => {
  const log =
    outcome === 'done'
      ? Effect.logInfo
      : outcome === 'refused'
        ? Effect.logWarning
        : Effect.logError;
  return log(`autofill ${request.action} ${outcome}`).pipe(
    Effect.annotateLogs({
      action: request.action,
      submit: request.submit,
      login: request.login.id,
      origin: request.page.origin,
      session: request.session.id,
      decision: verdict.decision,
      decidedBy: verdict.decidedBy,
      reason: verdict.reason,
    }),
  );
};

export const makeAutofill = Effect.fn('makeAutofill')(function* (options: AutofillOptions) {
  const { config, entries } = options;
  const aperture = yield* Aperture;
  const report = yield* Report;

  // Read on every request, so items added to or removed from the vault count at once.
  const resolveLogins = Effect.forEach(config.logins, (source) => source).pipe(
    Effect.map((sources) => sources.flat()),
  );

  const authorize = Effect.fn('Autofill.authorize')(function* (
    request: AutofillRequest,
    origins: AutofillLogin['origins'],
    confirm: Confirm,
  ) {
    let verdict = checkRules(config, request, origins);
    if (verdict.decision !== 'deny' && config.policy !== undefined) {
      const decision = yield* config.policy(request);
      verdict = stricter(verdict, {
        decision,
        decidedBy: 'policy',
        reason: `the policy answered ${decision}`,
      });
    }
    if (verdict.decision === 'confirm') {
      const target = request.page.origin === '' ? '' : ` on ${request.page.origin}`;
      const approved = yield* confirm({
        question: `Allow ${request.action} with ${request.login.name}${target} in session ${request.session.label ?? request.session.id}?`,
        fingerprint: fingerprintOf(request),
      });
      verdict = approved
        ? { decision: 'allow', decidedBy: 'person', reason: 'approved' }
        : { decision: 'deny', decidedBy: 'person', reason: 'declined or could not be asked' };
    }
    return verdict;
  });

  /** Authorizes `request`, runs `run` when allowed, and logs the outcome either way. */
  const guarded = <A, E, R>(
    request: AutofillRequest,
    origins: AutofillLogin['origins'],
    confirm: Confirm,
    run: Effect.Effect<A, E, R>,
  ) =>
    Effect.gen(function* () {
      const verdict = yield* authorize(request, origins, confirm).pipe(
        Effect.tapError(() =>
          Effect.logInfo(`autofill ${request.action} waits for the person`).pipe(
            Effect.annotateLogs({ login: request.login.id, session: request.session.id }),
          ),
        ),
      );
      if (verdict.decision !== 'allow') {
        yield* record(request, verdict, 'refused');
        return yield* new AutofillRefusedError({
          decidedBy: verdict.decidedBy,
          reason: verdict.reason,
        });
      }
      return yield* run.pipe(
        Effect.tapError(() => record(request, verdict, 'failed')),
        Effect.tap(() => record(request, verdict, 'done')),
      );
    });

  const runningSession = Effect.fn('Autofill.runningSession')(function* (sessionId: string) {
    const session = yield* aperture.getSession(sessionId);
    if (session.observedState !== 'running') {
      return yield* new AutofillTargetError({
        reason: 'session-not-running',
        detail: `session ${sessionId} is ${session.observedState}`,
      });
    }
    return session;
  });

  const choosePage = Effect.fn('Autofill.choosePage')(function* (
    pages: ReadonlyArray<Playwright.Page>,
    tab: string | undefined,
  ) {
    if (tab === undefined) {
      for (const page of pages) {
        const visibility = yield* (
          page
            .evaluate(() => document.visibilityState)
            // A tab that cannot answer (crashed, closing) is not the one the person is looking at.
            .pipe(Effect.catchTag('PlaywrightError', () => Effect.succeed('hidden')))
        );
        if (visibility === 'visible') {
          return page;
        }
      }
      const first = pages[0];
      if (first === undefined) {
        return yield* new AutofillTargetError({
          reason: 'no-tab',
          detail: 'the session has no tabs',
        });
      }
      return first;
    }
    if (/^\d+$/u.test(tab)) {
      const byIndex = pages[Number(tab)];
      if (byIndex === undefined) {
        return yield* new AutofillTargetError({
          reason: 'no-tab',
          detail: `the session has ${pages.length} tab(s)`,
        });
      }
      return byIndex;
    }
    const matching = pages.filter((page) => page.url().includes(tab));
    const [only, ...others] = matching;
    if (only === undefined) {
      return yield* new AutofillTargetError({
        reason: 'no-tab',
        detail: `no tab's URL has ${tab}`,
      });
    }
    if (others.length > 0) {
      return yield* new AutofillTargetError({
        reason: 'ambiguous-tab',
        detail: matching.map((page) => page.url()).join(', '),
      });
    }
    return only;
  });

  /** Attaches to a running session and runs `use` on the chosen tab; the session stays as it was. */
  const withPage = <A, E, R>(
    input: FillInput,
    use: (page: Playwright.Page, session: Session) => Effect.Effect<A, E, R>,
  ) =>
    Effect.gen(function* () {
      const session = yield* runningSession(input.session);
      const cdp = yield* aperture.getCdpEndpoint(session);
      return yield* Effect.gen(function* () {
        const playwright = yield* Playwright.Playwright;
        const browser = yield* playwright.connectCDPScoped(cdp.webSocketUrl, {
          headers: cdp.headers,
          timeout: 30_000,
        });
        const page = yield* choosePage(
          browser.contexts().flatMap((context) => context.pages()),
          input.tab,
        );
        return yield* use(page, session);
      }).pipe(Effect.scoped, Effect.provide(Playwright.layer));
    });

  const pickLogin = Effect.fn('Autofill.pickLogin')(function* (
    loginId: string | undefined,
    pageUrl: string,
  ) {
    const logins = yield* resolveLogins;
    if (loginId !== undefined) {
      const named = logins.find(({ id }) => id === loginId);
      if (named === undefined) {
        return yield* new AutofillTargetError({ reason: 'unknown-login', detail: loginId });
      }
      return named;
    }
    const page = URL.parse(pageUrl);
    const matching =
      page === null
        ? []
        : logins.filter(({ origins }) => origins.some((rule) => matchesOrigin(rule, page)));
    const [only, ...others] = matching;
    if (only === undefined) {
      return yield* new AutofillTargetError({
        reason: 'no-login',
        detail: `none is for ${pageUrl}`,
      });
    }
    if (others.length > 0) {
      return yield* new AutofillTargetError({
        reason: 'ambiguous-login',
        detail: `name one of ${matching.map(({ id }) => id).join(', ')}`,
      });
    }
    return only;
  });

  /** Whether a field's own document may still receive `login`, re-checked right before filling. */
  const documentAllowed = (request: AutofillRequest, login: AutofillLogin) => (url: string) =>
    checkRules(
      config,
      { ...request, page: { url, origin: URL.parse(url)?.origin ?? '' } },
      login.origins,
    ).decision !== 'deny';

  const fill = Effect.fn('Autofill.fill')(function* (input: FillInput, confirm: Confirm) {
    return yield* withPage(input, (page, session) =>
      Effect.gen(function* () {
        const url = page.url();
        const login = yield* pickLogin(input.login, url);
        const request = requestFor('fill', input.submit, login, url, session);
        return yield* guarded(
          request,
          login.origins,
          confirm,
          Effect.gen(function* () {
            const account = yield* login.credentials;
            const filled = yield* fillLogin(
              page,
              { username: account.username, password: Redacted.value(account.password) },
              { submit: input.submit, documentAllowed: documentAllowed(request, login) },
            );
            return { login: login.id, url, filled };
          }),
        );
      }),
    );
  });

  const fillCode = Effect.fn('Autofill.fillOneTimeCode')(function* (
    input: FillInput,
    confirm: Confirm,
  ) {
    return yield* withPage(input, (page, session) =>
      Effect.gen(function* () {
        const url = page.url();
        const login = yield* pickLogin(input.login, url);
        if (login.hasOneTimeCode === false) {
          return yield* new AutofillTargetError({ reason: 'no-one-time-code', detail: login.id });
        }
        const request = requestFor('one-time-code', input.submit, login, url, session);
        return yield* guarded(
          request,
          login.origins,
          confirm,
          Effect.gen(function* () {
            const account = yield* login.credentials;
            yield* fillOneTimeCode(page, yield* account.oneTimeCode, {
              submit: input.submit,
              documentAllowed: documentAllowed(request, login),
            });
            return { login: login.id, url };
          }),
        );
      }),
    );
  });

  const signIn = Effect.fn('Autofill.signIn')(function* (
    input: { readonly session: string; readonly snapshot: string },
    confirm: Confirm,
  ) {
    const entry = entries.find(({ name }) => name === input.snapshot);
    if (entry === undefined) {
      return yield* new AutofillTargetError({ reason: 'unknown-snapshot', detail: input.snapshot });
    }
    const session = yield* aperture.getSession(input.session);
    const request: AutofillRequest = {
      action: 'sign-in',
      submit: true,
      login: {
        id: entry.name,
        name: entry.name,
        origins: [],
        folder: null,
        collections: [],
        fields: entry.tags,
        hasOneTimeCode: null,
      },
      page: { url: '', origin: '' },
      session: sessionOf(session),
    };
    yield* guarded(
      request,
      [],
      confirm,
      signInToSession(entry, session.id).pipe(
        Effect.provideService(Aperture, aperture),
        Effect.provideService(Report, report),
      ),
    );
  });

  return Autofill.of({
    fillLogin: fill,
    listLogins: Effect.fn('Autofill.listLogins')(function* (url?: string) {
      const logins = yield* resolveLogins;
      const page = url === undefined ? undefined : URL.parse(url);
      return logins
        .filter(
          ({ origins }) =>
            page === undefined ||
            (page !== null && origins.some((rule) => matchesOrigin(rule, page))),
        )
        .map(({ id, name, origins, folder, hasOneTimeCode }) => ({
          id,
          name,
          origins,
          folder,
          hasOneTimeCode,
        }));
    }),
    fillOneTimeCode: fillCode,
    signIn,
  });
});

export const AutofillLive = (options: AutofillOptions) =>
  Layer.effect(Autofill, makeAutofill(options));
