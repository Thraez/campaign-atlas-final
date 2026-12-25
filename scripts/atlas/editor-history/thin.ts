/**
 * Which earlier versions stay: all of the last 2 days, then the last one of
 * each day for 60 days, then the last one of each month. The very first one
 * always stays. Only versions that are followed by a newer one of the same day
 * or month ever go, so time passing with no work done removes nothing more.
 * Days are the calendar's, so a day is never split between two rules: which ones
 * stay does not depend on how often this is done.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
export const KEEP_ALL_DAYS = 2;
export const KEEP_DAILY_DAYS = 60;

/** `times` in any order; returns the ones to delete. */
export function timesToDrop(times: readonly Date[], now: Date): Date[] {
  const oldestFirst = [...times].sort((a, b) => a.getTime() - b.getTime());
  const lastOf = new Map<string, Date>();
  const firstDaily = new Date(now.getFullYear(), now.getMonth(), now.getDate() - KEEP_DAILY_DAYS);
  const group = (t: Date): string | null => {
    const days = (now.getTime() - t.getTime()) / DAY_MS;
    // Also a time in the future, from a clock that was wrong.
    if (days <= KEEP_ALL_DAYS) return null;
    const month = `${t.getFullYear()}-${t.getMonth()}`;
    return t >= firstDaily ? `day ${month}-${t.getDate()}` : `month ${month}`;
  };
  for (const t of oldestFirst) {
    const g = group(t);
    if (g) lastOf.set(g, t);
  }
  return oldestFirst.filter((t, i) => {
    const g = group(t);
    return i > 0 && g !== null && lastOf.get(g) !== t;
  });
}
