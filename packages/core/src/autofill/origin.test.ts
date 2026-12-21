import { describe, expect, it } from '@effect/vitest';
import type { OriginRule } from '@aperture-login/sdk/autofill';

import { isDeniedHost, matchesOrigin } from './origin.ts';

const matches = (rule: OriginRule, page: string) => matchesOrigin(rule, new URL(page));

describe('matchesOrigin', () => {
  it('domain: any host of the same registrable domain, by the public suffix list', () => {
    const rule: OriginRule = { uri: 'github.com', match: 'domain' };
    expect(matches(rule, 'https://github.com/login')).toBe(true);
    expect(matches(rule, 'https://gist.github.com/')).toBe(true);
    expect(matches(rule, 'https://github.com.evil.example/login')).toBe(false);
    expect(matches(rule, 'https://notgithub.com/')).toBe(false);

    const uk: OriginRule = { uri: 'https://shop.example.co.uk', match: 'domain' };
    expect(matches(uk, 'https://login.example.co.uk/')).toBe(true);
    expect(matches(uk, 'https://other.co.uk/')).toBe(false);
  });

  it('host: the same host and port only', () => {
    const rule: OriginRule = { uri: 'https://app.example.com', match: 'host' };
    expect(matches(rule, 'https://app.example.com/sign-in?next=/')).toBe(true);
    expect(matches(rule, 'https://example.com/')).toBe(false);
    expect(matches(rule, 'https://app.example.com:8443/')).toBe(false);
  });

  it('never fills an https login into a plain-http page', () => {
    expect(matches({ uri: 'github.com', match: 'domain' }, 'http://github.com/login')).toBe(false);
    expect(
      matches({ uri: 'https://app.example.com', match: 'host' }, 'http://app.example.com/'),
    ).toBe(false);
    expect(matches({ uri: 'http://router.local', match: 'host' }, 'http://router.local/')).toBe(
      true,
    );
  });

  it('starts-with, exact, regex, and never compare the whole URL', () => {
    expect(
      matches(
        { uri: 'https://example.com/admin', match: 'starts-with' },
        'https://example.com/admin/login',
      ),
    ).toBe(true);
    expect(
      matches({ uri: 'https://example.com/admin', match: 'starts-with' }, 'https://example.com/'),
    ).toBe(false);
    expect(
      matches({ uri: 'https://example.com/login', match: 'exact' }, 'https://example.com/login'),
    ).toBe(true);
    expect(
      matches(
        { uri: 'https://example.com/login', match: 'exact' },
        'https://example.com/login?x=1',
      ),
    ).toBe(false);
    expect(
      matches(
        { uri: '^https://[a-z]+\\.example\\.com/', match: 'regex' },
        'https://EU.example.com/',
      ),
    ).toBe(true);
    expect(matches({ uri: '([', match: 'regex' }, 'https://example.com/')).toBe(false);
    expect(matches({ uri: 'https://example.com', match: 'never' }, 'https://example.com/')).toBe(
      false,
    );
  });
});

describe('isDeniedHost', () => {
  it('matches host patterns where * stands for any run of characters, ignoring case', () => {
    const patterns = ['*.bank.example', 'vault.bitwarden.com'];
    expect(isDeniedHost(patterns, 'online.bank.example')).toBe(true);
    expect(isDeniedHost(patterns, 'Vault.Bitwarden.com')).toBe(true);
    expect(isDeniedHost(patterns, 'bank.example')).toBe(false);
    expect(isDeniedHost(patterns, 'bitwarden.com')).toBe(false);
    expect(isDeniedHost(['bank.example'], 'bankXexample')).toBe(false);
  });
});
