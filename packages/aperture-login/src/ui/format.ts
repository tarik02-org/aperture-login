import * as Duration from 'effect/Duration';
import pc from 'picocolors';

export const colors = pc;

export const formatDuration = (millis: number): string => {
  if (millis < 1_000) {
    return `${Math.round(millis)}ms`;
  }
  if (millis < 60_000) {
    return `${(millis / 1_000).toFixed(1)}s`;
  }
  const minutes = Math.floor(millis / 60_000);
  const seconds = Math.round((millis % 60_000) / 1_000);
  return `${minutes}m${String(seconds).padStart(2, '0')}s`;
};

/** Whole days, as the registry's renewal intervals are usually written. */
export const formatInterval = (duration: Duration.Duration): string => {
  const days = Duration.toDays(duration);
  return Number.isInteger(days) ? `${days}d` : Duration.format(duration);
};
