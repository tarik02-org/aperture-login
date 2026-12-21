import { createRequire, registerHooks } from 'node:module';

import * as Effect from 'effect/Effect';

import { RegistryLoadError } from './error.ts';

/** Module namespaces configs import by specifier, e.g. `'effect/Effect'`. */
export type HostModules = ReadonlyMap<string, object>;

const registryKey = Symbol.for('aperture-login/host-modules');
const urlScheme = 'aperture-login-host:';

/**
 * Serves `modules` to every module loaded from now on. Configs load from any directory, usually
 * one without node_modules, and the single executable has none at all; serving the CLI's own
 * instances also keeps one copy of each error class, which failure classification relies on.
 */
export const installModuleHost = (modules: HostModules) =>
  Effect.sync(() => {
    Reflect.set(globalThis, registryKey, modules);
    registerHooks({
      resolve: (specifier, context, nextResolve) =>
        modules.has(specifier)
          ? { url: `${urlScheme}${specifier}`, format: 'module', shortCircuit: true }
          : nextResolve(specifier, context),
      load: (url, context, nextLoad) => {
        if (!url.startsWith(urlScheme)) {
          return nextLoad(url, context);
        }
        const specifier = url.slice(urlScheme.length);
        const names = Object.keys(modules.get(specifier) ?? {});
        // Each export is bound once: configs get the very values the CLI uses.
        const source = [
          `const namespace = globalThis[Symbol.for(${JSON.stringify(registryKey.description)})].get(${JSON.stringify(specifier)});`,
          ...names.map(
            (name, index) => `const value${index} = namespace[${JSON.stringify(name)}];`,
          ),
          `export { ${names.map((name, index) => `value${index} as ${JSON.stringify(name)}`).join(', ')} };`,
        ].join('\n');
        return { format: 'module', source, shortCircuit: true };
      },
    });
  });

/**
 * Loads a config module. `require` rather than `import()`: a single executable can only import
 * built-in modules, while `require` loads ES modules (without top-level await) and TypeScript.
 */
export const loadModule = (path: string) =>
  Effect.try({
    try: (): unknown => createRequire(path)(path),
    catch: (cause) => new RegistryLoadError({ path, cause }),
  });
