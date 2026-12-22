import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Metric from 'effect/Metric';
import * as Option from 'effect/Option';

// Labels name the tool and how it ended, never a login, site, or session: whoever scrapes the
// metrics holds no token.
const toolDuration = Metric.histogram('aperture_login_tool_duration_seconds', {
  description: 'How long MCP tool calls took, by tool and outcome',
  boundaries: [0.1, 0.5, 1, 2.5, 5, 10, 30, 60, 120],
});

/** Requests turned away for having no accepted bearer token. */
export const refusedRequests = Metric.counter('aperture_login_refused_requests_total', {
  description: 'HTTP requests refused for lack of an accepted bearer token',
  incremental: true,
});

const outcome = (exit: Exit.Exit<unknown, { readonly _tag: string }>) => {
  if (Exit.isSuccess(exit)) {
    return 'success';
  }
  if (Exit.hasInterrupts(exit)) {
    return 'interrupted';
  }
  // The first of the two calls a confirmation takes: it waits for the person, nothing went wrong.
  return Option.exists(Exit.findErrorOption(exit), (error) => error._tag === 'InputRequired')
    ? 'input_required'
    : 'failure';
};

/** Records each run of a tool: its duration and how it ended. */
export const measured =
  (tool: string) =>
  <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const start = yield* Clock.currentTimeMillis;
      return yield* effect.pipe(
        Effect.onExit((exit) =>
          Effect.flatMap(Clock.currentTimeMillis, (end) =>
            Metric.update(
              Metric.withAttributes(toolDuration, { tool, outcome: outcome(exit) }),
              (end - start) / 1000,
            ),
          ),
        ),
      );
    });
