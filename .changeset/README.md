# Changesets

Describe user-facing changes with `pnpm changeset` (pick `aperture-login`). On `main`, the release
workflow keeps a `release: <version>` PR open that bumps the version and writes `CHANGELOG.md`;
merging it tags `vX.Y.Z` and publishes the GitHub Release with the binaries.
