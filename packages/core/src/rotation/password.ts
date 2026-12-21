import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';
import * as SecureRandom from 'effect/crypto/SecureRandom';

const alphabets = [
  'ABCDEFGHJKLMNPQRSTUVWXYZ',
  'abcdefghijkmnopqrstuvwxyz',
  '23456789',
  '!#$%&*+-=?@^_',
] as const;

/** A random password with every character class at least once, for sites with composition rules. */
export const generatePassword = Effect.fn('generatePassword')(function* (length = 32) {
  const random = yield* SecureRandom.SecureRandom;
  const pick = (alphabet: string) =>
    random
      .intBetween(0, alphabet.length, { halfOpen: true })
      .pipe(Effect.map((index) => alphabet.charAt(index)));
  const all = alphabets.join('');
  const required = yield* Effect.forEach(alphabets, pick);
  const rest = yield* Effect.forEach(Array.from({ length: length - alphabets.length }), () =>
    pick(all),
  );
  const characters = yield* random.shuffle([...required, ...rest]);
  return Redacted.make(characters.join(''));
});
