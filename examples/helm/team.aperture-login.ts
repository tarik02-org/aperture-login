import * as Effect from 'effect/Effect';
import { Bitwarden, Env } from '@aperture-login/sdk';
import { defineConfig, login, snapshot } from '@aperture-login/sdk/config';
import * as GitHub from '@aperture-login/scenarios/github';

// Everything secret comes from the Secret's environment variables; this file is a ConfigMap.
export default defineConfig(
  Effect.gen(function* () {
    // `bw` writes to /data (BITWARDENCLI_APPDATA_DIR in the image), an emptyDir in the pod.
    const bitwarden = yield* Bitwarden.unattended({
      clientId: Env.secret('BW_CLIENTID'),
      clientSecret: Env.secret('BW_CLIENTSECRET'),
      password: Env.secret('BW_PASSWORD'),
    });

    return {
      aperture: {
        baseUrl: 'https://aperture.example.com',
        token: Env.secret('APERTURE_TOKEN'),
      },
      snapshots: [
        snapshot({
          name: 'github',
          renewEvery: '14 days',
          logins: [
            login({
              credentials: bitwarden.login('github-item-id'),
              expectedIdentity: 'octocat',
              scenario: GitHub.login,
            }),
          ],
        }),
      ],
      autofill: {
        sessions: { tags: { agent: 'true' } },
        logins: [bitwarden.items(Bitwarden.folder('Agents'))],
        denyOrigins: ['*.bank.example'],
        oneTimeCodes: 'confirm',
      },
    };
  }),
);
