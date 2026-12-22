import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Metric from 'effect/Metric';
import * as Schema from 'effect/Schema';
import * as PrometheusMetrics from 'effect/observability/PrometheusMetrics';
import * as TestClock from 'effect/testing/TestClock';

import { measured } from './metrics.ts';

class ToolFailure extends Schema.TaggedError<ToolFailure, { readonly brand: unique symbol }>()(
  'ToolFailure',
  {},
) {}
class InputRequired extends Schema.TaggedError<InputRequired, { readonly brand: unique symbol }>()(
  'InputRequired',
  {},
) {}

const scrape = <E>(calls: Effect.Effect<unknown, E>) =>
  calls.pipe(
    Effect.andThen(PrometheusMetrics.format()),
    Effect.provideService(Metric.MetricRegistry, new Map()),
  );

const count = (outcome: string) =>
  `aperture_login_tool_duration_seconds_count{tool="autofill",outcome="${outcome}"} 1`;

describe('measured', () => {
  it.effect('counts a call under how it ended', () =>
    Effect.gen(function* () {
      const ended: Record<string, Effect.Effect<void, ToolFailure | InputRequired>> = {
        success: Effect.void,
        failure: Effect.fail(new ToolFailure()),
        input_required: Effect.fail(new InputRequired()),
        interrupted: Effect.interrupt,
      };
      for (const [outcome, call] of Object.entries(ended)) {
        const text = yield* scrape(Effect.exit(measured('autofill')(call)));
        expect(text).toContain(count(outcome));
      }
      const defect = yield* scrape(Effect.exit(measured('autofill')(Effect.die('bug'))));
      expect(defect).toContain(count('failure'));
    }),
  );

  it.effect('records the duration in seconds', () =>
    Effect.gen(function* () {
      const text = yield* scrape(
        Effect.gen(function* () {
          const call = yield* Effect.forkChild(measured('autofill')(Effect.sleep('3 seconds')));
          yield* TestClock.adjust('3 seconds');
          yield* Fiber.join(call);
        }),
      );
      expect(text).toContain(
        'aperture_login_tool_duration_seconds_sum{tool="autofill",outcome="success"} 3\n',
      );
    }),
  );
});
