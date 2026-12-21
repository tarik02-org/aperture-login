import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as OTPAuth from 'otpauth';

import { CredentialError } from './error.ts';

/**
 * The current code of a TOTP given as an `otpauth://` URI or a base32 seed, generated locally.
 * `provider` and `reference` name where the seed came from, for the error.
 */
export const currentCode = Effect.fn('Totp.currentCode')(function* (
  provider: string,
  reference: string,
  totp: string,
) {
  const generator = yield* Effect.try({
    try: () =>
      totp.startsWith('otpauth://')
        ? OTPAuth.URI.parse(totp)
        : new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(totp) }),
    catch: (cause) =>
      new CredentialError({
        provider,
        reference,
        reason: 'invalid-response',
        // OTPAuth's own words: what is wrong with the seed or URI, never the seed itself.
        detail: cause instanceof Error ? cause.message : String(cause),
      }),
  });
  if (!(generator instanceof OTPAuth.TOTP)) {
    return yield* new CredentialError({ provider, reference, reason: 'invalid-response' });
  }
  return generator.generate({ timestamp: yield* Clock.currentTimeMillis });
});
