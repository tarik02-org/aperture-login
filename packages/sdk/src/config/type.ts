import type * as Duration from 'effect/Duration';

import type { AutofillConfig } from '../autofill/autofill.ts';
import type { ProxySource } from '../proxy/proxy.ts';
import type { LoginSource, SecretSource } from '../credentials/type.ts';
import type { LoginScenario } from '../scenario/scenario.ts';

export interface LoginDefinition {
  readonly credentials: LoginSource;
  readonly expectedIdentity: string;
  /** Signs the account in; its `rotate`, when it has one, is what `aperture-login rotate` runs. */
  readonly scenario: LoginScenario;
}

export interface SnapshotDefinition {
  /** The snapshot's name in Aperture; also how the CLI selects it. */
  readonly name: string;
  readonly logins: ReadonlyArray<LoginDefinition>;
  /** How old the snapshot may get before `renew` refreshes it, e.g. `'14 days'`. */
  readonly renewEvery: `${number} ${Duration.Unit}`;
  /** Where the login session goes out from: for a site that refuses the Aperture host's own address. */
  readonly proxy?: ProxySource;
  readonly tags?: Readonly<Record<string, string>>;
  /** The workspace its session and snapshot go to, in place of the config's `aperture.workspaceId`. */
  readonly workspaceId?: string;
}

export interface ApertureConfig {
  readonly baseUrl: string;
  readonly token: SecretSource;
  /** Sessions and snapshots go to this workspace; left out, they are the token's account's own. */
  readonly workspaceId?: string;
}

export interface RegistryConfig {
  readonly aperture: ApertureConfig;
  readonly snapshots: ReadonlyArray<SnapshotDefinition>;
  /** What `aperture-login mcp` may fill into sessions; the server refuses to start without it. */
  readonly autofill?: AutofillConfig;
}
