import * as Redacted from 'effect/Redacted';

const maximumLength = 2_000;

// Shorter values would mask pieces of ordinary words; keys, sessions and passwords are longer.
const shortestMasked = 6;

/**
 * A tool's output, fit for an error's detail: trimmed, shortened, and with each of `secrets`
 * masked, in case the tool echoes a value it was given.
 */
export const toolOutput = (
  text: string,
  secrets: ReadonlyArray<Redacted.Redacted> = [],
): string => {
  const masked = secrets.reduce((current, secret) => {
    const value = Redacted.value(secret);
    return value.length < shortestMasked ? current : current.replaceAll(value, '<redacted>');
  }, text.trim());
  return masked.length > maximumLength ? `${masked.slice(0, maximumLength)}…` : masked;
};
