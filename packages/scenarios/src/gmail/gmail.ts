import * as Effect from 'effect/Effect';

import * as Google from '../google/google.ts';
import type { LoginScenario } from '@aperture-login/sdk/scenario';
import { loginFailures } from '@aperture-login/sdk/scenario/error';

/** Signs in to Gmail with a password and, when requested, an authenticator code. */
export const login: LoginScenario = {
  authenticate: (input) =>
    Effect.gen(function* authenticateGmail() {
      const { page } = input;
      yield* page.goto('https://accounts.google.com/ServiceLogin?service=mail&hl=en', {
        waitUntil: 'domcontentloaded',
      });
      yield* Google.authenticate(input);
    }),
  validate: ({ snapshot, expectedIdentity, page }) =>
    Effect.gen(function* validateGmail() {
      yield* page.waitForURL((url) => url.hostname === 'mail.google.com', {
        timeout: 60_000,
        waitUntil: 'domcontentloaded',
      });

      // The account control belongs to the loaded mailbox; the sign-in form's email
      // and a successful redirect do not prove which mailbox was authenticated.
      const account = page.locator('[aria-label^="Google Account:"]');
      yield* account.waitFor({ state: 'visible', timeout: 60_000 });
      const label = yield* account.getAttribute('aria-label');
      const authenticatedIdentity = label?.match(/\(([^()\s]+@[^()\s]+)\)\s*$/u)?.[1];
      yield* loginFailures({ snapshot, site: 'Gmail' }).expectIdentity(
        expectedIdentity,
        authenticatedIdentity,
      );
    }),
};
