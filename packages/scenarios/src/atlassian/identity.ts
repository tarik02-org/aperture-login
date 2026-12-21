import * as Effect from 'effect/Effect';

import type { LoginValidator } from '@aperture-login/sdk/scenario';
import { loginFailures } from '@aperture-login/sdk/scenario/error';

import { site } from './sign-in.ts';

/** Checks the email the account menu shows against `expectedIdentity`. */
export const verifyIdentity: LoginValidator = ({ snapshot, expectedIdentity, page }) =>
  Effect.gen(function* verifyAtlassianIdentity() {
    const failures = loginFailures({ snapshot, site });
    yield* page.goto('https://id.atlassian.com/manage-profile/email', {
      waitUntil: 'domcontentloaded',
    });
    // The account menu button in the top bar shows the signed-in email as its text.
    const currentAccount = page.locator('header nav button:visible', { hasText: '@' }).first();
    yield* currentAccount
      .waitFor({ state: 'visible', timeout: 30_000 })
      .pipe(Effect.catchTag('PlaywrightError', failures.stalled(page, 'account menu')));
    const signedIn = (yield* currentAccount.innerText()).trim();
    yield* failures.expectIdentity(expectedIdentity, signedIn === '' ? null : signedIn);
  });
