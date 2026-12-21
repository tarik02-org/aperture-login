import { describe, expect, it } from '@effect/vitest';
import * as DateTime from 'effect/DateTime';
import * as Duration from 'effect/Duration';

import { isDue } from './due.ts';

const now = DateTime.makeUnsafe('2026-12-18T12:00:00Z');
const daysAgo = (days: number) => DateTime.subtract(now, { days });

describe('isDue', () => {
  it('is due when the snapshot does not exist', () => {
    expect(isDue(undefined, Duration.days(14), now)).toBe(true);
  });

  it('is not due before the interval has passed', () => {
    expect(isDue(daysAgo(13), Duration.days(14), now)).toBe(false);
  });

  it('is due once the interval has passed, from its very end', () => {
    expect(isDue(daysAgo(14), Duration.days(14), now)).toBe(true);
    expect(isDue(daysAgo(30), Duration.days(14), now)).toBe(true);
  });
});
