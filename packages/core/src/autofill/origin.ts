import type { OriginRule } from '@aperture-login/sdk/autofill';
import { getDomain } from 'tldts';

// Bitwarden stores URIs with or without a scheme; a bare host means https.
const parseRuleUrl = (uri: string) => URL.parse(uri.includes('://') ? uri : `https://${uri}`);

// An https login is never filled into a plain-http page, where anyone on the path can read it.
const sameSecurity = (rule: URL, page: URL) =>
  rule.protocol !== 'https:' || page.protocol === 'https:';

const registrableDomain = (hostname: string) => getDomain(hostname) ?? hostname;

/** Whether a page at `page` may receive a login allowed by `rule`, matched the way Bitwarden does. */
export const matchesOrigin = (rule: OriginRule, page: URL): boolean => {
  switch (rule.match) {
    case 'never':
      return false;
    case 'exact':
      return page.href === rule.uri;
    case 'starts-with':
      return page.href.startsWith(rule.uri);
    case 'regex': {
      try {
        return new RegExp(rule.uri, 'iu').test(page.href);
      } catch {
        return false;
      }
    }
    case 'host':
    case 'domain': {
      const url = parseRuleUrl(rule.uri);
      if (url === null || !sameSecurity(url, page)) {
        return false;
      }
      return rule.match === 'host'
        ? url.host === page.host
        : registrableDomain(url.hostname) === registrableDomain(page.hostname);
    }
  }
};

/** Whether `hostname` matches one of `patterns`, where `*` matches any run of characters. */
export const isDeniedHost = (patterns: ReadonlyArray<string>, hostname: string): boolean =>
  patterns.some((pattern) =>
    new RegExp(
      `^${pattern
        .split('*')
        .map((part) => RegExp.escape(part))
        .join('.*')}$`,
      'iu',
    ).test(hostname),
  );
