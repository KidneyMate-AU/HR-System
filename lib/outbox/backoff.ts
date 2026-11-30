export const MAX_ATTEMPTS = 10;
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

/** Delay before the next try, given the attempts already made: min(2^attempts minutes, 6h). */
export function backoffMs(attempts: number): number {
  return Math.min(2 ** attempts * 60_000, SIX_HOURS_MS);
}
