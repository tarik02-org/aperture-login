import { describe, expect, it } from '@effect/vitest';
import * as ConfigProvider from 'effect/ConfigProvider';
import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';
import * as TestClock from 'effect/testing/TestClock';

import { CredentialError } from './error.ts';
import { login, secret } from './env.ts';

const environment = ConfigProvider.layer(
  ConfigProvider.fromEnvRecord({
    APERTURE_TOKEN: 'token',
    EMPTY: '',
    GH_USER: 'octocat',
    GH_PASSWORD: 'hunter2',
    GH_TOTP: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
  }),
);

describe('Env', () => {
  it.effect('reads a secret from its variable when it runs', () =>
    Effect.gen(function* () {
      expect(Redacted.value(yield* secret('APERTURE_TOKEN'))).toBe('token');
    }).pipe(Effect.provide(environment)),
  );

  it.effect('fails a missing or empty variable as a missing field, naming the variable', () =>
    Effect.gen(function* () {
      for (const name of ['UNSET', 'EMPTY']) {
        expect(yield* Effect.flip(secret(name))).toEqual(
          new CredentialError({
            provider: 'Environment',
            reference: name,
            reason: 'missing-field',
          }),
        );
      }
    }).pipe(Effect.provide(environment)),
  );

  it.effect('reads an account and generates its TOTP code from the seed variable', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(59_000);
      const account = yield* login({
        username: 'GH_USER',
        password: 'GH_PASSWORD',
        totp: 'GH_TOTP',
      });
      expect(account.username).toBe('octocat');
      expect(Redacted.value(account.password)).toBe('hunter2');
      expect(yield* account.oneTimeCode).toBe('287082');
    }).pipe(Effect.provide(environment)),
  );
});
