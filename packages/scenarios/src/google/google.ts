import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';

import { describePage } from '@aperture-login/sdk/page';
import type { Authenticator } from '@aperture-login/sdk/scenario';
import { loginFailures } from '@aperture-login/sdk/scenario/error';

/** Completes Google's sign-in page, preserving the caller's Gmail or OAuth redirect. */
export const authenticate: Authenticator = ({ snapshot, page, credentials, oneTimeCode }) =>
  Effect.gen(function* runGoogleAuthentication() {
    const failures = loginFailures({ snapshot, site: 'Google' });
    const email = page.locator('#identifierId');
    const password = page.locator('input[name="Passwd"]');
    const codeField = page.locator('#totpPin');
    const authenticator = page.getByRole('link', {
      name: 'Get a verification code from the Google Authenticator app',
      exact: true,
    });
    const anotherWay = page.getByText('Try another way', { exact: true });
    const next = page.getByRole('button', { name: 'Next', exact: true });
    let emailSubmitted = false;
    let passwordSubmitted = false;
    let codeSubmitted = false;
    let accountSelected = false;
    let anotherAccountSelected = false;
    let authenticatorSelected = false;
    let anotherWaySelected = false;
    let consentSubmitted = false;
    let robotCheckClicked = false;
    let robotCheckSubmitted = false;

    // Google can offer a device notification before the authenticator, or skip credentials
    // entirely when an earlier scenario signed this account in to the same browser profile.
    for (let attempt = 0; attempt < 180; attempt += 1) {
      const url = new URL(page.url());
      if (url.hostname !== 'accounts.google.com') {
        return;
      }
      // Google's final answer to a sign-in it distrusts, such as an automated browser or a flagged address.
      if (url.pathname.endsWith('/signin/rejected')) {
        return yield* failures.challenge('other', yield* describePage(page, 300));
      }

      // Google asks unfamiliar browsers to tick reCAPTCHA's "I'm not a robot" after the email. On a trusted
      // address the tick passes alone; "Try another way" here ends in a rejection instead.
      if (url.pathname.includes('/challenge/recaptcha')) {
        const robotCheck = page
          .locator('iframe[title="reCAPTCHA"]')
          .contentFrame()
          .locator('#recaptcha-anchor');
        if (yield* page.locator('iframe[src*="recaptcha"][title*="challenge"]').isVisible()) {
          return yield* failures.challenge('captcha', 'an image challenge after the email');
        }
        if (!robotCheckClicked && (yield* robotCheck.isVisible())) {
          yield* robotCheck.click();
          robotCheckClicked = true;
        } else if (
          robotCheckClicked &&
          !robotCheckSubmitted &&
          (yield* robotCheck.getAttribute('aria-checked', { timeout: 5_000 }).pipe(
            Effect.map((checked) => checked === 'true'),
            Effect.catchTag('PlaywrightError', () => Effect.succeed(false)),
          ))
        ) {
          yield* next.click();
          robotCheckSubmitted = true;
        }
        yield* Effect.sleep('500 millis');
        continue;
      }

      if (!emailSubmitted && (yield* email.isVisible())) {
        yield* email.fill(credentials.username);
        yield* next.click();
        emailSubmitted = true;
      } else if (!passwordSubmitted && (yield* password.isVisible())) {
        yield* password.fill(Redacted.value(credentials.password));
        yield* next.click();
        passwordSubmitted = true;
      } else if (!codeSubmitted && (yield* codeField.isVisible())) {
        yield* codeField.fill(yield* oneTimeCode);
        yield* next.click();
        codeSubmitted = true;
      } else if (!authenticatorSelected && (yield* authenticator.isVisible())) {
        yield* authenticator.click();
        authenticatorSelected = true;
      } else if (!anotherWaySelected && (yield* anotherWay.isVisible())) {
        yield* anotherWay.click();
        anotherWaySelected = true;
      } else if (url.pathname.toLowerCase().includes('accountchooser')) {
        const account = page.locator(`[data-identifier=${JSON.stringify(credentials.username)}]`);
        const anotherAccount = page.getByText('Use another account', { exact: true });
        if (!accountSelected && (yield* account.isVisible())) {
          yield* account.click();
          accountSelected = true;
        } else if (
          !accountSelected &&
          !anotherAccountSelected &&
          (yield* anotherAccount.isVisible())
        ) {
          yield* anotherAccount.click();
          anotherAccountSelected = true;
        }
      } else if (url.pathname.startsWith('/signin/oauth/')) {
        const consent = page.getByRole('button', { name: 'Continue', exact: true });
        if (!consentSubmitted && (yield* consent.isVisible())) {
          yield* consent.click();
          consentSubmitted = true;
        }
      }

      yield* Effect.sleep('500 millis');
    }

    // Three minutes of pages that none of the steps above recognise: an unknown Google challenge.
    return yield* failures.stalled(page, 'Google sign-in')();
  });
