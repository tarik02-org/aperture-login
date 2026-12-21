import type * as Effect from 'effect/Effect';
import type * as FileSystem from 'effect/FileSystem';
import type * as Path from 'effect/Path';
import type * as Stdio from 'effect/Stdio';
import type * as Terminal from 'effect/Terminal';
import type * as ChildProcessSpawner from 'effect/process/ChildProcessSpawner';

import type { LoginDefinition, RegistryConfig, SnapshotDefinition } from './type.ts';

/** Platform services a config may use while it builds; the CLI runtime supplies them. */
export type ConfigEnvironment =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Stdio.Stdio
  | Terminal.Terminal;

/** A config is an effect: it builds providers with `yield*`, then returns the registry. */
export const defineConfig = <E>(
  config: Effect.Effect<RegistryConfig, E, ConfigEnvironment>,
): Effect.Effect<RegistryConfig, E, ConfigEnvironment> => config;

export const snapshot = (definition: SnapshotDefinition): SnapshotDefinition => definition;

export const login = (definition: LoginDefinition): LoginDefinition => definition;
