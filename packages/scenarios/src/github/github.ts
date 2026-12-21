import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';

import { clickIfVisible, ifAppears } from '@aperture-login/sdk/page';
import type { LoginScenario } from '@aperture-login/sdk/scenario';
import { loginFailures } from '@aperture-login/sdk/scenario/error';

const site = 'GitHub';

export const login: LoginScenario = {
  authenticate: ({ page, credentials, oneTimeCode }) =>
    Effect.gen(function* authenticateGithub() {
      yield* page.goto('https://github.com/login?add_account=1', {
        waitUntil: 'domcontentloaded',
      });
      const username = page.locator('#login_field');
      if (!(yield* username.isVisible())) {
        yield* page.getByRole('button', { name: 'Sign in with a different account' }).click();
        yield* username.waitFor({ state: 'visible', timeout: 30_000 });
      }

      yield* username.fill(credentials.username);
      yield* page.locator('#password').fill(Redacted.value(credentials.password));
      yield* page.locator('input[type="submit"]').click();

      // GitHub may offer a passkey or mobile approval first; the authenticator is under "More options".
      const moreOptions = page.getByRole('button', { name: 'More options' });
      yield* ifAppears(moreOptions.waitFor({ state: 'visible', timeout: 5_000 }));
      if (yield* clickIfVisible(moreOptions)) {
        yield* page.getByRole('link', { name: 'Authenticator app' }).click();
      }

      const codeField = page.getByRole('textbox', { name: 'Enter the verification code' });
      yield* ifAppears(codeField.waitFor({ state: 'visible', timeout: 5_000 }));
      if (yield* codeField.isVisible()) {
        yield* codeField.fill(yield* oneTimeCode);
      }

      yield* page.waitForURL(
        (url) => url.hostname === 'github.com' && !url.pathname.startsWith('/sessions/'),
        { timeout: 60_000 },
      );
    }),
  validate: ({ snapshot, expectedIdentity, page }) =>
    Effect.gen(function* validateGithub() {
      yield* page.goto('https://github.com/settings/profile', { waitUntil: 'domcontentloaded' });
      const signedIn = yield* page.locator('meta[name="user-login"]').getAttribute('content');
      yield* loginFailures({ snapshot, site }).expectIdentity(expectedIdentity, signedIn);
    }),
};
