import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { defineConfig } from 'vite-plus';

const playwrightRoot = dirname(
  createRequire(import.meta.url).resolve('playwright-core/package.json'),
);

/**
 * playwright-core reads its `package.json` and `browsers.json` from its install directory, which a
 * bundle does not have; their contents are inlined instead. Only connecting over CDP is used, so
 * the other files it locates lazily (recorder, trace viewer) are never reached.
 */
const inlinePlaywrightManifests = {
  name: 'inline-playwright-manifests',
  transform(code: string, id: string) {
    if (!id.startsWith(playwrightRoot)) {
      return null;
    }
    return code.replaceAll(
      /require\((import_path\d+)\.default\.join\(packageRoot, "(package|browsers)\.json"\)\)/gu,
      (_match: string, _path: string, file: string) =>
        `(${readFileSync(join(playwrightRoot, `${file}.json`), 'utf8')})`,
    );
  },
};

/**
 * `SEA_TARGETS=linux-x64,linux-arm64,darwin-arm64` cross-builds single binaries (Node SEA) from the
 * bundle, downloading each target's Node; without it `pack:exe` builds for this machine only.
 */
const seaTargets = (process.env['SEA_TARGETS'] ?? '')
  .split(',')
  .filter((target) => target !== '')
  .map((target) => {
    const [platform, arch] = target.split('-');
    if (
      (platform !== 'linux' && platform !== 'darwin' && platform !== 'win') ||
      (arch !== 'x64' && arch !== 'arm64')
    ) {
      throw new Error(`SEA_TARGETS: unknown target ${target}`);
    }
    return { platform, arch, nodeVersion: process.versions.node } as const;
  });

export default defineConfig({
  pack: {
    entry: { 'aperture-login': 'src/main.ts' },
    plugins: [inlinePlaywrightManifests],
    outDir: 'dist',
    platform: 'node',
    target: 'node26',
    format: 'esm',
    // One self-contained file: every dependency is bundled; only Node's built-ins stay imports.
    deps: { alwaysBundle: [/.*/], onlyBundle: false },
    outputOptions: { codeSplitting: false },
    minify: true,
    sourcemap: false,
    ...(seaTargets.length === 0 ? {} : { exe: { targets: seaTargets } }),
  },
});
