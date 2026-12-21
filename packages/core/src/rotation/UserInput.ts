import * as Context from 'effect/Context';
import type * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

/** A question that could not be answered: no one to ask, or the person backed out. */
export class UserInputFailure extends Schema.TaggedError<
  UserInputFailure,
  { readonly brand: unique symbol }
>()('UserInputFailure', { reason: Schema.Literals(['not-interactive', 'cancelled']) }) {}

/** Asks the person running aperture-login, e.g. for a link from an email during a rotation. */
export class UserInput extends Context.Service<
  UserInput,
  {
    /** The trimmed answer; `validate` returns a problem to show, or `undefined` to accept it. */
    readonly ask: (
      question: string,
      validate?: (answer: string) => string | undefined,
    ) => Effect.Effect<string, UserInputFailure>;
  }
>()('aperture-login/rotation/UserInput') {}
