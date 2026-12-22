import { InputRequired, McpRequestContext, McpServerClient } from 'effect/ai/McpSchema';
import * as McpServer from 'effect/ai/McpServer';
import * as Tool from 'effect/ai/Tool';
import * as Toolkit from 'effect/ai/Toolkit';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { Autofill } from '@aperture-login/core/autofill/Autofill';
import type { AutofillError, ConfirmationPending } from '@aperture-login/core/autofill/error';
import type { CredentialError } from '@aperture-login/sdk/credentials/error';
import { confirmationKey, makeConfirmations } from './confirmation.ts';
import { failureMessage } from './failure-message.ts';
import { measured } from './metrics.ts';
import { parseSessionRef } from '@aperture-login/core/session/session-ref';

/** What the agent is told when a tool fails: never a secret, only what went wrong. */
export class ToolFailure extends Schema.TaggedError<
  ToolFailure,
  { readonly brand: unique symbol }
>()('ToolFailure', { message: Schema.String }) {}

// Acting tools may ask the person to confirm: through the request's client.
const dependencies = [McpRequestContext];

// A confirmation the client asks between two calls ends the first with `input_required`.
const ActingFailure = Schema.Union([ToolFailure, InputRequired]);

const SessionRef = Schema.String.annotate({
  description: 'The Aperture session: its id, or any link to it (…/sessions/<id>).',
});

const Target = {
  session: SessionRef,
  login: Schema.optionalKey(
    Schema.String.annotate({
      description: 'The login id from list_logins; left out, the one login for the page is used.',
    }),
  ),
  tab: Schema.optionalKey(
    Schema.String.annotate({
      description: "A tab's index, or text its URL contains; left out, the visible tab.",
    }),
  ),
  submit: Schema.optionalKey(
    Schema.Boolean.annotate({ description: 'Press Enter after filling; false by default.' }),
  ),
};

const OriginRule = Schema.Struct({
  uri: Schema.String,
  match: Schema.Literals(['domain', 'host', 'starts-with', 'exact', 'regex', 'never']),
});

export const ListLogins = Tool.make('list_logins', {
  description:
    'Logins this server may fill, with the sites each is for. Never returns credentials. Pass `url` to see only the logins for that page.',
  parameters: Schema.Struct({ url: Schema.optionalKey(Schema.String) }),
  success: Schema.Struct({
    logins: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        name: Schema.String,
        origins: Schema.Array(OriginRule),
        folder: Schema.NullOr(Schema.String),
        hasOneTimeCode: Schema.NullOr(Schema.Boolean),
      }),
    ),
  }),
  failure: ToolFailure,
}).annotate(Tool.Readonly, true);

export const FillLogin = Tool.make('autofill', {
  description:
    "Fills a login's username and password into the login form of a tab in an Aperture session. The credentials go straight into the page and are never returned. Only fills on the sites the login is for.",
  parameters: Schema.Struct(Target),
  success: Schema.Struct({
    login: Schema.String,
    url: Schema.String,
    filled: Schema.Array(Schema.String),
  }),
  failure: ActingFailure,
  dependencies,
});

export const FillOneTimeCode = Tool.make('fill_one_time_code', {
  description:
    "Fills the current TOTP code of a login into the page's verification code field. The code is never returned.",
  parameters: Schema.Struct(Target),
  success: Schema.Struct({ login: Schema.String, url: Schema.String }),
  failure: ActingFailure,
  dependencies,
});

export const SignIn = Tool.make('sign_in', {
  description:
    "Runs a configured snapshot's login scenarios in an Aperture session, in a new tab: a complete, scripted sign-in for sites where filling one form is not enough.",
  parameters: Schema.Struct({
    session: SessionRef,
    snapshot: Schema.String.annotate({ description: 'A snapshot allowed by autofill.signIn.' }),
  }),
  success: Schema.Struct({ snapshot: Schema.String, session: Schema.String }),
  failure: ActingFailure,
  dependencies,
});

export const AutofillTools = Toolkit.make(ListLogins, FillLogin, FillOneTimeCode, SignIn);

const toFailure = (error: { readonly message: string }) =>
  new ToolFailure({ message: failureMessage(error) });

const sessionId = (ref: string) => {
  const id = parseSessionRef(ref);
  return id === undefined
    ? Effect.fail(
        new ToolFailure({ message: `${ref} is neither a session id nor a link to a session` }),
      )
    : Effect.succeed(id);
};

const ApproveSchema = Schema.Struct({ approve: Schema.Boolean });

