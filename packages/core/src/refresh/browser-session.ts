import * as Effect from 'effect/Effect';
import { Playwright } from 'effect-playwright';

import { Aperture } from '../aperture/Aperture.ts';
import type { CdpEndpoint } from '../aperture/Aperture.ts';
import type { SnapshotEntry } from '../config/entry.ts';
import type { LoginAccount } from '@aperture-login/sdk/credentials/type';
import { LoginTotpError } from '@aperture-login/sdk/scenario/error';
import { Report } from '../report/Report.ts';

/** What every scenario gets about the account it signs in. */
export const authenticationInput = (snapshot: string, account: LoginAccount) => ({
  credentials: { username: account.username, password: account.password },
  snapshot,
  oneTimeCode: account.oneTimeCode.pipe(
    Effect.catchTag('CredentialError', (cause) =>
      Effect.fail(new LoginTotpError({ snapshot, cause })),
    ),
  ),
});

/**
 * Runs `use` in a fresh Aperture session with Playwright attached over CDP, and returns the
 * session's id. Playwright disconnects before this returns; the caller's scope keeps the session
 * until it closes, then deletes it.
 */
export const withBrowserSession = Effect.fnUntraced(function* <A, E, R>(
  entry: SnapshotEntry,
  use: (input: { readonly page: Playwright.Page }) => Effect.Effect<A, E, R>,
) {
  const aperture = yield* Aperture;
  const report = yield* Report;

  const proxy =
    entry.proxy === undefined ? undefined : yield* report.step('resolve the proxy', entry.proxy);

  const session = yield* Effect.acquireRelease(
    report.step(
      proxy === undefined
        ? 'create a clean browser session'
        : 'create a clean browser session behind the proxy',
      aperture.createSession({
        ...(proxy !== undefined && { proxy }),
        label: `aperture-login:${entry.name}`,
        workspaceId: entry.workspaceId,
        tags: { managedBy: 'aperture-login', snapshot: entry.name },
      }),
    ),
    (retained) =>
      report
        .step('discard the temporary session', aperture.deleteSession(retained.id))
        .pipe(
          Effect.catchTag(['ApertureRequestError', 'ApertureSessionError'], (error) =>
            report
              .warning(`Temporary session ${retained.id} could not be deleted`)
              .pipe(Effect.andThen(report.note(error.message))),
          ),
        ),
  );

  const cdp = yield* report.step(
    `wait for session ${session.id} to start`,
    aperture.waitUntilRunning(session.id).pipe(Effect.flatMap(aperture.getCdpEndpoint)),
  );

  yield* attachBrowser(cdp, 'first-tab', use);

  return session.id;
});

/**
 * Attaches Playwright to a running session over CDP and runs `use` on a page: the session's
 * first tab, or a new tab that is closed afterwards so the session's own tabs stay as they were.
 * Playwright disconnects before this returns; the session keeps running.
 */
export const attachBrowser = Effect.fnUntraced(function* <A, E, R>(
  cdp: CdpEndpoint,
  tab: 'first-tab' | 'new-tab',
  use: (input: { readonly page: Playwright.Page }) => Effect.Effect<A, E, R>,
) {
  const report = yield* Report;
  return yield* Effect.gen(function* () {
    const playwright = yield* Playwright.Playwright;
    const browser = yield* report.step(
      'attach Playwright over CDP',
      playwright.connectCDPScoped(cdp.webSocketUrl, { headers: cdp.headers, timeout: 30_000 }),
    );
    const context = browser.contexts()[0];
    const existing = tab === 'first-tab' ? context?.pages()[0] : undefined;
    const page =
      existing ??
      (yield* Effect.acquireRelease(
        context === undefined ? browser.newPage() : context.newPage,
        // The tab may already be gone with the page that closed it; nothing is left to clean up then.
        (opened) => opened.close.pipe(Effect.catchTag('PlaywrightError', () => Effect.void)),
      ));
    return yield* use({ page });
  }).pipe(Effect.scoped, Effect.provide(Playwright.layer));
});
