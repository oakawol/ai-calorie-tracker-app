import { smoothWeightTrend } from './algorithms';
import { calendarDayNumber as dayNumber, shiftDate } from './dates';
import { calculateMacrosForCalories, calculateTdee } from './nutrition';
import { effectivePacePlan } from './pace';
import { calorieFloor } from './gender';
import type { CoachCheckin, FoodLog, Goals, Profile, WeightLog } from './types';

export interface WeeklyCoachInput {
  profile: Profile; goals: Goals; weights: readonly Pick<WeightLog, 'date' | 'weight'>[];
  logs: readonly Pick<FoodLog, 'date' | 'macros'>[]; completedDays: readonly string[]; asOfDate: string;
}
export interface WeeklyCoachResult extends CoachCheckin {
  ready: boolean; expectedWeeklyChange: number; observedWeeklyChange: number | null; averageIntake: number | null;
}

/** Calendar Sunday, with local noon preventing daylight-saving midnight ambiguity. */
export function sundayWeekStart(date: string): string {
  const weekday = ((dayNumber(date) + 4) % 7 + 7) % 7;
  return weekday === 0 ? date : shiftDate(date, -weekday);
}

/**
 * Conservative feedback heuristic, not a metabolic measurement. Loss and
 * maintenance use the seven completed days before Sunday. Muscle gain uses a
 * 21 day trend with at least 80 percent complete logging and eight weigh-ins.
 * Later inputs are excluded so opening the app midweek cannot change evidence.
 */
