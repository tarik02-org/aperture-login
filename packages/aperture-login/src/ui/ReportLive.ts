import Table from 'cli-table3';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';
import * as Schedule from 'effect/Schedule';
import * as Scope from 'effect/Scope';
import * as Semaphore from 'effect/Semaphore';
import * as Stdio from 'effect/Stdio';
import * as Stream from 'effect/Stream';

import { colors, formatDuration } from './format.ts';
import { Report } from '@aperture-login/core/report/Report';

const spinnerFrames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const clearLine = '\r\u001B[2K';

const tableChars = {
  top: '─',
  'top-mid': '┬',
  'top-left': '┌',
  'top-right': '┐',
  bottom: '─',
  'bottom-mid': '┴',
  'bottom-left': '└',
  'bottom-right': '┘',
  left: '│',
  'left-mid': '├',
  mid: '─',
  'mid-mid': '┼',
  right: '│',
  'right-mid': '┤',
  middle: '│',
};

interface LiveLine {
  readonly label: string;
  readonly startedAt: number;
  readonly spinner: Fiber.Fiber<unknown>;
}

export const makeReport = Effect.fn('makeReport')(function* (
  results: 'stdout' | 'stderr' = 'stdout',
) {
  const stdio = yield* Stdio.Stdio;
  const scope = yield* Scope.Scope;
  const interactive = yield* stdio.stderrIsTerminal;
  // One writer at a time, so the spinner never redraws over a line being printed.
  const output = yield* Semaphore.make(1);
  const live = yield* Ref.make<LiveLine | undefined>(undefined);

  // A closed terminal leaves nothing to report to; the work itself carries on.
  const write = (sink: 'stdout' | 'stderr', text: string) =>
    Stream.make(text).pipe(
      Stream.run(stdio[sink]()),
      Effect.catchTag('PlatformError', () => Effect.void),
    );

  const clearLive = Effect.gen(function* () {
    const current = yield* Ref.getAndSet(live, undefined);
    if (current !== undefined) {
      yield* Fiber.interrupt(current.spinner);
      yield* write('stderr', clearLine);
    }
    return current;
  });

  const writeLine = (sink: 'stdout' | 'stderr', text: string) =>
    output.withPermit(clearLive.pipe(Effect.andThen(write(sink, `${text}\n`))));

  const render = (label: string, startedAt: number, frame: number) =>
    Effect.gen(function* () {
      const elapsed = formatDuration((yield* Clock.currentTimeMillis) - startedAt);
      const spinner = colors.cyan(spinnerFrames[frame % spinnerFrames.length] ?? '');
      yield* output.withPermit(
        write('stderr', `${clearLine}  ${spinner} ${label} ${colors.dim(elapsed)}`),
      );
    });

  const startLive = (label: string, startedAt: number) =>
    Effect.gen(function* () {
      if (!interactive) {
        return yield* writeLine('stderr', `  ${colors.dim('·')} ${label}`);
      }
      yield* output.withPermit(clearLive);
      const frame = yield* Ref.make(0);
      const spinner = yield* Effect.forkIn(
        Ref.getAndUpdate(frame, (n) => n + 1).pipe(
          Effect.flatMap((current) => render(label, startedAt, current)),
          Effect.repeat(Schedule.spaced('80 millis')),
        ),
        scope,
      );
      yield* Ref.set(live, { label, startedAt, spinner });
    });

  const progress = (text = '') => writeLine('stderr', text);

  return Report.of({
    progress,
    entryHeading: (title, subtitle) =>
      progress(`${colors.blue('▸')} ${colors.bold(title)} ${colors.dim(subtitle)}`),
    note: (text) => progress(`  ${colors.dim(text)}`),
    success: (text) => progress(`${colors.green('✔')} ${text}`),
    failure: (text) => progress(`${colors.red('✖')} ${text}`),
    warning: (text) => progress(`${colors.yellow('!')} ${text}`),
    step: (label, effect) =>
      Effect.gen(function* () {
        const startedAt = yield* Clock.currentTimeMillis;
        yield* startLive(label, startedAt);
        return yield* effect.pipe(
          Effect.onExit((exit) =>
            Effect.gen(function* () {
              const took = colors.dim(formatDuration((yield* Clock.currentTimeMillis) - startedAt));
              const mark = Exit.isSuccess(exit) ? colors.green('✔') : colors.red('✖');
              yield* progress(`  ${mark} ${label} ${took}`);
            }),
          ),
        );
      }),
    pauseProgress: (effect) =>
      Effect.acquireUseRelease(
        output.withPermit(clearLive),
        () => effect,
        (paused) =>
          paused === undefined ? Effect.void : startLive(paused.label, paused.startedAt),
      ),
    result: (text) => writeLine(results, text),
    table: (head, rows) =>
      Effect.gen(function* () {
        const rendered = new Table({
          head: head.map((column) => colors.bold(column)),
          style: { head: [], border: [], compact: true },
          chars: tableChars,
        });
        for (const row of rows) {
          rendered.push([...row]);
        }
        yield* writeLine(results, rendered.toString());
      }),
  });
});

export const ReportLive = Layer.effect(Report, makeReport());

/** For the MCP server, whose stdout carries the protocol: results go to stderr too. */
export const ReportToStderrLive = Layer.effect(Report, makeReport('stderr'));
