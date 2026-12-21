import { defineConfig } from 'vite-plus';
import { presets as effectPresets, strict as effectStrict } from '@effect/tsgo/oxlint-presets';

// Generic lint categories must not opt into Effect diagnostics beyond its strict preset.
const effectRules = {
  ...Object.fromEntries(
    Object.values(effectPresets).flatMap((preset) =>
      Object.keys(preset.rules ?? {}).map((name) => [name, 'off'] as const),
    ),
  ),
  ...effectStrict.rules,
};

/**
 * Node's own modules stay behind Effect's platform services. List a file here where a platform
 * service ends and Node's module is the only way, with the reason.
 */
const platformSeams: ReadonlyArray<string> = [
  // Configs are TypeScript files loaded at run time: `node:module` hooks hand them the CLI's own
  // module instances, and `createRequire` loads them (a single executable cannot `import()` files).
  'packages/aperture-login/src/config/module-host.ts',
  // NodeHttpServer.layer takes node:http's createServer; the MCP server's HTTP mode creates it.
  'packages/aperture-login/src/mcp/http.ts',
];

const packages = ['aperture-login', 'ci', 'core', 'scenarios', 'sdk'];

const noNodeImports = {
  group: ['node:*'],
  allowTypeImports: true,
  message:
    "use an Effect platform service; Node's modules are imported only in the platform seams in vite.config.ts",
};

const noRelativeIntoPackages = {
  regex: `^\\.\\.?/(\\.\\./)*(${packages.join('|')})/src(/|$)`,
  message: 'import another package by its name',
};

/** Configs and scenarios are written against the SDK alone; the SDK knows neither. */
const sdkBoundary = {
  regex: '^(aperture-login|@aperture-login/(scenarios|ci))(/|$)',
  message: '@aperture-login/sdk imports no other workspace package',
};

/** The domain knows no CLI, no scenario, and no terminal output; the CLI adapts it. */
const coreBoundary = {
  regex: '^(aperture-login|@aperture-login/(scenarios|ci))(/|$)',
  message: '@aperture-login/core imports only @aperture-login/sdk among workspace packages',
};

const scenariosBoundary = {
  regex: '^(aperture-login|@aperture-login/ci)(/|$)',
  message: 'scenarios import only @aperture-login/sdk, like any config',
};

const timers = [
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'setImmediate',
  'queueMicrotask',
];
const timerMessage =
  'Use Effect timers (Effect.sleep, Effect.timeout, Schedule) in a fiber that can be interrupted.';

export default defineConfig({
  run: {
    tasks: {
      // Format, lint, and type-check every package in one pass, with Effect's checker.
      lint: 'effect-tsgo vp check',
      test: 'vp test run',
    },
  },
  lint: {
    extends: [{ ...effectStrict, rules: effectRules }],
    ignorePatterns: ['**/dist/**', '**/build/**'],
    plugins: ['typescript', 'unicorn', 'oxc', 'import', 'node', 'promise'],
    options: { typeAware: true, typeCheck: true, denyWarnings: true },
    categories: { correctness: 'error', suspicious: 'error', perf: 'error' },
    rules: {
      curly: ['error', 'all'],
      'typescript/consistent-type-imports': ['error', { fixStyle: 'separate-type-imports' }],
      'typescript/no-explicit-any': 'error',
      'typescript/no-non-null-assertion': 'error',
      'typescript/no-unnecessary-condition': 'error',
      'typescript/no-floating-promises': 'error',
      'typescript/switch-exhaustiveness-check': 'error',
      'import/no-cycle': 'error',
      'import/no-duplicates': 'error',
      // `return yield* new SomeError()` ends a generator on failure, Effect's idiom in void generators.
      'typescript/consistent-return': 'off',
      // `_tag` is Effect's discriminator for unions, errors, and results.
      'no-underscore-dangle': ['error', { allow: ['_tag'] }],
      'no-restricted-imports': ['error', { patterns: [noNodeImports, noRelativeIntoPackages] }],
      'no-restricted-globals': [
        'error',
        ...timers.map((name) => ({ name, message: timerMessage })),
      ],
    },
    overrides: [
      {
        // Scripts start through NodeRuntime.runMain, never a hand-run promise.
        files: ['packages/*/src/**'],
        rules: {
          'no-restricted-properties': [
            'error',
            ...['runPromise', 'runPromiseExit', 'runSync', 'runSyncExit'].map((property) => ({
              object: 'Effect',
              property,
              message: 'compose Effects and start process entrypoints with NodeRuntime.runMain',
            })),
          ],
        },
      },
      {
        files: ['packages/sdk/src/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            { patterns: [noNodeImports, noRelativeIntoPackages, sdkBoundary] },
          ],
        },
      },
      {
        files: ['packages/core/src/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            { patterns: [noNodeImports, noRelativeIntoPackages, coreBoundary] },
          ],
        },
      },
      {
        files: ['packages/scenarios/src/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            { patterns: [noNodeImports, noRelativeIntoPackages, scenariosBoundary] },
          ],
        },
      },
      {
        files: [...platformSeams, '**/vite.config.ts'],
        rules: { 'no-restricted-imports': 'off' },
      },
    ],
  },
  fmt: {
    printWidth: 100,
    singleQuote: true,
    trailingComma: 'all',
    ignorePatterns: ['**/dist/**', '**/build/**', 'pnpm-lock.yaml', '**/CHANGELOG.md'],
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['packages/*/src/**/*.test.ts'],
          // State lives in layers built per test, so files can share one module graph per worker.
          isolate: false,
        },
      },
    ],
  },
});
