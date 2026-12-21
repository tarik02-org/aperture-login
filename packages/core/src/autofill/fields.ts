import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import type { Playwright } from 'effect-playwright';

import { ifAppears } from '@aperture-login/sdk/page';

import { AutofillFieldError } from './error.ts';

const notSecret = ':not([type="password"]):not([type="hidden"])';

const usernameFields = [
  'input[autocomplete~="username" i]',
  'input[autocomplete~="email" i]',
  'input[type="email"]',
  'input[name*="user" i]',
  'input[name*="login" i]',
  'input[name*="email" i]',
  'input[id*="user" i]',
  'input[id*="login" i]',
  'input[id*="email" i]',
]
  .map((selector) => `${selector}${notSecret}:visible`)
  .join(', ');

// A sign-up or change-password form asks for a new password; the current one never goes there.
const passwordFields = 'input[type="password"]:not([autocomplete~="new-password" i]):visible';

const oneTimeCodeFields = [
  'input[autocomplete="one-time-code" i]',
  'input[name*="otp" i]',
  'input[name*="totp" i]',
  'input[name*="code" i]',
  'input[id*="otp" i]',
  'input[id*="code" i]',
]
  .map((selector) => `${selector}${notSecret}:visible`)
  .join(', ');

// Codes split into one box per digit.
const digitBoxes = 'input[maxlength="1"]:visible';

/**
 * Fills the first field matching `selector` in the page's own frame (never an iframe's), once
 * `documentAllowed` accepts the URL of the document the field belongs to. The field is held by
 * a handle: if the page navigates in between, the handle is detached and nothing is filled.
 */
const fillVerified = Effect.fnUntraced(function* (
  page: Playwright.Page,
  selector: string,
  value: string,
  documentAllowed: (url: string) => boolean,
) {
  // Only a timeout means the page has no such field; any other failure is reported as it is.
  const handle = yield* ifAppears(
    page.locator(selector).first().elementHandle({ timeout: 2_000 }),
  ).pipe(Effect.map((found) => Option.getOrUndefined(Option.flatten(found))));
  if (handle === undefined) {
    return false;
  }
  const url = page.url();
  // A detached handle (the page navigated) is the usual failure here, but the error says which.
  const changed = (cause: unknown) =>
    new AutofillFieldError({
      reason: 'page-changed',
      url,
      detail: cause instanceof Error ? cause.message : String(cause),
    });
  const documentUrl = yield* Effect.tryPromise({
    try: () => handle.evaluate((element) => element.ownerDocument.location.href),
    catch: changed,
  });
  if (!documentAllowed(documentUrl)) {
    return yield* new AutofillFieldError({
      reason: 'page-changed',
      url,
      detail: `the field now belongs to ${documentUrl}`,
    });
  }
  yield* Effect.tryPromise({ try: () => handle.fill(value), catch: changed });
  return true;
});

export interface FillOptions {
  readonly submit: boolean;
  readonly documentAllowed: (url: string) => boolean;
}

/** Fills the username and password fields the page shows; a two-step form shows one at a time. */
export const fillLogin = Effect.fn('Autofill.fillLogin')(function* (
  page: Playwright.Page,
  account: { readonly username: string; readonly password: string },
  options: FillOptions,
) {
  const filled: Array<'username' | 'password'> = [];
  if (yield* fillVerified(page, usernameFields, account.username, options.documentAllowed)) {
    filled.push('username');
  }
  if (yield* fillVerified(page, passwordFields, account.password, options.documentAllowed)) {
    filled.push('password');
  }
  if (filled.length === 0) {
    return yield* new AutofillFieldError({ reason: 'no-fields', url: page.url() });
  }
  if (options.submit) {
    yield* page.keyboard.press('Enter');
  }
  return filled;
});

/** Fills a one-time code into its field, or types it into one box per digit. */
export const fillOneTimeCode = Effect.fn('Autofill.fillOneTimeCode')(function* (
  page: Playwright.Page,
  code: string,
  options: FillOptions,
) {
  if (!(yield* fillVerified(page, oneTimeCodeFields, code, options.documentAllowed))) {
    const boxes = page.locator(digitBoxes);
    if ((yield* boxes.count) < code.length) {
      return yield* new AutofillFieldError({ reason: 'no-fields', url: page.url() });
    }
    const first = boxes.first();
    const documentUrl = yield* first.evaluate((element) => element.ownerDocument.location.href);
    if (!options.documentAllowed(documentUrl)) {
      return yield* new AutofillFieldError({ reason: 'page-changed', url: page.url() });
    }
    // One digit per box: works whether or not the page moves focus to the next box itself.
    for (let index = 0; index < code.length; index += 1) {
      yield* boxes.nth(index).fill(code.charAt(index));
    }
  }
  if (options.submit) {
    yield* page.keyboard.press('Enter');
  }
});
