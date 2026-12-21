import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Redacted from 'effect/Redacted';
import * as Schema from 'effect/Schema';

import { firstOf, ifAppears } from '@aperture-login/sdk/page';
import type { LoginScenario } from '@aperture-login/sdk/scenario';
import { loginFailures } from '@aperture-login/sdk/scenario/error';

const site = 'Reddit';

/** `/api/me.json` answers a signed-in browser with the account, and a signed-out one with an empty object. */
const MeSchema = Schema.Struct({
  data: Schema.optional(Schema.Struct({ name: Schema.String })),
});

const decodeMe = Schema.decodeUnknownOption(MeSchema);

/**
 * Signs in with a username and password, and an authenticator code when the account asks for one. The login form
 * lives in open shadow roots, which Playwright's CSS locators pierce.
 *
 * It signs in at old.reddit.com: www.reddit.com/login answers a datacenter or proxy address with a reCAPTCHA wall
 * before the form, while old.reddit.com serves the same form without one. The session cookies are set for
 * `.reddit.com`, so they hold for www as well.
 */
export const login: LoginScenario = {
  authenticate: ({ snapshot, page, credentials, oneTimeCode }) =>
    Effect.gen(function* authenticateReddit() {
      const username = page.locator('input[name="username"]');

      // A visit to www, even one answered with the reCAPTCHA wall, sets the cookies without which old.reddit.com refuses
      // a fresh browser as "blocked by network security". The wall sets them from its scripts, so www is given time to
      // settle; when old.reddit.com still refuses, the pair is tried again.
      const openLoginForm = Effect.gen(function* () {
        yield* page.goto('https://www.reddit.com/', { waitUntil: 'load' });
        yield* ifAppears(page.waitForLoadState('networkidle', { timeout: 10_000 }));
        yield* page.goto('https://old.reddit.com/login/', { waitUntil: 'domcontentloaded' });
        yield* username.waitFor({ state: 'visible', timeout: 15_000 });
      });
      yield* openLoginForm.pipe(Effect.retry({ times: 2 }));

      // The fields are web components that read what is typed only once Reddit's scripts have upgraded them; filled
      // before that, they show the text and submit nothing, which Reddit answers as a wrong password.
      yield* ifAppears(page.waitForLoadState('networkidle', { timeout: 15_000 }));
      yield* username.pressSequentially(credentials.username, { delay: 40 });
      yield* page
        .locator('input[name="password"]')
        .pressSequentially(Redacted.value(credentials.password), { delay: 40 });
      yield* page.getByRole('button', { name: 'Log In', exact: true }).click();

      // Reddit asks for a code only when the account has two-factor authentication on.
      const codeField = page.locator('input[name="appOtp"]');
      yield* ifAppears(codeField.waitFor({ state: 'visible', timeout: 10_000 }));
      if (yield* codeField.isVisible()) {
        yield* codeField.fill(yield* oneTimeCode);
        yield* page.getByRole('button', { name: 'Check code' }).first().click();
      }

      // Reddit answers a rejected login in place, so its message is waited for alongside the redirect.
      const rejection = page.getByText('Invalid username or password', { exact: false }).first();
      const failures = loginFailures({ snapshot, site });
      const outcome = yield* firstOf({
        signedIn: page.waitForURL(
          (url) => url.hostname.endsWith('reddit.com') && !url.pathname.startsWith('/login'),
          { timeout: 60_000 },
        ),
        rejected: rejection.waitFor({ state: 'visible', timeout: 60_000 }),
      }).pipe(Effect.catchTag('PlaywrightError', failures.stalled(page, 'password')));
      if (outcome === 'rejected') {
        return yield* failures.rejected('password');
      }
    }),
  validate: ({ snapshot, expectedIdentity, page }) =>
    Effect.gen(function* validateReddit() {
      const me = yield* page.evaluate(() =>
        fetch('/api/me.json', { credentials: 'include' }).then((response) => response.json()),
      );
      const authenticatedIdentity = Option.getOrUndefined(decodeMe(me))?.data?.name;
      yield* loginFailures({ snapshot, site }).expectIdentity(
        expectedIdentity,
        authenticatedIdentity,
      );
    }),
};
