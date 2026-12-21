import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Path from 'effect/Path';
import * as Stdio from 'effect/Stdio';
import * as Terminal from 'effect/Terminal';

import { resolveConfigPath } from './config-file.ts';
import { ConfigSelectionError } from './error.ts';

/** A working directory holding `files`, seen from a run whose stdin and stdout are not terminals. */
const workingDirectory = (files: ReadonlyArray<string>) =>
  Layer.mergeAll(
    FileSystem.layerNoop({ readDirectory: () => Effect.succeed([...files]) }),
    Path.layer,
    Stdio.layerTest({
      stdinIsTerminal: Effect.succeed(false),
      stdoutIsTerminal: Effect.succeed(false),
    }),
    Layer.succeed(
      Terminal.Terminal,
      Terminal.make({
        columns: Effect.succeed(80),
        rows: Effect.succeed(24),
        size: Effect.die('unused'),
        readInput: Effect.die('unused'),
        readLine: Effect.die('unused'),
        display: () => Effect.void,
      }),
    ),
  );

describe('resolveConfigPath', () => {
  it.effect('maps a bare name to <name>.aperture-login.ts and keeps paths as they are', () =>
    Effect.gen(function* () {
      expect(yield* resolveConfigPath(Option.some('personal'))).toBe('personal.aperture-login.ts');
      expect(yield* resolveConfigPath(Option.some('./work/team.ts'))).toBe('./work/team.ts');
      expect(yield* resolveConfigPath(Option.some('other.ts'))).toBe('other.ts');
    }).pipe(Effect.provide(workingDirectory([]))),
  );

  it.effect('fails when the working directory has no configs', () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(resolveConfigPath(Option.none()));
      expect(error).toEqual(new ConfigSelectionError({ reason: 'none-found', available: [] }));
    }).pipe(Effect.provide(workingDirectory(['README.md', '.aperture-login.ts']))),
  );

  it.effect('lists the configs it could pick from when there is no terminal to ask in', () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(resolveConfigPath(Option.none()));
      expect(error).toEqual(
        new ConfigSelectionError({ reason: 'not-specified', available: ['personal', 'work'] }),
      );
    }).pipe(
      Effect.provide(
        workingDirectory([
          'work.aperture-login.ts',
          'secrets.sops.yaml',
          'personal.aperture-login.ts',
        ]),
      ),
    ),
  );
});
