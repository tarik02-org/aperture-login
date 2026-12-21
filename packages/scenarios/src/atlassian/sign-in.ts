import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Redacted from 'effect/Redacted';

import { clickIfVisible, poll } from '@aperture-login/sdk/page';
import type { AuthenticationInput } from '@aperture-login/sdk/scenario';
import { loginFailures } from '@aperture-login/sdk/scenario/error';

/** Atlassian, as errors name it. */
export const site = 'Atlassian';

const loginUrl =
  'https://id.atlassian.com/login?prompt=login&continue=https%3A%2F%2Fid.atlassian.com%2Fmanage-profile%2Fprofile-and-visibility';

export const isExpiredPasswordPage = (url: URL) =>
  url.hostname === 'id.atlassian.com' && url.pathname.startsWith('/login/resetexpiredpassword');

/** Signs in up to the account pages, or up to the forced reset of an expired password. */
export const signIn = ({ snapshot, page, credentials, oneTimeCode }: AuthenticationInput) =>
  Effect.gen(function* runAtlassianSignIn() {
    const failures = loginFailures({ snapshot, site });
    yield* page.goto(loginUrl, { waitUntil: 'domcontentloaded' });
    yield* page.waitForLoadState('load', { timeout: 30_000 });

    const username = page.locator('input[name="username"]:visible');
    yield* username.waitFor({ state: 'visible', timeout: 30_000 });
    const password = page.locator('#password:visible');
    const passwordShown = yield* poll(
      Effect.gen(function* () {
        if (yield* password.isVisible()) {
          return Option.some(true);
        }
        if (yield* username.isEditable()) {
          yield* username.fill(credentials.username);
          yield* page.locator('#login-submit').click();
        }
        return Option.none();
      }),
      { every: '1 second', times: 15 },
    );
    if (Option.isNone(passwordShown)) {
      return yield* failures.stalled(page, 'email')();
    }
    yield* password.fill(Redacted.value(credentials.password));
    // Keeps the promoted snapshot signed in for longer; the input is opacity:0 but hit-testable.
    yield* page.locator('input[name="remember"]').check();
    yield* page.locator('#login-submit').click();

    yield* page
      .waitForURL(
        (url) =>
          url.hostname === 'id.atlassian.com' &&
          (url.pathname.startsWith('/login/mfa') ||
            isExpiredPasswordPage(url) ||
            !url.pathname.startsWith('/login')),
        { timeout: 30_000 },
      )
      .pipe(Effect.catchTag('PlaywrightError', failures.stalled(page, 'password')));

    if (new URL(page.url()).pathname.startsWith('/login/mfa')) {
      const codeField = page.locator('#two-step-verification-otp-code-input');
      const useAuthenticatorApp = page.getByRole('button', {
        name: 'Use authenticator app',
        exact: true,
      });
      const codeShown = yield* poll(
        Effect.gen(function* () {
          if (yield* codeField.isVisible()) {
            return Option.some(true);
          }
          yield* clickIfVisible(useAuthenticatorApp);
          return Option.none();
        }),
        { every: '500 millis', times: 20 },
      );
      if (Option.isNone(codeShown)) {
        return yield* failures.stalled(page, 'one-time code')();
      }
      yield* codeField.fill(yield* oneTimeCode);
      yield* page.getByRole('button', { name: 'Log in', exact: true }).click();
    }

    yield* page
      .waitForURL(
        (url) =>
          isExpiredPasswordPage(url) ||
          (url.hostname === 'id.atlassian.com' && !url.pathname.startsWith('/login')),
        { timeout: 15_000 },
      )
      .pipe(Effect.catchTag('PlaywrightError', failures.stalled(page, 'signing in')));

    return isExpiredPasswordPage(new URL(page.url()))
      ? ('password-expired' as const)
      : ('signed-in' as const);
  });
