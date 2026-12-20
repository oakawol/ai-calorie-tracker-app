import { calendarDayNumber as dayNumber, localDate, shiftDate } from './dates';
import { calculateGoals, calculateTdee, calculateTargetsForTdee } from './nutrition';
import type { FoodLog, Goals, Macros, Profile, WeightLog, Streak } from './types';

export { calculateBmr, calculateTdee, calculateTdeeBreakdown, calculateGoals, calculateHybridBMR, calculateDailyTargets, type TdeeBreakdown } from './nutrition';

export interface WeightTrendPoint { date: string; weight: number; trend: number }
export interface DailyIntake { date: string; calories: number; complete: boolean }
export interface AdaptiveTdeeInput {
  profile: Profile; weights: readonly Pick<WeightLog, 'date' | 'weight'>[];
  intake: readonly DailyIntake[]; asOfDate: string; windowDays?: number;
}
export interface AdaptiveTdeeResult {
  status: 'ready' | 'insufficient-data'; reason: string; tdee: number; baselineTdee: number;
  suggestedGoals: Goals; averageIntake: number | null; weightChangeKgPerWeek: number | null;
  days: number; completeDays: number;
}

function positive(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} must be finite and positive.`);
}
function clamp(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, value)); }

/**
 * EMA with an elapsed-calendar-day half-life. A gap of n days uses
 * alpha = 1 - 2^(-n / halfLifeDays), rather than treating every weigh-in as a day.
 * Same-day measurements are averaged, giving stable results regardless of input order.
 */
export function smoothWeightTrend(weights: readonly Pick<WeightLog, 'date' | 'weight'>[], halfLifeDays = 3): WeightTrendPoint[] {
  positive(halfLifeDays, 'Half-life');
  const grouped = new Map<string, number[]>();
  for (const point of weights) {
    dayNumber(point.date); positive(point.weight, 'Weight');
    const values = grouped.get(point.date) ?? []; values.push(point.weight); grouped.set(point.date, values);
  }
  const daily = [...grouped].sort(([a], [b]) => a.localeCompare(b)).map(([date, values]) => ({
    date, weight: values.sort((a, b) => a - b).reduce((sum, weight) => sum + weight, 0) / values.length,
  }));
  let previous: WeightTrendPoint | undefined;
  let previousDay = 0;
  return daily.map(point => {
    const day = dayNumber(point.date);
    const alpha = previous ? 1 - Math.pow(2, -(day - previousDay) / halfLifeDays) : 1;
    const trend = previous ? previous.trend + alpha * (point.weight - previous.trend) : point.weight;
    previous = { ...point, trend };
    previousDay = day;
    return previous;
  });
}

/**
 * Conservative short-window energy-balance heuristic, not a metabolic measurement.
 * Requires >=14 elapsed days, >=7 weigh-ins, no weigh-in gap >7 days and explicitly
 * confirmed complete intake for EVERY day between the first and last morning weights.
 * Today is never counted as complete. Do not infer completeness from meal presence.
 * The 7700 kcal/kg approximation is only a short-window feedback signal; long-term
 * energy expenditure changes dynamically (NIDDK Body Weight Planner). Adjustments
 * are blended 25%, capped at 150 kcal/day and 10% of baseline, and require review.
 */
export function calculateAdaptiveTdee(input: AdaptiveTdeeInput): AdaptiveTdeeResult {
  const { profile, weights, intake, asOfDate, windowDays = 28 } = input;
  dayNumber(asOfDate);
  if (!Number.isInteger(windowDays) || windowDays < 14 || windowDays > 90) throw new RangeError('Use a 14–90 day adaptation window.');
  const baselineTdee = calculateTdee(profile);
  const result: AdaptiveTdeeResult = { status: 'insufficient-data', reason: 'Log at least 14 days of weights and confirm complete food diaries to unlock an estimate.',
    tdee: baselineTdee, baselineTdee, suggestedGoals: calculateGoals(profile), averageIntake: null, weightChangeKgPerWeek: null, days: 0, completeDays: 0 };
  const all = smoothWeightTrend(weights.filter(point => point.date <= asOfDate));
  const data = all.filter(point => point.date >= shiftDate(asOfDate, -windowDays));
  const first = data[0], last = data.at(-1);
  if (!first || !last) return result;
  const days = dayNumber(last.date) - dayNumber(first.date); result.days = days;
  if (days < 14 || data.length < 7 || dayNumber(asOfDate) - dayNumber(last.date) > 3) return result;
  if (data.some((point, i) => i > 0 && dayNumber(point.date) - dayNumber(data[i - 1]!.date) > 7)) {
    result.reason = 'Weigh in at least weekly across the trend window before adapting targets.'; return result;
  }
  const daily = new Map<string, DailyIntake>();
  for (const entry of intake) {
    dayNumber(entry.date);
    if (!Number.isFinite(entry.calories) || entry.calories < 0 || entry.calories > 20000) throw new RangeError('Daily calories must be between 0 and 20,000.');
    if (daily.has(entry.date)) throw new RangeError('Provide one intake total per calendar day.');
    daily.set(entry.date, entry);
  }
  let total = 0;
  for (let i = 0; i < days; i++) {
    const date = shiftDate(first.date, i); const entry = daily.get(date);
    if (date < asOfDate && entry?.complete && entry.calories > 0) { result.completeDays++; total += entry.calories; }
  }
  if (result.completeDays !== days) {
    result.reason = `Confirm complete food diaries for all ${days} days of this weight window (${result.completeDays} complete).`; return result;
  }
  const averageIntake = total / days;
  // Least-squares trend uses elapsed days, so irregular weigh-ins don't distort the rate.
  const xs = data.map(point => dayNumber(point.date) - dayNumber(first.date));
  const meanX = xs.reduce((sum, x) => sum + x, 0) / xs.length;
  const meanY = data.reduce((sum, point) => sum + point.trend, 0) / data.length;
  const denominator = xs.reduce((sum, x) => sum + (x - meanX) ** 2, 0);
  const slope = data.reduce((sum, point, i) => sum + (xs[i]! - meanX) * (point.trend - meanY), 0) / denominator;
  const weeklyChange = slope * 7;
  if (Math.abs(weeklyChange) > profile.weight * 0.015) {
    result.reason = 'Weight is changing too quickly for a reliable adaptation. Keep logging a stable trend.'; return result;
  }
  const observedTdee = averageIntake - slope * 7700;
  if (observedTdee < baselineTdee * 0.5 || observedTdee > baselineTdee * 1.5) {
    result.reason = 'Intake and weight trends disagree substantially. Review portions and complete diaries before adapting.'; return result;
  }
  const limit = Math.min(150, baselineTdee * 0.1);
  const tdee = Math.round(baselineTdee + clamp((observedTdee - baselineTdee) * 0.25, -limit, limit));
  return { ...result, status: 'ready', reason: 'Review this conservative estimate before updating your targets.', tdee,
    averageIntake: Math.round(averageIntake), weightChangeKgPerWeek: Math.round(weeklyChange * 100) / 100,
    suggestedGoals: calculateTargetsForTdee(profile, tdee) };
}

/**
 * Streak rules, shown in the app:
 * A day counts only when food was actually logged on that same local
 * diary day. Backfilling an older diary date still counts for nutrition,
 * but it never creates or extends a streak. Today may still be pending, so
 * yesterday's chain remains current until midnight. Every 5 real streak
 * days earns 1 freeze, up to 3 saved. A freeze is auto used for one missed
 * day and protects the chain without adding a fake logging day.
 */
export function calculateStreak(
  logged: readonly (string | Pick<FoodLog, 'date' | 'createdAt'>)[],
  asOfDate = localDate(),
  dayCutoffHour = 0,
): Streak {
  const cutoff = Number.isFinite(dayCutoffHour) ? Math.max(0, Math.min(6, Math.round(dayCutoffHour))) : 0;
  dayNumber(asOfDate);
  // Dedupe by diary date first. One qualifying log proves the day so the
  // rest of that day needs no date parsing at all.
  const dayState = new Map<string, boolean | null>();
  for (const entry of logged) {
    const date = typeof entry === 'string' ? entry : entry.date;
    if (dayState.get(date) !== false && dayState.has(date)) continue;
    if (!dayState.has(date)) {
      try { dayNumber(date); } catch { dayState.set(date, null); continue; }
      if (date > asOfDate) { dayState.set(date, null); continue; }
      dayState.set(date, false);
    }
    if (typeof entry === 'string') { dayState.set(date, true); continue; }
    const created = new Date(entry.createdAt);
    if (Number.isFinite(created.getTime())
      && localDate(new Date(created.getTime() - cutoff * 60 * 60 * 1000)) === date) {
      dayState.set(date, true);
    }
  }
  const realDates = [...dayState].filter(([, qualifies]) => qualifies).map(([date]) => date).sort();

  let chain = 0;
  let longest = 0;
  let freezes = 0;
  let freezesUsed = 0;
  const protectedDates: string[] = [];
  const earnedMilestones = new Set<number>();
  let previous: string | undefined;

  const applyMissedDays = (from: string, to: string) => {
    for (let cursor = from; cursor <= to; cursor = shiftDate(cursor, 1)) {
      if (chain > 0 && freezes > 0) {
        freezes--;
        freezesUsed++;
        protectedDates.push(cursor);
      } else {
        chain = 0;
        earnedMilestones.clear();
        break;
      }
    }
  };

  let previousDay = 0;
  for (const date of realDates) {
    const day = dayNumber(date);
    if (previous && day - previousDay > 1) {
      applyMissedDays(shiftDate(previous, 1), shiftDate(date, -1));
    }
    chain++;
    longest = Math.max(longest, chain);
    if (chain % 5 === 0 && !earnedMilestones.has(chain)) {
      earnedMilestones.add(chain);
      freezes = Math.min(3, freezes + 1);
    }
    previous = date;
    previousDay = day;
  }

  if (previous && previous < shiftDate(asOfDate, -1)) {
    applyMissedDays(shiftDate(previous, 1), shiftDate(asOfDate, -1));
  }

  return {
    current: chain,
    longest,
    freezes,
    freezesUsed,
    nextFreezeIn: chain % 5 === 0 ? 5 : 5 - (chain % 5),
    protectedDates,
  };
}

/**
 * Allocate remaining calorie budget to protein first, then carbohydrate/fat deficits
 * in their energy ratio. If both are met, allocate 70% of surplus energy to carbs,
 * 30% to fat. Never proposes negative grams or energy beyond the remaining budget.
 */
export function rebalanceRemainingMacros(goals: Goals, consumed: Macros): Macros {
  for (const macros of [goals, consumed]) {
    if (!Object.values(macros).every(value => Number.isFinite(value) && value >= 0)) throw new RangeError('Macro values must be finite and nonnegative.');
  }
  const calories = Math.max(0, goals.calories - consumed.calories);
  const protein = Math.min(Math.max(0, goals.protein - consumed.protein), calories / 4);
  const remaining = Math.max(0, calories - protein * 4);
  const carbNeed = Math.max(0, goals.carbs - consumed.carbs) * 4;
  const fatNeed = Math.max(0, goals.fat - consumed.fat) * 9;
  const carbRatio = carbNeed + fatNeed > 0 ? carbNeed / (carbNeed + fatNeed) : 0.7;
  const floorGram = (grams: number) => Math.floor(grams * 10) / 10;
  return { calories, protein: floorGram(protein), carbs: floorGram(remaining * carbRatio / 4), fat: floorGram(remaining * (1 - carbRatio) / 9) };
}

/** Explicit date argument is preferred for deterministic calculation callers. */
export function completedIntakeFromLogs(
  logs: readonly { date: string; macros: Pick<Macros, 'calories'> }[],
  confirmedDates: readonly string[], asOfDate = localDate(),
): DailyIntake[] {
  dayNumber(asOfDate);
  const dates = [...new Set(confirmedDates)].sort().filter(date => { dayNumber(date); return date < asOfDate; });
  const wanted = new Set(dates);
  const caloriesByDate = new Map<string, number>();
  for (const log of logs) {
    if (wanted.has(log.date)) {
      caloriesByDate.set(log.date, (caloriesByDate.get(log.date) ?? 0) + log.macros.calories);
    }
  }
  return dates.map(date => ({ date, complete: true, calories: caloriesByDate.get(date) ?? 0 }));
}
