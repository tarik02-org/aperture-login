import type { ProxyConfig } from '@aperture-browser/control-api';
import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';

import { CredentialError } from '../credentials/error.ts';
import type { SecretSource } from '../credentials/type.ts';

/** The proxy a login session goes out through; resolved, like credentials, only when it is needed. */
export type ProxySource = Effect.Effect<ProxyConfig, CredentialError>;

const TUNNEL_SCHEMES: Readonly<Record<string, string>> = {
  'https:': 'wss+yamux+socks5',
  'wss:': 'wss+yamux+socks5',
  'http:': 'ws+yamux+socks5',
  'ws:': 'ws+yamux+socks5',
};

/** Where `tunnelUrlTemplate` puts the proxy id. */
const PROXY_ID_PLACEHOLDER = '{proxyId}';

const UPSTREAM = 'exit';

const everythingThrough = (upstream: {
  readonly url: string;
  readonly auth?: string;
}): ProxyConfig => ({
  upstreams: { [UPSTREAM]: upstream },
  rules: [{ match: '*', via: UPSTREAM }],
});

const invalidProxyhub = (reference: string) =>
  new CredentialError({ provider: 'Proxyhub', reference, reason: 'invalid-configuration' });

/** `<scheme>://<host>/<base path>/tunnel/{proxyId}`, Proxyhub's own tunnel route under its endpoint. */
const derivedTemplate = (endpoint: string) => {
  const parsed = URL.parse(endpoint);
  const scheme = parsed === null ? undefined : TUNNEL_SCHEMES[parsed.protocol];
  if (parsed === null || scheme === undefined) {
    return undefined;
  }

  const basePath = parsed.pathname.replace(/\/+$/u, '');
  return `${scheme}://${parsed.host}${basePath}/tunnel/${PROXY_ID_PLACEHOLDER}`;
};

/**
 * One Proxyhub proxy, dialled by Aperture over Proxyhub's tunnel, so a session signed in here leaves
 * from the same exit as the service that later uses its snapshot.
 */
export const proxyhub = (options: {
  /** Proxyhub's base URL, e.g. `https://proxyhub.example.com`; the tunnel URL is derived from it. */
  readonly endpoint?: string;
  /** The tunnel URL with `{proxyId}` in it, for a tunnel that is not under `endpoint`. */
  readonly tunnelUrlTemplate?: string;
  readonly proxyId: string;
  readonly token: SecretSource;
}): ProxySource =>
  Effect.gen(function* () {
    const template =
      options.tunnelUrlTemplate ??
      (options.endpoint === undefined ? undefined : derivedTemplate(options.endpoint));
    if (template === undefined || !template.includes(PROXY_ID_PLACEHOLDER)) {
      return yield* invalidProxyhub(options.tunnelUrlTemplate ?? options.endpoint ?? 'proxyhub');
    }

    const url = template.replaceAll(PROXY_ID_PLACEHOLDER, encodeURIComponent(options.proxyId));

    return everythingThrough({ url, auth: Redacted.value(yield* options.token) });
  });

/** An HTTP or SOCKS proxy by URL, credentials in its userinfo; kept as a secret since the URL carries them. */
export const url = (proxyUrl: SecretSource): ProxySource =>
  proxyUrl.pipe(Effect.map((value) => everythingThrough({ url: Redacted.value(value) })));
