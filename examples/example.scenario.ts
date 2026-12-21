import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';

import type { LoginScenario } from '@aperture-login/sdk/scenario';

export const login: LoginScenario = {
  authenticate: ({ page, credentials }) =>
    Effect.gen(function* authenticateExample() {
      yield* page.goto('https://example.com/login');
      yield* page.getByLabel('Username').fill(credentials.username);
      yield* page.getByLabel('Password').fill(Redacted.value(credentials.password));
      yield* page.getByRole('button', { name: 'Sign in' }).click();
      yield* page.waitForURL('**/account/**');
    }),
  validate: ({ expectedIdentity, page }) =>
    page.getByText(expectedIdentity, { exact: true }).waitFor({ state: 'visible' }),
};
