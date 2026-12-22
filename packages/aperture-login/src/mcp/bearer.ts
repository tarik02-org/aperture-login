import * as Effect from 'effect/Effect';
import * as Metric from 'effect/Metric';
import * as Option from 'effect/Option';
import * as Redacted from 'effect/Redacted';
import * as Digest from 'effect/crypto/Digest';
import * as Mac from 'effect/crypto/Mac';
import * as HttpRouter from 'effect/http/HttpRouter';
import * as HttpServerRequest from 'effect/http/HttpServerRequest';
import * as HttpServerResponse from 'effect/http/HttpServerResponse';

import { refusedRequests } from './metrics.ts';

/** Paths anyone may reach: what a load balancer or kubelet probes. */
const publicPaths = new Set(['/healthz']);

/** The token of an `Authorization: Bearer <token>` header. */
export const parseBearer = (header: string | undefined): string | undefined => {
  const match = header === undefined ? null : /^Bearer\s+(\S+)\s*$/iu.exec(header);
  return match?.[1];
};

const unauthorized = HttpServerResponse.jsonUnsafe(
  { error: 'unauthorized', message: 'Send Authorization: Bearer <token>.' },
  { status: 401, headers: { 'www-authenticate': 'Bearer' } },
);

/**
 * Every route but the public ones requires one of `tokens` as a bearer token. A refused request
 * is logged with its address and path, never with the token it sent.
 */
export const BearerAuth = (tokens: ReadonlyArray<Redacted.Redacted>) =>
  HttpRouter.middleware(
    Effect.gen(function* () {
      const digest = yield* Digest.Digest;
      const encoder = new TextEncoder();
      // Tokens are compared as SHA-256 digests, all of one length, so neither the time a comparison
      // takes nor where it stops says anything about a token's length or how much of a guess was right.
      const hash = (value: string) => digest.digest(Digest.sha256, encoder.encode(value));
      const accepted = yield* Effect.forEach(tokens, (token) => hash(Redacted.value(token)));

      return (httpEffect) =>
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest;
          const path = new URL(request.url, 'http://localhost').pathname;
          if (publicPaths.has(path)) {
            return yield* httpEffect;
          }
          const presented = parseBearer(request.headers['authorization']);
          const candidate = yield* hash(presented ?? '');
          const allowed =
            presented !== undefined &&
            accepted.reduce(
              (found, token) => Mac.timingSafeEqual(token, candidate) || found,
              false,
            );
          if (!allowed) {
            yield* Metric.update(refusedRequests, 1);
            yield* Effect.logWarning('mcp request refused').pipe(
              Effect.annotateLogs({
                path,
                address: Option.getOrElse(request.remoteAddress, () => 'unknown'),
                reason: presented === undefined ? 'no bearer token' : 'unknown token',
              }),
            );
            return unauthorized;
          }
          return yield* httpEffect;
        });
    }),
    { global: true },
  );
