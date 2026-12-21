import { ControlClient, Sessions, Snapshots } from '@aperture-browser/control-api/client';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Redacted from 'effect/Redacted';
import * as Schedule from 'effect/Schedule';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';

import type { ApertureConfig } from '@aperture-login/sdk/config/type';
import { Aperture } from './Aperture.ts';
import type { CreateSessionInput, Session, TakeSnapshotInput } from './Aperture.ts';
import { ApertureRequestError, ApertureSessionError } from './error.ts';

/** A failed control API call, as `ApertureRequestError`: the route's own error, or the request's. */
const failed =
  (operation: string) => (cause: { readonly _tag: string; readonly message: string }) =>
    Effect.fail(
      new ApertureRequestError({ operation, reason: cause._tag, detail: cause.message, cause }),
    );

// What every route can answer; each call adds its own.
const anyRoute = [
  'Unauthorized',
  'Forbidden',
  'RequestInvalid',
  'HttpClientError',
  'SchemaError',
] as const;
const sessionRoute = [...anyRoute, 'SessionNotFound'] as const;
const nodeRoute = [
  ...sessionRoute,
  'SessionHasNoNode',
  'NodeUnreachable',
  'NodeRefused',
  'NodeNotFound',
] as const;

export const makeAperture = Effect.fn('makeAperture')(function* (settings: ApertureConfig) {
  // Resolved while the layer is built, before any progress spinner can cover a vault prompt.
  const token = Redacted.value(yield* settings.token);
  const baseUrl = settings.baseUrl.replace(/\/+$/u, '');
  const control = yield* Effect.service(ControlClient).pipe(
    Effect.provide(ControlClient.layer({ baseUrl, token })),
  );
  const call = <A, E>(effect: Effect.Effect<A, E, ControlClient>) =>
    Effect.provideService(effect, ControlClient, control);

  const listSnapshots = Effect.fn('Aperture.listSnapshots')(function* (workspaceId?: string) {
    return yield* call(
      Snapshots.list.all({ query: { workspaceId: workspaceId ?? settings.workspaceId } }),
    ).pipe(Effect.catchTag(anyRoute, failed('list snapshots')));
  });

  const findSnapshot = Effect.fn('Aperture.findSnapshot')(function* (
    name: string,
    workspaceId?: string,
  ) {
    const snapshots = yield* call(
      Snapshots.list.all({ query: { name, workspaceId: workspaceId ?? settings.workspaceId } }),
    ).pipe(Effect.catchTag(anyRoute, failed(`look up snapshot "${name}"`)));
    return snapshots.find((snapshot) => snapshot.name === name);
  });

  const createSession = Effect.fn('Aperture.createSession')(function* (input: CreateSessionInput) {
    const workspaceId = input.workspaceId ?? settings.workspaceId;
    return yield* call(
      Sessions.create({
        payload: {
          label: input.label,
          tags: input.tags,
          ...(input.proxy !== undefined && { proxy: input.proxy }),
          ...(workspaceId !== undefined && { workspaceId }),
        },
      }),
    ).pipe(
      Effect.catchTag(
        [
          ...anyRoute,
          'NoNode',
          'NodeRefused',
          'SnapshotNotFound',
          'WorkspaceNotFound',
          'QuotaExceeded',
        ],
        failed('create a session'),
      ),
    );
  });

  const readSession = (sessionId: string) =>
    call(Sessions.get({ params: { id: sessionId } })).pipe(
      Effect.catchTag(sessionRoute, failed(`read session ${sessionId}`)),
    );

  const waitForState = Effect.fn('Aperture.waitForState')(function* (
    sessionId: string,
    state: 'running' | 'suspended',
  ) {
    const session = yield* readSession(sessionId).pipe(
      Effect.repeat({
        schedule: Schedule.spaced('500 millis'),
        until: ({ observedState }) =>
          observedState === state || observedState === 'failed' || observedState === 'gone',
        times: 119,
      }),
    );
    if (session.observedState === state) {
      return session;
    }
    return yield* new ApertureSessionError({
      sessionId,
      reason:
        session.observedState === 'failed' || session.observedState === 'gone'
          ? session.observedState
          : 'timeout',
      ...(session.failure !== null && { failure: session.failure }),
    });
  });

  const waitUntilRunning = Effect.fn('Aperture.waitUntilRunning')(function* (sessionId: string) {
    return yield* waitForState(sessionId, 'running');
  });

  const resumeSession = Effect.fn('Aperture.resumeSession')(function* (sessionId: string) {
    const session = yield* readSession(sessionId);
    if (session.observedState === 'suspended' || session.observedState === 'suspending') {
      yield* call(Sessions.resume({ params: { id: sessionId } })).pipe(
        Effect.catchTag([...nodeRoute, 'QuotaExceeded'], failed(`resume session ${sessionId}`)),
      );
    }
    return yield* waitForState(sessionId, 'running');
  });

  // `<path>/cdp` is the browser's WebSocket itself, ready once the session runs; it takes the API
  // token like the session's other routes.
  const getCdpEndpoint = Effect.fn('Aperture.getCdpEndpoint')(function* (session: Session) {
    if (session.path === null) {
      return yield* new ApertureSessionError({ sessionId: session.id, reason: 'no-cdp' });
    }
    return {
      webSocketUrl: `${baseUrl.replace(/^http/u, 'ws')}${session.path}/cdp`,
      headers: { authorization: `Bearer ${token}` },
    };
  });

  const suspendSession = Effect.fn('Aperture.suspendSession')(function* (sessionId: string) {
    yield* call(Sessions.suspend({ params: { id: sessionId } })).pipe(
      Effect.catchTag(nodeRoute, failed(`suspend session ${sessionId}`)),
    );
    yield* waitForState(sessionId, 'suspended');
  });

  const takeSnapshot = Effect.fn('Aperture.takeSnapshot')(function* (
    sessionId: string,
    input: TakeSnapshotInput,
  ) {
    return yield* call(
      Snapshots.take({
        params: { id: sessionId },
        payload: {
          name: input.name,
          tags: input.tags,
          ...(input.replaces !== undefined && { replaces: input.replaces }),
        },
      }),
    ).pipe(
      Effect.catchTag([...nodeRoute, 'SnapshotNotFound'], failed(`take snapshot "${input.name}"`)),
    );
  });

  const deleteSession = Effect.fn('Aperture.deleteSession')(function* (sessionId: string) {
    yield* call(Sessions.delete({ params: { id: sessionId } })).pipe(
      Effect.catchTag(nodeRoute, failed(`delete session ${sessionId}`)),
    );
  });

  return Aperture.of({
    listSnapshots,
    findSnapshot,
    getSession: readSession,
    createSession,
    waitUntilRunning,
    resumeSession,
    getCdpEndpoint,
    suspendSession,
    takeSnapshot,
    deleteSession,
  });
});

export const ApertureLive = (settings: ApertureConfig) =>
  Layer.effect(Aperture, makeAperture(settings)).pipe(Layer.provide(FetchHttpClient.layer));
