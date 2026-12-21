import { describe, expect, it } from '@effect/vitest';

import { parseSessionRef } from './session-ref.ts';

const id = '01a28485538c77b1b389a5f4f4da97bf';

describe('parseSessionRef', () => {
  it('takes a bare id as it is, without surrounding whitespace', () => {
    expect(parseSessionRef(id)).toBe(id);
    expect(parseSessionRef(`  ${id}\n`)).toBe(id);
  });

  it('finds the id after `sessions` in any link to the session', () => {
    expect(parseSessionRef(`https://aperture.example.com/sessions/${id}`)).toBe(id);
    expect(parseSessionRef(`https://aperture.example.com/n/node-1/sessions/${id}/cdp/json`)).toBe(
      id,
    );
    expect(parseSessionRef(`https://aperture.example.com/sessions/${id}?tab=2#view`)).toBe(id);
  });

  it('finds nothing in a link to something else, or in an empty or path-like value', () => {
    expect(parseSessionRef(`https://aperture.example.com/snapshots/${id}`)).toBeUndefined();
    expect(parseSessionRef('https://aperture.example.com/sessions/')).toBeUndefined();
    expect(parseSessionRef('')).toBeUndefined();
    expect(parseSessionRef(`sessions/${id}`)).toBeUndefined();
  });
});
