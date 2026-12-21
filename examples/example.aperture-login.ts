import * as Effect from 'effect/Effect';
import { Bitwarden, Sops } from '@aperture-login/sdk';
import { defineConfig, login, snapshot } from '@aperture-login/sdk/config';
import * as Example from './example.scenario.ts';

export default defineConfig(
  Effect.gen(function* () {
    // Providers combine freely: each value names the provider it comes from.
    const bitwarden = yield* Bitwarden.fromEnv();
    const secrets = yield* Sops.fromFile(new URL('./example.sops.yaml', import.meta.url));

    return {
      aperture: {
        baseUrl: 'https://aperture.example.com',
        token: secrets.secret('aperture.token'),
      },
      snapshots: [
        snapshot({
          name: 'example',
          renewEvery: '14 days',
          tags: {
            service: 'example',
          },
          logins: [
            login({
              credentials: bitwarden.login('exact-item-id-or-unique-name'),
              expectedIdentity: 'first@example.com',
              scenario: Example.login,
            }),
            login({
              // Segments, because the key contains dots.
              credentials: secrets.login(['accounts', 'second@example.com']),
              expectedIdentity: 'second@example.com',
              scenario: Example.login,
            }),
          ],
        }),
      ],
    };
  }),
);
