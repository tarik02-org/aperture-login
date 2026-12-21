import { describe, expect, it } from '@effect/vitest';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';

import { RegistryValidationError } from './error.ts';
import { selectEntries, validateRegistry } from './registry.ts';
import type { DecodedSnapshot } from './schema.ts';
import type { SnapshotEntry } from './entry.ts';

const definition = (name: string, renewEvery = Duration.days(14)): DecodedSnapshot => ({
  name,
  logins: [],
  renewEvery,
});

const entry = (name: string, tags: Record<string, string> = {}): SnapshotEntry => ({
  name,
  logins: [],
  renewAfter: Duration.days(14),
  proxy: undefined,
  tags,
  workspaceId: undefined,
});

describe('validateRegistry', () => {
  it.effect('turns definitions into entries with their renewal interval and empty tags', () =>
    Effect.gen(function* () {
      const [validated] = yield* validateRegistry([definition('github', Duration.hours(12))]);
      expect(validated?.name).toBe('github');
      expect(validated?.tags).toEqual({});
      expect(Duration.toMillis(validated?.renewAfter ?? Duration.zero)).toBe(12 * 60 * 60 * 1000);
    }),
  );

  it.effect('rejects two snapshots with the same name', () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(validateRegistry([definition('a'), definition('a')]));
      expect(error).toEqual(
        new RegistryValidationError({ snapshot: 'a', reason: 'duplicate-name' }),
      );
    }),
  );

  it.effect('rejects a renewal interval that is not positive and finite', () =>
    Effect.gen(function* () {
      for (const renewEvery of [Duration.zero, Duration.infinity]) {
        const error = yield* Effect.flip(validateRegistry([definition('a', renewEvery)]));
        expect(error.reason).toBe('invalid-renewal-interval');
      }
    }),
  );
});

const names = (selected: ReadonlyArray<SnapshotEntry>) => selected.map(({ name }) => name);

describe('selectEntries', () => {
  const entries = [
    entry('github', { service: 'github' }),
    entry('gmail', { service: 'google' }),
    entry('youtube', { service: 'google' }),
  ];

  it('selects everything when neither names nor tags are given', () => {
    expect(names(selectEntries(entries, [], []))).toEqual(['github', 'gmail', 'youtube']);
  });

  it('selects by name or by tag, keeping the registry order', () => {
    expect(names(selectEntries(entries, ['youtube'], [['service', 'github']]))).toEqual([
      'github',
      'youtube',
    ]);
    expect(names(selectEntries(entries, [], [['service', 'google']]))).toEqual([
      'gmail',
      'youtube',
    ]);
  });

  it('selects nothing for unknown names and tags', () => {
    expect(selectEntries(entries, ['slack'], [['service', 'slack']])).toEqual([]);
  });
});
