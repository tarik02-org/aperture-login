# aperture-login

## 0.3.1

### Patch Changes

- 917e6a4: MCP tools say why the browser step failed, instead of failing with an empty message.
- @aperture-login/core@0.3.1
  - @aperture-login/scenarios@0.3.1
  - @aperture-login/sdk@0.3.1

## 0.3.0

### Minor Changes

- edbc97d: The Bitwarden provider syncs the vault again when the last sync is older than `syncEvery` (one minute by default), so a running MCP server sees new and changed logins without a restart.

### Patch Changes

- Updated dependencies [edbc97d]
  - @aperture-login/sdk@0.3.0
  - @aperture-login/core@0.3.0
  - @aperture-login/scenarios@0.3.0

## 0.2.0

### Minor Changes

- ea548ad: `mcp --metrics [host:]port` serves Prometheus metrics: the duration and outcome of tool calls, and refused requests.

### Patch Changes

- @aperture-login/core@0.2.0
  - @aperture-login/scenarios@0.2.0
  - @aperture-login/sdk@0.2.0

## 0.1.0

### Minor Changes

- 308b16e: First public release: the `aperture-login` CLI (`list`, `refresh`, `renew`, `rotate`, `sign-in`), an MCP server that fills logins into Aperture sessions without revealing them to the agent, Bitwarden, SOPS, environment, and literal credential sources, proxies, and built-in login scenarios, shipped as single-file binaries for Linux, macOS, and Windows.

### Patch Changes

- @aperture-login/core@0.1.0
  - @aperture-login/scenarios@0.1.0
  - @aperture-login/sdk@0.1.0
