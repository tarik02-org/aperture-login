import { describe, expect, it } from '@effect/vitest';
import * as ConfigProvider from 'effect/ConfigProvider';
import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';

import { McpTokenError } from '../cli/error.ts';
import { readTokens } from './tokens.ts';

const withTokens = (value: string | undefined) =>
  Effect.provide(
    ConfigProvider.layer(
      ConfigProvider.fromEnvRecord(value === undefined ? {} : { APERTURE_LOGIN_MCP_TOKENS: value }),
    ),
  );

describe('readTokens', () => {
  it.effect('reads comma-separated tokens, so one can be rotated in beside the other', () =>
    Effect.gen(function* () {
      const tokens = yield* readTokens;
      expect(tokens.map(Redacted.value)).toEqual(['a'.repeat(32), 'b'.repeat(64)]);
    }).pipe(withTokens(` ${'a'.repeat(32)} , ${'b'.repeat(64)},`)),
  );

  it.effect('refuses to start without a token', () =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(readTokens)).toEqual(new McpTokenError({ reason: 'missing' }));
    }).pipe(withTokens(undefined)),
  );

  it.effect('refuses a token shorter than 32 characters', () =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(readTokens)).toEqual(new McpTokenError({ reason: 'too-short' }));
    }).pipe(withTokens(`${'a'.repeat(32)},short`)),
  );
});
