import { localDate, weekDates } from './dates';
import type { FoodLog, Goals, Macros, Profile, WeeklySummary } from './types';
export const ZERO_MACROS: Readonly<Macros> = Object.freeze({ calories: 0, protein: 0, carbs: 0, fat: 0 });
function assertProfile(profile: Profile): void {
  if (![profile.age, profile.height, profile.weight, profile.targetWeight, profile.activity].every(Number.isFinite) ||
      profile.age < 18 || profile.age > 100 || profile.height < 100 || profile.height > 250 ||
      profile.weight < 30 || profile.weight > 400 || profile.targetWeight < 30 || profile.targetWeight > 400 ||
      ![1.2, 1.375, 1.55, 1.725, 1.9].includes(profile.activity)) {
    throw new RangeError('Enter a valid adult age (18–100), height (100–250 cm), and weight (30–400 kg).');
  }
  if (!['male', 'female'].includes(profile.sex) || !['lose', 'maintain', 'gain'].includes(profile.goal)) throw new RangeError('Choose a valid calculation sex and goal.');
  if (profile.bodyFatPct !== undefined && (!Number.isFinite(profile.bodyFatPct) || profile.bodyFatPct < 5 || profile.bodyFatPct > 60)) throw new RangeError('Body fat must be between 5 and 60 percent, or left blank.');
  if (profile.weeklyRateKg !== undefined && (!Number.isFinite(profile.weeklyRateKg) || profile.weeklyRateKg < 0 || profile.weeklyRateKg > 1 || (profile.goal !== 'maintain' && profile.weeklyRateKg === 0))) throw new RangeError('Choose a weekly rate greater than 0 and up to 1 kg, or 0 for maintenance.');
  if (profile.dailyStepsGoal !== undefined && (!Number.isFinite(profile.dailyStepsGoal) || profile.dailyStepsGoal < 0 || profile.dailyStepsGoal > 30000)) throw new RangeError('Daily steps must be between 0 and 30,000.');
}
/** Mifflin–St Jeor estimate in kcal/day, using kg and cm. */
export function calculateBmr(profile: Profile): number {
  assertProfile(profile);
  return Math.round(10 * profile.weight + 6.25 * profile.height - 5 * profile.age + (profile.sex === 'male' ? 5 : -161));
}
export interface TdeeBreakdown {
  bmr: number;
  tef: number;
  steps: number;
  neatBuffer: number;
  exercise: number;
  neatAndExercise: number;
  maintenance: number;
  dailySteps: number;
  baselineSteps: number;
}

const BASELINE_STEPS: Record<Profile['activity'], number> = {
  1.2: 4000,
  1.375: 6000,
  1.55: 8000,
  1.725: 10000,
  1.9: 12000,
};

/**
 * Transparent maintenance estimate with no double counting.
 * The activity multiplier already assumes a baseline step count for that
 * activity level. Only steps above or below that baseline adjust TDEE.
 * TEF is estimated at 10 percent of maintenance. NEAT buffer is exactly
 * 5 percent of BMR. Exercise is only the remaining activity calories.
 * Steps and exercise are separate parts and every part sums to TDEE.
 */
export function calculateTdeeBreakdown(profile: Profile): TdeeBreakdown {
  assertProfile(profile);
  const bmr = calculateHybridBMR(profile);
  const baselineSteps = BASELINE_STEPS[profile.activity];
  const dailySteps = Math.round(profile.dailyStepsGoal ?? baselineSteps);
  const stepKcal = (steps: number) => steps * profile.weight * 0.0005;
  const steps = Math.round(stepKcal(dailySteps));
  const activityTdee = bmr * profile.activity + stepKcal(dailySteps - baselineSteps);
  const neatBuffer = Math.round(bmr * 0.05);
  // The floor reserves the full NEAT buffer before exercise is counted.
  // TEF remains 10 percent of the final maintenance.
  const minimumTdee = (bmr + neatBuffer + steps) / 0.9;
  const maintenance = Math.round(Math.max(activityTdee, minimumTdee));
  const tef = Math.round(maintenance * 0.1);
  const exercise = Math.max(0, maintenance - bmr - tef - steps - neatBuffer);
  const neatAndExercise = neatBuffer + exercise;
  return { bmr, tef, steps, neatBuffer, exercise, neatAndExercise, maintenance, dailySteps, baselineSteps };
}

