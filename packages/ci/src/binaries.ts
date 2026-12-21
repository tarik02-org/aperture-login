import * as Digest from 'effect/crypto/Digest';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Path from 'effect/Path';
import * as ChildProcess from 'effect/process/ChildProcess';
import * as ChildProcessSpawner from 'effect/process/ChildProcessSpawner';
import * as Schema from 'effect/Schema';

import { packageDir } from './workflow.ts';

export class PackExeError extends Schema.TaggedError<
  PackExeError,
  { readonly brand: unique symbol }
>()('PackExeError', { message: Schema.String }) {}

const presets: Readonly<Record<string, ReadonlyArray<string>>> = {
  linux: ['linux-x64', 'linux-arm64'],
  macos: ['darwin-arm64', 'darwin-x64'],
  windows: ['win-x64', 'win-arm64'],
  all: ['linux-x64', 'linux-arm64', 'darwin-arm64', 'darwin-x64', 'win-x64', 'win-arm64'],
};

const knownTargets = new Set([
  'linux-x64',
  'linux-arm64',
  'darwin-arm64',
  'darwin-x64',
  'win-x64',
  'win-arm64',
]);

/** Expands presets (`linux`, `macos`, `windows`, `all`) and comma-separated `<os>-<arch>` targets. */
const resolveTargets = (spec: string) =>
  Effect.gen(function* () {
    const resolved: Array<string> = [];
    for (const part of spec
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry !== '')) {
      const preset = presets[part];
      if (preset !== undefined) {
        resolved.push(...preset);
      } else if (knownTargets.has(part)) {
        resolved.push(part);
      } else {
        return yield* new PackExeError({
          message: `unknown SEA target "${part}" (use linux, macos, windows, all, or ${[...knownTargets].join(', ')})`,
        });
      }
    }
    const unique = [...new Set(resolved)];
    if (unique.length === 0) {
      return yield* new PackExeError({ message: 'no SEA targets specified' });
    }
    return unique;
  });

/** Packs single-executable binaries for one or more targets through the CLI package's `vp pack`. */
export const packExe = Effect.fn('packExe')(function* (spec: string) {
  const targets = yield* resolveTargets(spec);
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const command = ChildProcess.make(
    'pnpm',
    ['--filter', 'aperture-login', 'exec', 'vp', 'pack', '-d', 'dist/exe'],
    {
      env: { SEA_TARGETS: targets.join(',') },
      extendEnv: true,
      stdout: 'inherit',
      stderr: 'inherit',
    },
  );
  yield* Effect.filterOrFail(
    spawner.exitCode(command),
    (code) => code === 0,
    (code) => new PackExeError({ message: `vp pack exited with status ${code}` }),
  );
});

/** Maps `vp pack`'s `aperture-login[-<os>-<arch>][.exe]` to mise-compatible `aperture-login-<os>-<arch>[.exe]`. */
const assetName = (builtName: string) => {
  if (builtName === 'aperture-login' || builtName === 'aperture-login.exe') {
    const os = process.platform === 'win32' ? 'windows' : process.platform;
    const ext = builtName.endsWith('.exe') ? '.exe' : '';
    return `aperture-login-${os}-${process.arch}${ext}`;
  }
  const suffix = builtName.slice('aperture-login-'.length);
  const normalized = suffix.startsWith('win-') ? `windows-${suffix.slice('win-'.length)}` : suffix;
  return `aperture-login-${normalized}`;
};

/**
 * Copies the bundle and the built binaries into `out/`, named for mise's `github:` backend
 * (`aperture-login-<os>-<arch>[.exe]`, so mise auto-detects OS/arch and installs the binary as `aperture-login`).
 */
