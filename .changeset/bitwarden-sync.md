---
'aperture-login': minor
'@aperture-login/sdk': minor
---

The Bitwarden provider syncs the vault again when the last sync is older than `syncEvery` (one minute by default), so a running MCP server sees new and changed logins without a restart.
