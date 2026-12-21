import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Redacted from 'effect/Redacted';
import * as Schema from 'effect/Schema';

import { firstOf, poll } from '@aperture-login/sdk/page';
import type { LoginScenario } from '@aperture-login/sdk/scenario';
import { loginFailures } from '@aperture-login/sdk/scenario/error';

const site = 'Home Assistant';

const UserSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.NullOr(Schema.String),
});

const decodeUser = Schema.decodeUnknownOption(UserSchema);

/**
 * Signs in to a Home Assistant server with a password and optional authenticator code.
 * `expectedIdentity` is the profile's display name or user ID, rather than the login username.
 */
export const login = (serverUrl: string): LoginScenario => ({
  authenticate: ({ snapshot, page, credentials, oneTimeCode }) =>
    Effect.gen(function* authenticateHomeAssistant() {
      const server = new URL(serverUrl);
      yield* page.goto(server.origin, { waitUntil: 'domcontentloaded' });

      // Playwright pierces the open shadow roots of Home Assistant's form controls.
      const username = page.locator('input[name="username"]');
      yield* username.waitFor({ state: 'visible', timeout: 30_000 });
      yield* username.fill(credentials.username);
      yield* page.locator('input[name="password"]').fill(Redacted.value(credentials.password));

      // Without this, Home Assistant keeps its refresh token only for the current browser session.
      if (!(yield* page.getByRole('checkbox').isChecked())) {
        yield* page.locator('ha-auth-flow ha-checkbox').click();
      }
      const submit = page.locator('ha-auth-flow .action ha-button');
      yield* submit.click();

      const codeField = page.locator('input[name="code"]');
      const rejection = page.locator('ha-auth-flow ha-alert[alert-type="error"]').first();
      const signedIn = () =>
        page.waitForURL(
          (url) => url.origin === server.origin && !url.pathname.startsWith('/auth/'),
          { timeout: 60_000, waitUntil: 'domcontentloaded' },
        );
      const failures = loginFailures({ snapshot, site });
      const rejected = rejection.waitFor({ state: 'visible', timeout: 60_000 });
      const outcome = yield* firstOf({
        codeRequested: codeField.waitFor({ state: 'visible', timeout: 60_000 }),
        rejected,
        signedIn: signedIn(),
      }).pipe(Effect.catchTag('PlaywrightError', failures.stalled(page, 'password')));

      if (outcome === 'rejected') {
        return yield* failures.rejected('password');
      }
      if (outcome === 'codeRequested') {
        yield* codeField.fill(yield* oneTimeCode);
        yield* submit.click();
        const verified = yield* firstOf({ signedIn: signedIn(), rejected }).pipe(
          Effect.catchTag('PlaywrightError', failures.stalled(page, 'one-time code')),
        );
        if (verified === 'rejected') {
          return yield* failures.rejected('one-time-code');
        }
      }
    }),
  validate: ({ snapshot, expectedIdentity, page }) =>
    Effect.gen(function* validateHomeAssistant() {
      const failures = loginFailures({ snapshot, site });
      // The frontend populates hass.user from the authenticated auth/current_user WebSocket response.
      // A redirect alone can succeed before that connection has authenticated.
      yield* page.locator('home-assistant').waitFor({ state: 'attached', timeout: 30_000 });
      const user = yield* poll(
        page
          .evaluate(
            () =>
              document.querySelector<HTMLElement & { hass?: { user?: unknown } }>('home-assistant')
                ?.hass?.user,
          )
          .pipe(Effect.map(decodeUser)),
        { every: '1 second', times: 30 },
      );
      if (Option.isNone(user)) {
        return yield* failures.stalled(page, 'loading the signed-in user')();
      }
      const { id, name } = user.value;
      // expectedIdentity is the user's id or display name, both matched exactly.
      if (id !== expectedIdentity && name !== expectedIdentity) {
        return yield* failures.identityMismatch(expectedIdentity, name ?? id);
      }
    }),
});
