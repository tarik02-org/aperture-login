import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Option from 'effect/Option';
import * as Path from 'effect/Path';
import * as Stdio from 'effect/Stdio';
import * as Prompt from 'effect/cli/Prompt';

import { ConfigSelectionError } from './error.ts';

// Configs live in the working directory; the suffix keeps other .ts files out of the picker.
export const configSuffix = '.aperture-login.ts';

const listConfigNames = Effect.fn('listConfigNames')(function* () {
  const fs = yield* FileSystem.FileSystem;
  const entries = yield* fs.readDirectory('.');
  return entries
    .filter((entry) => entry.endsWith(configSuffix) && entry !== configSuffix)
    .map((entry) => entry.slice(0, -configSuffix.length))
    .toSorted();
});

/**
 * Maps `--config` to a file: a bare name selects `./<name>.aperture-login.ts`, anything
 * with a path separator or `.ts` suffix is a path. Without the flag, a terminal gets a picker.
 */
export const resolveConfigPath = Effect.fn('resolveConfigPath')(function* (
  flag: Option.Option<string>,
) {
  if (Option.isSome(flag)) {
    const path = yield* Path.Path;
    const value = flag.value;
    return value.includes(path.sep) || value.includes('/') || value.endsWith('.ts')
      ? value
      : `${value}${configSuffix}`;
  }

  const available = yield* listConfigNames();
  if (available.length === 0) {
    return yield* new ConfigSelectionError({ reason: 'none-found', available });
  }
  const stdio = yield* Stdio.Stdio;
  // The picker renders on stdout, so a redirected stdout cannot show it.
  if (!(yield* stdio.stdinIsTerminal) || !(yield* stdio.stdoutIsTerminal)) {
    return yield* new ConfigSelectionError({ reason: 'not-specified', available });
  }
  const selected = yield* Prompt.run(
    Prompt.Select({
      message: 'Config',
      choices: available.map((name) => ({ title: name, value: name })),
    }),
  );
  return `${selected}${configSuffix}`;
});
