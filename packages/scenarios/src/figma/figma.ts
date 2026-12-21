import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';

import { untilClosed } from '@aperture-login/sdk/page';
import type { Authenticator, LoginScenario } from '@aperture-login/sdk/scenario';
import { loginFailures } from '@aperture-login/sdk/scenario/error';

const site = 'Figma';

const SessionStateSchema = Schema.Struct({
  meta: Schema.Struct({
    users: Schema.Array(Schema.Struct({ email: Schema.String })),
  }),
});

const decodeSessionState = Schema.decodeUnknownOption(SessionStateSchema);

const signedIn = (url: URL) =>
  url.hostname === 'www.figma.com' &&
  !url.pathname.startsWith('/login') &&
  !url.pathname.startsWith('/finish_google_sso');

/** Signs in to Figma through Google; credentials and TOTP belong to the Google account. */
export const viaGoogle = (google: Authenticator): LoginScenario => ({
  authenticate: (input) =>
    Effect.gen(function* authenticateFigma() {
      const { snapshot, page } = input;
      yield* page.goto('https://www.figma.com/login', { waitUntil: 'domcontentloaded' });

      // Figma runs Google's sign-in in a popup and finishes the login in the opener once it closes.
      const popupFiber = yield* page
        .eventStream('popup')
        .pipe(Stream.runHead, Effect.forkChild({ startImmediately: true }));
      yield* page.getByRole('button', { name: 'Continue with Google', exact: true }).click();
      const popup = Option.flatten(
        yield* Fiber.join(popupFiber).pipe(Effect.timeoutOption('30 seconds')),
      );
      if (Option.isNone(popup)) {
        return yield* loginFailures({ snapshot, site }).other(
          'did not open the Google sign-in popup',
        );
      }

      yield* popup.value.waitForURL((url) => url.hostname === 'accounts.google.com', {
        timeout: 60_000,
        waitUntil: 'domcontentloaded',
      });
      // Figma closes the popup as soon as Google redirects back, possibly mid-check.
      yield* google({ ...input, page: popup.value }).pipe(untilClosed(popup.value));
      yield* page.waitForURL(signedIn, { timeout: 60_000, waitUntil: 'domcontentloaded' });
    }),
  validate: ({ snapshot, expectedIdentity, page }) =>
    Effect.gen(function* validateFigma() {
      const response: unknown = yield* page.evaluate(async () => {
        const state = await fetch('/api/session/state', { credentials: 'include' });
        return state.ok ? state.json() : null;
      });
      // A Figma session can hold several accounts; the expected one has to be among them.
      const emails = Option.match(decodeSessionState(response), {
        onNone: (): ReadonlyArray<string> => [],
        onSome: (state) => state.meta.users.map((user) => user.email),
      });
      const match = emails.find((email) => email.toLowerCase() === expectedIdentity.toLowerCase());
      yield* loginFailures({ snapshot, site }).expectIdentity(
        expectedIdentity,
        match ?? (emails.length === 0 ? null : emails.join(', ')),
      );
    }),
});
