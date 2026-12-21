import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';

import { proxyhub, url } from './proxy.ts';

const secret = (value: string) => Effect.succeed(Redacted.make(value));

const everythingThrough = (upstream: { readonly url: string; readonly auth?: string }) => ({
  upstreams: { exit: upstream },
  rules: [{ match: '*', via: 'exit' }],
});

describe('proxyhub', () => {
  it.effect("dials Proxyhub's tunnel under the endpoint, authenticated with the token", () =>
    Effect.gen(function* () {
      const config = yield* proxyhub({
        endpoint: 'https://proxyhub.example.com',
        proxyId: 'p1',
        token: secret('hub-token'),
      });
      expect(config).toEqual(
        everythingThrough({
          url: 'wss+yamux+socks5://proxyhub.example.com/tunnel/p1',
          auth: 'hub-token',
        }),
      );
    }),
  );

  it.effect('keeps the base path and uses a plain tunnel for a plain endpoint', () =>
    Effect.gen(function* () {
      const config = yield* proxyhub({
        endpoint: 'http://hub.example.com:8080/proxyhub/',
        proxyId: 'p1',
        token: secret('t'),
      });
      expect(config.upstreams?.['exit']?.url).toBe(
        'ws+yamux+socks5://hub.example.com:8080/proxyhub/tunnel/p1',
      );
    }),
  );

  it.effect('fills an explicit template with the encoded proxy id', () =>
    Effect.gen(function* () {
      const config = yield* proxyhub({
        tunnelUrlTemplate: 'wss+yamux+socks5://tunnel.example.com/t/{proxyId}',
        proxyId: 'pool/a b',
        token: secret('t'),
      });
      expect(config.upstreams?.['exit']?.url).toBe(
        'wss+yamux+socks5://tunnel.example.com/t/pool%2Fa%20b',
      );
    }),
  );

  it.effect('fails as invalid configuration without a usable endpoint or template', () =>
    Effect.gen(function* () {
      for (const options of [
        { endpoint: 'ftp://proxyhub.example.com' },
        { endpoint: 'not a url' },
        { tunnelUrlTemplate: 'wss://tunnel.example.com/t/fixed' },
        {},
      ]) {
        const error = yield* Effect.flip(
          proxyhub({ ...options, proxyId: 'p1', token: secret('t') }),
        );
        expect(error.provider).toBe('Proxyhub');
        expect(error.reason).toBe('invalid-configuration');
      }
    }),
  );
});

describe('url', () => {
  it.effect('sends everything through the given proxy URL', () =>
    Effect.gen(function* () {
      const config = yield* url(secret('socks5://user:pass@proxy.example.com:1080'));
      expect(config).toEqual(
        everythingThrough({ url: 'socks5://user:pass@proxy.example.com:1080' }),
      );
    }),
  );
});
