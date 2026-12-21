import * as NodeCrypto from '@effect/platform-node/NodeCrypto';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import type { ClientChannel } from './confirmation.ts';
import { makeConfirmations } from './confirmation.ts';

const stateless = (overrides: Partial<ClientChannel> = {}): ClientChannel => ({
  canAsk: true,
  askNow: Option.none(),
  inputResponses: undefined,
  requestState: undefined,
  ...overrides,
});

const accepted = { confirm: { action: 'accept', content: { approve: true } } };
const request = { question: 'Allow fill with GitHub?', fingerprint: 'fill/github/s1' };

describe('confirmations', () => {
  it.effect('counts a client that cannot ask as declining', () =>
    Effect.gen(function* () {
      const confirmationsFor = yield* makeConfirmations;
      expect(yield* confirmationsFor(stateless({ canAsk: false }))(request)).toBe(false);
    }).pipe(Effect.provide(NodeCrypto.layerSecureRandom)),
  );

  it.effect('asks right away over a stateful connection', () =>
    Effect.gen(function* () {
      const confirmationsFor = yield* makeConfirmations;
      const asked: Array<string> = [];
      const askNow = Option.some((question: string) =>
        Effect.sync(() => {
          asked.push(question);
          return true;
        }),
      );
      expect(yield* confirmationsFor(stateless({ askNow }))(request)).toBe(true);
      expect(asked).toEqual([request.question]);
    }).pipe(Effect.provide(NodeCrypto.layerSecureRandom)),
  );

  it.effect('takes two calls without a connection: the answer comes back with the token', () =>
    Effect.gen(function* () {
      const confirmationsFor = yield* makeConfirmations;
      const pending = yield* Effect.flip(confirmationsFor(stateless())(request));
      expect(pending.question).toBe(request.question);

      const approved = confirmationsFor(
        stateless({ requestState: pending.token, inputResponses: accepted }),
      )(request);
      expect(yield* approved).toBe(true);
    }).pipe(Effect.provide(NodeCrypto.layerSecureRandom)),
  );

  it.effect('treats a decline, a cancel, or an unchecked box as no', () =>
    Effect.gen(function* () {
      const confirmationsFor = yield* makeConfirmations;
      for (const response of [
        { action: 'decline' },
        { action: 'cancel' },
        { action: 'accept', content: { approve: false } },
      ]) {
        const pending = yield* Effect.flip(confirmationsFor(stateless())(request));
        const answer = confirmationsFor(
          stateless({ requestState: pending.token, inputResponses: { confirm: response } }),
        )(request);
        expect(yield* answer).toBe(false);
      }
    }).pipe(Effect.provide(NodeCrypto.layerSecureRandom)),
  );

  it.effect('applies an answer once, and only to the request it was asked for', () =>
    Effect.gen(function* () {
      const confirmationsFor = yield* makeConfirmations;
      const pending = yield* Effect.flip(confirmationsFor(stateless())(request));
      const answered = stateless({ requestState: pending.token, inputResponses: accepted });

      // Another request presenting the token is asked anew instead.
      const other = { ...request, fingerprint: 'fill/github/s2' };
      const otherResult = yield* Effect.flip(confirmationsFor(answered)(other));
      expect(otherResult._tag).toBe('ConfirmationPending');

      // The token was spent by that attempt; replaying it asks anew too.
      const replay = yield* Effect.flip(confirmationsFor(answered)(request));
      expect(replay._tag).toBe('ConfirmationPending');

      // A token the server never issued counts for nothing.
      const forged = stateless({ requestState: 'made-up', inputResponses: accepted });
      expect((yield* Effect.flip(confirmationsFor(forged)(request)))._tag).toBe(
        'ConfirmationPending',
      );
    }).pipe(Effect.provide(NodeCrypto.layerSecureRandom)),
  );
});
