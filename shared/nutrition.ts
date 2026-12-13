import { localDate, weekDates } from './dates';
import type { FoodLog, Goals, Macros, Profile, WeeklySummary } from './types';
export const ZERO_MACROS: Readonly<Macros> = Object.freeze({ calories: 0, protein: 0, carbs: 0, fat: 0 });
function assertProfile(profile: Profile): void {
  if (![profile.age, profile.height, profile.weight, profile.targetWeight, profile.activity].every(Number.isFinite) ||
      profile.age < 18 || profile.age > 100 || profile.height < 100 || profile.height > 250 ||
      profile.weight < 30 || profile.weight > 400 || profile.targetWeight < 30 || profile.targetWeight > 400 ||
      ![1.2, 1.375, 1.45, 1.55, 1.625, 1.725, 1.8, 1.9].includes(profile.activity)) {
    throw new RangeError('Enter a valid adult age (18–100), height (100–250 cm), and weight (30–400 kg).');
  }
  if (!['male', 'female'].includes(profile.sex) || !['lose', 'maintain', 'gain'].includes(profile.goal)) throw new RangeError('Choose a valid calculation sex and goal.');
  if (profile.bodyFatPct !== undefined && (!Number.isFinite(profile.bodyFatPct) || profile.bodyFatPct < 5 || profile.bodyFatPct > 60)) throw new RangeError('Body fat must be between 5 and 60 percent, or left blank.');
  if (profile.weeklyRateKg !== undefined && (!Number.isFinite(profile.weeklyRateKg) || profile.weeklyRateKg < 0 || profile.weeklyRateKg > 1 || (profile.goal !== 'maintain' && profile.weeklyRateKg === 0))) throw new RangeError('Choose a weekly rate greater than 0 and up to 1 kg, or 0 for maintenance.');
  if (profile.dailyStepsGoal !== undefined && (!Number.isFinite(profile.dailyStepsGoal) || profile.dailyStepsGoal < 0 || profile.dailyStepsGoal > 30000)) throw new RangeError('Daily steps must be between 0 and 30,000.');
}
/** Older saved profiles used classic factors. Map them to the current factor set. */
export function normalizeActivity(activity: number): 1.2 | 1.375 | 1.45 | 1.625 | 1.8 {
  if (activity === 1.55) return 1.45;
  if (activity === 1.725) return 1.625;
  if (activity === 1.9) return 1.8;
  return activity as 1.2 | 1.375 | 1.45 | 1.625 | 1.8;
}
export function bmi(profile: Profile): number { return profile.weight / ((profile.height / 100) ** 2); }
/** Boer lean body mass used when BMI is above 27.5. Height in cm and weight in kg. */
export function leanBodyMass(profile: Profile): number {
  return profile.sex === 'male'
    ? 0.407 * profile.weight + 0.267 * profile.height - 19.2
    : 0.252 * profile.weight + 0.473 * profile.height - 48.3;
}
function goalBodyWeight(profile: Profile): number { return bmi(profile) > 27.5 ? leanBodyMass(profile) : profile.weight; }
/** Protein goal by fitness goal. Lose 1.6 and gain muscle 2.2 and lifestyle 1.4 grams per kg. */
export function proteinGoalG(profile: Profile): number {
  assertProfile(profile);
  if (profile.proteinGoalG) return Math.round(profile.proteinGoalG);
  const factor = profile.goal === 'lose' ? 1.6 : profile.goal === 'gain' ? 2.2 : 1.4;
  return Math.round(goalBodyWeight(profile) * factor / 5) * 5;
}
/** Fat goal is 0.7 grams per kg with a 30 gram floor. */
export function fatGoalG(profile: Profile): number {
  assertProfile(profile);
  return Math.max(30, Math.floor(goalBodyWeight(profile) * 0.7));
}
/** Fiber goal by sex and age band. */
export function fiberGoalG(profile: Profile): number {
  assertProfile(profile);
  if (profile.fiberGoalG) return Math.round(profile.fiberGoalG);
  return profile.sex === 'male' ? (profile.age < 50 ? 30 : 25) : (profile.age < 50 ? 25 : 21);
}
/** Water goal rounds 50 ml per kg up to the nearest 250 ml glass step. */
export function waterGoalMl(profile: Profile): number {
  assertProfile(profile);
  if (profile.waterGoalMl) return Math.round(profile.waterGoalMl);
  return Math.ceil(profile.weight * 50 / 250) * 250;
}
/** Steps energy matches the reference profile checks at 68 kg. */
export function stepsKcal(steps: number, weightKg: number): number {
  if (!Number.isFinite(steps) || steps < 0 || !Number.isFinite(weightKg) || weightKg <= 0) return 0;
  return Math.floor(steps * weightKg * 0.0007);
}
/** Digestion energy from food actually eaten. Protein costs the most to digest. */
export function tefKcal(eaten: Macros): number {
  const protein = Math.max(0, eaten.protein) * 4 * 0.25;
  const carbs = Math.max(0, eaten.carbs) * 4 * 0.08;
  const fat = Math.max(0, eaten.fat) * 9 * 0.02;
  return Math.round(protein + carbs + fat);
}
export interface MinBurnToday {
  baseBmr: number; neatBuffer: number; steps: number; cardio: number; strength: number;
  activity: number; tef: number; total: number;
}
/** Minimum burn today grows through the day from real logged activity and food. */
export function calculateMinBurnToday(profile: Profile, input: { steps?: number; cardioKcal?: number; strengthKcal?: number; eaten?: Macros }): MinBurnToday {
  assertProfile(profile);
  const baseBmr = Math.floor(profile.bodyFatPct === undefined ? calculateBmrRaw(profile) : calculateHybridBMR(profile));
  const neatBuffer = Math.floor(baseBmr * 0.05);
  const steps = stepsKcal(input.steps ?? 0, profile.weight);
  const cardio = Math.max(0, Math.round(input.cardioKcal ?? 0));
  const strength = Math.max(0, Math.round(input.strengthKcal ?? 0));
  const activity = steps + cardio + strength;
  const tef = input.eaten ? tefKcal(input.eaten) : 0;
  return { baseBmr, neatBuffer, steps, cardio, strength, activity, tef, total: baseBmr + neatBuffer + activity + tef };
}
/** Rough water inside food when the food record has no measured water value. */
export function foodWaterEstimateMl(name: string, calories: number): number {
  const n = name.toLowerCase();
  if (/(juice|milk|lassi|chaas|buttermilk|shake|smoothie|coffee|chai|tea|soup|dal|rasam|sambar|curry|gravy|khichdi|porridge|oats)/.test(n)) return Math.round(Math.min(350, Math.max(120, calories * 0.45)));
  if (/(fruit|apple|banana|orange|watermelon|melon|grapes|mango|papaya|guava|salad|raita|curd|yogurt|yoghurt)/.test(n)) return Math.round(Math.min(250, Math.max(60, calories * 0.35)));
  if (/(rice|biryani|pulao|pasta|noodle|roti|bread|paratha|dosa|idli|poha|upma)/.test(n)) return Math.round(Math.min(180, Math.max(30, calories * 0.18)));
  return Math.round(Math.min(120, Math.max(0, calories * 0.08)));
}
/** Mifflin–St Jeor estimate in kcal/day, using kg and cm. */
export function calculateBmrRaw(profile: Profile): number {
  assertProfile(profile);
  return 10 * profile.weight + 6.25 * profile.height - 5 * profile.age + (profile.sex === 'male' ? 5 : -161);
}
export function calculateBmr(profile: Profile): number { return Math.round(calculateBmrRaw(profile)); }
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

