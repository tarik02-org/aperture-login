import { buildRegistry } from '@aperture-login/core/config/build';
import * as Effect from 'effect/Effect';
import * as Path from 'effect/Path';

import { loadModule } from './module-host.ts';

/** Loads the config file at `configPath` with the CLI's module host, then builds its registry. */
export const loadRegistry = Effect.fn('loadRegistry')(function* (configPath: string) {
  const path = yield* Path.Path;
  const resolvedPath = path.resolve(configPath);
  return yield* buildRegistry(resolvedPath, yield* loadModule(resolvedPath));
});
