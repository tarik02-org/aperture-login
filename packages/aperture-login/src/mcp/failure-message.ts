import { Playwright } from 'effect-playwright';

/**
 * What an agent and the log are told about a failure. A Playwright error has no message of its
 * own, only its cause's, of which the first line is kept: the call log below it can repeat the
 * text that was typed.
 */
export const failureMessage = (error: { readonly message: string }): string => {
  if (!(error instanceof Playwright.PlaywrightError)) {
    return error.message;
  }
  const said = error.cause instanceof Error ? error.cause.message : String(error.cause);
  return `Browser step failed: ${said.split('\n', 1)[0]}`;
};
