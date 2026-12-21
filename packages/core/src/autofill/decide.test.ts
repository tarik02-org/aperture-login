import { describe, expect, it } from '@effect/vitest';
import type { AutofillRequest, OriginRule } from '@aperture-login/sdk/autofill';

import type { DecodedAutofillConfig } from '../config/schema.ts';
import { checkRules, stricter } from './decide.ts';

const config = (overrides: Partial<DecodedAutofillConfig> = {}): DecodedAutofillConfig => ({
  logins: [],
  sessions: { workspaceId: 'agents', tags: { agent: 'true' } },
  ...overrides,
});

const request = (overrides: Partial<AutofillRequest> = {}): AutofillRequest => ({
  action: 'fill',
  submit: false,
  login: {
    id: 'github',
    name: 'GitHub',
    origins: [],
    folder: null,
    collections: [],
    fields: {},
    hasOneTimeCode: true,
  },
  page: { url: 'https://github.com/login', origin: 'https://github.com' },
  session: { id: 's1', label: null, workspaceId: 'agents', tags: { agent: 'true' } },
  ...overrides,
});

const github: ReadonlyArray<OriginRule> = [{ uri: 'github.com', match: 'domain' }];

describe('checkRules', () => {
  it('allows a fill into a page the login is for, in an allowed session', () => {
    expect(checkRules(config(), request(), github).decision).toBe('allow');
  });

  it('denies sessions outside the allowed workspace or without every required tag', () => {
    const elsewhere = request({ session: { ...request().session, workspaceId: 'personal' } });
    expect(checkRules(config(), elsewhere, github).decision).toBe('deny');
    const untagged = request({ session: { ...request().session, tags: {} } });
    expect(checkRules(config(), untagged, github).decision).toBe('deny');
  });

  it('denies a page the login is not for', () => {
    const phishing = request({
      page: { url: 'https://github.evil.example/login', origin: 'https://github.evil.example' },
    });
    expect(checkRules(config(), phishing, github).decision).toBe('deny');
  });

  it('denies a denied host even when the login is for it', () => {
    expect(checkRules(config({ denyOrigins: ['*github.com'] }), request(), github).decision).toBe(
      'deny',
    );
  });

  it('follows oneTimeCodes for codes: allowed by default, never, or confirm', () => {
    const code = request({ action: 'one-time-code' });
    expect(checkRules(config(), code, github).decision).toBe('allow');
    expect(checkRules(config({ oneTimeCodes: 'never' }), code, github).decision).toBe('deny');
    expect(checkRules(config({ oneTimeCodes: 'confirm' }), code, github).decision).toBe('confirm');
  });

  it('lets sign-in run only for snapshots listed in signIn, wherever the page is', () => {
    const signIn = request({ action: 'sign-in', page: { url: '', origin: '' } });
    expect(checkRules(config({ signIn: ['github'] }), signIn, []).decision).toBe('allow');
    expect(checkRules(config(), signIn, []).decision).toBe('deny');
  });
});

describe('stricter', () => {
  it('keeps the stricter decision: deny over confirm over allow', () => {
    const allow = { decision: 'allow', decidedBy: 'rule', reason: 'a' } as const;
    const confirm = { decision: 'confirm', decidedBy: 'policy', reason: 'b' } as const;
    const deny = { decision: 'deny', decidedBy: 'policy', reason: 'c' } as const;
    expect(stricter(allow, confirm)).toBe(confirm);
    expect(stricter(confirm, allow)).toBe(confirm);
    expect(stricter(confirm, deny)).toBe(deny);
    expect(stricter(allow, allow)).toBe(allow);
  });
});
