import * as Effect from 'effect/Effect';
import type { Playwright } from 'effect-playwright';

import type { LoginDefinition } from '@aperture-login/sdk/config/type';
import type { LoginAccount } from '@aperture-login/sdk/credentials/type';

import type { SnapshotEntry } from '../config/entry.ts';
import { Report } from '../report/Report.ts';
import { authenticationInput } from './browser-session.ts';

export interface ResolvedLogin {
  readonly account: LoginAccount;
  readonly definition: LoginDefinition;
}

/** Reads every login's credentials up front, so a vault prompt never interrupts a browser step. */
export const readLogins = Effect.fn('readLogins')(function* (entry: SnapshotEntry) {
  const report = yield* Report;
  return yield* report.step(
    `read ${entry.logins.length} credential(s)`,
    Effect.forEach(entry.logins, (definition) =>
      definition.credentials.pipe(
        Effect.map((account): ResolvedLogin => ({ account, definition })),
      ),
    ),
  );
});

/** Authenticates and validates each login in turn, in the same browser `page`. */
export const signInLogins = Effect.fn('signInLogins')(function* (
  entry: SnapshotEntry,
  logins: ReadonlyArray<ResolvedLogin>,
  page: Playwright.Page,
) {
  const report = yield* Report;
  for (const [index, { account, definition }] of logins.entries()) {
    const position = `(${index + 1}/${logins.length})`;
    yield* report.step(
      `authenticate ${account.username} ${position}`,
      definition.scenario.authenticate({ ...authenticationInput(entry.name, account), page }),
    );
    yield* report.step(
      `validate ${definition.expectedIdentity} ${position}`,
      definition.scenario.validate({
        snapshot: entry.name,
        expectedIdentity: definition.expectedIdentity,
        page,
      }),
    );
  }
});
