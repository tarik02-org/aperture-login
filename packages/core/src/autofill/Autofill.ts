import type { OriginRule } from '@aperture-login/sdk/autofill';
import type { CredentialError } from '@aperture-login/sdk/credentials/error';
import * as Context from 'effect/Context';
import type * as Effect from 'effect/Effect';

import type { AutofillError, ConfirmationPending } from './error.ts';

/** A login as the agent sees it: never its credentials. */
export interface ListedLogin {
  readonly id: string;
  readonly name: string;
  readonly origins: ReadonlyArray<OriginRule>;
  readonly folder: string | null;
  readonly hasOneTimeCode: boolean | null;
}

export interface FillInput {
  readonly session: string;
  /** The login's id; left out, the one login matching the page is used. */
  readonly login?: string;
  /** A tab's index, or text its URL contains; left out, the visible tab. */
  readonly tab?: string;
  readonly submit: boolean;
}

export interface SignInInput {
  readonly session: string;
  readonly snapshot: string;
}

export interface ConfirmationRequest {
  readonly question: string;
  /** Identifies the request, so an answer is only ever applied to the request it was given for. */
  readonly fingerprint: string;
}

/**
 * Asks the person running the agent: `false` when they decline or cannot be asked, or
 * `ConfirmationPending` when the client asks between two calls and the answer comes with the next.
 */
export type Confirm = (request: ConfirmationRequest) => Effect.Effect<boolean, ConfirmationPending>;

/** Fills credentials into Aperture sessions for an agent, within what the config allows. */
export class Autofill extends Context.Service<
  Autofill,
  {
    readonly listLogins: (
      url?: string,
    ) => Effect.Effect<ReadonlyArray<ListedLogin>, CredentialError>;
    readonly fillLogin: (
      input: FillInput,
      confirm: Confirm,
    ) => Effect.Effect<
      { readonly login: string; readonly url: string; readonly filled: ReadonlyArray<string> },
      AutofillError
    >;
    readonly fillOneTimeCode: (
      input: FillInput,
      confirm: Confirm,
    ) => Effect.Effect<{ readonly login: string; readonly url: string }, AutofillError>;
    readonly signIn: (input: SignInInput, confirm: Confirm) => Effect.Effect<void, AutofillError>;
  }
>()('aperture-login/autofill/Autofill') {}
