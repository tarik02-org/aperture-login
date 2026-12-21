import * as DateTime from 'effect/DateTime';
import * as Duration from 'effect/Duration';
import * as Schema from 'effect/Schema';

import type { Snapshot } from '@aperture-login/core/aperture/Aperture';
import type { SnapshotEntry } from '@aperture-login/core/config/entry';
import { isDue } from '@aperture-login/core/refresh/due';

export const SnapshotState = Schema.Literals(['current', 'due', 'missing']);
export type SnapshotState = typeof SnapshotState.Type;

/** One snapshot as `list --json` prints it. */
const ListedSnapshot = Schema.Struct({
  name: Schema.String,
  state: SnapshotState,
  /** When the current snapshot was taken, as ISO 8601; null when there is none. */
  refreshedAt: Schema.NullOr(Schema.String),
  renewAfterSeconds: Schema.Finite,
  logins: Schema.Int,
  tags: Schema.Record(Schema.String, Schema.String),
  workspaceId: Schema.NullOr(Schema.String),
});

export const encodeListing = Schema.encodeEffect(
  Schema.fromJsonString(Schema.Array(ListedSnapshot)),
);

export const snapshotState = (
  entry: SnapshotEntry,
  snapshot: Snapshot | undefined,
  now: DateTime.Utc,
): SnapshotState => {
  if (snapshot === undefined) {
    return 'missing';
  }
  return isDue(snapshot.createdAt, entry.renewAfter, now) ? 'due' : 'current';
};

export const listedSnapshot = (
  entry: SnapshotEntry,
  snapshot: Snapshot | undefined,
  now: DateTime.Utc,
): typeof ListedSnapshot.Type => ({
  name: entry.name,
  state: snapshotState(entry, snapshot, now),
  refreshedAt: snapshot === undefined ? null : DateTime.formatIso(snapshot.createdAt),
  renewAfterSeconds: Duration.toSeconds(entry.renewAfter),
  logins: entry.logins.length,
  tags: entry.tags,
  workspaceId: entry.workspaceId ?? null,
});
