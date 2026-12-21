import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';
import * as TestClock from 'effect/testing/TestClock';

import { login, secret } from './literal.ts';

// RFC 6238 test vector: the ASCII seed "12345678901234567890" at T = 59s gives 94287082
// (8 digits); with the usual 6 digits, 287082.
const rfcSeed = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('Literal', () => {
  it.effect('hands out the account and secret written in the config', () =>
    Effect.gen(function* () {
      expect(Redacted.value(yield* secret('token'))).toBe('token');
      const account = yield* login({ username: 'me', password: 'hunter2' });
      expect(account.username).toBe('me');
      expect(Redacted.value(account.password)).toBe('hunter2');
    }),
  );

  it.effect('generates the current TOTP code from a seed', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(59_000);
      const account = yield* login({ username: 'me', password: 'p', totp: rfcSeed });
      expect(yield* account.oneTimeCode).toBe('287082');
    }),
  );

  it.effect('fails the TOTP read when the account has no seed', () =>
    Effect.gen(function* () {
      const account = yield* login({ username: 'me', password: 'p' });
      const error = yield* Effect.flip(account.oneTimeCode);
      expect(error.reason).toBe('missing-field');
    }),
  );
});
