import * as NodeServices from '@effect/platform-node/NodeServices';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Path from 'effect/Path';
import * as Schema from 'effect/Schema';

import { hostModules } from './host-modules.ts';

const decodeManifest = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({ name: Schema.String, exports: Schema.Record(Schema.String, Schema.String) }),
  ),
);

describe('hostModules', () => {
  it.effect('serves every module the SDK and scenario packages export', () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const packages = yield* path.fromFileUrl(new URL('../../../', import.meta.url));
      for (const directory of ['sdk', 'scenarios']) {
        const manifest = yield* decodeManifest(
          yield* fs.readFileString(path.join(packages, directory, 'package.json')),
        );
        const specifiers = Object.keys(manifest.exports)
          .filter((subpath) => subpath !== './package.json')
          .map((subpath) =>
            subpath === '.' ? manifest.name : `${manifest.name}${subpath.slice(1)}`,
          );
        expect(specifiers.filter((specifier) => !hostModules.has(specifier))).toEqual([]);
      }
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
