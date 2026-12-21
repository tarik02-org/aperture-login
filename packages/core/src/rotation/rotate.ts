import * as Effect from 'effect/Effect';
import type * as SecureRandom from 'effect/crypto/SecureRandom';

import type { SnapshotEntry } from '../config/entry.ts';
import { authenticationInput, withBrowserSession } from '../refresh/browser-session.ts';
import { UserInputError } from '@aperture-login/sdk/scenario/error';
import { Report } from '../report/Report.ts';
import { MissingRotationError } from './error.ts';
import { generatePassword } from './password.ts';
import { UserInput } from './UserInput.ts';

/** Changes the password of every login of `entry` that has a rotation, each in its own clean session. */
export const rotateEntry = Effect.fn('rotateEntry')(function* (entry: SnapshotEntry) {
  const report = yield* Report;
  const userInput = yield* UserInput;
  const services = yield* Effect.context<SecureRandom.SecureRandom>();

  const askUser = (question: string, validate?: (answer: string) => string | undefined) =>
    userInput
      .ask(question, validate)
      .pipe(
        Effect.catchTag('UserInputFailure', ({ reason }) =>
          Effect.fail(new UserInputError({ snapshot: entry.name, reason })),
        ),
      );

  const rotations = entry.logins.flatMap((definition) =>
    definition.scenario.rotate === undefined
      ? []
      : [{ definition, rotation: definition.scenario.rotate }],
  );

  yield* report.entryHeading(entry.name, `→ rotate ${rotations.length} password(s)`);

  if (rotations.length === 0) {
    return yield* new MissingRotationError({
      snapshot: entry.name,
      reason: 'no-rotation-scenario',
    });
  }

  for (const { definition, rotation } of rotations) {
    const account = yield* report.step(
      `read credentials for ${definition.expectedIdentity}`,
      definition.credentials,
    );
    const replacePassword = account.replacePassword;
    if (replacePassword === undefined) {
      return yield* new MissingRotationError({
        snapshot: entry.name,
        reason: 'read-only-credentials',
      });
    }

    yield* withBrowserSession(entry, ({ page }) =>
      report.step(
        `rotate the password of ${definition.expectedIdentity}`,
        rotation({
          ...authenticationInput(entry.name, account),
          expectedIdentity: definition.expectedIdentity,
          askUser,
          page,
          replacePassword: generatePassword().pipe(
            Effect.tap(replacePassword),
            Effect.provide(services),
          ),
        }),
      ),
    ).pipe(Effect.scoped);
  }
});
