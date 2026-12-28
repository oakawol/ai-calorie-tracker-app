import { localDate, shiftDate } from './dates';
import type { FoodLog } from './types';
import { isTrueZeroDrink } from './ingredientEstimate';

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

/**
 * A true zero drink does not break a fast. Water, lemon water, black coffee,
 * unsweetened tea and clearly named zero sugar drinks with zero
 * calories and zero macros never reset the clock and never end a
 * fasting gap. Any other zero entry still counts, because unknown
 * nutrition must never be treated as a proven zero drink.
 */
export function isZeroDrinkLog(
  log: Pick<FoodLog, 'name' | 'macros' | 'waterMl' | 'category' | 'serving' | 'quantity'>,
): boolean {
  const macros = log.macros;
  if (!macros || macros.calories !== 0 || macros.protein !== 0
    || macros.carbs !== 0 || macros.fat !== 0) return false;
  if (isTrueZeroDrink(log.name)) return true;
  // A drink category and a water amount do not prove zero. A
  // sweet drink logged with unknown nutrition as zero must still
  // break the fast, so only a proven zero drink name counts.
  return false;
}

export interface FastingResult {
  hours: number | null;
  lastMealName: string | null;
}

/**
 * Sane cap for a fasting clock read from logged meals. A latest meal
 * beyond yesterday still counts, so a skipped diary day does not blank
 * the clock, but a stale log from days ago is unknown, not a huge fast.
 */
export const FASTING_MAX_HOURS = 48;

/**
 * A mounted clock only needs the selected diary day and three preceding
 * days. Keep this date-only selection memoized by the caller; wall-clock,
 * timezone and cutoff eligibility are still evaluated on every reading.
 */
export function fastingWindowLogs(logs: readonly FoodLog[], day: string): readonly FoodLog[] {
  // Tiny diaries are cheaper to pass through than to copy.
  if (logs.length <= 64) return logs;
  const first = shiftDate(day, -3);
  return logs.filter(log => log.date >= first && log.date <= day);
}

/** Hours since the latest eligible meal, looking beyond yesterday. */
export function fastingHoursToday(
  logs: readonly FoodLog[],
  today: string,
  now: number = Date.now(),
  cutoffHour = 6,
): FastingResult {
  // Three diary days back covers a meal inside the cap even when it was
  // logged in the small hours after its diary day. The date check runs
  // first so old diary entries stay cheap to skip.
  const earliest = shiftDate(today, -3);
  let last: FoodLog | undefined;
  let lastAt = Number.NEGATIVE_INFINITY;
  for (const log of logs) {
    if (log.date > today || log.date < earliest) continue;
    const at = Date.parse(log.createdAt);
    if (!Number.isFinite(at) || at > now || at <= lastAt) continue;
    if (!isFastingEligible(log, cutoffHour) || isZeroDrinkLog(log)) continue;
    last = log;
    lastAt = at;
  }
  if (!last) return { hours: null, lastMealName: null };
  const hours = (now - lastAt) / 3600000;
  if (hours > FASTING_MAX_HOURS) return { hours: null, lastMealName: null };
  return { hours: Math.max(0, hours), lastMealName: last.name };
}

/** Gap from the latest meal before this day to this day first meal. */
export function fastingGapForDate(
  logs: readonly FoodLog[],
  date: string,
  cutoffHour = 6,
): number | null {
  const earliest = shiftDate(date, -3);
  let firstAt = Number.POSITIVE_INFINITY;
  for (const log of logs) {
    if (log.date !== date) continue;
    const at = Date.parse(log.createdAt);
    if (!Number.isFinite(at) || at >= firstAt) continue;
    if (!isFastingEligible(log, cutoffHour) || isZeroDrinkLog(log)) continue;
    firstAt = at;
  }
  if (!Number.isFinite(firstAt)) return null;
  let prevAt = Number.NEGATIVE_INFINITY;
  for (const log of logs) {
    if (log.date >= date || log.date < earliest) continue;
    const at = Date.parse(log.createdAt);
    if (!Number.isFinite(at) || at <= prevAt || at >= firstAt) continue;
    if (!isFastingEligible(log, cutoffHour) || isZeroDrinkLog(log)) continue;
    prevAt = at;
  }
  if (!Number.isFinite(prevAt)) return null;
  const hours = (firstAt - prevAt) / 3600000;
  return hours > FASTING_MAX_HOURS ? null : Math.max(0, hours);
}
