import * as NodeServices from '@effect/platform-node/NodeServices';
import { expect, layer } from '@effect/vitest';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Layer from 'effect/Layer';
import * as Path from 'effect/Path';

import { CredentialError } from '@aperture-login/sdk/credentials/error';
import { hostModules } from './host-modules.ts';
import { loadRegistry } from './loader.ts';
import { installModuleHost } from './module-host.ts';

const ConfigHost = Layer.effectDiscard(installModuleHost(hostModules)).pipe(
  Layer.provideMerge(NodeServices.layer),
);

/** Writes `files` into a fresh directory, outside any node_modules, and returns the config's path. */
const writeConfig = Effect.fn('writeConfig')(function* (files: Readonly<Record<string, string>>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: 'aperture-login-config-' });
  for (const [name, source] of Object.entries(files)) {
    yield* fs.writeFileString(path.join(directory, name), source);
  }
  return path.join(directory, 'test.aperture-login.ts');
});

const configHeader = `
import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';
import { defineConfig, login, snapshot } from '@aperture-login/sdk/config';
import * as GitHub from '@aperture-login/scenarios/github';
`;

layer(ConfigHost)('loadRegistry', (it) => {
  it.effect('loads a TypeScript config that imports the CLI, effect, and its own files', () =>
    Effect.gen(function* () {
      const configPath = yield* writeConfig({
        'test.aperture-login.ts': `${configHeader}
import { workspace } from './shared.ts';
export default defineConfig(Effect.gen(function* () {
  return {
    aperture: { baseUrl: 'https://aperture.example.com', token: Effect.succeed(Redacted.make('t')) },
    snapshots: [
      snapshot({
        name: 'github',
        renewEvery: '14 days',
        tags: { service: 'github' },
        workspaceId: workspace,
        logins: [login({ credentials: Effect.never, expectedIdentity: 'octocat', scenario: GitHub.login })],
      }),
    ],
  };
}));
`,
        'shared.ts': `export const workspace: string = 'ws-1';\n`,
      });
      const { aperture, entries } = yield* loadRegistry(configPath);
      expect(aperture.baseUrl).toBe('https://aperture.example.com');
      expect(entries.map(({ name, tags, workspaceId }) => ({ name, tags, workspaceId }))).toEqual([
        { name: 'github', tags: { service: 'github' }, workspaceId: 'ws-1' },
      ]);
      expect(Duration.toDays(entries[0]?.renewAfter ?? Duration.zero)).toBe(14);
    }).pipe(Effect.scoped),
  );

  it.effect("keeps a scenario's password rotation", () =>
    Effect.gen(function* () {
      const configPath = yield* writeConfig({
        'test.aperture-login.ts': `${configHeader}
import * as Atlassian from '@aperture-login/scenarios/atlassian';
export default defineConfig(Effect.succeed({
  aperture: { baseUrl: 'https://aperture.example.com', token: Effect.succeed(Redacted.make('t')) },
  snapshots: [
    snapshot({
      name: 'atlassian',
      renewEvery: '14 days',
      logins: [
        login({ credentials: Effect.never, expectedIdentity: 'a@example.com', scenario: Atlassian.login }),
        login({ credentials: Effect.never, expectedIdentity: 'octocat', scenario: GitHub.login }),
      ],
    }),
  ],
}));
`,
      });
      const { entries } = yield* loadRegistry(configPath);
      expect(entries[0]?.logins.map(({ scenario }) => scenario.rotate !== undefined)).toEqual([
        true,
        false,
      ]);
    }).pipe(Effect.scoped),
  );

  it.effect('reports a config that cannot be loaded', () =>
    Effect.gen(function* () {
      const configPath = yield* writeConfig({
        'test.aperture-login.ts': `import 'aperture-login-missing-package';\nexport default 1;\n`,
      });
      const error = yield* Effect.flip(loadRegistry(configPath));
      expect(error._tag).toBe('RegistryLoadError');
    }).pipe(Effect.scoped),
  );

  it.effect('reports a config whose result has the wrong shape', () =>
    Effect.gen(function* () {
      const configPath = yield* writeConfig({
        'test.aperture-login.ts': `${configHeader}
export default defineConfig(Effect.succeed({ aperture: { baseUrl: 'x' }, snapshots: [] }) as never);
`,
      });
      const error = yield* Effect.flip(loadRegistry(configPath));
      expect(error._tag).toBe('RegistryDecodeError');
    }).pipe(Effect.scoped),
  );

  it.effect("keeps a provider's failure, and wraps the config's own failures", () =>
    Effect.gen(function* () {
      const providerFailure = yield* writeConfig({
        'test.aperture-login.ts': `${configHeader}
import { CredentialError } from '@aperture-login/sdk/credentials/error';
export default defineConfig(Effect.fail(new CredentialError({ provider: 'SOPS', reference: 'secrets.yaml', reason: 'locked' })));
`,
      });
      expect(yield* Effect.flip(loadRegistry(providerFailure))).toEqual(
        new CredentialError({ provider: 'SOPS', reference: 'secrets.yaml', reason: 'locked' }),
      );

      const ownFailure = yield* writeConfig({
        'test.aperture-login.ts': `${configHeader}
export default defineConfig(Effect.fail('no network'));
`,
      });
      const error = yield* Effect.flip(loadRegistry(ownFailure));
      expect(error._tag).toBe('RegistryBuildError');
    }).pipe(Effect.scoped),
  );
});
