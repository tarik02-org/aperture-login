import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import type { ProxySource } from '@aperture-login/sdk/proxy';
import type { LoginSource, SecretSource } from '@aperture-login/sdk/credentials/type';
import type { Authenticator, LoginValidator, PasswordRotation } from '@aperture-login/sdk/scenario';
import type { ConfigEnvironment } from '@aperture-login/sdk/config';
import type { AutofillPolicy, AutofillSource } from '@aperture-login/sdk/autofill';

// Credential and proxy sources are unresolved effects; the CLI resolves them when it needs them.
const LoginSourceSchema = Schema.declare<LoginSource>((input): input is LoginSource =>
  Effect.isEffect(input),
);
const SecretSourceSchema = Schema.declare<SecretSource>((input): input is SecretSource =>
  Effect.isEffect(input),
);
const ProxySourceSchema = Schema.declare<ProxySource>((input): input is ProxySource =>
  Effect.isEffect(input),
);

// Scenarios are functions; only that they are functions can be checked before they run.
const LoginScenarioSchema = Schema.Struct({
  authenticate: Schema.declare<Authenticator>(
    (input): input is Authenticator => typeof input === 'function',
  ),
  validate: Schema.declare<LoginValidator>(
    (input): input is LoginValidator => typeof input === 'function',
  ),
  rotate: Schema.optionalKey(
    Schema.declare<PasswordRotation>(
      (input): input is PasswordRotation => typeof input === 'function',
    ),
  ),
});

const LoginDefinitionSchema = Schema.Struct({
  credentials: LoginSourceSchema,
  expectedIdentity: Schema.String,
  scenario: LoginScenarioSchema,
});

export const SnapshotDefinitionSchema = Schema.Struct({
  name: Schema.NonEmptyString,
  logins: Schema.Array(LoginDefinitionSchema),
  renewEvery: Schema.DurationFromString,
  proxy: Schema.optionalKey(ProxySourceSchema),
  tags: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  workspaceId: Schema.optionalKey(Schema.String),
});

const AutofillSourceSchema = Schema.declare<AutofillSource>((input): input is AutofillSource =>
  Effect.isEffect(input),
);

export const AutofillConfigSchema = Schema.Struct({
  logins: Schema.Array(AutofillSourceSchema),
  sessions: Schema.Struct({
    workspaceId: Schema.optionalKey(Schema.String),
    tags: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  }),
  denyOrigins: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
  oneTimeCodes: Schema.optionalKey(Schema.Literals(['never', 'allowed', 'confirm'])),
  signIn: Schema.optionalKey(Schema.Array(Schema.String)),
  policy: Schema.optionalKey(
    Schema.declare<AutofillPolicy>((input): input is AutofillPolicy => typeof input === 'function'),
  ),
});

export type DecodedAutofillConfig = typeof AutofillConfigSchema.Type;

export const ConfigSchema = Schema.Struct({
  aperture: Schema.Struct({
    baseUrl: Schema.String,
    token: SecretSourceSchema,
    workspaceId: Schema.optionalKey(Schema.String),
  }),
  snapshots: Schema.Array(SnapshotDefinitionSchema),
  autofill: Schema.optionalKey(AutofillConfigSchema),
});

// The default export is the effect from defineConfig; its result is decoded once it has run.
export const ConfigModuleSchema = Schema.Struct({
  default: Schema.declare<Effect.Effect<unknown, unknown, ConfigEnvironment>>(
    (input): input is Effect.Effect<unknown, unknown, ConfigEnvironment> => Effect.isEffect(input),
  ),
});

/** A snapshot as the config defined it, with its renewal interval parsed. */
export type DecodedSnapshot = typeof SnapshotDefinitionSchema.Type;
