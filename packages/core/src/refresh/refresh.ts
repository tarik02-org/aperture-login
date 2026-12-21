import * as Effect from 'effect/Effect';

import { Aperture } from '../aperture/Aperture.ts';
import type { SnapshotEntry } from '../config/entry.ts';
import { Report } from '../report/Report.ts';
import { withBrowserSession } from './browser-session.ts';
import { MissingLoginDefinitionsError } from './error.ts';
import { readLogins, signInLogins } from './sign-in-logins.ts';

/**
 * Signs every login of `entry` in to one clean session and promotes it to the entry's snapshot.
 * The previous snapshot is replaced only once every login validated.
 */
const refreshOnce = Effect.fn('refreshEntry')(function* (entry: SnapshotEntry) {
  const aperture = yield* Aperture;
  const report = yield* Report;

  yield* report.entryHeading(entry.name, `· ${entry.logins.length} login(s)`);

  if (entry.logins.length === 0) {
    return yield* new MissingLoginDefinitionsError({ snapshot: entry.name });
  }

  const existing = yield* report.step(
    'look up the existing snapshot',
    aperture.findSnapshot(entry.name, entry.workspaceId),
  );

  const logins = yield* readLogins(entry);
  const sessionId = yield* withBrowserSession(entry, ({ page }) =>
    signInLogins(entry, logins, page),
  );

  yield* report.step('suspend the session', aperture.suspendSession(sessionId));
  return yield* report.step(
    `promote it to snapshot "${entry.name}"`,
    aperture.takeSnapshot(sessionId, {
      name: entry.name,
      ...(existing !== undefined && { replaces: existing.id }),
      tags: { managedBy: 'aperture-login', snapshot: entry.name, ...entry.tags },
    }),
  );
}, Effect.scoped);

/**
 * `refreshOnce`, tried a second time when a sign-in stalled: a slow page stalls far more often
 * than a site changes. Every other failure, including a rejected password, is final at once.
 */
export const refreshEntry = (entry: SnapshotEntry) =>
  refreshOnce(entry).pipe(
    Effect.catchReason('LoginError', 'SignInStalled', (_reason, error) =>
      Effect.gen(function* () {
        const report = yield* Report;
        yield* report.warning(`${error.message}; trying ${entry.name} once more`);
        return yield* refreshOnce(entry);
      }),
    ),
  );
