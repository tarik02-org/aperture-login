import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { LoginError, loginFailures } from './error.ts';

const failures = loginFailures({ snapshot: 'work', site: 'GitHub' });

describe('loginFailures', () => {
  it.effect('accepts the expected identity whatever its case, and nobody else', () =>
    Effect.gen(function* () {
      yield* failures.expectIdentity('OctoCat', 'octocat');
      const other = yield* Effect.flip(failures.expectIdentity('octocat', 'hubot'));
      expect(other.reason).toMatchObject({
        _tag: 'IdentityMismatch',
        expected: 'octocat',
        actual: 'hubot',
      });
      const nobody = yield* Effect.flip(failures.expectIdentity('octocat', undefined));
      expect(nobody.reason).toMatchObject({ _tag: 'IdentityMismatch', actual: null });
    }),
  );

  it.effect('names the site and what happened in the message', () =>
    Effect.gen(function* () {
      const messages = yield* Effect.forEach(
        [
          failures.identityMismatch('octocat', null),
          failures.rejected('one-time-code'),
          failures.challenge('captcha', 'after the email'),
          failures.passwordExpired(),
          failures.other('did not open the popup'),
        ],
        (failure) => Effect.flip(failure).pipe(Effect.map((error) => error.message)),
      );
      expect(messages).toEqual([
        'GitHub signed in nobody instead of octocat',
        'GitHub rejected the one-time-code',
        'GitHub asked for a captcha (after the email)',
        'GitHub requires a new password',
        'GitHub did not open the popup',
      ]);
    }),
  );

  it.effect('lets callers handle one reason with catchReason and keep the rest', () =>
    Effect.gen(function* () {
      const handled = yield* failures
        .passwordExpired()
        .pipe(Effect.catchReason('LoginError', 'PasswordExpired', () => Effect.succeed('rotate')));
      expect(handled).toBe('rotate');
      const kept = yield* Effect.flip(
        failures
          .rejected('password')
          .pipe(
            Effect.catchReason('LoginError', 'PasswordExpired', () => Effect.succeed('rotate')),
          ),
      );
      expect(kept).toBeInstanceOf(LoginError);
      expect(kept.snapshot).toBe('work');
    }),
  );
});
