import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';

import { CredentialError } from './error.ts';
import { currentCode } from './totp.ts';
import type { LoginSource, SecretSource } from './type.ts';

/** An account written into the config, for test accounts and throwaway sites. */
export interface LiteralAccount {
  readonly username: string;
  readonly password: string;
  /** An `otpauth://` URI or a base32 seed; codes are generated locally. */
  readonly totp?: string;
}

/** `value` itself, as a secret. */
export const secret = (value: string): SecretSource => Effect.succeed(Redacted.make(value));

/** `account` itself. Keep real accounts in a provider that encrypts them. */
export const login = (account: LiteralAccount): LoginSource => {
  const totp = account.totp;
  return Effect.succeed({
    username: account.username,
    password: Redacted.make(account.password),
    oneTimeCode:
      totp === undefined
        ? Effect.fail(
            new CredentialError({
              provider: 'Literal',
              reference: 'totp',
              reason: 'missing-field',
            }),
          )
        : currentCode('Literal', account.username, totp),
  });
};
