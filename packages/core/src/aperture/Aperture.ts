import type {
  ProxyConfig,
  Session as SessionSchema,
  Snapshot as SnapshotSchema,
} from '@aperture-browser/control-api';
import * as Context from 'effect/Context';
import type * as Effect from 'effect/Effect';

import type { ApertureError } from './error.ts';

export type Session = typeof SessionSchema.Type;
export type Snapshot = typeof SnapshotSchema.Type;

export interface CreateSessionInput {
  readonly label: string;
  readonly tags: Readonly<Record<string, string>>;
  readonly proxy?: ProxyConfig;
  /** In place of the config's workspace. */
  readonly workspaceId?: string | undefined;
}

export interface TakeSnapshotInput {
  readonly name: string;
  readonly tags: Readonly<Record<string, string>>;
  /** The snapshot the new one takes the place of. */
  readonly replaces?: string;
}

export interface CdpEndpoint {
  readonly webSocketUrl: string;
  /** The session's routes take the API token; the WebSocket URL carries no credential of its own. */
  readonly headers: Readonly<Record<string, string>>;
}

/** The Aperture control plane a config points at; `workspaceId` arguments replace the config's workspace. */
export class Aperture extends Context.Service<
  Aperture,
  {
    readonly listSnapshots: (
      workspaceId?: string,
    ) => Effect.Effect<ReadonlyArray<Snapshot>, ApertureError>;
    readonly findSnapshot: (
      name: string,
      workspaceId?: string,
    ) => Effect.Effect<Snapshot | undefined, ApertureError>;
    readonly getSession: (sessionId: string) => Effect.Effect<Session, ApertureError>;
    readonly createSession: (input: CreateSessionInput) => Effect.Effect<Session, ApertureError>;
    readonly waitUntilRunning: (sessionId: string) => Effect.Effect<Session, ApertureError>;
    /** Resumes `sessionId` when it is suspended, then waits until it runs. */
    readonly resumeSession: (sessionId: string) => Effect.Effect<Session, ApertureError>;
    readonly getCdpEndpoint: (session: Session) => Effect.Effect<CdpEndpoint, ApertureError>;
    readonly suspendSession: (sessionId: string) => Effect.Effect<void, ApertureError>;
    readonly takeSnapshot: (
      sessionId: string,
      input: TakeSnapshotInput,
    ) => Effect.Effect<Snapshot, ApertureError>;
    readonly deleteSession: (sessionId: string) => Effect.Effect<void, ApertureError>;
  }
>()('aperture-login/aperture/Aperture') {}
