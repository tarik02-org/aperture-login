import * as Effect from 'effect/Effect';

import type { CredentialError } from '../credentials/error.ts';
import type { LoginSource } from '../credentials/type.ts';

/**
 * Where a login may be filled, matched against the page's URL the way Bitwarden matches its
 * URIs: `domain` (same registrable domain), `host` (same host and port), `starts-with`, `exact`,
 * `regex`, or `never`.
 */
export interface OriginRule {
  readonly uri: string;
  readonly match: 'domain' | 'host' | 'starts-with' | 'exact' | 'regex' | 'never';
}

/** A login the MCP server may fill, described without its secrets. */
export interface AutofillLogin {
  /** Stable id the agent names it by. */
  readonly id: string;
  readonly name: string;
  readonly origins: ReadonlyArray<OriginRule>;
  /** Folder and collection names, for policies; empty when the source has none. */
  readonly folder: string | null;
  readonly collections: ReadonlyArray<string>;
  /** Plain-text custom fields, for policies; hidden fields are left out. */
  readonly fields: Readonly<Record<string, string>>;
  /** Whether the login has a TOTP; `null` when the source cannot tell without reading secrets. */
  readonly hasOneTimeCode: boolean | null;
  readonly credentials: LoginSource;
}

/** Resolves the logins it offers when the MCP server first needs them. */
export type AutofillSource = Effect.Effect<ReadonlyArray<AutofillLogin>, CredentialError>;

/** What the agent asked for. */
export type AutofillAction = 'fill' | 'one-time-code' | 'sign-in';

export interface AutofillRequest {
  readonly action: AutofillAction;
  /** Whether the agent asked to submit the form after filling it. */
  readonly submit: boolean;
  /** The login, without its credentials; for `sign-in`, the snapshot's name stands in. */
  readonly login: Omit<AutofillLogin, 'credentials'>;
  readonly page: { readonly url: string; readonly origin: string };
  readonly session: {
    readonly id: string;
    readonly label: string | null;
    readonly workspaceId: string | null;
    readonly tags: Readonly<Record<string, string>>;
  };
}

export type AutofillDecision = 'allow' | 'deny' | 'confirm';

/** Decides each request that passed the fixed rules; it can only narrow, never widen them. */
export type AutofillPolicy = (request: AutofillRequest) => Effect.Effect<AutofillDecision>;

export interface AutofillConfig {
  readonly logins: ReadonlyArray<AutofillSource>;
  /** The sessions the server may touch: all of the given conditions must hold. */
  readonly sessions: {
    readonly workspaceId?: string;
    readonly tags?: Readonly<Record<string, string>>;
  };
  /** Host patterns never filled, whatever a login allows: `*` matches any run of characters. */
  readonly denyOrigins?: ReadonlyArray<string>;
  /** Whether TOTP codes may be filled; `'confirm'` asks the person each time. Defaults to `'allowed'`. */
  readonly oneTimeCodes?: 'never' | 'allowed' | 'confirm';
  /** Snapshots whose scenarios `sign_in` may run in a session; none by default. */
  readonly signIn?: ReadonlyArray<string>;
  /** Every request is logged (`aperture-login mcp --log-format`, `--log-level`) on stderr. */
  readonly policy?: AutofillPolicy;
}

export interface LoginOptions {
  readonly id: string;
  readonly name?: string;
  /** Origins it may be filled on, e.g. `'https://app.example.com'`; each matches its host. */
  readonly origins: ReadonlyArray<string | OriginRule>;
  readonly credentials: LoginSource;
  readonly fields?: Readonly<Record<string, string>>;
}

/** One login from any credential provider, offered for autofill on the given origins. */
export const login = (options: LoginOptions): AutofillSource =>
  Effect.succeed([
    {
      id: options.id,
      name: options.name ?? options.id,
      origins: options.origins.map((origin) =>
        typeof origin === 'string' ? { uri: origin, match: 'host' } : origin,
      ),
      folder: null,
      collections: [],
      fields: options.fields ?? {},
      hasOneTimeCode: null,
      credentials: options.credentials,
    },
  ]);
