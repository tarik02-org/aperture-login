import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Ref from 'effect/Ref';
import * as TestClock from 'effect/testing/TestClock';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import { Playwright } from 'effect-playwright';

import { firstOf, ifAppears, poll, untilClosed } from './page.ts';

const timeout = new Playwright.PlaywrightError({
  reason: 'Timeout',
  cause: new Error('timed out'),
});
const crashed = new Playwright.PlaywrightError({
  reason: 'Unknown',
  cause: new Error('target closed'),
});

class Other extends Schema.TaggedError<Other, { readonly brand: unique symbol }>()('Other', {}) {}

describe('ifAppears', () => {
  it.effect('answers the value when it appeared, and nothing when waiting timed out', () =>
    Effect.gen(function* () {
      expect(yield* ifAppears(Effect.succeed('shown'))).toEqual(Option.some('shown'));
      expect(yield* ifAppears(Effect.fail(timeout))).toEqual(Option.none());
    }),
  );

  it.effect('keeps every other failure', () =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(ifAppears(Effect.fail(crashed)))).toBe(crashed);
      const other = new Other({});
      expect(yield* Effect.flip(ifAppears(Effect.fail(other)))).toBe(other);
    }),
  );
});

describe('untilClosed', () => {
  it.effect('counts a Playwright failure as finished once the page closed', () =>
    Effect.gen(function* () {
      const closed = { isClosed: () => true };
      expect(yield* Effect.fail(crashed).pipe(untilClosed(closed))).toBeUndefined();
    }),
  );

  it.effect('keeps the failure while the page is open, and failures of other kinds', () =>
    Effect.gen(function* () {
      const open = { isClosed: () => false };
      expect(yield* Effect.flip(Effect.fail(crashed).pipe(untilClosed(open)))).toBe(crashed);
      const other = new Other({});
      const closed = { isClosed: () => true };
      expect(yield* Effect.flip(Effect.fail(other).pipe(untilClosed(closed)))).toBe(other);
    }),
  );
});

describe('firstOf', () => {
  // Real time: the outcomes race on actual delays.
  it.live('answers the key of the first outcome to succeed, past ones that failed sooner', () =>
    Effect.gen(function* () {
      const outcome = yield* firstOf({
        rejected: Effect.fail(timeout),
        codeRequested: Effect.sleep('20 millis').pipe(Effect.as('code')),
        signedIn: Effect.sleep('10 millis'),
      });
      expect(outcome).toBe('signedIn');
    }),
  );

  it.effect('fails only when every outcome failed', () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        firstOf({ a: Effect.fail(timeout), b: Effect.fail(crashed) }),
      );
      expect(error).toBeInstanceOf(Playwright.PlaywrightError);
    }),
  );
});

describe('poll', () => {
  it.effect('checks every interval until the check answers a value', () =>
    Effect.gen(function* () {
      const checks = yield* Ref.make(0);
      const check = Ref.updateAndGet(checks, (n) => n + 1).pipe(
        Effect.map((n) => (n === 3 ? Option.some('ready') : Option.none())),
      );
      const fiber = yield* Effect.forkChild(poll(check, { every: '1 second', times: 10 }));
      yield* TestClock.adjust('1 second');
      expect(yield* Ref.get(checks)).toBe(2);
      yield* TestClock.adjust('1 second');
      expect(yield* Fiber.join(fiber)).toEqual(Option.some('ready'));
      expect(yield* Ref.get(checks)).toBe(3);
    }),
  );

  it.effect('answers nothing after `times` checks without a value', () =>
    Effect.gen(function* () {
      const checks = yield* Ref.make(0);
      const check = Ref.update(checks, (n) => n + 1).pipe(Effect.as(Option.none()));
      const fiber = yield* Effect.forkChild(poll(check, { every: '1 second', times: 4 }));
      yield* TestClock.adjust('1 minute');
      expect(yield* Fiber.join(fiber)).toEqual(Option.none());
      expect(yield* Ref.get(checks)).toBe(4);
    }),
  );

  it.effect('stops at the first failure', () =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(poll(Effect.fail(crashed), { every: '1 second', times: 4 }))).toBe(
        crashed,
      );
    }),
  );
});
