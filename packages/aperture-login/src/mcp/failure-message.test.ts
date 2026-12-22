import { describe, expect, it } from '@effect/vitest';
import { Playwright } from 'effect-playwright';

import { failureMessage } from './failure-message.ts';

describe('failureMessage', () => {
  it('says what Playwright said, without the call log that can hold what was typed', () => {
    const cause = new Error(
      'locator.fill: Timeout 5000ms exceeded.\nCall log:\n  - fill("hunter2-secret")',
    );
    const error = new Playwright.PlaywrightError({ reason: 'Timeout', cause });
    expect(failureMessage(error)).toBe(
      'Browser step failed: locator.fill: Timeout 5000ms exceeded.',
    );
  });

  it("keeps any other error's own message", () => {
    expect(failureMessage(new Error('Refused by rule: no'))).toBe('Refused by rule: no');
  });
});
