# syntax=docker/dockerfile:1.29.0@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

# The image is the bundle the workflows build (`vp pack`: one `aperture-login.mjs`) on the official
# Node image, with the CLIs the credential providers run: `bw`, `sops`, and `age`. Not the SEA
# binary: its injected ELF layout is refused by some kernels' loaders. Node slim, not distroless:
# `bw` is itself a Node program started through npm's launcher.
# Build the bundle first: `pnpm --filter aperture-login run pack`. Bump each version with its checksums.
ARG NODE_IMAGE=node:26.13.1-slim@sha256:abe7e5a82b61a8ef67b315b85497c9e65173387ccf2f4a029248184b8e020be5
ARG BW_VERSION=2026.11.2

ARG TARGETARCH


# One stage per architecture for each download: they only fetch, so no emulation.
FROM scratch AS sops-amd64
ADD --chmod=755 --checksum=sha256:e5bec3346a873ae91d871550f3e698c1aad962aff462a080e40f25fde17fef6b \
  https://github.com/getsops/sops/releases/download/v3.13.3/sops-v3.13.3.linux.amd64 /sops

FROM scratch AS sops-arm64
ADD --chmod=755 --checksum=sha256:53b0abacd38ef1b12a66d6c100956691b9cefce018d91f81e73ddf7438b94d77 \
  https://github.com/getsops/sops/releases/download/v3.13.3/sops-v3.13.3.linux.arm64 /sops

FROM scratch AS age-amd64
ADD --checksum=sha256:63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd \
  https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-amd64.tar.gz /age.tar.gz

FROM scratch AS age-arm64
ADD --checksum=sha256:2d6f8a8c3eb30f365103993601a71fce71e57eeccf6a4c43c42192f899eab436 \
  https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-arm64.tar.gz /age.tar.gz

FROM sops-${TARGETARCH} AS sops
FROM age-${TARGETARCH} AS age-archive


FROM ${NODE_IMAGE} AS tools
ARG BW_VERSION
COPY --from=age-archive /age.tar.gz /tmp/age.tar.gz
RUN tar -xzf /tmp/age.tar.gz -C /opt \
  && npm install --global --prefix /opt/bw "@bitwarden/cli@${BW_VERSION}" \
  && npm cache clean --force


FROM ${NODE_IMAGE}

ENV NODE_ENV=production \
  PATH=/opt/bw/bin:$PATH \
  HOME=/data \
  BITWARDENCLI_APPDATA_DIR=/data/bitwarden

COPY --from=tools /opt/bw /opt/bw
COPY --from=tools /opt/age/age /opt/age/age-keygen /usr/local/bin/
COPY --from=sops /sops /usr/local/bin/sops
COPY packages/aperture-login/dist/aperture-login.mjs /app/aperture-login.mjs

# Configs are read from /config (a ConfigMap), so `--config <name>` finds `<name>.aperture-login.ts`;
# /data holds what `bw` writes and is the one place that must be writable.
RUN mkdir -p /config /data && chown node:node /data
USER node
WORKDIR /config

EXPOSE 8080

ENTRYPOINT ["node", "/app/aperture-login.mjs"]
CMD ["--help"]
