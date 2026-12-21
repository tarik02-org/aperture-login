import type * as Effect from 'effect/Effect';
import type * as Redacted from 'effect/Redacted';
import type { Playwright } from 'effect-playwright';

import type { CredentialError } from '../credentials/error.ts';
import type { LoginError, LoginTotpError, UserInputError } from './error.ts';

export interface Credentials {
  readonly username: string;
  readonly password: Redacted.Redacted;
}

/**
 * The contract of a scenario: what it gets and how it may fail. Fail with `LoginError` through
 * `loginFailures` (`@aperture-login/sdk/scenario/error`), and use the page helpers in
 * `@aperture-login/sdk/page`.
 */
export interface AuthenticationInput {
  /** The snapshot being signed in, for error messages. */
  readonly snapshot: string;
  readonly page: Playwright.Page;
  readonly credentials: Credentials;
  /** The account's current TOTP code, read each time it runs. */
  readonly oneTimeCode: Effect.Effect<string, LoginTotpError>;
}

export interface ValidationInput {
  /** The snapshot being signed in, for error messages. */
  readonly snapshot: string;
  readonly expectedIdentity: string;
  readonly page: Playwright.Page;
}

export type Authenticator = (
  input: AuthenticationInput,
) => Effect.Effect<void, LoginError | LoginTotpError | Playwright.PlaywrightError>;

export type LoginValidator = (
  input: ValidationInput,
) => Effect.Effect<void, LoginError | Playwright.PlaywrightError>;

export interface RotationInput extends AuthenticationInput, ValidationInput {
  /** Asks the person running the CLI, e.g. for a link from an email; `validate` returns an error text. */
  readonly askUser: (
    question: string,
    validate?: (answer: string) => string | undefined,
  ) => Effect.Effect<string, UserInputError>;
  /**
   * Generates a new password and stores it with the credential provider, the old one kept
   * recoverable. Run it once the change form is ready, right before submitting it.
   */
  readonly replacePassword: Effect.Effect<Redacted.Redacted, CredentialError>;
}

/** Changes an account's password; run by `aperture-login rotate`, never part of a snapshot. */
export type PasswordRotation = (
  input: RotationInput,
) => Effect.Effect<
  void,
  CredentialError | LoginError | LoginTotpError | Playwright.PlaywrightError | UserInputError
>;

/** How to sign in to one site, prove who is signed in, and optionally change the password. */
export interface LoginScenario {
  readonly authenticate: Authenticator;
  readonly validate: LoginValidator;
  readonly rotate?: PasswordRotation;
}
