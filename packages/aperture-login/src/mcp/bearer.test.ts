import * as NodeCrypto from '@effect/platform-node/NodeCrypto';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Redacted from 'effect/Redacted';
import * as HttpRouter from 'effect/http/HttpRouter';
import * as HttpServerResponse from 'effect/http/HttpServerResponse';

import { BearerAuth, parseBearer } from './bearer.ts';

const current = 'a'.repeat(40);
const next = 'b'.repeat(40);

/** The auth in front of a protected route and the public health route, called as a web handler. */
const call = (path: string, authorization?: string) =>
  Effect.acquireUseRelease(
    Effect.sync(() =>
      HttpRouter.toWebHandler(
        Layer.mergeAll(
          HttpRouter.add('POST', '/mcp', HttpServerResponse.text('tools')),
          HttpRouter.add('GET', '/healthz', HttpServerResponse.text('ok')),
          BearerAuth([Redacted.make(current), Redacted.make(next)]),
        ).pipe(Layer.provide(NodeCrypto.layerDigest)),
        { disableLogger: true },
      ),
    ),
    ({ handler }) =>
      Effect.promise(async () => {
        const response = await handler(
          new Request(`http://localhost${path}`, {
            method: path === '/healthz' ? 'GET' : 'POST',
            headers: authorization === undefined ? {} : { authorization },
          }),
        );
        return { status: response.status, body: await response.text() };
      }),
    ({ dispose }) => Effect.promise(dispose),
  );

describe('BearerAuth', () => {
  it.effect('lets a request with an accepted token through, for every accepted token', () =>
    Effect.gen(function* () {
      expect(yield* call('/mcp', `Bearer ${current}`)).toEqual({ status: 200, body: 'tools' });
      expect((yield* call('/mcp', `bearer ${next}`)).status).toBe(200);
    }),
  );

  it.effect('refuses a request with no token, another token, or another scheme', () =>
    Effect.gen(function* () {
      for (const authorization of [
        undefined,
        `Bearer ${'c'.repeat(40)}`,
        `Basic ${current}`,
        `Bearer ${current}x`,
      ]) {
        expect((yield* call('/mcp', authorization)).status).toBe(401);
      }
    }),
  );

  it.effect('leaves the health check open', () =>
    Effect.gen(function* () {
      expect(yield* call('/healthz')).toEqual({ status: 200, body: 'ok' });
    }),
  );
});

describe('parseBearer', () => {
  it('reads the token of a Bearer header, whatever the case of the scheme', () => {
    expect(parseBearer('Bearer abc')).toBe('abc');
    expect(parseBearer('bearer abc ')).toBe('abc');
    expect(parseBearer('Bearer a b')).toBeUndefined();
    expect(parseBearer('Token abc')).toBeUndefined();
    expect(parseBearer(undefined)).toBeUndefined();
  });
});
