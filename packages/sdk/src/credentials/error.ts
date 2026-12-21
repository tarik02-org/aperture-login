import * as PlatformError from 'effect/PlatformError';
import * as Schema from 'effect/Schema';
import * as Terminal from 'effect/Terminal';

export class CredentialError extends Schema.TaggedError<
  CredentialError,
  { readonly brand: unique symbol }
>()('CredentialError', {
  // `Bitwarden`, `SOPS`, `Proxyhub`, or a config's own provider.
  provider: Schema.String,
  // An item id, name, or "vault"; never a secret value.
  reference: Schema.String,
  reason: Schema.Literals([
    'unavailable',
    'unauthenticated',
    'locked',
    'not-found',
    'ambiguous',
    'missing-field',
    'command-failed',
    'invalid-response',
    'invalid-configuration',
  ]),
  /**
   * What the provider's own tool said, e.g. `bw`'s or `sops`'s error output, with every secret
   * value it was given masked. Shown as detail, kept out of `message`.
   */
  detail: Schema.optionalKey(Schema.String),
  cause: Schema.optionalKey(
    Schema.Union([
      Schema.instanceOf(PlatformError.PlatformError),
      // A file URL that names no file: a config's mistake, kept with its message.
      Schema.instanceOf(PlatformError.BadArgument),
      Schema.instanceOf(Schema.SchemaError),
      Schema.instanceOf(Terminal.QuitError),
    ]),
  ),
}) {
  override get message() {
    return `${this.provider} could not provide ${this.reference}: ${this.reason}`;
  }
}
