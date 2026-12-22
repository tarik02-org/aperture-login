import * as DateTime from 'effect/DateTime';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Command from 'effect/cli/Command';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Logger from 'effect/Logger';

import packageJson from '../../package.json' with { type: 'json' };
import { ApertureLive } from '@aperture-login/core/aperture/ApertureLive';
import { AutofillLive } from '@aperture-login/core/autofill/AutofillLive';
import { resolveConfigPath } from '../config/config-file.ts';
import { loadRegistry } from '../config/loader.ts';
import { McpHttpLive, MetricsHttpLive } from '../mcp/http.ts';
import { McpStdioLive } from '../mcp/server.ts';
import { readTokens } from '../mcp/tokens.ts';
import { ReportToStderrLive } from '../ui/ReportLive.ts';

import { selectEntries } from '@aperture-login/core/config/registry';
import type { SnapshotEntry } from '@aperture-login/core/config/entry';
import { isDue } from '@aperture-login/core/refresh/due';
import { refreshEntry } from '@aperture-login/core/refresh/refresh';
import { rotateEntry } from '@aperture-login/core/rotation/rotate';
import { colors, formatInterval } from '../ui/format.ts';
import { Report } from '@aperture-login/core/report/Report';
import { signInToSession } from '@aperture-login/core/session/sign-in';
import { fetchSnapshots, runEntries, withRegistry } from './batch.ts';
import { AutofillNotConfiguredError, UnknownSnapshotError } from './error.ts';
import { encodeListing, listedSnapshot, snapshotState } from './listing.ts';
import type { SnapshotState } from './listing.ts';
import {
  allowedOriginFlag,
  configFlag,
  httpFlag,
  jsonFlag,
  logFormatFlag,
  metricsFlag,
  sessionFlag,
  snapshotArgument,
  snapshotsArgument,
  tagFlag,
} from './options.ts';

const stateLabels: Record<SnapshotState, string> = {
  current: colors.green('current'),
  due: colors.yellow('due'),
  missing: colors.red('missing'),
};

const formatAge = (createdAt: DateTime.Utc | undefined, now: DateTime.Utc): string => {
  if (createdAt === undefined) {
    return colors.dim('—');
  }
  const days = Math.floor(Duration.toDays(DateTime.distance(createdAt, now)));
  return days <= 0 ? 'today' : `${days}d ago`;
};

const warnNothingSelected = Effect.fn('warnNothingSelected')(function* (
  registry: ReadonlyArray<SnapshotEntry>,
) {
  const report = yield* Report;
  yield* report.warning(
    registry.length === 0 ? 'The config has no snapshots.' : 'No snapshots matched.',
  );
});

const list = Command.make('list', { config: configFlag, json: jsonFlag }, ({ config, json }) =>
  withRegistry(config, (registry) =>
    Effect.gen(function* () {
      const report = yield* Report;
      if (registry.length === 0 && !json) {
        return yield* report.warning('The config has no snapshots.');
      }
      const now = yield* DateTime.now;
      const snapshotOf = yield* report.step(
        'fetch snapshots from Aperture',
        fetchSnapshots(registry),
      );

      if (json) {
        return yield* report.result(
          yield* encodeListing(
            registry.map((entry) => listedSnapshot(entry, snapshotOf(entry), now)),
          ),
        );
      }

      yield* report.table(
        ['Snapshot', 'State', 'Refreshed', 'Renew after', 'Logins'],
        registry.map((entry) => {
          const snapshot = snapshotOf(entry);
          return [
            entry.name,
            stateLabels[snapshotState(entry, snapshot, now)],
            formatAge(snapshot?.createdAt, now),
            formatInterval(entry.renewAfter),
            String(entry.logins.length),
          ];
        }),
      );
    }),
  ),
).pipe(Command.withDescription('Show each snapshot of the config and whether it is due'));

const refresh = Command.make(
  'refresh',
  { config: configFlag, snapshots: snapshotsArgument, tags: tagFlag },
  ({ config, snapshots, tags }) =>
    withRegistry(config, (registry) =>
      Effect.gen(function* () {
        const selected = selectEntries(registry, snapshots, tags);
        if (selected.length === 0) {
          return yield* warnNothingSelected(registry);
        }
        yield* runEntries(selected, refreshEntry, 'refresh');
      }),
    ),
).pipe(Command.withDescription('Sign in again and replace the selected snapshots, or all of them'));

