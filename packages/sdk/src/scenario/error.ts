import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import { Playwright } from 'effect-playwright';

import { CredentialError } from '../credentials/error.ts';
import { describePage } from '../page/page.ts';

/** The site signed someone else in than the login expects. */
export class IdentityMismatch extends Schema.TaggedError<
  IdentityMismatch,
  { readonly brand: unique symbol }
>()('IdentityMismatch', {
  expected: Schema.String,
  /** Who is signed in; `null` when the page shows nobody. */
  actual: Schema.NullOr(Schema.String),
}) {}

/** The site turned down what was entered at `step`. */
export class CredentialsRejected extends Schema.TaggedError<
  CredentialsRejected,
  { readonly brand: unique symbol }
>()('CredentialsRejected', {
  step: Schema.Literals(['username', 'password', 'one-time-code']),
}) {}

/** The site asks for something a script cannot give: a captcha, an approval elsewhere, a mailed code. */
export class ChallengeRequired extends Schema.TaggedError<
  ChallengeRequired,
  { readonly brand: unique symbol }
>()('ChallengeRequired', {
  challenge: Schema.Literals(['captcha', 'device-approval', 'email-code', 'other']),
  detail: Schema.optionalKey(Schema.String),
}) {}

/** The site requires a new password before signing in. */
export class PasswordExpired extends Schema.TaggedError<
  PasswordExpired,
  { readonly brand: unique symbol }
>()('PasswordExpired', {}) {}

/** A step did not reach the page it waited for; often slowness, worth one more try. */
export class SignInStalled extends Schema.TaggedError<
  SignInStalled,
  { readonly brand: unique symbol }
>()('SignInStalled', {
  step: Schema.String,
  url: Schema.String,
  /** The page's visible text, shortened: sites answer in place, so their reason is there. */
  pageText: Schema.String,
}) {}

/** Anything else, in the scenario's own words. */
export class OtherLoginFailure extends Schema.TaggedError<
  OtherLoginFailure,
  { readonly brand: unique symbol }
>()('OtherLoginFailure', { description: Schema.String }) {}

export const LoginFailureReason = Schema.Union([
  IdentityMismatch,
  CredentialsRejected,
  ChallengeRequired,
  PasswordExpired,
  SignInStalled,
  OtherLoginFailure,
]);
export type LoginFailureReason = typeof LoginFailureReason.Type;

const describeReason = (reason: LoginFailureReason): string => {
  switch (reason._tag) {
    case 'IdentityMismatch':
      return `signed in ${reason.actual ?? 'nobody'} instead of ${reason.expected}`;
    case 'CredentialsRejected':
      return `rejected the ${reason.step}`;
    case 'ChallengeRequired':
      return `asked for a ${reason.challenge}${reason.detail === undefined ? '' : ` (${reason.detail})`}`;
    case 'PasswordExpired':
      return 'requires a new password';
    case 'SignInStalled':
      return `stalled at the ${reason.step} step on ${reason.url}`;
    case 'OtherLoginFailure':
      return reason.description;
  }
};

/**
 * A login that did not succeed. `reason` says how, so the CLI can hint, retry, or summarise
 * by it: `Effect.catchReason('LoginError', 'SignInStalled', …)`.
 */
export class LoginError extends Schema.TaggedError<LoginError, { readonly brand: unique symbol }>()(
  'LoginError',
  {
    snapshot: Schema.String,
    /** The site, as the person knows it: `'GitHub'`, `'Atlassian'`. */
    site: Schema.String,
    reason: LoginFailureReason,
    cause: Schema.optionalKey(Schema.instanceOf(Playwright.PlaywrightError)),
  },
) {
  override get message() {
    return `${this.site} ${describeReason(this.reason)}`;
  }
}

export class LoginTotpError extends Schema.TaggedError<
  LoginTotpError,
  { readonly brand: unique symbol }
>()('LoginTotpError', {
  snapshot: Schema.String,
  cause: Schema.instanceOf(CredentialError),
}) {
  override get message() {
    return `Could not read a current TOTP for ${this.snapshot}`;
  }
}

export class UserInputError extends Schema.TaggedError<
  UserInputError,
  { readonly brand: unique symbol }
>()('UserInputError', {
  snapshot: Schema.String,
  reason: Schema.Literals(['not-interactive', 'cancelled']),
}) {
  override get message() {
    return this.reason === 'not-interactive'
      ? `Rotating ${this.snapshot} needs input, but stdin is not a terminal`
      : `Rotating ${this.snapshot} was cancelled at a prompt`;
  }
}

export interface LoginFailureContext {
  readonly snapshot: string;
  readonly site: string;
}

/**
 * The failures of one scenario run, each an effect that fails with a `LoginError` for `site`:
 * `return yield* failures.rejected('password')`.
 */
export const loginFailures = ({ snapshot, site }: LoginFailureContext) => {
  const fail = (reason: LoginFailureReason, cause?: Playwright.PlaywrightError) =>
    Effect.fail(new LoginError({ snapshot, site, reason, ...(cause !== undefined && { cause }) }));

  return {
    identityMismatch: (expected: string, actual: string | null) =>
      fail(new IdentityMismatch({ expected, actual })),
    /** Fails unless `actual` is `expected`, ignoring case. */
    expectIdentity: (expected: string, actual: string | null | undefined) =>
      actual?.toLowerCase() === expected.toLowerCase()
        ? Effect.void
        : fail(new IdentityMismatch({ expected, actual: actual ?? null })),
    rejected: (step: CredentialsRejected['step']) => fail(new CredentialsRejected({ step })),
    challenge: (challenge: ChallengeRequired['challenge'], detail?: string) =>
      fail(new ChallengeRequired({ challenge, ...(detail !== undefined && { detail }) })),
    passwordExpired: () => fail(new PasswordExpired({})),
    other: (description: string, cause?: Playwright.PlaywrightError) =>
      fail(new OtherLoginFailure({ description }), cause),
    /**
     * A handler for a step's Playwright failure: `SignInStalled` with the page's URL and text.
     * `Effect.catchTag('PlaywrightError', failures.stalled(page, 'password'))`.
     */
    stalled: (page: Playwright.Page, step: string) => (cause?: Playwright.PlaywrightError) =>
      Effect.flatMap(describePage(page), (pageText) =>
        fail(new SignInStalled({ step, url: page.url(), pageText }), cause),
      ),
  };
};

export type LoginFailures = ReturnType<typeof loginFailures>;
