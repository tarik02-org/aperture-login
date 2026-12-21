import * as Effect from 'effect/Effect';

import type { Authenticator, LoginScenario } from '@aperture-login/sdk/scenario';
import { loginFailures } from '@aperture-login/sdk/scenario/error';

const onYouTube = (url: URL) => url.hostname === 'www.youtube.com';

/**
 * Signs in to YouTube through its own "Sign in" link, so Google hands the session back to youtube.com.
 * Credentials and TOTP belong to the Google account; `expectedIdentity` is its email.
 */
export const viaGoogle = (google: Authenticator): LoginScenario => ({
  authenticate: (input) =>
    Effect.gen(function* authenticateYouTube() {
      const { page } = input;
      yield* page.goto('https://www.youtube.com/', { waitUntil: 'domcontentloaded' });

      // Where the visitor's region asks for cookie consent, YouTube shows it before the site.
      if (new URL(page.url()).hostname === 'consent.youtube.com') {
        yield* page.getByRole('button', { name: 'Reject all' }).first().click();
        yield* page.waitForURL(onYouTube, { timeout: 30_000, waitUntil: 'domcontentloaded' });
      }

      yield* page.locator('a[href^="https://accounts.google.com/ServiceLogin"]').first().click();
      yield* page.waitForURL((url) => url.hostname === 'accounts.google.com', {
        timeout: 60_000,
        waitUntil: 'domcontentloaded',
      });
      yield* google(input);
      yield* page.waitForURL(onYouTube, { timeout: 60_000, waitUntil: 'domcontentloaded' });
    }),
  validate: ({ snapshot, expectedIdentity, page }) =>
    Effect.gen(function* validateYouTube() {
      // The account switcher lists the Google account the session belongs to, with its email.
      const accounts = yield* page.evaluate(async () => {
        const response = await fetch('/getAccountSwitcherEndpoint', { credentials: 'include' });
        return response.ok ? response.text() : '';
      });
      // The answer names the account's email among other text, rather than as one field.
      if (!accounts.toLowerCase().includes(`"${expectedIdentity.toLowerCase()}"`)) {
        return yield* loginFailures({ snapshot, site: 'YouTube' }).identityMismatch(
          expectedIdentity,
          null,
        );
      }
    }),
});
