import * as Cause from 'effect/Cause';
import * as Config from 'effect/Config';
import * as Effect from 'effect/Effect';
import * as Match from 'effect/Match';
import type * as PlatformError from 'effect/PlatformError';
import type * as Schema from 'effect/Schema';
import type * as Terminal from 'effect/Terminal';
import type * as HttpServerError from 'effect/http/HttpServerError';
import * as CliError from 'effect/cli/CliError';

import type { ApertureError } from '@aperture-login/core/aperture/error';
import type {
  AutofillNotConfiguredError,
  McpTokenError,
  RefreshBatchError,
  UnknownSnapshotError,
} from '../cli/error.ts';
import type {
  RegistryBuildError,
  RegistryDecodeError,
  RegistryValidationError,
} from '@aperture-login/core/config/error';
import type { ConfigSelectionError, RegistryLoadError } from '../config/error.ts';
import { configSuffix } from '../config/config-file.ts';
import type { CredentialError } from '@aperture-login/sdk/credentials/error';
import type { LoginFailureReason } from '@aperture-login/sdk/scenario/error';
import type { RotateError } from '@aperture-login/core/rotation/error';
import { colors } from './format.ts';
import { Report } from '@aperture-login/core/report/Report';

/** Every failure a command can end with. */
export type AppError =
  | RotateError
  | ConfigSelectionError
  | RegistryLoadError
  | RegistryBuildError
  | RegistryDecodeError
  | RegistryValidationError
  | PlatformError.PlatformError
  | Terminal.QuitError
  | RefreshBatchError
  | UnknownSnapshotError
  | AutofillNotConfiguredError
  | McpTokenError
  // The HTTP server could not listen, e.g. the port is taken.
  | HttpServerError.ServeError
  // The MCP server's own options, checked when it starts.
  | Cause.IllegalArgumentError
  // Writing the command's own result, e.g. `list --json`.
  | Schema.SchemaError;

export interface FailureDescription {
  readonly title: string;
  readonly detail: string | undefined;
  readonly hint: string | undefined;
}

// Keyed by the built-in providers; a config's own provider gets no hint.
const credentialHints: Readonly<
  Record<string, Partial<Record<CredentialError['reason'], string>>>
> = {
  Bitwarden: {
    unavailable: 'Install the Bitwarden CLI (bw) and make sure it is on PATH.',
    unauthenticated: 'Run in a terminal to log in, or run `bw login` first.',
    locked: 'Run in a terminal to unlock, or export BW_SESSION="$(bw unlock --raw)".',
    'not-found': 'Check the item id or name in the config.',
    ambiguous: 'Several items match; use the item id instead of a search term.',
    'missing-field': 'The item lacks the username, password, or custom field the config asks for.',
    'command-failed':
      'A wrong API key or master password fails here too when signing in unattended.',
    'invalid-configuration':
      'bw is signed in to another server than the config names: give this account its own dataDir, or run `bw logout`.',
  },
  SOPS: {
    unavailable: 'Install sops and make sure it is on PATH.',
    locked: 'No decryption key for this file; check SOPS_AGE_KEY_FILE or the default age key file.',
    'not-found': 'Check the secrets file path in the config.',
    'missing-field': 'The decrypted file lacks this value, or it has the wrong shape.',
    'invalid-response': 'The value is unusable, e.g. a malformed TOTP seed.',
  },
  Environment: {
    'missing-field': 'Set the environment variable to a non-empty value.',
    'invalid-response': 'The TOTP variable holds neither an otpauth:// URI nor a base32 seed.',
  },
  Literal: {
    'missing-field': 'Add a totp to the account written in the config.',
    'invalid-response': 'The totp is neither an otpauth:// URI nor a base32 seed.',
  },
  Proxyhub: {
    'invalid-configuration':
      'Give an absolute http(s) or ws(s) endpoint, or a tunnelUrlTemplate containing {proxyId}.',
  },
};

/** What the provider's tool said, then the underlying error's own message. */
const credentialDetail = (error: CredentialError): string | undefined => {
  const lines = [error.detail, error.cause?.message].filter(
    (line): line is string => line !== undefined && line !== '',
  );
  return lines.length === 0 ? undefined : lines.join('\n');
};

