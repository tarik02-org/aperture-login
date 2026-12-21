import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import type * as Option from 'effect/Option';
import * as Result from 'effect/Result';

import { ApertureLive } from '@aperture-login/core/aperture/ApertureLive';
import { Aperture } from '@aperture-login/core/aperture/Aperture';
import { resolveConfigPath } from '../config/config-file.ts';
import { loadRegistry } from '../config/loader.ts';
import type { SnapshotEntry } from '@aperture-login/core/config/entry';
import type { RotateError } from '@aperture-login/core/rotation/error';
import { describeFailure, loginFailureLabel, reportFailure } from '../ui/failure.ts';
import { colors, formatDuration } from '../ui/format.ts';
import { Report } from '@aperture-login/core/report/Report';
import { RefreshBatchError } from './error.ts';

/** Loads the config and runs `use` against the Aperture instance it points at. */
export const withRegistry = <A, E, R>(
  config: Option.Option<string>,
  use: (registry: ReadonlyArray<SnapshotEntry>) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const { aperture, entries } = yield* loadRegistry(yield* resolveConfigPath(config));
    return yield* use(entries).pipe(Effect.provide(ApertureLive(aperture)));
  });

/** Each snapshot's current state in Aperture; entries may name their own workspace. */
export const fetchSnapshots = Effect.fn('fetchSnapshots')(function* (
  registry: ReadonlyArray<SnapshotEntry>,
) {
  const aperture = yield* Aperture;
  const workspaceIds = [...new Set(registry.map((entry) => entry.workspaceId))];
  const byWorkspace = new Map(
    yield* Effect.forEach(workspaceIds, (workspaceId) =>
      aperture
        .listSnapshots(workspaceId)
        .pipe(Effect.map((snapshots) => [workspaceId, snapshots] as const)),
    ),
  );
  return (entry: SnapshotEntry) =>
    byWorkspace.get(entry.workspaceId)?.find((snapshot) => snapshot.name === entry.name);
});

/**
 * Runs `run` for each entry in turn, reports each outcome and a summary, then fails with
 * `RefreshBatchError` when any entry failed.
 */
export const runEntries = Effect.fn('runEntries')(function* <R>(
  entries: ReadonlyArray<SnapshotEntry>,
  run: (entry: SnapshotEntry) => Effect.Effect<unknown, RotateError, R>,
  operation: RefreshBatchError['operation'],
) {
  const report = yield* Report;
  const done =
    operation === 'rotation' ? 'rotated' : operation === 'sign-in' ? 'signed in' : 'refreshed';
  const outcomes: Array<{
    readonly entry: SnapshotEntry;
    readonly durationMillis: number;
    readonly error: RotateError | undefined;
  }> = [];

  for (const entry of entries) {
    const startedAt = yield* Clock.currentTimeMillis;
    const result = yield* Effect.result(run(entry));
    const durationMillis = (yield* Clock.currentTimeMillis) - startedAt;
    const took = formatDuration(durationMillis);

    if (Result.isSuccess(result)) {
      yield* report.success(`${colors.bold(entry.name)} ${done} in ${took}`);
      outcomes.push({ entry, durationMillis, error: undefined });
    } else {
      yield* report.failure(`${colors.bold(entry.name)} failed after ${took}`);
      outcomes.push({ entry, durationMillis, error: result.failure });
    }
    yield* report.progress();
  }

  if (outcomes.length > 1) {
    yield* report.table(
      ['Snapshot', 'Result', 'Took', 'Details'],
      outcomes.map(({ entry, durationMillis, error }) => [
        entry.name,
        error === undefined ? colors.green('ok') : colors.red('failed'),
        formatDuration(durationMillis),
        error === undefined
          ? ''
          : error._tag === 'LoginError'
            ? loginFailureLabel(error.reason)
            : describeFailure(error).title,
      ]),
    );
  }

  const failures = outcomes.flatMap(({ entry, error }) =>
    error === undefined ? [] : [{ entry, error }],
  );
  for (const { entry, error } of failures) {
    yield* report.progress();
    yield* report.progress(colors.bold(`${entry.name}:`));
    yield* reportFailure(describeFailure(error));
  }

  if (failures.length > 0) {
    return yield* new RefreshBatchError({ operation, failures: failures.length });
  }
});
