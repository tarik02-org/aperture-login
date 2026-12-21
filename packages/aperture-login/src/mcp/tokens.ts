import * as Config from 'effect/Config';
import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';

import { McpTokenError } from '../cli/error.ts';

/** Where `mcp --http` reads its bearer tokens: comma-separated, so one can be rotated in. */
export const tokensVariable = 'APERTURE_LOGIN_MCP_TOKENS';

// Long enough that guessing one over the network is hopeless: `openssl rand -hex 32` gives 64.
export const minimumTokenLength = 32;

/** The accepted tokens; the HTTP server does not start without at least one strong one. */
export const readTokens = Effect.gen(function* () {
  const value = yield* Config.Redacted(tokensVariable).pipe(
    Effect.catchTag('ConfigError', () => Effect.fail(new McpTokenError({ reason: 'missing' }))),
  );
  const tokens = Redacted.value(value)
    .split(',')
    .map((token) => token.trim())
    .filter((token) => token !== '');
  if (tokens.length === 0) {
    return yield* new McpTokenError({ reason: 'missing' });
  }
  if (tokens.some((token) => token.length < minimumTokenLength)) {
    return yield* new McpTokenError({ reason: 'too-short' });
  }
  return tokens.map((token) => Redacted.make(token));
});
