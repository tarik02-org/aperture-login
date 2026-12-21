import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import type { Authenticator, LoginScenario } from '@aperture-login/sdk/scenario';
import { loginFailures } from '@aperture-login/sdk/scenario/error';

const SessionSchema = Schema.Struct({
  user: Schema.Struct({ username: Schema.String }),
});

const decodeSession = Schema.decodeUnknownOption(SessionSchema);

const signedIn = (url: URL) => url.hostname === 'app.logz.io' && url.pathname.startsWith('/360/');

/** Signs in to Logz.io through Google; credentials and TOTP belong to the Google account. */
export const viaGoogle = (google: Authenticator): LoginScenario => ({
  authenticate: (input) =>
    Effect.gen(function* authenticateLogz() {
      const { page } = input;
      yield* page.goto('https://app.logz.io/#/login', { waitUntil: 'domcontentloaded' });
      yield* page.getByText('Sign in with Google', { exact: true }).click();
      yield* page.waitForURL((url) => url.hostname === 'accounts.google.com' || signedIn(url), {
        timeout: 60_000,
        waitUntil: 'domcontentloaded',
      });
      if (new URL(page.url()).hostname === 'accounts.google.com') {
        yield* google(input);
      }
      yield* page.waitForURL(signedIn, { timeout: 60_000, waitUntil: 'domcontentloaded' });
    }),
  validate: ({ snapshot, expectedIdentity, page }) =>
    Effect.gen(function* validateLogz() {
      yield* page.getByRole('button', { name: 'Settings', exact: true }).waitFor({
        state: 'visible',
        timeout: 60_000,
      });

      // Logz scopes its authenticated session endpoint by account, even with a valid
      // session cookie. Use the same account selector as its browser client.
      const response: unknown = yield* page.evaluate(async () => {
        const accountId =
          new URL(location.href).searchParams.get('switchToAccountId') ??
          (await cookieStore.get('logz-last-used-account-id'))?.value;
        if (accountId === undefined) {
          return null;
        }
        const session = await fetch('/session-context', {
          credentials: 'include',
          headers: { 'x-current-account-id': decodeURIComponent(accountId) },
        });
        return session.ok ? session.json() : null;
      });
      const authenticatedIdentity = Option.getOrUndefined(decodeSession(response))?.user.username;
      yield* loginFailures({ snapshot, site: 'Logz.io' }).expectIdentity(
        expectedIdentity,
        authenticatedIdentity,
      );
    }),
});