export function calculateTdee(profile: Profile): number {
  return calculateTdeeBreakdown(profile).maintenance;
}
/** Katch–McArdle uses estimated lean mass; an omitted body-fat value uses Mifflin. */
export function calculateHybridBMR(profile: Profile): number {
  assertProfile(profile);
  return profile.bodyFatPct === undefined ? calculateBmr(profile) : Math.round(370 + 21.6 * profile.weight * (1 - profile.bodyFatPct / 100));
}
/** Moderate goal adjustment, protein 1.8 g/kg, 30% fat, remaining carbohydrate. */
export function calculateGoals(profile: Profile): Goals {
  return calculateTargetsForTdee(profile, calculateTdee(profile));
}
/** Shared target allocation for baseline and reviewable adaptive maintenance estimates. */
export function calculateTargetsForTdee(profile: Profile, tdee: number): Goals {
  assertProfile(profile);
  if (!Number.isFinite(tdee) || tdee <= 0) throw new RangeError('Maintenance calories must be positive.');
  // 7700 kcal/kg is a planning approximation, not a predicted long-term weight trajectory.
  const requested = profile.weeklyRateKg === undefined ? (profile.goal === 'lose' ? 350 : 250) : profile.weeklyRateKg * 7700 / 7;
  const adjustment = profile.goal === 'lose' ? -Math.min(requested, tdee * 0.25) : profile.goal === 'gain' ? Math.min(requested, tdee * 0.15) : 0;
  const calories = Math.max(profile.sex === 'male' ? 1500 : 1200, Math.round((tdee + adjustment) / 10) * 10);
  return calculateMacrosForCalories(profile, calories);
}
/** Allocate a supplied calorie budget without applying the goal offset again. */
export function calculateMacrosForCalories(profile: Profile, calories: number): Goals {
  assertProfile(profile);
  if (!Number.isFinite(calories) || calories <= 0 || calories > 10000) throw new RangeError('Calories must be positive and no greater than 10,000.');
  const protein = Math.round(Math.min(profile.weight * 1.8, calories * 0.4 / 4));
  const fat = Math.round(calories * 0.3 / 9);
  return { calories, protein, carbs: Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4)), fat };
}
export function calculateDailyTargets(profile: Profile): Goals { return calculateGoals(profile); }
export function sumMacros(items: readonly { macros: Macros }[]): Macros {
  return items.reduce<Macros>((total, { macros }) => ({
    calories: total.calories + macros.calories, protein: total.protein + macros.protein,
    carbs: total.carbs + macros.carbs, fat: total.fat + macros.fat,
  }), { ...ZERO_MACROS });
}
export function scaleMacros(macros: Macros, multiplier: number): Macros {
  if (!Number.isFinite(multiplier) || multiplier <= 0) throw new RangeError('Serving multiplier must be positive.');
  return { calories: Math.round(macros.calories * multiplier), protein: Math.round(macros.protein * multiplier * 10) / 10,
    carbs: Math.round(macros.carbs * multiplier * 10) / 10, fat: Math.round(macros.fat * multiplier * 10) / 10 };
}
function adherence(actual: number, goal: number): number {
  return goal > 0 ? Math.round(Math.max(0, 1 - Math.abs(actual - goal) / goal) * 100) : 0;
}
/** Averages and adherence include logged days only; missing days stay visibly empty. */
export function calculateWeeklySummary(logs: readonly FoodLog[], goals: Goals, endDate: string = localDate()): WeeklySummary {
  const days = weekDates(endDate).map(date => {
    const entries = logs.filter(log => log.date === date); const macros = sumMacros(entries);
    return { date, macros, logged: entries.length > 0, adherence: entries.length ? adherence(macros.calories, goals.calories) : 0 };
  });
  const logged = days.filter(day => day.logged); const totals = sumMacros(logged); const count = logged.length;
  const average: Macros = { calories: count ? Math.round(totals.calories / count) : 0, protein: count ? Math.round(totals.protein / count) : 0,
    carbs: count ? Math.round(totals.carbs / count) : 0, fat: count ? Math.round(totals.fat / count) : 0 };
  return { days, loggedDays: count, average, adherence: count ? Math.round(logged.reduce((sum, day) => sum + day.adherence, 0) / count) : 0,
    proteinAdherence: count ? adherence(average.protein, goals.protein) : 0,
    carbsAdherence: count ? adherence(average.carbs, goals.carbs) : 0, fatAdherence: count ? adherence(average.fat, goals.fat) : 0 };
}
