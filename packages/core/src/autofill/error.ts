import * as Schema from 'effect/Schema';

import type { RefreshError } from '../refresh/error.ts';

/** A fixed rule, the config's policy, or the person asked refused the request. */
export class AutofillRefusedError extends Schema.TaggedError<
  AutofillRefusedError,
  { readonly brand: unique symbol }
>()('AutofillRefusedError', {
  decidedBy: Schema.Literals(['rule', 'policy', 'person']),
  reason: Schema.String,
}) {
  override get message() {
    return `Refused by ${this.decidedBy}: ${this.reason}`;
  }
}

/** The request names something that is not there, or not unambiguously. */
export class AutofillTargetError extends Schema.TaggedError<
  AutofillTargetError,
  { readonly brand: unique symbol }
>()('AutofillTargetError', {
  reason: Schema.Literals([
    'session-not-running',
    'no-tab',
    'ambiguous-tab',
    'no-login',
    'ambiguous-login',
    'unknown-login',
    'unknown-snapshot',
    'no-one-time-code',
  ]),
  detail: Schema.String,
}) {
  override get message() {
    return `${this.reason}: ${this.detail}`;
  }
}

/** The page has no field to fill, or it changed while being filled. */
export class AutofillFieldError extends Schema.TaggedError<
  AutofillFieldError,
  { readonly brand: unique symbol }
>()('AutofillFieldError', {
  reason: Schema.Literals(['no-fields', 'page-changed']),
  url: Schema.String,
  /** What Playwright said when the field could not be read or filled. */
  detail: Schema.optionalKey(Schema.String),
}) {
  override get message() {
    return this.reason === 'no-fields'
      ? `No field to fill on ${this.url}`
      : `The page navigated away from ${this.url} while it was filled`;
  }
}

/**
 * The person has to be asked before the request can go on, and the client asks between two calls
 * (MCP's multi round-trip requests): the client sends the answer back with `token`.
 */
export class ConfirmationPending extends Schema.TaggedError<
  ConfirmationPending,
  { readonly brand: unique symbol }
>()('ConfirmationPending', {
  token: Schema.String,
  question: Schema.String,
}) {
  override get message() {
    return `Waiting for the person to answer: ${this.question}`;
  }
}

export type AutofillError =
  | AutofillRefusedError
  | ConfirmationPending
  | AutofillTargetError
  | AutofillFieldError
  | RefreshError;