/** A short name for the summary table: what kind of failure, not its details. */
export const loginFailureLabel = (reason: LoginFailureReason): string => {
  switch (reason._tag) {
    case 'IdentityMismatch':
      return 'wrong account';
    case 'CredentialsRejected':
      return `${reason.step} rejected`;
    case 'ChallengeRequired':
      return reason.challenge;
    case 'PasswordExpired':
      return 'password expired';
    case 'SignInStalled':
      return `stalled at ${reason.step}`;
    case 'OtherLoginFailure':
      return 'failed';
  }
};

const loginFailureDetail = (reason: LoginFailureReason): string | undefined => {
  switch (reason._tag) {
    case 'IdentityMismatch':
      return `expected ${reason.expected}, signed in ${reason.actual ?? 'nobody'}`;
    case 'ChallengeRequired':
      return reason.detail;
    case 'SignInStalled':
      return `${reason.url}\n${reason.pageText}`;
    case 'OtherLoginFailure':
      return reason.description;
    case 'CredentialsRejected':
    case 'PasswordExpired':
      return undefined;
  }
};

const loginFailureHint = (snapshot: string, reason: LoginFailureReason): string | undefined => {
  switch (reason._tag) {
    case 'IdentityMismatch':
      return "The credentials belong to another account than expectedIdentity; check the login's item.";
    case 'CredentialsRejected':
      return reason.step === 'one-time-code'
        ? "Check the item's TOTP seed and this machine's clock."
        : 'Check the username and password stored with the credential provider.';
    case 'ChallengeRequired':
      return reason.challenge === 'captcha'
        ? 'The site distrusts this address: give the snapshot a proxy, or sign in by hand once with sign-in.'
        : 'Answer the challenge by hand once (aperture-login sign-in), then refresh again.';
    case 'PasswordExpired':
      return `Run aperture-login rotate ${snapshot}.`;
    case 'SignInStalled':
      return 'The page above is where it stopped; the site may have changed, or just been slow.';
    case 'OtherLoginFailure':
      return undefined;
  }
};

/** The message of a thrown value, for causes that come from outside Effect. */
const thrownMessage = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

const describe = (title: string, detail?: string, hint?: string): FailureDescription => ({
  title,
  detail,
  hint,
});

const describeApertureError = (error: ApertureError): FailureDescription =>
  error._tag === 'ApertureRequestError'
    ? describe(
        error.message,
        error.detail,
        error.reason === 'Unauthorized' || error.reason === 'Forbidden'
          ? 'Check the Aperture token and its scopes, and aperture.workspaceId.'
          : error.reason === 'HttpClientError'
            ? 'Check aperture.baseUrl and network access.'
            : undefined,
      )
    : describe(error.message);

