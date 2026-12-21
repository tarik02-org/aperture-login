import * as Schema from 'effect/Schema';

export class RegistryLoadError extends Schema.TaggedError<
  RegistryLoadError,
  { readonly brand: unique symbol }
>()('RegistryLoadError', {
  path: Schema.String,
  // Whatever loading the config's module threw: a syntax error, a missing import.
  cause: Schema.Defect(),
}) {
  override get message() {
    return `Could not load config: ${this.path}`;
  }
}

export class ConfigSelectionError extends Schema.TaggedError<
  ConfigSelectionError,
  { readonly brand: unique symbol }
>()('ConfigSelectionError', {
  reason: Schema.Literals(['not-specified', 'none-found']),
  available: Schema.Array(Schema.String),
}) {
  override get message() {
    return this.reason === 'none-found'
      ? 'No *.aperture-login.ts configs in the working directory'
      : 'No config selected';
  }
}
