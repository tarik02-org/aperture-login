// The barrels are what make every module of a group available to configs without listing each one.
import * as EffectModules from 'effect';
import * as EffectCli from 'effect/cli';
import * as EffectCrypto from 'effect/crypto';
import * as EffectEncoding from 'effect/encoding';
import * as EffectHttp from 'effect/http';
import * as EffectProcess from 'effect/process';
import * as Predicate from 'effect/Predicate';
import * as EffectPlaywright from 'effect-playwright';

import * as Sdk from '@aperture-login/sdk';
import * as Autofill from '@aperture-login/sdk/autofill';
import * as Bitwarden from '@aperture-login/sdk/bitwarden';
import * as Config from '@aperture-login/sdk/config';
import * as ConfigType from '@aperture-login/sdk/config/type';
import * as CredentialError from '@aperture-login/sdk/credentials/error';
import * as CredentialType from '@aperture-login/sdk/credentials/type';
import * as Proxy from '@aperture-login/sdk/proxy';
import * as Scenario from '@aperture-login/sdk/scenario';
import * as ScenarioError from '@aperture-login/sdk/scenario/error';
import * as Page from '@aperture-login/sdk/page';
import * as Sops from '@aperture-login/sdk/sops';
import * as Env from '@aperture-login/sdk/env';
import * as Literal from '@aperture-login/sdk/literal';
import * as UrlPath from '@aperture-login/sdk/url-path';
import * as AtlassianScenario from '@aperture-login/scenarios/atlassian';
import * as FigmaScenario from '@aperture-login/scenarios/figma';
import * as GithubScenario from '@aperture-login/scenarios/github';
import * as GmailScenario from '@aperture-login/scenarios/gmail';
import * as GoogleScenario from '@aperture-login/scenarios/google';
import * as HomeAssistantScenario from '@aperture-login/scenarios/home-assistant';
import * as LogzScenario from '@aperture-login/scenarios/logz';
import * as MixpanelScenario from '@aperture-login/scenarios/mixpanel';
import * as RedditScenario from '@aperture-login/scenarios/reddit';
import * as SlackScenario from '@aperture-login/scenarios/slack';
import * as YoutubeScenario from '@aperture-login/scenarios/youtube';

import type { HostModules } from './module-host.ts';

/** `group` itself and each namespace it re-exports, as `group/<Name>`. */
const group = (specifier: string, barrel: object): ReadonlyArray<readonly [string, object]> => [
  [specifier, barrel],
  ...Object.entries(barrel).flatMap(([name, value]: [string, unknown]) =>
    Predicate.isObject(value) && !Predicate.isFunction(value)
      ? [[`${specifier}/${name}`, value] as const]
      : [],
  ),
];

/**
 * What a config may import at run time: every export of `@aperture-login/sdk` and
 * `@aperture-login/scenarios` (type-only modules too, so a value added to one later reaches configs).
 */
export const hostModules: HostModules = new Map<string, object>([
  ...group('effect', EffectModules),
  ...group('effect/cli', EffectCli),
  ...group('effect/crypto', EffectCrypto),
  ...group('effect/encoding', EffectEncoding),
  ...group('effect/http', EffectHttp),
  ...group('effect/process', EffectProcess),
  ['effect-playwright', EffectPlaywright],
  ['@aperture-login/sdk', Sdk],
  ['@aperture-login/sdk/autofill', Autofill],
  ['@aperture-login/sdk/bitwarden', Bitwarden],
  ['@aperture-login/sdk/config', Config],
  ['@aperture-login/sdk/config/type', ConfigType],
  ['@aperture-login/sdk/credentials/error', CredentialError],
  ['@aperture-login/sdk/credentials/type', CredentialType],
  ['@aperture-login/sdk/proxy', Proxy],
  ['@aperture-login/sdk/scenario', Scenario],
  ['@aperture-login/sdk/scenario/error', ScenarioError],
  ['@aperture-login/sdk/page', Page],
  ['@aperture-login/sdk/sops', Sops],
  ['@aperture-login/sdk/env', Env],
  ['@aperture-login/sdk/literal', Literal],
  ['@aperture-login/sdk/url-path', UrlPath],
  ['@aperture-login/scenarios/atlassian', AtlassianScenario],
  ['@aperture-login/scenarios/figma', FigmaScenario],
  ['@aperture-login/scenarios/github', GithubScenario],
  ['@aperture-login/scenarios/gmail', GmailScenario],
  ['@aperture-login/scenarios/google', GoogleScenario],
  ['@aperture-login/scenarios/home-assistant', HomeAssistantScenario],
  ['@aperture-login/scenarios/logz', LogzScenario],
  ['@aperture-login/scenarios/mixpanel', MixpanelScenario],
  ['@aperture-login/scenarios/reddit', RedditScenario],
  ['@aperture-login/scenarios/slack', SlackScenario],
  ['@aperture-login/scenarios/youtube', YoutubeScenario],
]);
