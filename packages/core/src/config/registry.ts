import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';

import { RegistryValidationError } from './error.ts';
import type { DecodedSnapshot } from './schema.ts';
import type { SnapshotEntry } from './entry.ts';

/** Checks the definitions a config returned and turns them into the entries the CLI runs. */
export const validateRegistry = Effect.fn('validateRegistry')(function* (
  definitions: ReadonlyArray<DecodedSnapshot>,
) {
  const names = new Set<string>();
  const entries: Array<SnapshotEntry> = [];

  for (const definition of definitions) {
    const renewAfter = definition.renewEvery;
    if (!Duration.isFinite(renewAfter) || !Duration.isGreaterThan(renewAfter, Duration.zero)) {
      return yield* new RegistryValidationError({
        snapshot: definition.name,
        reason: 'invalid-renewal-interval',
      });
    }
    if (names.has(definition.name)) {
      return yield* new RegistryValidationError({
        snapshot: definition.name,
        reason: 'duplicate-name',
      });
    }
    names.add(definition.name);
    entries.push({
      name: definition.name,
      logins: definition.logins,
      renewAfter,
      proxy: definition.proxy,
      tags: definition.tags ?? {},
      workspaceId: definition.workspaceId,
    });
  }

  return entries;
});

/** Entries named in `names` or carrying one of `tags`; every entry when neither is given. */
export const selectEntries = (
  entries: ReadonlyArray<SnapshotEntry>,
  names: ReadonlyArray<string>,
  tags: ReadonlyArray<readonly [string, string]>,
): ReadonlyArray<SnapshotEntry> => {
  if (names.length === 0 && tags.length === 0) {
    return entries;
  }
  return entries.filter(
    (entry) => names.includes(entry.name) || tags.some(([key, value]) => entry.tags[key] === value),
  );
};
