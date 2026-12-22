# aperture-login

Keep signed-in [Aperture](https://github.com/tarik02/aperture) browser snapshots fresh. `aperture-login` opens a clean browser session in Aperture, signs in to each account with a scripted login scenario, checks that the right identity is signed in, and promotes the session to a named snapshot. Credentials come from Bitwarden or SOPS; scenarios are [Effect](https://effect.website) programs driving [Playwright](https://playwright.dev) over CDP.

## Install

Single-file binaries for Linux, macOS, and Windows (x64 and arm64) are attached to every [release](https://github.com/tarik02-org/aperture-login/releases).

```bash
# mise (verifies the release's SHA256SUMS)
mise use -g github:tarik02-org/aperture-login

# Or the bundled script, with Node.js 26 or newer
node aperture-login.mjs --help
```

Install the [Bitwarden CLI](https://bitwarden.com/help/cli/) or [sops](https://github.com/getsops/sops) for the providers you use.

The `nightly` prerelease follows `main`: `mise use github:tarik02-org/aperture-login@nightly`.

## Quick start

Configs live wherever you run the CLI, named `<name>.aperture-login.ts`. They need no `package.json` or `node_modules`: `@aperture-login/sdk`, `@aperture-login/scenarios`, `effect`, and `effect-playwright` imports resolve to the CLI's own copies.

```ts
// personal.aperture-login.ts
import * as Effect from 'effect/Effect';
import { Bitwarden } from '@aperture-login/sdk';
import { defineConfig, login, snapshot } from '@aperture-login/sdk/config';
import * as GitHub from '@aperture-login/scenarios/github';

export default defineConfig(
  Effect.gen(function* () {
    const bitwarden = yield* Bitwarden.fromEnv();

    return {
      aperture: {
        baseUrl: 'https://aperture.example.com',
        // The item's login password; pass { field: 'token' } to read a custom field instead.
        token: bitwarden.secret('aperture-token'),
      },
      snapshots: [
        snapshot({
          name: 'github',
          renewEvery: '14 days',
          tags: { service: 'github' },
          logins: [
            login({
              credentials: bitwarden.login('github-item-id'),
              expectedIdentity: 'octocat',
              scenario: GitHub.login,
            }),
          ],
        }),
      ],
    };
  }),
);
```

```bash
aperture-login list --config personal      # each snapshot, its age, and whether it is due
aperture-login refresh --config personal   # sign in again and replace every snapshot
aperture-login renew --config personal     # only the snapshots whose interval has passed
```

`--config personal` selects `./personal.aperture-login.ts`; a value containing `/` or ending in `.ts` is a path. Without `--config`, a terminal gets a picker. [`examples/`](examples/) has a config, a scenario, and the shape of a SOPS file.

## Commands

| Command                                            | What it does                                                                                                                                                                                                                                |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list [--json]`                                    | Shows each snapshot: current, due, or missing, when it was refreshed, and its renewal interval. `--json` prints an array of `{ name, state, refreshedAt, renewAfterSeconds, logins, tags, workspaceId }` instead.                           |
| `refresh [snapshot…] [--tag key=value…]`           | Refreshes the named or tagged snapshots, or all of them.                                                                                                                                                                                    |
| `renew`                                            | Refreshes only the snapshots older than their `renewEvery`. Suited to a cron job.                                                                                                                                                           |
| `rotate <snapshot…> [--tag key=value…]`            | Changes the passwords of the selected snapshots' logins whose scenario can `rotate`, and stores the new ones with the credential provider. Needs an explicit selection.                                                                     |
| `sign-in <snapshot> --session <id-or-link>`        | Signs the snapshot's logins in to an existing session, in place: in a new tab of its browser, closed afterwards. Resumes the session if it is suspended; takes no snapshot and leaves the session running. The session keeps its own proxy. |
| `mcp [--http [host:]port] [--metrics [host:]port]` | Serves an MCP server over stdio, or over HTTP with `--http`, for agents driving Aperture sessions: it fills logins into their pages without the credentials ever reaching the agent. See [MCP server](#mcp-server).                         |

Progress goes to stderr and results to stdout. `APERTURE_LOGIN_DEBUG=1` prints full stack traces.

## How a refresh works

1. Reads every login's credentials, then creates a clean Aperture session (behind the snapshot's proxy, if any).
2. Attaches Playwright over the session's CDP endpoint and runs each login's `authenticate`, then its `validate`, which checks the signed-in identity against `expectedIdentity`.
3. Only when every login validated: suspends the session and promotes it to the snapshot, replacing the previous one.

Any failure deletes the temporary session and leaves the existing snapshot untouched. Sessions and snapshots it creates are tagged `managedBy: aperture-login` and `snapshot: <name>`, plus the snapshot's own `tags`. The Aperture token needs `sessions:write` and `snapshots:write`.

## Configuration

A config default-exports `defineConfig(effect)`. The effect builds credential providers with `yield*` and returns `{ aperture, snapshots }`. It may use the platform services `FileSystem`, `Path`, `ChildProcessSpawner`, `Stdio`, and `Terminal`. Configs are loaded with `require`, so they cannot use top-level `await`.

Configs may import other files and packages too:

- Relative modules (`./scenarios/acme.ts`) resolve next to the config, TypeScript included.
- npm packages resolve from a `node_modules` next to the config (`npm install zod` in that directory). They must ship JavaScript: Node does not strip types inside `node_modules`.
- `@aperture-login/sdk`, `@aperture-login/scenarios`, `effect` (its top-level modules and `effect/cli`, `effect/crypto`, `effect/encoding`, `effect/http`, `effect/process`), and `effect-playwright` always resolve to the CLI's own copies, including when a package imports them, so their errors and services match the CLI's.

- `aperture.baseUrl`, `aperture.token`: the control plane and an API token (a secret from any provider).
- `aperture.workspaceId` (optional): keep sessions and snapshots in a workspace instead of the token's account. A snapshot's own `workspaceId` overrides it.
- `snapshot({ name, renewEvery, logins, tags?, proxy?, workspaceId? })`: `name` is the snapshot's name in Aperture and how the CLI selects it; `renewEvery` is a duration such as `'14 days'` or `'12 hours'`.
- `login({ credentials, expectedIdentity, scenario })`: one account. A snapshot needing five accounts lists five logins; they sign in to the same browser one after another.

Credential values stay unresolved until the CLI needs them, so `list` never unlocks the vault for logins it does not run.

### Bitwarden

- `Bitwarden.fromEnv(location?)` uses `BW_SESSION` when set; otherwise it runs `bw unlock` (or `bw login`) itself when stdin is a terminal, once per run.
- `Bitwarden.make({ session, prompt, dataDir, server })` takes an explicit session and prompt policy.
- `Bitwarden.unattended({ clientId, clientSecret, password }, location?)` signs in with a personal API key (Settings → Security → Keys) and unlocks with the master password, never prompting. The three are secrets from another provider, typically SOPS.

Each of them also takes where the account lives, for configs using more than one Bitwarden account: `dataDir` gives the account its own `bw` data directory (`bw` holds one account per directory; a `URL` resolves next to the config), and `server` names a self-hosted or EU server:

```ts
const work =
  yield *
  Bitwarden.unattended(workKeys, {
    dataDir: new URL('./.bw/work', import.meta.url),
    server: 'https://vault.example.com',
  });
const personal =
  yield *
  Bitwarden.unattended(personalKeys, {
    dataDir: new URL('./.bw/personal', import.meta.url),
  });
```

`bitwarden.login(item)` reads the username, password, and TOTP; `bitwarden.secret(item, { field })` reads the password or a custom field. An item is an id or a unique search term.

Reads come from `bw`'s local copy of the vault. A read syncs it first when the last sync is older than `syncEvery` (`'1 minute'` by default, in the same options as `dataDir`), so a running MCP server sees edits made in other clients. When a later sync fails, reads continue from the last synced copy and a warning is logged.

### SOPS

`yield* Sops.fromFile(new URL('./secrets.sops.yaml', import.meta.url))` decrypts a file with the `sops` CLI once per run, with whatever keys sops finds (`SOPS_AGE_KEY_FILE`, KMS, …). A string path resolves against the working directory.

- `secrets.secret('aperture.token')` reads a string.
- `secrets.login('accounts.github')` reads `{ username, password, totp? }`; `totp` is an `otpauth://` URI or a base32 seed, and codes are generated locally.
- Paths are dot-separated, or an array of segments when a key contains dots: `['accounts', 'me@example.com']`.

See [`examples/example.sops.plain.yaml`](examples/example.sops.plain.yaml).

### Your own provider

A provider is anything that hands out `LoginSource` and `SecretSource` values (types in `@aperture-login/sdk/credentials/type`): effects resolving to an account (`username`, `password`, `oneTimeCode`, optional `replacePassword`) or to a `Redacted` secret. Fail them with `CredentialError` from `@aperture-login/sdk/credentials/error`, naming your provider in `provider`.

### Environment variables and literal values

- `Env.secret('APERTURE_TOKEN')` reads a variable; `Env.login({ username: 'GH_USER', password: 'GH_PASSWORD', totp: 'GH_TOTP' })` reads an account from the variables named. An unset or empty variable fails when the value is needed.
- `Literal.secret('…')` and `Literal.login({ username, password, totp? })` are written into the config itself: for test accounts and throwaway sites; keep real accounts in a provider that encrypts them.

`totp` is an `otpauth://` URI or a base32 seed, as with SOPS.

### Proxies

A snapshot's `proxy` is where its login session goes out from, for a site that refuses the Aperture host's address:

- `Proxy.url(secret)`: an HTTP or SOCKS proxy URL, credentials in its userinfo.
- `Proxy.proxyhub({ endpoint, proxyId, token })`: one Proxyhub proxy, dialled through Proxyhub's tunnel. Pass `tunnelUrlTemplate` (containing `{proxyId}`) instead of `endpoint` when the tunnel lives elsewhere.

## MCP server

`aperture-login mcp --config <name>` lets an agent that drives Aperture sessions (for example through Aperture's own MCP server) sign in without seeing any credential. Its tools write credentials straight into the page and answer only with what was filled. The Aperture token needs `sessions:write`: `sessions:read` finds the session but cannot reach its browser.

| Tool                 | What it does                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------- |
| `list_logins`        | The logins it may fill and the sites each is for; pass `url` to see the ones for a page.    |
| `autofill`           | Fills a login's username and password into the login form of a tab; `submit` presses Enter. |
| `fill_one_time_code` | Fills the login's current TOTP code.                                                        |
| `sign_in`            | Runs a snapshot's scenarios in the session, for sites where one form is not enough.         |

What it may do is the config's `autofill` section; without one, the server does not start:

```ts
import { Autofill, Bitwarden, Env } from '@aperture-login/sdk';

// inside defineConfig(Effect.gen(...)), next to aperture and snapshots:
const bitwarden = yield* Bitwarden.unattended({ … });
return {
  aperture: { … },
  snapshots: [ … ],
  autofill: {
    // Only sessions matching all of these; the agent cannot reach any other.
    sessions: { workspaceId: 'agents', tags: { agent: 'true' } },
    logins: [
      // Bitwarden items, each filled only on its own URIs (Bitwarden's match rules).
      bitwarden.items(Bitwarden.folder('Agents')),
      bitwarden.items(Bitwarden.all(Bitwarden.collection('team'), Bitwarden.field('aperture', 'autofill'))),
      // Any other provider, with the sites given here.
      Autofill.login({ id: 'staging', origins: ['https://staging.example.com'], credentials: Env.login({ … }) }),
    ],
    denyOrigins: ['*.bank.example', 'vault.bitwarden.com'],
    oneTimeCodes: 'confirm', // 'allowed' (default), 'confirm', or 'never'
    signIn: ['github'], // snapshots sign_in may run
    policy: ({ action, login, page, session }) => Effect.succeed(action === 'fill' ? 'allow' : 'confirm'),
  },
};
```

Each request goes through these checks in order; the first refusal wins:

1. The session must match `sessions`, and `sign_in` must name a snapshot in `signIn`.
2. The page's host must not match `denyOrigins`, and the page must be one of the login's sites. An https login is never filled into a plain-http page, and fields inside iframes are never filled.
3. One-time codes follow `oneTimeCodes`.
4. `policy`, when given, can turn an `allow` into `confirm` or `deny`, never the other way.

`confirm` asks the person through the MCP client (elicitation): over the open connection on MCP revisions up to 2025-11-25, or on 2026-07-28 by answering `input_required` and taking the answer with the client's next call. An answer counts once, for the request it was asked for; a client that cannot ask counts as declining. Right before filling, the field's own document is checked again, so a page that navigates away in between gets nothing.

Bitwarden selectors are `folder(name)`, `collection(name)`, `field(name, value?)`, `all(...)`, `any(...)`, or any function of `{ id, name, folder, collections, fields }`; hidden fields never reach them. Items are read on every request, so moving an item out of the folder takes effect with the next [sync](#bitwarden).

Everything is logged on stderr, never stdout, which carries the protocol: each request's outcome (info when done, warning when refused, error when it failed) with the action, login, origin, session, decision, and who decided, and every failed tool call. Pick the format with `--log-format logfmt|json|pretty` and the level with `--log-level`; send it to a file by redirecting stderr in the client's server command. Credentials and codes are never logged.

The vault must open without a person: use `Bitwarden.unattended(...)` or `BW_SESSION`.

### Over HTTP

`aperture-login mcp --config <name> --http :8080` serves the same tools over Streamable HTTP at `/mcp`, for a server elsewhere or one shared by several agents. It requires a bearer token and does not start without one:

```bash
export APERTURE_LOGIN_MCP_TOKENS="$(openssl rand -hex 32)"   # comma-separate several to rotate
aperture-login mcp --config team --http :8080
claude mcp add --transport http aperture https://mcp.example.com/mcp --header "Authorization: Bearer $TOKEN"
```

- Every route but `/healthz` needs `Authorization: Bearer <token>`; tokens must be at least 32 characters, are compared by digest in constant time, and refused requests are logged with their address, never their token.
- Browsers are refused unless their origin is allowed with `--allowed-origin https://app.example.com` (repeatable).
- Serve it behind TLS (an ingress or reverse proxy). Sessions and pending confirmations live in the process, so run one replica.

### Metrics

`--metrics :9090` serves Prometheus metrics at `/metrics` on a port of its own, without a token, so keep that port off the public ingress. Labels never name a login, site, or session.

- `aperture_login_tool_duration_seconds{tool, outcome}`: a histogram of tool calls; `outcome` is `success`, `failure`, `input_required` (waiting for a confirmation), or `interrupted`.
- `aperture_login_refused_requests_total`: requests without an accepted bearer token.

## Container and Kubernetes

Every release publishes `ghcr.io/tarik02-org/aperture-login:<version>` and `:latest` (`:nightly` follows `main`) for amd64 and arm64: the bundle on Node 26 with `bw`, `sops`, and `age`. It reads configs from `/config` and writes only to `/data`, where `bw` keeps its data, so the root filesystem can stay read-only.

```bash
docker run --rm -v "$PWD:/config:ro" -v aperture-login-data:/data -e APERTURE_TOKEN \
  ghcr.io/tarik02-org/aperture-login renew --config team
```

[`examples/helm`](examples/helm) deploys it with the [bjw-s-labs `app-template`](https://bjw-s-labs.github.io/helm-charts/docs/app-template/) chart: the MCP server over HTTP (Deployment, Service, optional Ingress) and a CronJob that runs `renew` every six hours, both reading the config from a ConfigMap and their secrets from a Secret:

```bash
kubectl -n aperture-login apply -f examples/helm/secret.yaml   # placeholders; use your own Secret
helm upgrade --install aperture-login oci://ghcr.io/bjw-s-labs/helm/app-template --version 5.4.0 \
  -n aperture-login -f examples/helm/values.yaml \
  --set-file 'configMaps.config.data.team\.aperture-login\.ts=examples/helm/team.aperture-login.ts'
```

Add each file the config imports to the ConfigMap with another `--set-file`; secrets reach the config as environment variables through `Env.secret(...)`, or as a mounted SOPS file and key.

## Built-in scenarios

Import them as namespaces from `@aperture-login/scenarios`, e.g. `import * as GitHub from '@aperture-login/scenarios/github'`.

| Module           | Scenario                                                              | `expectedIdentity`      |
| ---------------- | --------------------------------------------------------------------- | ----------------------- |
| `atlassian`      | `login`, which can `rotate`; `sites(hosts)` also opens each Jira site | account email           |
| `figma`          | `viaGoogle(Google.authenticate)`                                      | Google account email    |
| `github`         | `login`                                                               | username                |
| `gmail`          | `login`                                                               | email                   |
| `home-assistant` | `login(serverUrl)`                                                    | display name or user id |
| `logz`           | `viaGoogle(Google.authenticate)`                                      | account email           |
| `mixpanel`       | `login(region)`, region `'us'`, `'eu'`, or `'in'`                     | account email           |
| `reddit`         | `login`                                                               | username                |
| `slack`          | `login(workspace)`, a subdomain or an Enterprise Grid host            | account email           |
| `youtube`        | `viaGoogle(Google.authenticate)`                                      | Google account email    |

`@aperture-login/scenarios/google` exports `authenticate`, which completes Google's sign-in (account chooser, password, authenticator code, consent) for sites that redirect to Google.

## Writing a scenario

A scenario is `{ authenticate, validate, rotate? }`. `authenticate` gets the page, the credentials, and `oneTimeCode`, an effect reading the current TOTP. `validate` gets only the page and `expectedIdentity`, and fails when someone else is signed in.

```ts
import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';
import { firstOf, ifAppears } from '@aperture-login/sdk/page';
import type { LoginScenario } from '@aperture-login/sdk/scenario';
import { loginFailures } from '@aperture-login/sdk/scenario/error';

const site = 'Example';

export const login: LoginScenario = {
  authenticate: ({ snapshot, page, credentials, oneTimeCode }) =>
    Effect.gen(function* () {
      const failures = loginFailures({ snapshot, site });
      yield* page.goto('https://example.com/login');
      yield* page.getByLabel('Username').fill(credentials.username);
      yield* page.getByLabel('Password').fill(Redacted.value(credentials.password));
      yield* page.getByRole('button', { name: 'Sign in' }).click();

      const outcome = yield* firstOf({
        signedIn: page.waitForURL('**/account/**', { timeout: 30_000 }),
        rejected: page.getByText('Wrong password').waitFor({ timeout: 30_000 }),
        codeRequested: page.getByLabel('Code').waitFor({ timeout: 30_000 }),
      }).pipe(Effect.catchTag('PlaywrightError', failures.stalled(page, 'password')));
      if (outcome === 'rejected') {
        return yield* failures.rejected('password');
      }
      if (outcome === 'codeRequested') {
        yield* page.getByLabel('Code').fill(yield* oneTimeCode);
      }
    }),
  validate: ({ snapshot, expectedIdentity, page }) =>
    Effect.gen(function* () {
      const signedIn = yield* page.locator('[data-user-email]').getAttribute('data-user-email');
      yield* loginFailures({ snapshot, site }).expectIdentity(expectedIdentity, signedIn);
    }),
};
```

A scenario fails with `LoginError`, built through `loginFailures({ snapshot, site })`; its `reason` tells the CLI what happened, and so what to suggest:

| Failure                                                                         | When                                             | The CLI                                       |
| ------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------- |
| `expectIdentity(expected, actual)`, `identityMismatch(…)`                       | someone else is signed in                        | points at the login's credentials             |
| `rejected('username' \| 'password' \| 'one-time-code')`                         | the site turned down what was entered            | points at the stored credentials or TOTP seed |
| `challenge('captcha' \| 'device-approval' \| 'email-code' \| 'other', detail?)` | the site asks for something a script cannot give | suggests a proxy, or signing in by hand once  |
| `passwordExpired()`                                                             | the site requires a new password                 | suggests `rotate`                             |
| `stalled(page, step)`                                                           | a step never reached the page it waited for      | shows the page; `refresh` tries once more     |
| `other(description)`                                                            | anything else                                    | shows the description                         |

`@aperture-login/sdk/page` has the steps scenarios keep needing:

- `firstOf({ … })` waits for whichever outcome comes first and answers its key.
- `ifAppears(effect)` turns a wait that timed out into `Option.none()`, for prompts a site shows only sometimes.
- `clickIfVisible(locator)` clicks when the element is there, and says whether it did.
- `untilClosed(page)` counts failures after a page closed as finished, for sign-in popups the site closes itself.
- `describePage(page)` is the page's visible text, shortened, for messages of your own.

`rotate`, when a scenario has it, is what `aperture-login rotate` runs. It additionally gets `askUser(question)` and `replacePassword`, an effect that generates a new password, stores it with the provider (keeping the old one in the item's history), and returns it.

## Development

```bash
mise install          # Node 26, pnpm 12, actionlint, shellcheck
pnpm install
pnpm check            # format, lint, type-check, and tests
pnpm dev --help       # the CLI from source
pnpm --filter aperture-login run pack       # dist/aperture-login.mjs
pnpm --filter aperture-login run pack:exe   # build/aperture-login for this machine
```

Releases use [changesets](https://github.com/changesets/changesets): add one with `pnpm changeset` for user-facing changes. See [AGENTS.md](AGENTS.md) for the code conventions.

## License

[MIT](LICENSE)
