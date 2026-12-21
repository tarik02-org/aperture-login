import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Redacted from 'effect/Redacted';
import * as Schema from 'effect/Schema';

import { ifAppears } from '@aperture-login/sdk/page';
import type { LoginScenario } from '@aperture-login/sdk/scenario';
import { loginFailures } from '@aperture-login/sdk/scenario/error';

const site = 'Mixpanel';

/** Mixpanel keeps each data residency region on its own host, with separate accounts. */
export type Region = 'us' | 'eu' | 'in';

const hosts: Record<Region, string> = {
  us: 'mixpanel.com',
  eu: 'eu.mixpanel.com',
  in: 'in.mixpanel.com',
};

const MeSchema = Schema.Struct({
  results: Schema.Struct({ user_email: Schema.String }),
});

const decodeMe = Schema.decodeUnknownOption(MeSchema);

/**
 * Signs in with an email and password, and an authenticator code when the account asks for one.
 * `expectedIdentity` is the account's email.
 */
export const login = (region: Region): LoginScenario => {
  const host = hosts[region];
  const signedIn = (url: URL) =>
    url.hostname === host &&
    !url.pathname.startsWith('/login') &&
    !url.pathname.startsWith('/twofactor');

  return {
    authenticate: ({ snapshot, page, credentials, oneTimeCode }) =>
      Effect.gen(function* authenticateMixpanel() {
        yield* page.goto(`https://${host}/login/`, { waitUntil: 'domcontentloaded' });
        // Filled before the form's scripts settle, the fields can submit nothing.
        yield* ifAppears(page.waitForLoadState('networkidle', { timeout: 15_000 }));

        // The password field appears only once the email has been submitted.
        yield* page.locator('input[name="emailInput"]').fill(credentials.username);
        yield* page.locator('button[name="primaryLoginButton"]').click();
        const password = page.locator('input[name="passwordInput"]');
        yield* password.waitFor({ state: 'visible', timeout: 30_000 });
        yield* password.fill(Redacted.value(credentials.password));
        yield* page.locator('button[name="primaryLoginButton"]').click();

        const failures = loginFailures({ snapshot, site });
        const passed = yield* ifAppears(
          page.waitForURL((url) => signedIn(url) || url.pathname.startsWith('/twofactor'), {
            timeout: 60_000,
            waitUntil: 'domcontentloaded',
          }),
        );
        if (Option.isNone(passed)) {
          // The form submits behind an invisible reCAPTCHA, which can escalate to an image
          // challenge that lives in an iframe, outside the page text.
          if (yield* page.locator('iframe[src*="recaptcha"][title*="challenge"]').isVisible()) {
            return yield* failures.challenge('captcha', 'after the password');
          }
          // Mixpanel answers a refused password in place; the page text carries its words.
          return yield* failures.stalled(page, 'password')();
        }

        if (new URL(page.url()).pathname.startsWith('/twofactor')) {
          // The code field has neither a name nor an autocomplete hint.
          const codeField = page.getByPlaceholder('e.g. 239467');
          yield* codeField.waitFor({ state: 'visible', timeout: 30_000 });
          yield* codeField.fill(yield* oneTimeCode);
          yield* page.getByRole('button', { name: 'Log In', exact: true }).click();
          yield* page.waitForURL(signedIn, { timeout: 60_000, waitUntil: 'domcontentloaded' });
        }
      }),
    validate: ({ snapshot, expectedIdentity, page }) =>
      Effect.gen(function* validateMixpanel() {
        // The app API takes a bearer token rather than the session cookie; the web client
        // exchanges the cookie for one at `/oauth/access_token`.
        const me: unknown = yield* page.evaluate(async () => {
          const exchange = await fetch('/oauth/access_token', { credentials: 'include' });
          if (!exchange.ok) {
            return null;
          }
          const { token }: { token?: unknown } = await exchange.json();
          if (typeof token !== 'string') {
            return null;
          }
          const response = await fetch('/api/app/me/?include_workspace_users=false', {
            headers: { Authorization: `Bearer ${token}` },
          });
          return response.ok ? response.json() : null;
        });
        const authenticatedIdentity = Option.getOrUndefined(decodeMe(me))?.results.user_email;
        yield* loginFailures({ snapshot, site }).expectIdentity(
          expectedIdentity,
          authenticatedIdentity,
        );
      }),
  };
};