export const describeFailure: (error: AppError) => FailureDescription = Match.valueTags({
  ApertureRequestError: describeApertureError,
  ApertureSessionError: describeApertureError,
  CredentialError: (error) =>
    describe(
      error.message,
      credentialDetail(error),
      credentialHints[error.provider]?.[error.reason],
    ),
  LoginError: (error) =>
    describe(
      `Login to ${error.site} failed for ${error.snapshot}: ${loginFailureLabel(error.reason)}`,
      loginFailureDetail(error.reason),
      loginFailureHint(error.snapshot, error.reason),
    ),
  LoginTotpError: (error) =>
    describe(
      error.message,
      [error.cause.message, credentialDetail(error.cause)]
        .filter((line) => line !== undefined)
        .join('\n'),
      credentialHints[error.cause.provider]?.[error.cause.reason],
    ),
  PlaywrightError: (error) =>
    describe(
      error.reason === 'Timeout' ? 'Browser step timed out' : 'Browser step failed',
      thrownMessage(error.cause),
    ),
  MissingLoginDefinitionsError: (error) =>
    describe(
      error.message,
      undefined,
      'Add at least one login(...) to the snapshot in the config.',
    ),
  MissingRotationError: (error) =>
    describe(
      error.message,
      undefined,
      error.reason === 'no-rotation-scenario'
        ? 'None of its logins uses a scenario that can rotate passwords.'
        : 'Rotation writes the new password back; use a Bitwarden login.',
    ),
  UserInputError: (error) =>
    describe(
      error.message,
      undefined,
      error.reason === 'not-interactive' ? 'Run rotate from a terminal.' : undefined,
    ),
  ConfigSelectionError: (error) =>
    describe(
      error.message,
      error.available.length === 0 ? undefined : `available: ${error.available.join(', ')}`,
      error.reason === 'none-found'
        ? `Create <name>${configSuffix} here; see examples/example.aperture-login.ts.`
        : 'Pass --config <name>, or run in a terminal to pick one.',
    ),
  RegistryLoadError: (error) =>
    describe('Could not load config', `${error.path}\n${thrownMessage(error.cause)}`),
  RegistryBuildError: (error) => describe(error.message, thrownMessage(error.cause)),
  RegistryDecodeError: (error) =>
    describe(
      'Config file has an invalid shape',
      `${error.path}\n${error.cause.message}`,
      'A config default-exports defineConfig(Effect.gen(...)) returning { aperture: { baseUrl, token }, snapshots }.',
    ),
  RegistryValidationError: (error) =>
    describe(error.message, undefined, 'Check snapshot names and renewal intervals in the config.'),
  PlatformError: (error) => describe(error.message),
  QuitError: () => describe('Cancelled'),
  RefreshBatchError: (error) => describe(error.message),
  IllegalArgumentError: (error) => describe('The MCP server could not start', error.message),
  ServeError: (error) => describe('The MCP server could not listen', thrownMessage(error.cause)),
  McpTokenError: (error) =>
    describe(
      error.message,
      undefined,
      'Generate one with `openssl rand -hex 32`; separate several with commas.',
    ),
  AutofillNotConfiguredError: (error) =>
    describe(
      error.message,
      error.path,
      'Add autofill: { logins, sessions } to the config; see the README.',
    ),
  SchemaError: (error) => describe('Could not write the result', error.message),
  UnknownSnapshotError: (error) =>
    describe(
      error.message,
      error.available.length === 0 ? undefined : `available: ${error.available.join(', ')}`,
    ),
});

/** Renders one failure as a short, actionable block. */
export const reportFailure = Effect.fn('reportFailure')(function* (
  description: FailureDescription,
) {
  const report = yield* Report;
  yield* report.failure(colors.bold(description.title));
  if (description.detail !== undefined) {
    for (const line of description.detail.split('\n')) {
      yield* report.note(line);
    }
  }
  if (description.hint !== undefined) {
    yield* report.note(`hint: ${description.hint}`);
  }
});

/**
 * Renders a whole cause; full traces stay behind APERTURE_LOGIN_DEBUG. Usage errors are left out:
 * the CLI prints them with its help.
 */
export const reportCause = Effect.fn('reportCause')(function* (
  cause: Cause.Cause<AppError | CliError.CliError>,
) {
  const report = yield* Report;
  if (Cause.hasInterruptsOnly(cause)) {
    return yield* report.progress(colors.yellow('Interrupted.'));
  }
  const reasons = cause.reasons.filter(
    (reason) => !(Cause.isFailReason(reason) && CliError.isCliError(reason.error)),
  );
  if (reasons.length === 0) {
    return;
  }

  for (const reason of reasons) {
    if (Cause.isFailReason(reason) && !CliError.isCliError(reason.error)) {
      yield* report.progress();
      yield* reportFailure(describeFailure(reason.error));
    } else if (Cause.isDieReason(reason)) {
      yield* report.progress();
      yield* reportFailure(describe(`Unexpected failure: ${thrownMessage(reason.defect)}`));
    }
  }

  yield* report.progress();
  const debug = yield* Config.Boolean('APERTURE_LOGIN_DEBUG').pipe(
    Config.withDefault(false),
    // A value that is not a boolean leaves the trace off rather than hide the failure being reported.
    Effect.catchTag('ConfigError', () => Effect.succeed(false)),
  );
  if (debug) {
    yield* report.progress(colors.dim(Cause.pretty(cause)));
  } else {
    yield* report.note('Set APERTURE_LOGIN_DEBUG=1 for the full stack trace.');
  }
});
