import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';

import type { PasswordRotation } from '@aperture-login/sdk/scenario';
import { loginFailures } from '@aperture-login/sdk/scenario/error';
import { verifyIdentity } from './identity.ts';
import { signIn, site } from './sign-in.ts';

// Uses the forgot-password email, which works whether or not the password has expired;
// the person running the CLI pastes the link from that email.
export const rotatePassword: PasswordRotation = (input) =>
  Effect.gen(function* runAtlassianPasswordRotation() {
    const { snapshot, expectedIdentity, page, credentials, askUser, replacePassword } = input;
    const failures = loginFailures({ snapshot, site });
    const stalled = (step: string) => failures.stalled(page, step);

    yield* page.goto('https://id.atlassian.com/login/resetpassword', {
      waitUntil: 'domcontentloaded',
    });
    const email = page.locator('input[name="email"]:visible');
    yield* email
      .waitFor({ state: 'visible', timeout: 30_000 })
      .pipe(Effect.catchTag('PlaywrightError', stalled('reset request')));
    yield* email.fill(credentials.username);
    yield* page.locator('#reset-password-email-submit').click();
    yield* email
      .waitFor({ state: 'hidden', timeout: 30_000 })
      .pipe(Effect.catchTag('PlaywrightError', stalled('reset request')));

    const link = yield* askUser(
      `Paste the Atlassian password reset link sent to ${credentials.username}`,
      (answer) =>
        URL.canParse(answer) ? undefined : 'Paste the whole link, starting with https://',
    );
    yield* page.goto(link, { waitUntil: 'domcontentloaded' });

    // Both fields and the button must be there before the new password is stored anywhere.
    const fields = page.locator('input[type="password"]:visible');
    const submit = page.locator('button[type="submit"]:visible').first();
    yield* Effect.all([
      fields.first().waitFor({ state: 'visible', timeout: 30_000 }),
      submit.waitFor({ state: 'visible', timeout: 30_000 }),
    ]).pipe(Effect.catchTag('PlaywrightError', stalled('new password form')));
    const passwordFields = yield* fields.all();
    for (const field of passwordFields) {
      if ((yield* field.getAttribute('autocomplete')) === 'current-password') {
        return yield* failures.other(
          `asks ${expectedIdentity} for the current password in the new password form, which this scenario does not fill`,
        );
      }
    }

    const newPassword = yield* replacePassword;
    for (const field of passwordFields) {
      yield* field.fill(Redacted.value(newPassword));
    }
    yield* submit.click();
    yield* fields
      .first()
      .waitFor({ state: 'hidden', timeout: 30_000 })
      .pipe(
        Effect.catchTag(
          'PlaywrightError',
          stalled('new password (stored already; the previous one is in the item history)'),
        ),
      );

    // Signing in again proves Atlassian took the password that was stored.
    const verifyInput = { ...input, credentials: { ...credentials, password: newPassword } };
    if ((yield* signIn(verifyInput)) === 'password-expired') {
      return yield* failures.passwordExpired();
    }
    yield* verifyIdentity(verifyInput);
  });
