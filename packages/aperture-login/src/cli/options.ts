import * as Option from 'effect/Option';
import * as Argument from 'effect/cli/Argument';
import * as Flag from 'effect/cli/Flag';
import * as Logger from 'effect/Logger';

import { parseSessionRef } from '@aperture-login/core/session/session-ref';

import { parseListen } from '../mcp/listen.ts';

export const configFlag = Flag.String('config').pipe(
  Flag.withDescription('Config name (./<name>.aperture-login.ts) or a path to a config file'),
  Flag.optional,
);

/** `--tag key=value`, repeatable: selects the snapshots carrying any of the tags. */
export const tagFlag = Flag.atMost(
  Flag.String('tag').pipe(
    Flag.withDescription('Select snapshots by tag, as key=value; repeatable'),
    Flag.filterMap(
      (value) => {
        const separator = value.indexOf('=');
        return separator <= 0 || separator === value.length - 1
          ? Option.none()
          : Option.some([value.slice(0, separator), value.slice(separator + 1)] as const);
      },
      (value) => `tag must use key=value, got ${value}`,
    ),
  ),
  100,
);

/** How `mcp` writes its log to stderr; `--log-level` picks what is logged. */
export const logFormatFlag = Flag.ChoiceWithValue('log-format', [
  ['logfmt', Logger.withConsoleError(Logger.formatLogFmt)],
  ['json', Logger.withConsoleError(Logger.formatJson)],
  ['pretty', Logger.consolePretty({ colors: false })],
] as const).pipe(
  Flag.withDescription('Log line format on stderr: logfmt, json, or pretty'),
  Flag.withDefault(Logger.withConsoleError(Logger.formatLogFmt)),
);

/** `--http [host:]port`: serve MCP over Streamable HTTP there, in place of stdio. */
export const httpFlag = Flag.String('http').pipe(
  Flag.withDescription('Serve MCP over HTTP on [host:]port, e.g. :8080, in place of stdio'),
  Flag.filterMap(
    (value) => Option.fromUndefinedOr(parseListen(value)),
    (value) => `a port or host:port, got ${value}`,
  ),
  Flag.optional,
);

/** `--metrics [host:]port`: serve Prometheus metrics there, without a token. */
export const metricsFlag = Flag.String('metrics').pipe(
  Flag.withDescription('Serve Prometheus metrics at /metrics on [host:]port, without a token'),
  Flag.filterMap(
    (value) => Option.fromUndefinedOr(parseListen(value)),
    (value) => `a port or host:port, got ${value}`,
  ),
  Flag.optional,
);

/** `--allowed-origin <origin>`, repeatable: browser origins that may call the HTTP server. */
export const allowedOriginFlag = Flag.atMost(
  Flag.String('allowed-origin').pipe(
    Flag.withDescription('A browser origin allowed to call the HTTP server; repeatable'),
  ),
  20,
);

export const jsonFlag = Flag.Boolean('json').pipe(
  Flag.withDescription('Print the result as JSON on stdout'),
  Flag.withDefault(false),
);

/** `--session <id-or-link>`: an existing Aperture session, by id or by any link to it. */
export const sessionFlag = Flag.String('session').pipe(
  Flag.withDescription('The session to sign in to: its id, or a link to it'),
  Flag.filterMap(
    (value) => Option.fromUndefinedOr(parseSessionRef(value)),
    (value) => `a session id or a link to …/sessions/<id>, got ${value}`,
  ),
);

export const snapshotArgument = Argument.String('snapshot').pipe(
  Argument.withDescription('The snapshot whose logins to sign in'),
);

export const snapshotsArgument = Argument.String('snapshot').pipe(
  Argument.withDescription('Snapshot names to select'),
  Argument.variadic(),
);