// What the client shows the person: one checkbox.
const approveForm = {
  type: 'object',
  properties: { approve: { type: 'boolean', title: 'Approve' } },
  required: ['approve'],
};

/** Asks over the open connection (stateful revisions); a decline counts as no. */
const askNow = (client: McpServerClient['Service']) => (question: string) =>
  McpServer.elicit({ message: question, schema: ApproveSchema }).pipe(
    Effect.map(({ approve }) => approve),
    Effect.catchTag('ElicitationDeclined', () => Effect.succeed(false)),
    Effect.provideService(McpServerClient, client),
  );

const inputRequired = (pending: ConfirmationPending) =>
  new InputRequired({
    inputRequests: {
      [confirmationKey]: {
        method: 'elicitation/create',
        params: { mode: 'form', message: pending.question, requestedSchema: approveForm },
      },
    },
    requestState: pending.token,
  });

/** A failure as the agent sees it, logged first unless it only waits for the person. */
const toToolError =
  (tool: string) => (error: { readonly _tag: string; readonly message: string }) =>
    error._tag === 'ConfirmationPending'
      ? Effect.succeed(error)
      : Effect.logWarning(`${tool} failed`).pipe(
          Effect.annotateLogs({ tool, reason: failureMessage(error) }),
          Effect.as(error),
        );

// Each failure an agent is told about as a plain tool failure, by name, so a new kind of error
// is a type error here until it is listed.
const toolFailures = [
  'AutofillRefusedError',
  'AutofillTargetError',
  'AutofillFieldError',
  'ApertureRequestError',
  'ApertureSessionError',
  'CredentialError',
  'LoginError',
  'LoginTotpError',
  'PlaywrightError',
  'MissingLoginDefinitionsError',
] as const;

/** Logs the failure, then hands the client `input_required` or a plain tool failure. */
const reply =
  (tool: string) =>
  <A, R>(effect: Effect.Effect<A, ToolFailure | AutofillError | CredentialError, R>) =>
    effect.pipe(
      Effect.tapError(toToolError(tool)),
      Effect.catchTag('ConfirmationPending', (pending) => Effect.fail(inputRequired(pending))),
      Effect.catchTag(toolFailures, (error) => Effect.fail(toFailure(error))),
    );

const target = (input: {
  readonly session: string;
  readonly login?: string;
  readonly tab?: string;
  readonly submit?: boolean;
}) =>
  Effect.map(sessionId(input.session), (session) => ({
    session,
    submit: input.submit ?? false,
    ...(input.login !== undefined && { login: input.login }),
    ...(input.tab !== undefined && { tab: input.tab }),
  }));

export const AutofillToolsLive = AutofillTools.toLayer(
  Effect.gen(function* () {
    const autofill = yield* Autofill;
    const confirmationsFor = yield* makeConfirmations;

    /** Confirmations bound to the client of the request being handled. */
    const confirmer = Effect.gen(function* () {
      const context = yield* McpRequestContext;
      const client = yield* Effect.serviceOption(McpServerClient);
      return confirmationsFor({
        canAsk: context.clientCapabilities.elicitation !== undefined,
        askNow: Option.map(client, askNow),
        inputResponses: context.inputResponses,
        requestState: context.requestState,
      });
    });

    return AutofillTools.of({
      list_logins: Effect.fn('Tools.list_logins')(function* ({ url }) {
        const logins = yield* autofill.listLogins(url).pipe(
          Effect.tapError(toToolError('list_logins')),
          Effect.catchTag('CredentialError', (error) => Effect.fail(toFailure(error))),
        );
        return { logins };
      }, measured('list_logins')),
      autofill: Effect.fn('Tools.autofill')(function* (input) {
        return yield* Effect.gen(function* () {
          return yield* autofill.fillLogin(yield* target(input), yield* confirmer);
        }).pipe(reply('autofill'));
      }, measured('autofill')),
      fill_one_time_code: Effect.fn('Tools.fill_one_time_code')(function* (input) {
        return yield* Effect.gen(function* () {
          return yield* autofill.fillOneTimeCode(yield* target(input), yield* confirmer);
        }).pipe(reply('fill_one_time_code'));
      }, measured('fill_one_time_code')),
      sign_in: Effect.fn('Tools.sign_in')(function* ({ session, snapshot }) {
        return yield* Effect.gen(function* () {
          const id = yield* sessionId(session);
          yield* autofill.signIn({ session: id, snapshot }, yield* confirmer);
          return { snapshot, session: id };
        }).pipe(reply('sign_in'));
      }, measured('sign_in')),
    });
  }),
);
