import * as Schema from 'effect/Schema';

/** A control API call that failed: the route's own error, or the request or its answer. */
export class ApertureRequestError extends Schema.TaggedError<
  ApertureRequestError,
  { readonly brand: unique symbol }
>()('ApertureRequestError', {
  operation: Schema.String,
  // The `_tag` of the route's error, or `HttpClientError` / `SchemaError` when no answer was understood.
  reason: Schema.String,
  // What the server or the client said; shown as detail, kept out of `message`.
  detail: Schema.String,
  // The control API client's own error; its union differs per route.
  cause: Schema.Defect(),
}) {
  override get message() {
    return `Aperture could not ${this.operation}: ${this.reason}`;
  }
}

export class ApertureSessionError extends Schema.TaggedError<
  ApertureSessionError,
  { readonly brand: unique symbol }
>()('ApertureSessionError', {
  sessionId: Schema.String,
  reason: Schema.Literals(['failed', 'gone', 'timeout', 'no-cdp']),
  failure: Schema.optional(Schema.String),
}) {
  override get message() {
    const failure = this.failure === undefined ? '' : ` (${this.failure})`;
    return `Session ${this.sessionId} is unavailable: ${this.reason}${failure}`;
  }
}

export type ApertureError = ApertureRequestError | ApertureSessionError;
