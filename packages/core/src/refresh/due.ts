import * as DateTime from 'effect/DateTime';
import type * as Duration from 'effect/Duration';

/** A snapshot is due once `renewAfter` has passed since it was taken; a missing one always is. */
export const isDue = (
  createdAt: DateTime.Utc | undefined,
  renewAfter: Duration.Duration,
  now: DateTime.Utc,
): boolean =>
  createdAt === undefined ||
  DateTime.isGreaterThanOrEqualTo(now, DateTime.addDuration(createdAt, renewAfter));
