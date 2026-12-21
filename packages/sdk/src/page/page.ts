import type * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schedule from 'effect/Schedule';
import { Playwright } from 'effect-playwright';

const isPlaywrightError = (error: unknown): error is Playwright.PlaywrightError =>
  error instanceof Playwright.PlaywrightError;

/**
 * The page's visible text, collapsed to one line and cut to `maxLength`, for failure messages:
 * sites answer a refused login in place, so their reason is only found in the text.
 */
export const describePage = (page: Playwright.Page, maxLength = 400) =>
  page
    .locator('body')
    .innerText({ timeout: 5_000 })
    .pipe(
      Effect.map((text) => text.replace(/\s+/gu, ' ').slice(0, maxLength)),
      Effect.catchTag('PlaywrightError', () => Effect.succeed('page text unavailable')),
    );

/**
 * Runs `effect` on a page that may close on its own, such as a sign-in popup the site closes
 * once it is done: a Playwright failure after `page` closed counts as finished.
 */
export const untilClosed =
  (page: { readonly isClosed: () => boolean }) =>
  <A, E extends { readonly _tag: string }, R>(
    effect: Effect.Effect<A, E | Playwright.PlaywrightError, R>,
  ): Effect.Effect<A | void, E | Playwright.PlaywrightError, R> =>
    Effect.catchIf(
      effect,
      (error): error is Playwright.PlaywrightError => isPlaywrightError(error) && page.isClosed(),
      () => Effect.void,
    );

/**
 * For something a site shows only sometimes, such as a two-factor prompt: `Option.none()` when
 * waiting for it timed out, its value otherwise; any other failure stays a failure.
 */
export const ifAppears = <A, E extends { readonly _tag: string }, R>(
  effect: Effect.Effect<A, E | Playwright.PlaywrightError, R>,
): Effect.Effect<Option.Option<A>, E | Playwright.PlaywrightError, R> =>
  Effect.asSome(effect).pipe(
    Effect.catchIf(
      (error): error is Playwright.PlaywrightError =>
        isPlaywrightError(error) && error.reason === 'Timeout',
      () => Effect.succeedNone,
    ),
  );

/** Clicks `locator` when it is visible now; tells whether it did. */
export const clickIfVisible = Effect.fnUntraced(function* (locator: Playwright.Locator) {
  if (!(yield* locator.isVisible())) {
    return false;
  }
  yield* locator.click();
  return true;
});

/**
 * Waits for whichever outcome happens first and answers its key: the first to succeed wins, and
 * it fails only when every one failed. `yield* firstOf({ signedIn, rejected, codeRequested })`.
 */
export const firstOf = <K extends string, A, E, R>(
  outcomes: Readonly<Record<K, Effect.Effect<A, E, R>>>,
): Effect.Effect<K, E, R> => {
  const racers: Array<Effect.Effect<K, E, R>> = [];
  for (const key in outcomes) {
    racers.push(Effect.as(outcomes[key], key));
  }
  return Effect.raceAll(racers);
};

/**
 * Runs `check` up to `times` times, `every` apart, until it answers a value: for a page that gets
 * somewhere on its own, or a step that is retried until it does. `Option.none()` when it never
 * did; a failure stops at once.
 * `const found = yield* poll(check, { every: '1 second', times: 30 })`.
 */
export const poll = <A, E, R>(
  check: Effect.Effect<Option.Option<A>, E, R>,
  options: { readonly every: Duration.Input; readonly times: number },
): Effect.Effect<Option.Option<A>, E, R> =>
  Effect.repeat(check, {
    schedule: Schedule.spaced(options.every),
    until: Option.isSome,
    times: options.times - 1,
  });
