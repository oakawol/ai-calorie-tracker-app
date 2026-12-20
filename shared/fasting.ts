import { localDate, shiftDate } from './dates';
import type { FoodLog } from './types';

/**
 * A meal only counts for the fasting clock when it was logged on the day
 * it belongs to or in the small hours after it before the day cutoff.
 * A backfilled meal typed in days later has a fresh createdAt that says
 * nothing about when the food was eaten so it must not reset the fast.
 */
export function isFastingEligible(
  log: Pick<FoodLog, 'date' | 'createdAt'>,
  cutoffHour = 6,
): boolean {
  const created = new Date(log.createdAt);
  if (!Number.isFinite(created.getTime())) return false;
  const createdDate = localDate(created);
  if (createdDate === log.date) return true;
  const cutoff = Number.isFinite(cutoffHour)
    ? Math.max(0, Math.min(6, Math.round(cutoffHour)))
    : 6;
  return createdDate === shiftDate(log.date, 1) && created.getHours() < cutoff;
}

export interface FastingResult {
  hours: number | null;
  lastMealName: string | null;
}

/** Hours since the last eligible meal today or on the previous day. */
export function fastingHoursToday(
  logs: readonly FoodLog[],
  today: string,
  now: number = Date.now(),
  cutoffHour = 6,
): FastingResult {
  const earliest = shiftDate(today, -1);
  let last: FoodLog | undefined;
  for (const log of logs) {
    if (log.date > today || log.date < earliest || !isFastingEligible(log, cutoffHour)) continue;
    if (!last || log.createdAt > last.createdAt) last = log;
  }
  if (!last) return { hours: null, lastMealName: null };
  return {
    hours: Math.max(0, (now - Date.parse(last.createdAt)) / 3600000),
    lastMealName: last.name,
  };
}

/** Overnight gap from the previous day last meal to this day first meal. */
export function fastingGapForDate(
  logs: readonly FoodLog[],
  date: string,
  cutoffHour = 6,
): number | null {
  const previousDate = shiftDate(date, -1);
  let first: FoodLog | undefined;
  let prev: FoodLog | undefined;
  for (const log of logs) {
    if (log.date !== date && log.date !== previousDate) continue;
    if (!isFastingEligible(log, cutoffHour)) continue;
    if (log.date === date && (!first || log.createdAt < first.createdAt)) first = log;
    if (log.date === previousDate && (!prev || log.createdAt > prev.createdAt)) prev = log;
  }
  if (!first || !prev) return null;
  return Math.max(0, (Date.parse(first.createdAt) - Date.parse(prev.createdAt)) / 3600000);
}
