import { describe, expect, it } from '@effect/vitest';

import { parseListen } from './listen.ts';

describe('parseListen', () => {
  it('listens on every interface for a bare port', () => {
    expect(parseListen('8080')).toEqual({ host: '0.0.0.0', port: 8080 });
    expect(parseListen(':8080')).toEqual({ host: '0.0.0.0', port: 8080 });
  });

  it('takes a host, including a bracketed IPv6 one', () => {
    expect(parseListen('127.0.0.1:3000')).toEqual({ host: '127.0.0.1', port: 3000 });
    expect(parseListen('[::1]:3000')).toEqual({ host: '::1', port: 3000 });
  });

  it('rejects ports out of range and anything else', () => {
    for (const value of ['0', '65536', 'http://localhost:8080', 'localhost', '', ':']) {
      expect(parseListen(value)).toBeUndefined();
    }
  });
});
