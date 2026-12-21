import * as Schema from 'effect/Schema';

/** A batch command's summary failure; the entries' own failures are reported as they happen. */
export class RefreshBatchError extends Schema.TaggedError<
  RefreshBatchError,
  { readonly brand: unique symbol }
>()('RefreshBatchError', {
  operation: Schema.Literals(['refresh', 'renewal', 'rotation', 'sign-in']),
  failures: Schema.Int,
}) {
  override get message() {
    return `${this.failures} ${this.operation}(s) failed`;
  }
}

export class UnknownSnapshotError extends Schema.TaggedError<
  UnknownSnapshotError,
  { readonly brand: unique symbol }
>()('UnknownSnapshotError', {
  snapshot: Schema.String,
  available: Schema.Array(Schema.String),
}) {
  override get message() {
    return `The config has no snapshot named ${this.snapshot}`;
  }
}

export class AutofillNotConfiguredError extends Schema.TaggedError<
  AutofillNotConfiguredError,
  { readonly brand: unique symbol }
>()('AutofillNotConfiguredError', { path: Schema.String }) {
  override get message() {
    return 'The config has no autofill section, so the MCP server has nothing to offer';
  }
}

export class McpTokenError extends Schema.TaggedError<
  McpTokenError,
  { readonly brand: unique symbol }
>()('McpTokenError', { reason: Schema.Literals(['missing', 'too-short']) }) {
  override get message() {
    return this.reason === 'missing'
      ? 'mcp --http needs a bearer token in APERTURE_LOGIN_MCP_TOKENS'
      : 'Every token in APERTURE_LOGIN_MCP_TOKENS needs at least 32 characters';
  }
}
