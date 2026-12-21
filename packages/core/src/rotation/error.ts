import * as Schema from 'effect/Schema';

import type { RefreshError } from '../refresh/error.ts';
import type { UserInputError } from '@aperture-login/sdk/scenario/error';

export class MissingRotationError extends Schema.TaggedError<
  MissingRotationError,
  { readonly brand: unique symbol }
>()('MissingRotationError', {
  snapshot: Schema.String,
  reason: Schema.Literals(['no-rotation-scenario', 'read-only-credentials']),
}) {
  override get message() {
    return this.reason === 'no-rotation-scenario'
      ? `Snapshot ${this.snapshot} has no password rotation`
      : `Credentials of ${this.snapshot} are read-only`;
  }
}

export type RotateError = RefreshError | MissingRotationError | UserInputError;