export function evaluateWeeklyCoach(input: WeeklyCoachInput): WeeklyCoachResult {
  const { profile, goals, weights, logs, completedDays, asOfDate } = input;
  const baseline = calculateTdee(profile);
  const weekStart = sundayWeekStart(asOfDate);
  // manualGoals is a flag, not nutrition: validate the numeric goal fields
  // only, with the optional ones checked when present.
  const requiredGoals = [goals.calories, goals.protein, goals.carbs, goals.fat];
  const optionalGoals = [goals.fiber, goals.waterMl];
  if (!requiredGoals.every(value => Number.isFinite(value) && value >= 0)
    || !optionalGoals.every(value => value === undefined || (Number.isFinite(value) && value >= 0))
    || goals.calories <= 0) throw new RangeError('Current goals must contain finite nonnegative nutrition.');
  const requestedRate = effectivePacePlan({
    goal: profile.goal,
    selectedRateKg: profile.weeklyRateKg ?? (profile.goal === 'lose' ? 350 * 7 / 7700 : undefined),
    weightKg: profile.weight,
    experience: profile.trainingExperience,
    maintenanceKcal: baseline,
    calorieFloorKcal: calorieFloor(profile),
  }).effectiveRateKg;
  const expectedWeeklyChange = profile.goal === 'lose' ? -requestedRate : profile.goal === 'gain' ? requestedRate : 0;
  const result: WeeklyCoachResult = { weekStart, date: asOfDate, previousGoals: { ...goals }, goals: { ...goals },
    adjustment: 0, explanation: profile.goal === 'gain'
      ? 'Hold this bulk target until 2 to 3 weeks of trend are ready. Confirm at least 17 of 21 food diaries and log at least eight weigh-ins spanning 14 days.'
      : 'Confirm all seven food diaries before this Sunday and log at least three recent weigh-ins spanning a week.',
    status: 'insufficient_data', ready: false, expectedWeeklyChange, observedWeeklyChange: null, averageIntake: null };
  const isGain = profile.goal === 'gain';
  const evidenceDays = isGain ? 21 : 7;
  const days = Array.from({ length: evidenceDays }, (_, i) => shiftDate(weekStart, i - evidenceDays));
  const confirmed = new Set(completedDays);
  const confirmedDays = days.filter(date => confirmed.has(date));
  if (isGain ? confirmedDays.length < 17 : confirmedDays.length !== 7) return result;
  const confirmedSet = new Set(confirmedDays);
  const firstEvidenceDate = days[0]!;
  const lastEvidenceDate = days[days.length - 1]!;
  const byDate = new Map<string, { count: number; total: number; negative: boolean }>();
  let lastLogDate = '';
  let lastDay: { count: number; total: number; negative: boolean } | null = null;
  for (const log of logs) {
    if (log.date !== lastLogDate) {
      lastLogDate = log.date;
      if (log.date < firstEvidenceDate || log.date > lastEvidenceDate || !confirmedSet.has(log.date)) {
        lastDay = null;
      } else {
        lastDay = byDate.get(log.date) ?? null;
        if (!lastDay) {
          lastDay = { count: 0, total: 0, negative: false };
          byDate.set(log.date, lastDay);
        }
      }
    }
    if (!lastDay) continue;
    lastDay.count += 1;
    lastDay.total += log.macros.calories;
    if (log.macros.calories < 0) lastDay.negative = true;
  }
  let calories = 0;
  for (const date of confirmedDays) {
    const day = byDate.get(date);
    if (!day || !Number.isFinite(day.total) || day.total <= 0 || day.total > 20000 || day.negative) return result;
    calories += day.total;
  }
  const averageIntake = calories / confirmedDays.length; result.averageIntake = Math.round(averageIntake);
  const start = shiftDate(weekStart, isGain ? -21 : -14);
  const data = smoothWeightTrend(weights.filter(weight => weight.date >= start && weight.date <= weekStart));
  const dataDays = new Array<number>(data.length);
  for (let index = 0; index < data.length; index += 1) dataDays[index] = dayNumber(data[index]!.date);
  const first = data[0], last = data.at(-1);
  if (data.length < (isGain ? 8 : 3) || !first || !last || dataDays[dataDays.length - 1]! - dataDays[0]! < (isGain ? 14 : 7) || dayNumber(weekStart) - dataDays[dataDays.length - 1]! > 3 ||
      dataDays.some((day, i) => i > 0 && day - dataDays[i - 1]! > 7)) return result;
  const firstDay = dataDays[0]!;
  const xs = new Array<number>(data.length);
  let sumX = 0;
  let sumY = 0;
  for (let index = 0; index < data.length; index += 1) {
    const x = dataDays[index]! - firstDay;
    xs[index] = x;
    sumX += x;
    sumY += data[index]!.trend;
  }
  const meanX = sumX / xs.length;
  const meanY = sumY / data.length;
  let denominator = 0;
  let numerator = 0;
  for (let index = 0; index < data.length; index += 1) {
    const xDelta = xs[index]! - meanX;
    denominator += xDelta ** 2;
    numerator += xDelta * (data[index]!.trend - meanY);
  }
  const observed = numerator / denominator * 7;
  result.observedWeeklyChange = Math.round(observed * 100) / 100;
  if (Math.abs(observed) > profile.weight * 0.015 || averageIntake < baseline * 0.5 || averageIntake > baseline * 1.5) {
    result.explanation = 'Intake or weight changed too much for a reliable weekly adjustment. Keep targets steady and review your records.'; return result;
  }
  result.ready = true; result.status = 'steady';
  // Avoid lowering targets to compensate for consistently missing the current intake target.
  if (Math.abs(averageIntake - goals.calories) > Math.max(200, goals.calories * 0.15)) {
    result.explanation = 'Your completed diaries differ substantially from your current target. Build consistency before changing the target.'; return result;
  }
  const deviation = expectedWeeklyChange - observed;
  const tolerance = Math.max(isGain ? 0.05 : 0.1, Math.abs(expectedWeeklyChange) * 0.2);
  if (Math.abs(deviation) <= tolerance) { result.explanation = 'Your smoothed weight trend is close to your planned weekly rate. Keep the same targets this week.'; return result; }
  const floor = calorieFloor(profile);
  const minimum = isGain ? baseline + 100 : Math.max(floor, Math.ceil(baseline * 0.75));
  const maximum = isGain ? baseline + 750 : Math.max(minimum, Math.floor(baseline * 1.15));
  if (goals.calories < minimum || goals.calories > maximum) {
    result.explanation = 'Your current calories are outside the coach’s conservative range. Review your profile and targets before automatic adjustments.'; return result;
  }
  const step = isGain
    ? Math.sign(deviation) * Math.min(100, Math.max(50, Math.round(Math.abs(deviation) * 1000 * 0.6 / 50) * 50))
    : Math.sign(deviation) * Math.min(150, Math.max(50, Math.round(Math.abs(deviation) * 7700 / 7 / 50) * 50));
  const bounded = Math.max(minimum, Math.min(maximum, goals.calories + step));
  // Keep bulk changes at 50 to 100 kcal and other changes at 50 to 150 kcal.
  const adjustment = Math.sign(step) * Math.floor(Math.abs(bounded - goals.calories) / 50) * 50;
  if (Math.abs(adjustment) < 50) { result.explanation = 'Your targets are already at the coach’s conservative calorie boundary. Keep them steady this week.'; return result; }
  result.adjustment = adjustment; result.goals = calculateMacrosForCalories(profile, goals.calories + adjustment); result.status = 'adjusted';
  result.explanation = `Your ${isGain ? '2 to 3 week' : 'smoothed'} trend is ${observed.toFixed(2)} kg/week versus a plan of ${expectedWeeklyChange.toFixed(2)} kg/week. ${adjustment < 0 ? 'Lower' : 'Raise'} your target by ${Math.abs(adjustment)} kcal/day for a small correction.`;
  return result;
}
