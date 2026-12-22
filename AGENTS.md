# aperture-login

A CLI that keeps signed-in Aperture snapshots fresh: scripted logins (Effect + Playwright over CDP) with credentials from Bitwarden or SOPS. User docs: [`README.md`](README.md).

## Layout

- `packages/sdk` (`@aperture-login/sdk`): what configs and scenarios are written against: config DSL, scenario contract, credential providers, proxies. Imports no other workspace package.
- `packages/scenarios` (`@aperture-login/scenarios`): built-in scenarios, one directory per site, written against the SDK only; shared page helpers (`poll`, `firstOf`, `ifAppears`) live in the SDK's `page`.
- `packages/core` (`@aperture-login/core`): the domain: Aperture client, building a config's registry, refresh, rotation, sign-in, autofill. Imports only the SDK among workspace packages, and nothing of the terminal: it talks to the person through the `Report` and `UserInput` services, which the CLI provides. Exports every module as `@aperture-login/core/<path>`.
- `packages/aperture-login`: the CLI and MCP server: commands, terminal output (`ReportLive`, `UserInputLive`), loading config files (`config/module-host.ts`), and the single binaries. All packages share one version (changesets `fixed`).
- `packages/ci`: the steps the workflows run, as an Effect CLI: `node packages/ci/src/main.ts <command>`.
- `examples/`: a config, a scenario, a SOPS file shape, and `helm/` (values for bjw-s-labs `app-template`); type-checked with the workspace.
- `Dockerfile`: the image the workflows push to GHCR, from the prebuilt bundle; pins its base image, `sops`, `age`, and `bw` by digest, checksum, or version.

## Commands

- `mise install`, `pnpm install`, `pnpm check` (format, lint, type-check, tests).
- `pnpm --filter aperture-login run pack` (bundle) and `run pack:exe` (binary for this machine).
- User-facing changes get a changeset: `pnpm changeset`.
- Workflows pass `actionlint`.

## Configs at run time

Configs are TypeScript files outside the CLI, loaded with `require` (a single executable cannot `import()` files). `config/module-host.ts` serves them the CLI's own module instances, listed in `config/host-modules.ts`. Every export of the SDK and scenario packages must be in `host-modules.ts`; `host-modules.test.ts` fails otherwise.

The bundle inlines playwright-core's `package.json` and `browsers.json` (`packages/aperture-login/vite.config.ts`); only connecting over CDP works from the bundle.

## MCP server

`aperture-login mcp` (`packages/aperture-login/src/mcp/`, `packages/core/src/autofill/`) fills credentials into Aperture sessions for agents. Credentials and codes never appear in tool results, errors, or logs. Fixed rules (`core/src/autofill/decide.ts`) run before the config's policy, which may only narrow them. Over stdio, stdout is the MCP protocol: logs go to stderr through `Logger.LogToStderr` and the stderr formatters, never `console.log`. Over HTTP (`--http`), every route but `/healthz` requires a bearer token from `APERTURE_LOGIN_MCP_TOKENS` (`mcp/bearer.ts`); the server never starts without one. `--metrics` serves only `/metrics`, on its own port and without a token, so metric labels never name a login, site, or session. Confirmations (`mcp/confirmation.ts`) ask over the connection on stateful revisions and through `input_required` round trips on 2026-07-28.

## House rules

- Follow the Effect conventions: namespace imports from subpaths, services as `Name.ts` (tag and shape) plus `NameLive.ts`, `Schema.TaggedError` errors handled with `catchTag`, decoders built once at module level, Effect platform services instead of `node:*` (exceptions are the commented platform seams in `vite.config.ts`).
- Every dependency version lives in the pnpm catalog (`pnpm-workspace.yaml`).
- Tests (`*.test.ts` beside the code, `@effect/vitest`) cover pure logic and config loading through the public functions; fake only at the platform boundary (file system, terminal).
- Secrets stay `Redacted` and out of argv, logs, and error messages.
- Turn errors into others with `Effect.catchTag` naming each tag (`catchTag(['A', 'B'], …)`), not `mapError` or a catch-all, so a new kind of error is a type error until it is handled. Catching everything is for failures that have no type: a config's own effect, a thrown promise (`Effect.try`).
- Build URLs from values with `UrlPath.make` (`@aperture-login/sdk/url-path`), which encodes each interpolation; wait for something with `poll`, not a loop around `sleep`.
- Keep every failure's cause: an error that is caught and turned into another one carries the original as `cause`, or what the external tool said as `detail` (secrets masked, `credentials/tool-output.ts`). Dropping one (`Effect.ignore`, a catch to a default) needs a comment saying why that failure means nothing, and catches only the case it means: a timeout, not every Playwright error.
- Commit messages: concise, lowercase.
