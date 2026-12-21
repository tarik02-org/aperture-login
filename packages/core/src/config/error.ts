import * as Schema from 'effect/Schema';

export class RegistryBuildError extends Schema.TaggedError<
  RegistryBuildError,
  { readonly brand: unique symbol }
>()('RegistryBuildError', {
  path: Schema.String,
  // The config's own effect failed with an error of its own making.
  cause: Schema.Defect(),
}) {
  override get message() {
    return `Config failed while building: ${this.path}`;
  }
}

export class RegistryDecodeError extends Schema.TaggedError<
  RegistryDecodeError,
  { readonly brand: unique symbol }
>()('RegistryDecodeError', { path: Schema.String, cause: Schema.instanceOf(Schema.SchemaError) }) {
  override get message() {
    return `Invalid config shape: ${this.path}`;
  }
}

export class RegistryValidationError extends Schema.TaggedError<
  RegistryValidationError,
  { readonly brand: unique symbol }
>()('RegistryValidationError', {
  snapshot: Schema.String,
  reason: Schema.Literals(['invalid-renewal-interval', 'duplicate-name']),
}) {
  override get message() {
    return `Invalid snapshot ${this.snapshot}: ${this.reason}`;
  }
}