const BASELINE_STEPS: Record<number, number> = {
  1.2: 4000,
  1.375: 6000,
  1.45: 8000,
  1.625: 10000,
  1.8: 12000,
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
  const factor = normalizeActivity(profile.activity);
  const baselineSteps = BASELINE_STEPS[factor]!;
  const dailySteps = Math.round(profile.dailyStepsGoal ?? baselineSteps);
  const stepKcal = (steps: number) => steps * profile.weight * 0.0007;
  const steps = Math.round(stepKcal(dailySteps));
  const activityTdee = bmr * factor + stepKcal(dailySteps - baselineSteps);
  const neatBuffer = Math.floor(bmr * 0.05);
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
  // Half a kilo a week is about 550 kcal a day. Muscle gain adds a flat 300 kcal.
  const rate = profile.weeklyRateKg ?? 0.5;
  const requested = rate * 1100;
  const adjustment = profile.goal === 'lose' ? -Math.min(requested, tdee * 0.25) : profile.goal === 'gain' ? 300 : 0;
  const calories = Math.max(profile.sex === 'male' ? 1500 : 1200, Math.round(tdee + adjustment));
  return calculateMacrosForCalories(profile, calories);
}
/** Allocate a supplied calorie budget without applying the goal offset again. */
export function calculateMacrosForCalories(profile: Profile, calories: number): Goals {
  assertProfile(profile);
  if (!Number.isFinite(calories) || calories <= 0 || calories > 10000) throw new RangeError('Calories must be positive and no greater than 10,000.');
  const protein = Math.min(proteinGoalG(profile), Math.round(calories * 0.4 / 4));
  const fat = fatGoalG(profile);
  return { calories: Math.round(calories), protein, carbs: Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4)), fat, fiber: fiberGoalG(profile), waterMl: waterGoalMl(profile) };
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
