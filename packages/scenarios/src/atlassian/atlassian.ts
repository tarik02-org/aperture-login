import * as Effect from 'effect/Effect';

import type { LoginScenario } from '@aperture-login/sdk/scenario';
import { loginFailures } from '@aperture-login/sdk/scenario/error';

import { verifyIdentity } from './identity.ts';
import { rotatePassword } from './rotate-password.ts';
import { signIn, site } from './sign-in.ts';

export const login: LoginScenario = {
  authenticate: (input) =>
    Effect.gen(function* authenticateAtlassian() {
      if ((yield* signIn(input)) === 'password-expired') {
        return yield* loginFailures({ snapshot: input.snapshot, site }).passwordExpired();
      }
    }),
  validate: verifyIdentity,
  rotate: rotatePassword,
};

// Opens each Jira site after the account login so the promoted snapshot also carries the
// sites' own session cookies, and fails when the account has no access to one of them.
export const sites = (hosts: ReadonlyArray<string>): LoginScenario => ({
  ...login,
  validate: (input) =>
    Effect.gen(function* validateAtlassianSites() {
      yield* login.validate(input);

      const { snapshot, expectedIdentity, page } = input;
      const failures = loginFailures({ snapshot, site });
      for (const host of hosts) {
        yield* page.goto(`https://${host}/jira`, { waitUntil: 'domcontentloaded' });
        yield* page
          .waitForURL((url) => url.hostname === host && !url.pathname.startsWith('/login'), {
            timeout: 30_000,
          })
          .pipe(
            // Not worth retrying: the account has no access to this site.
            Effect.catchTag('PlaywrightError', (cause) =>
              failures.other(
                `could not open ${host} for ${expectedIdentity}; ended at ${page.url()}`,
                cause,
              ),
            ),
          );
      }
    }),
});
