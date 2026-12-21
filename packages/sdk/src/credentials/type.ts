import type * as Effect from 'effect/Effect';
import type * as Redacted from 'effect/Redacted';
import type { CredentialError } from './error.ts';

export interface LoginAccount {
  readonly username: string;
  readonly password: Redacted.Redacted;
  readonly oneTimeCode: Effect.Effect<string, CredentialError>;
  /** Stores a new password and keeps the old one recoverable; read-only providers omit it. */
  readonly replacePassword?: (password: Redacted.Redacted) => Effect.Effect<void, CredentialError>;
}

/** Resolves an account when the CLI needs it; configs hold these unresolved. */
export type LoginSource = Effect.Effect<LoginAccount, CredentialError>;

export type SecretSource = Effect.Effect<Redacted.Redacted, CredentialError>;
