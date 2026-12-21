import * as Effect from 'effect/Effect';

import { Aperture } from '../aperture/Aperture.ts';
import type { SnapshotEntry } from '../config/entry.ts';
import { attachBrowser } from '../refresh/browser-session.ts';
import { MissingLoginDefinitionsError } from '../refresh/error.ts';
import { readLogins, signInLogins } from '../refresh/sign-in-logins.ts';
import { Report } from '../report/Report.ts';

/**
 * Signs the logins of `entry` in to an existing session, in place: in a new tab of its browser,
 * closed afterwards. No snapshot is taken, and the session keeps running afterwards.
 */
export const signInToSession = Effect.fn('signInToSession')(function* (
  entry: SnapshotEntry,
  sessionId: string,
) {
  const aperture = yield* Aperture;
  const report = yield* Report;

  yield* report.entryHeading(
    entry.name,
    `→ session ${sessionId} · ${entry.logins.length} login(s)`,
  );

  if (entry.logins.length === 0) {
    return yield* new MissingLoginDefinitionsError({ snapshot: entry.name });
  }
  if (entry.proxy !== undefined) {
    yield* report.note("The session keeps its own proxy; the snapshot's proxy is not applied.");
  }

  const logins = yield* readLogins(entry);
  const session = yield* report.step(
    `resume session ${sessionId}`,
    aperture.resumeSession(sessionId),
  );
  const cdp = yield* aperture.getCdpEndpoint(session);
  yield* attachBrowser(cdp, 'new-tab', ({ page }) => signInLogins(entry, logins, page));
});
