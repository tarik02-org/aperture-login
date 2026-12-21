import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Ref from 'effect/Ref';
import * as Schema from 'effect/Schema';
import * as SecureRandom from 'effect/crypto/SecureRandom';

import type { Confirm } from '@aperture-login/core/autofill/Autofill';
import { ConfirmationPending } from '@aperture-login/core/autofill/error';

/** The key the confirmation goes under in `input_required` requests and their responses. */
export const confirmationKey = 'confirm';

// An elicitation result as the client sends it back: accepted content, a decline, or a cancel.
const ElicitResponse = Schema.Struct({
  action: Schema.Literals(['accept', 'decline', 'cancel']),
  content: Schema.optionalKey(Schema.Struct({ approve: Schema.Boolean })),
});

const decodeElicitResponse = Schema.decodeUnknownOption(ElicitResponse);

/** How the current request's client can be asked. */
export interface ClientChannel {
  /** Whether the client declared it can ask the person (`elicitation`). */
  readonly canAsk: boolean;
  /** Stateful protocol revisions: ask right now, over the open connection. */
  readonly askNow: Option.Option<(question: string) => Effect.Effect<boolean>>;
  /** Stateless revisions: what the client sent back for an earlier `input_required`. */
  readonly inputResponses: Readonly<Record<string, unknown>> | undefined;
  readonly requestState: string | undefined;
}

/**
 * Confirmations for every request of the server. On stateless revisions the first call ends
 * with `ConfirmationPending`; its token comes back as `requestState` with the answer, and counts
 * once, for the request with the same fingerprint only.
 */
export const makeConfirmations = Effect.gen(function* () {
  const random = yield* SecureRandom.SecureRandom;
  // Token → fingerprint of the request it was issued for.
  const pending = yield* Ref.make(new Map<string, string>());

  const take = (token: string) =>
    Ref.modify(pending, (current) => {
      const next = new Map(current);
      next.delete(token);
      return [current.get(token), next] as const;
    });

  return (channel: ClientChannel): Confirm =>
    ({ question, fingerprint }) =>
      Effect.gen(function* () {
        if (!channel.canAsk) {
          return false;
        }
        if (Option.isSome(channel.askNow)) {
          return yield* channel.askNow.value(question);
        }
        if (channel.requestState !== undefined) {
          const issuedFor = yield* take(channel.requestState);
          if (issuedFor === fingerprint) {
            const response = Option.getOrUndefined(
              decodeElicitResponse(channel.inputResponses?.[confirmationKey]),
            );
            return response?.action === 'accept' && response.content?.approve === true;
          }
        }
        const token = yield* random.uuidV4();
        yield* Ref.update(pending, (current) => new Map(current).set(token, fingerprint));
        return yield* new ConfirmationPending({ token, question });
      });
});