const renew = Command.make('renew', { config: configFlag }, ({ config }) =>
  withRegistry(config, (registry) =>
    Effect.gen(function* () {
      const report = yield* Report;
      if (registry.length === 0) {
        return yield* report.warning('The config has no snapshots.');
      }
      const now = yield* DateTime.now;
      const snapshotOf = yield* report.step(
        'fetch snapshots from Aperture',
        fetchSnapshots(registry),
      );
      const due = registry.filter((entry) =>
        isDue(snapshotOf(entry)?.createdAt, entry.renewAfter, now),
      );

      if (due.length === 0) {
        return yield* report.success('Nothing is due.');
      }
      yield* report.progress(
        colors.dim(`${due.length} of ${registry.length} snapshots are due for renewal.`),
      );
      yield* runEntries(due, refreshEntry, 'renewal');
    }),
  ),
).pipe(Command.withDescription('Refresh the snapshots whose renewal interval has passed'));

const rotate = Command.make(
  'rotate',
  { config: configFlag, snapshots: snapshotsArgument, tags: tagFlag },
  ({ config, snapshots, tags }) =>
    withRegistry(config, (registry) =>
      Effect.gen(function* () {
        const report = yield* Report;
        // Changing live passwords needs an explicit selection, never the whole registry.
        if (snapshots.length === 0 && tags.length === 0) {
          return yield* report.warning('Name the snapshots to rotate, or select them with --tag.');
        }
        const selected = selectEntries(registry, snapshots, tags);
        if (selected.length === 0) {
          return yield* warnNothingSelected(registry);
        }
        yield* runEntries(selected, rotateEntry, 'rotation');
      }),
    ),
).pipe(
  Command.withDescription(
    'Change the passwords of the selected snapshots and store them with the credential provider',
  ),
);

const signIn = Command.make(
  'sign-in',
  { config: configFlag, snapshot: snapshotArgument, session: sessionFlag },
  ({ config, snapshot, session }) =>
    withRegistry(config, (registry) =>
      Effect.gen(function* () {
        const entry = registry.find(({ name }) => name === snapshot);
        if (entry === undefined) {
          return yield* new UnknownSnapshotError({
            snapshot,
            available: registry.map(({ name }) => name),
          });
        }
        yield* runEntries([entry], (selected) => signInToSession(selected, session), 'sign-in');
      }),
    ),
).pipe(
  Command.withDescription(
    "Sign a snapshot's logins in to an existing session, in place, without taking a snapshot",
  ),
);

const mcp = Command.make(
  'mcp',
  {
    config: configFlag,
    logFormat: logFormatFlag,
    http: httpFlag,
    metrics: metricsFlag,
    allowedOrigins: allowedOriginFlag,
  },
  ({ config, logFormat, http, metrics, allowedOrigins }) =>
    Effect.gen(function* () {
      const path = yield* resolveConfigPath(config);
      const { aperture, entries, autofill } = yield* loadRegistry(path);
      if (autofill === undefined) {
        return yield* new AutofillNotConfiguredError({ path });
      }
      const domain = Layer.mergeAll(AutofillLive({ config: autofill, entries })).pipe(
        Layer.provide(ApertureLive(aperture)),
      );
      const metricsServer = Option.match(metrics, {
        onNone: () => Layer.empty,
        onSome: MetricsHttpLive,
      });
      if (Option.isNone(http)) {
        return yield* Layer.launch(
          Layer.merge(McpStdioLive(packageJson.version).pipe(Layer.provide(domain)), metricsServer),
        );
      }
      const tokens = yield* readTokens;
      yield* Effect.logInfo('mcp listening').pipe(
        Effect.annotateLogs({
          address: `${http.value.host}:${http.value.port}`,
          tokens: tokens.length,
          allowedOrigins: allowedOrigins.join(',') || '-',
        }),
      );
      return yield* Layer.launch(
        Layer.merge(
          McpHttpLive(packageJson.version, http.value, { tokens, allowedOrigins }).pipe(
            Layer.provide(domain),
          ),
          metricsServer,
        ),
      );
    }).pipe(
      // stdout carries the MCP protocol: progress, results, and logs all go to stderr.
      Effect.provide(
        Layer.mergeAll(
          ReportToStderrLive,
          Logger.layer([logFormat]),
          Layer.succeed(Logger.LogToStderr, true),
        ),
      ),
    ),
).pipe(
  Command.withDescription(
    "Serve MCP over stdio, or over HTTP with --http: tools that fill the config's autofill logins into Aperture sessions",
  ),
);

export const app = Command.make('aperture-login').pipe(
  Command.withDescription('Keep signed-in Aperture snapshots fresh'),
  Command.withSubcommands([list, refresh, renew, rotate, signIn, mcp]),
);
