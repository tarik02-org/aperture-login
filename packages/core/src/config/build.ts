import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { CredentialError } from '@aperture-login/sdk/credentials/error';
import { RegistryBuildError, RegistryDecodeError } from './error.ts';
import { ConfigModuleSchema, ConfigSchema } from './schema.ts';
import { validateRegistry } from './registry.ts';

const decodeConfigModule = Schema.decodeUnknownEffect(ConfigModuleSchema);
const decodeConfig = Schema.decodeUnknownEffect(ConfigSchema);
const isCredentialError = Schema.is(CredentialError);

/**
 * Runs a loaded config module's default export and turns what it returns into the registry.
 * `path` names the config in errors; loading the module is the caller's.
 */
export const buildRegistry = Effect.fn('buildRegistry')(function* (
  resolvedPath: string,
  loadedModule: unknown,
) {
  const decodeError = (cause: Schema.SchemaError) =>
    Effect.fail(new RegistryDecodeError({ path: resolvedPath, cause }));

  const configModule = yield* decodeConfigModule(loadedModule).pipe(
    Effect.catchTag('SchemaError', decodeError),
  );
  const built = yield* configModule.default.pipe(
    // The config's own effect may fail with anything a config author wrote, so every failure is
    // caught here; provider failures keep their description, the rest becomes RegistryBuildError.
    Effect.mapError((cause) =>
      isCredentialError(cause) ? cause : new RegistryBuildError({ path: resolvedPath, cause }),
    ),
  );
  const config = yield* decodeConfig(built).pipe(Effect.catchTag('SchemaError', decodeError));

  return {
    aperture: config.aperture,
    entries: yield* validateRegistry(config.snapshots),
    autofill: config.autofill,
  };
});
