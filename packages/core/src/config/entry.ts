import type * as Duration from 'effect/Duration';

import type { LoginDefinition } from '@aperture-login/sdk/config/type';
import type { ProxySource } from '@aperture-login/sdk/proxy';

/** A validated snapshot definition, as the CLI runs it. */
export interface SnapshotEntry {
  readonly name: string;
  readonly logins: ReadonlyArray<LoginDefinition>;
  readonly renewAfter: Duration.Duration;
  readonly proxy: ProxySource | undefined;
  readonly tags: Readonly<Record<string, string>>;
  readonly workspaceId: string | undefined;
}
