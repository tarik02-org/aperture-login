import * as Config from 'effect/Config';
import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';

import { CredentialError } from './error.ts';
import { currentCode } from './totp.ts';
import type { LoginSource, SecretSource } from './type.ts';

const provider = 'Environment';

/** The environment variables an account is read from. */
export interface LoginVariables {
  readonly username: string;
  readonly password: string;
  /** Holds an `otpauth://` URI or a base32 seed; codes are generated locally. */
  readonly totp?: string;
}

// An unset or empty variable fails as a ConfigError.
const read = (name: string) =>
  Config.Redacted(name).pipe(
    Effect.catchTag('ConfigError', () =>
      Effect.fail(new CredentialError({ provider, reference: name, reason: 'missing-field' })),
    ),
  );

/** The value of the environment variable `name`, read when the CLI needs it. */
export const secret = (name: string): SecretSource => read(name);

/** An account from environment variables, read when the CLI needs it. */
export const login = (variables: LoginVariables): LoginSource =>
  Effect.gen(function* () {
    const username = Redacted.value(yield* read(variables.username));
    const password = yield* read(variables.password);
    const totp = variables.totp;
    return {
      username,
      password,
      oneTimeCode:
        totp === undefined
          ? Effect.fail(
              new CredentialError({ provider, reference: 'totp', reason: 'missing-field' }),
            )
          : read(totp).pipe(
              Effect.flatMap((seed) => currentCode(provider, totp, Redacted.value(seed))),
            ),
    };
  });
