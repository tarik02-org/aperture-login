import type { AutofillDecision, AutofillRequest, OriginRule } from '@aperture-login/sdk/autofill';

import type { DecodedAutofillConfig } from '../config/schema.ts';
import { isDeniedHost, matchesOrigin } from './origin.ts';

export interface Verdict {
  readonly decision: AutofillDecision;
  readonly decidedBy: 'rule' | 'policy' | 'person';
  readonly reason: string;
}

const deny = (reason: string): Verdict => ({ decision: 'deny', decidedBy: 'rule', reason });

const strictness: Record<AutofillDecision, number> = { allow: 0, confirm: 1, deny: 2 };

/** The stricter of two verdicts; the first wins a tie. */
export const stricter = (first: Verdict, second: Verdict): Verdict =>
  strictness[second.decision] > strictness[first.decision] ? second : first;

/**
 * The fixed rules, in order: the session must be one the config allows, `sign-in` must name an
 * allowed snapshot, and a fill must go to a page that is not denied and that the login's origins
 * match. One-time codes then follow `oneTimeCodes`.
 */
export const checkRules = (
  config: DecodedAutofillConfig,
  request: AutofillRequest,
  origins: ReadonlyArray<OriginRule>,
): Verdict => {
  const allowed = config.sessions;
  if (allowed.workspaceId !== undefined && request.session.workspaceId !== allowed.workspaceId) {
    return deny('the session is outside the allowed workspace');
  }
  const missingTag = Object.entries(allowed.tags ?? {}).find(
    ([name, value]) => request.session.tags[name] !== value,
  );
  if (missingTag !== undefined) {
    const [name, value] = missingTag;
    return deny(`the session lacks the tag ${name}=${value}`);
  }

  if (request.action === 'sign-in') {
    return (config.signIn ?? []).includes(request.login.id)
      ? { decision: 'allow', decidedBy: 'rule', reason: 'the snapshot is allowed to sign in' }
      : deny('the snapshot is not listed in autofill.signIn');
  }

  const page = URL.parse(request.page.url);
  if (page === null) {
    return deny('the page has no URL to match');
  }
  if (isDeniedHost(config.denyOrigins ?? [], page.hostname)) {
    return deny(`${page.hostname} is in autofill.denyOrigins`);
  }
  if (!origins.some((rule) => matchesOrigin(rule, page))) {
    return deny(`the login is not for ${page.origin}`);
  }

  if (request.action === 'one-time-code') {
    const setting = config.oneTimeCodes ?? 'allowed';
    if (setting === 'never') {
      return deny('autofill.oneTimeCodes is never');
    }
    if (setting === 'confirm') {
      return { decision: 'confirm', decidedBy: 'rule', reason: 'autofill.oneTimeCodes is confirm' };
    }
  }
  return { decision: 'allow', decidedBy: 'rule', reason: 'the login matches the page' };
};
