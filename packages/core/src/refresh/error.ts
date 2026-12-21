import * as Schema from 'effect/Schema';
import type { Playwright } from 'effect-playwright';

import type { ApertureError } from '../aperture/error.ts';
import type { CredentialError } from '@aperture-login/sdk/credentials/error';
import type { LoginError, LoginTotpError } from '@aperture-login/sdk/scenario/error';

export class MissingLoginDefinitionsError extends Schema.TaggedError<
  MissingLoginDefinitionsError,
  { readonly brand: unique symbol }
>()('MissingLoginDefinitionsError', { snapshot: Schema.String }) {
  override get message() {
    return `Snapshot ${this.snapshot} has no logins`;
  }
}

export type RefreshError =
  | ApertureError
  | CredentialError
  | LoginError
  | LoginTotpError
  | Playwright.PlaywrightError
  | MissingLoginDefinitionsError;
