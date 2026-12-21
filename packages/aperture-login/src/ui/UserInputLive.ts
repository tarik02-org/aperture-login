import { UserInput, UserInputFailure } from '@aperture-login/core/rotation/UserInput';
import { Report } from '@aperture-login/core/report/Report';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stdio from 'effect/Stdio';
import * as Prompt from 'effect/cli/Prompt';

/** Asks at the terminal, with the progress line hidden while the prompt is up. */
export const makeUserInput = Effect.fn('makeUserInput')(function* () {
  const stdio = yield* Stdio.Stdio;
  const report = yield* Report;
  const services = yield* Effect.context<Prompt.Environment>();

  return UserInput.of({
    ask: (question, validate) =>
      Effect.gen(function* () {
        if (!(yield* stdio.stdinIsTerminal)) {
          return yield* new UserInputFailure({ reason: 'not-interactive' });
        }
        return yield* report
          .pauseProgress(
            Prompt.run(
              Prompt.String({
                message: question,
                validate: (answer) => {
                  const trimmed = answer.trim();
                  const problem = validate?.(trimmed);
                  return problem === undefined ? Effect.succeed(trimmed) : Effect.fail(problem);
                },
              }),
            ),
          )
          .pipe(
            Effect.provide(services),
            Effect.catchTag('QuitError', () =>
              Effect.fail(new UserInputFailure({ reason: 'cancelled' })),
            ),
          );
      }),
  });
});

export const UserInputLive = Layer.effect(UserInput, makeUserInput());
