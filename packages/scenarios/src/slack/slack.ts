import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Redacted from 'effect/Redacted';
import * as Schema from 'effect/Schema';

import { clickIfVisible, firstOf, poll } from '@aperture-login/sdk/page';
import * as UrlPath from '@aperture-login/sdk/url-path';
import type { LoginScenario } from '@aperture-login/sdk/scenario';
import { loginFailures } from '@aperture-login/sdk/scenario/error';

const site = 'Slack';

/** The web client keeps each signed-in workspace's API token in `localConfig_v2`. */
const LocalConfigSchema = Schema.fromJsonString(
  Schema.Struct({
    teams: Schema.Record(
      Schema.String,
      Schema.Struct({ token: Schema.String, url: Schema.String }),
    ),
  }),
);

const ProfileSchema = Schema.Struct({
  ok: Schema.Boolean,
  profile: Schema.optional(Schema.Struct({ email: Schema.optional(Schema.String) })),
});

const decodeLocalConfig = Schema.decodeUnknownOption(LocalConfigSchema);
const decodeProfile = Schema.decodeUnknownOption(ProfileSchema);

/**
 * Signs in to one workspace with an email and password, and an authenticator code when the account asks for one.
 * `workspace` is the subdomain (`acme` for acme.slack.com) or a full host for Enterprise Grid
 * (`acme.enterprise.slack.com`). `expectedIdentity` is the account's email.
 */
export const login = (workspace: string): LoginScenario => {
  const host = workspace.includes('.') ? workspace : `${workspace}.slack.com`;
  return {
    authenticate: ({ snapshot, page, credentials, oneTimeCode }) =>
      Effect.gen(function* authenticateSlack() {
        yield* page.goto(`https://${host}/sign_in_with_password`, {
          waitUntil: 'domcontentloaded',
        });
        const email = page.locator('#email');
        yield* email.waitFor({ state: 'visible', timeout: 30_000 });
        // The fields are React-controlled, so they are typed into rather than filled; the cookie banner overlaps the
        // form until it is dismissed.
        yield* clickIfVisible(page.getByRole('button', { name: 'Reject All Cookies' }));
        yield* email.pressSequentially(credentials.username, { delay: 20 });
        yield* page
          .locator('#password')
          .pressSequentially(Redacted.value(credentials.password), { delay: 20 });
        yield* page.locator('#signin_btn').click();

        // Slack answers the password step in place: with an error, a two-factor form, or a redirect into the client.
        const rejection = page.getByText('incorrect email address or password', { exact: false });
        // The two-factor page is recognised by its heading: its code field is one box per digit, without a name.
        const twoFactorPage = page
          .getByText('Enter your authentication code', { exact: false })
          .first();
        const codeField = page
          .locator(
            'input:visible:is([type="text"], [type="tel"], [type="number"], :not([type]), [autocomplete="one-time-code"])',
          )
          .first();
        const signedIn = (url: URL) =>
          url.hostname === 'app.slack.com' ||
          (url.hostname === host && !url.pathname.startsWith('/sign_in'));
        const failures = loginFailures({ snapshot, site });

        const afterPassword = yield* firstOf({
          rejected: rejection.first().waitFor({ state: 'visible', timeout: 30_000 }),
          codeRequested: twoFactorPage.waitFor({ state: 'visible', timeout: 30_000 }),
          signedIn: page.waitForURL(signedIn, { timeout: 30_000, waitUntil: 'commit' }),
        }).pipe(Effect.catchTag('PlaywrightError', failures.stalled(page, 'password')));

        if (afterPassword === 'rejected') {
          return yield* failures.rejected('password');
        } else if (afterPassword === 'codeRequested') {
          // Typed rather than filled: the code may be split across one box per digit that advance on input.
          yield* codeField.waitFor({ state: 'visible', timeout: 10_000 });
          yield* codeField.click();
          yield* page.keyboard.type(yield* oneTimeCode, { delay: 50 });
          // Some workspaces submit the code once the last digit is typed, others wait for Enter.
          yield* page.waitForURL(signedIn, { timeout: 5_000, waitUntil: 'commit' }).pipe(
            Effect.catchTag('PlaywrightError', (error) =>
              error.reason === 'Timeout'
                ? page.keyboard
                    .press('Enter')
                    .pipe(
                      Effect.andThen(
                        page.waitForURL(signedIn, { timeout: 30_000, waitUntil: 'commit' }),
                      ),
                    )
                : Effect.fail(error),
            ),
            Effect.catchTag('PlaywrightError', failures.stalled(page, 'one-time code')),
          );
        }

        // Signing in lands on a page offering the desktop app, which never finishes loading. The browser client stores
        // the workspace token in app.slack.com's storage, which the identity check reads.
        yield* page.goto('https://app.slack.com/client', { waitUntil: 'domcontentloaded' });
      }),
    validate: ({ snapshot, expectedIdentity, page }) =>
      Effect.gen(function* validateSlack() {
        const failures = loginFailures({ snapshot, site });
        const team = yield* poll(
          page
            .evaluate(() => localStorage.getItem('localConfig_v2'))
            .pipe(
              Effect.map((localConfig) => {
                const teams = Option.getOrUndefined(decodeLocalConfig(localConfig))?.teams ?? {};
                return Option.fromUndefinedOr(
                  Object.entries(teams).find(([, entry]) => new URL(entry.url).hostname === host),
                );
              }),
            ),
          { every: '1 second', times: 30 },
        );
        if (Option.isNone(team)) {
          return yield* failures.stalled(page, 'starting the client')();
        }
        const [teamId, { token }] = team.value;

        // The workspace host does not allow cross-origin calls; app.slack.com routes its own API calls by team.
        const profile = yield* page.evaluate(
          ({ apiUrl, apiToken }) => {
            const body = new FormData();
            body.set('token', apiToken);
            return fetch(apiUrl, { method: 'POST', body, credentials: 'include' }).then(
              (response) => response.json(),
            );
          },
          { apiUrl: UrlPath.make`/api/users.profile.get?slack_route=${teamId}`, apiToken: token },
        );
        const authenticatedIdentity = Option.getOrUndefined(decodeProfile(profile))?.profile?.email;
        yield* failures.expectIdentity(expectedIdentity, authenticatedIdentity);
      }),
  };
};
