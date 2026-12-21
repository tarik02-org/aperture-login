import { describe, expect, it } from '@effect/vitest';

import * as UrlPath from './url-path.ts';

describe('UrlPath.make', () => {
  it('keeps each value inside its own segment', () => {
    expect(UrlPath.make`/sessions/${'a/b?c#d e%'}/files`).toBe(
      '/sessions/a%2Fb%3Fc%23d%20e%25/files',
    );
    expect(UrlPath.make`/releases/${42}/assets?name=${'a&b'}`).toBe(
      '/releases/42/assets?name=a%26b',
    );
  });

  it('inserts raw parts as they are and keeps the slashes of segments', () => {
    expect(
      UrlPath.make`${UrlPath.raw('https://example.com/n/1')}/repos/${UrlPath.segments('o w/r?')}`,
    ).toBe('https://example.com/n/1/repos/o%20w/r%3F');
  });
});
