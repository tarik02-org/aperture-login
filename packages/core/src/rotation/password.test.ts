import * as NodeCrypto from '@effect/platform-node/NodeCrypto';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';

import { generatePassword } from './password.ts';

const classes = [/[A-Z]/u, /[a-z]/u, /\d/u, /[!#$%&*+\-=?@^_]/u];

describe('generatePassword', () => {
  it.effect('has the requested length, every character class, and nothing else', () =>
    Effect.gen(function* () {
      for (const length of [32, 12]) {
        const password = Redacted.value(yield* generatePassword(length));
        expect(password).toHaveLength(length);
        for (const characterClass of classes) {
          expect(password).toMatch(characterClass);
        }
        expect(password).toMatch(/^[A-Za-z\d!#$%&*+\-=?@^_]+$/u);
      }
    }).pipe(Effect.provide(NodeCrypto.layerSecureRandom)),
  );

  it.effect('leaves out characters that are easy to confuse', () =>
    Effect.gen(function* () {
      const passwords = yield* Effect.forEach(Array.from({ length: 50 }), () => generatePassword());
      expect(passwords.map(Redacted.value).join('')).not.toMatch(/[IOl01]/u);
    }).pipe(Effect.provide(NodeCrypto.layerSecureRandom)),
  );
});