export const collectBinaries = Effect.fn('collectBinaries')(function* () {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory('out', { recursive: true });
  if (yield* fs.exists(`${packageDir}/dist/aperture-login.mjs`)) {
    yield* fs.copyFile(`${packageDir}/dist/aperture-login.mjs`, 'out/aperture-login.mjs');
  }
  const built = (yield* fs.exists(`${packageDir}/build`))
    ? yield* fs.readDirectory(`${packageDir}/build`)
    : [];
  for (const name of built.filter(
    (entry) =>
      entry === 'aperture-login' ||
      entry === 'aperture-login.exe' ||
      entry.startsWith('aperture-login-'),
  )) {
    yield* fs.copyFile(`${packageDir}/build/${name}`, `out/${assetName(name)}`);
  }
  yield* Effect.logInfo(`out/: ${(yield* fs.readDirectory('out')).toSorted().join(', ')}`);
});

/** Runs an archive tool and fails with `PackExeError` on a non-zero exit. */
const runArchiveTool = (name: string, args: ReadonlyArray<string>, cwd?: string) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const command = ChildProcess.make(name, args, {
      ...(cwd === undefined ? {} : { cwd }),
      stdout: 'inherit',
      stderr: 'inherit',
    });
    yield* Effect.filterOrFail(
      spawner.exitCode(command),
      (code) => code === 0,
      (code) => new PackExeError({ message: `${name} exited with status ${code}` }),
    );
  });

/**
 * Replaces raw executables in `out/` with platform archives containing a cleanly named `aperture-login`
 * (or `aperture-login.exe`) with mode 0755 on Unix plus `LICENSE`: `.tar.gz` for Linux/macOS, `.zip`
 * for Windows. Compatible with `mise`'s `github:` backend.
 */
export const archiveBinaries = Effect.fn('archiveBinaries')(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const outDir = path.resolve('out');
  const hasLicense = yield* fs.exists('LICENSE');
  const entries = (yield* fs.readDirectory(outDir))
    .filter(
      (name) =>
        /^aperture-login-(linux|darwin|windows)-/.test(name) &&
        !name.endsWith('.tar.gz') &&
        !name.endsWith('.zip'),
    )
    .toSorted();

  for (const name of entries) {
    const isWindows = name.endsWith('.exe');
    const binName = isWindows ? 'aperture-login.exe' : 'aperture-login';
    const baseName = isWindows ? name.slice(0, -'.exe'.length) : name;
    const archivePath = path.join(outDir, `${baseName}.${isWindows ? 'zip' : 'tar.gz'}`);
    const sourcePath = path.join(outDir, name);

    yield* Effect.scoped(
      Effect.gen(function* () {
        const stageDir = yield* fs.makeTempDirectoryScoped({ prefix: 'aperture-login-archive-' });
        const stagedBin = path.join(stageDir, binName);
        yield* fs.copyFile(sourcePath, stagedBin);
        if (!isWindows) {
          yield* fs.chmod(stagedBin, 0o755);
        }
        const files = [binName];
        if (hasLicense) {
          yield* fs.copyFile('LICENSE', path.join(stageDir, 'LICENSE'));
          files.push('LICENSE');
        }
        if (isWindows) {
          yield* runArchiveTool('zip', ['-q', archivePath, ...files], stageDir);
        } else {
          yield* runArchiveTool('tar', ['-czf', archivePath, '-C', stageDir, ...files]);
        }
      }),
    );
    yield* fs.remove(sourcePath);
  }
  yield* Effect.logInfo(
    `archived out/: ${(yield* fs.readDirectory(outDir)).toSorted().join(', ')}`,
  );
});

/** Writes `out/SHA256SUMS` for every release asset in `out/` (run after macOS signing and archiving). */
export const writeChecksums = Effect.fn('writeChecksums')(function* () {
  const fs = yield* FileSystem.FileSystem;
  const digest = yield* Digest.Digest;
  const entries = (yield* fs.readDirectory('out'))
    .filter((name) => name !== 'SHA256SUMS')
    .toSorted();
  const lines: Array<string> = [];
  for (const name of entries) {
    const bytes = yield* fs.readFile(`out/${name}`);
    const hash = yield* digest.digestHex(Digest.sha256, bytes);
    lines.push(`${hash}  ${name}`);
  }
  yield* fs.writeFileString('out/SHA256SUMS', `${lines.join('\n')}\n`);
  yield* Effect.logInfo(`SHA256SUMS: ${entries.length} file(s)`);
});
