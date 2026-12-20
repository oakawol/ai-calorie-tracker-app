import { localDate, weekDates } from './dates';
import type { FoodLog, Goals, Macros, MealType, Profile, WeeklySummary } from './types';
import { BULK_PROTEIN_MAX_G_PER_KG, BULK_PROTEIN_MIN_G_PER_KG, effectivePacePlan } from './pace';
import { bmrConstant, calculationBasis, calorieFloor } from './gender';
export function mealForHour(hour: number): MealType {
  if (hour >= 5 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 16) return 'lunch';
  if (hour >= 19 && hour < 23) return 'dinner';
  return 'snack';
}
export function mealForNow(now = new Date()): MealType { return mealForHour(now.getHours()); }
export const ZERO_MACROS: Readonly<Macros> = Object.freeze({ calories: 0, protein: 0, carbs: 0, fat: 0 });
function assertProfile(profile: Profile): void {
  const activity: number = profile.activity;
  if (!Number.isFinite(profile.age) || !Number.isFinite(profile.height) || !Number.isFinite(profile.weight) ||
      !Number.isFinite(profile.targetWeight) || !Number.isFinite(activity) ||
      profile.age < 18 || profile.age > 100 || profile.height < 100 || profile.height > 250 ||
      profile.weight < 30 || profile.weight > 400 || profile.targetWeight < 30 || profile.targetWeight > 400 ||
      (activity !== 1.2 && activity !== 1.375 && activity !== 1.45 && activity !== 1.55 &&
        activity !== 1.625 && activity !== 1.725 && activity !== 1.8 && activity !== 1.9)) {
    throw new RangeError('Enter a valid adult age (18–100), height (100–250 cm), and weight (30–400 kg).');
  }
  if ((profile.sex !== 'male' && profile.sex !== 'female' && profile.sex !== 'transgender' && profile.sex !== 'attackHelicopter') ||
      (profile.goal !== 'lose' && profile.goal !== 'maintain' && profile.goal !== 'gain')) throw new RangeError('Choose a valid gender and goal.');
  if (profile.calculationBasis !== undefined && profile.calculationBasis !== 'male' && profile.calculationBasis !== 'female' && profile.calculationBasis !== 'average') throw new RangeError('Choose a valid calculation basis.');
  if (profile.trainingExperience !== undefined && profile.trainingExperience !== 'beginner' && profile.trainingExperience !== 'intermediate' && profile.trainingExperience !== 'advanced') throw new RangeError('Choose a valid training experience.');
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
  const basis = calculationBasis(profile);
  if (basis === 'male') return 0.407 * profile.weight + 0.267 * profile.height - 19.2;
  if (basis === 'female') return 0.252 * profile.weight + 0.473 * profile.height - 48.3;
  const male = 0.407 * profile.weight + 0.267 * profile.height - 19.2;
  const female = 0.252 * profile.weight + 0.473 * profile.height - 48.3;
  return (male + female) / 2;
}
function goalBodyWeight(profile: Profile): number { return bmi(profile) > 27.5 ? leanBodyMass(profile) : profile.weight; }
function proteinGoalUnchecked(profile: Profile, basis: number): number {
  if (profile.proteinGoalG) {
    if (profile.goal !== 'gain') return Math.round(profile.proteinGoalG);
    return Math.round(Math.min(basis * BULK_PROTEIN_MAX_G_PER_KG, Math.max(basis * BULK_PROTEIN_MIN_G_PER_KG, profile.proteinGoalG)));
  }
  const factor = profile.goal === 'lose' ? 1.6 : profile.goal === 'gain' ? 2 : 1.4;
  return Math.round(basis * factor / 5) * 5;
}
/** Protein goal by fitness goal. Muscle gain stays inside 1.6 to 2.2 grams per kg. */
export function proteinGoalG(profile: Profile): number {
  assertProfile(profile);
  return proteinGoalUnchecked(profile, goalBodyWeight(profile));
}
function fatGoalUnchecked(basis: number): number {
  return Math.max(30, Math.floor(basis * 0.7));
}
/** Fat goal is 0.7 grams per kg with a 30 gram floor. */
export function fatGoalG(profile: Profile): number {
  assertProfile(profile);
  return fatGoalUnchecked(goalBodyWeight(profile));
}
function fiberGoalUnchecked(profile: Profile): number {
  if (profile.fiberGoalG) return Math.round(profile.fiberGoalG);
  const basis = calculationBasis(profile);
  if (basis === 'average') return profile.age < 50 ? 28 : 23;
  return basis === 'male' ? (profile.age < 50 ? 30 : 25) : (profile.age < 50 ? 25 : 21);
}
/** Fiber goal by calculation basis and age band. */
export function fiberGoalG(profile: Profile): number {
  assertProfile(profile);
  return fiberGoalUnchecked(profile);
}
function waterGoalUnchecked(profile: Profile): number {
  if (profile.waterGoalMl) return Math.round(profile.waterGoalMl);
  return Math.ceil(profile.weight * 50 / 250) * 250;
}
/** Water goal rounds 50 ml per kg up to the nearest 250 ml glass step. */
export function waterGoalMl(profile: Profile): number {
  assertProfile(profile);
  return waterGoalUnchecked(profile);
}
/** One water goal source for every screen. Custom profile goal wins. */
export function resolveWaterGoalMl(profile: Profile, goals?: Goals | null): number {
  if (profile.waterGoalMl && Number.isFinite(profile.waterGoalMl) && profile.waterGoalMl > 0) {
    return Math.round(profile.waterGoalMl);
  }
  if (goals?.waterMl && Number.isFinite(goals.waterMl) && goals.waterMl > 0) {
    return Math.round(goals.waterMl);
  }
  try { return waterGoalMl(profile); } catch { return 2500; }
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
  baseBmr: number; neatBuffer: number; steps: number;
  activity: number; tef: number; total: number;
}
/** Minimum burn today grows through the day from real logged activity and food. */
export function calculateMinBurnToday(profile: Profile, input: { steps?: number; eaten?: Macros }): MinBurnToday {
  assertProfile(profile);
  const rawBmr = profile.bodyFatPct === undefined ? bmrRawUnchecked(profile) : hybridBmrUnchecked(profile);
  const baseBmr = Math.floor(rawBmr);
  const neatBuffer = Math.floor(baseBmr * 0.05);
  const steps = stepsKcal(input.steps ?? 0, profile.weight);
  const activity = steps;
  const tef = input.eaten ? tefKcal(input.eaten) : 0;
  return { baseBmr, neatBuffer, steps, activity, tef, total: Math.round(rawBmr * 1.05) + activity + tef };
}
/** Rough water inside food when the food record has no measured water value. */
export function foodWaterEstimateMl(name: string, calories: number): number {
  const n = name.toLowerCase();
  if (/(juice|milk|lassi|chaas|buttermilk|shake|smoothie|coffee|chai|tea|soup|dal|rasam|sambar|curry|gravy|khichdi|porridge|oats)/.test(n)) return Math.round(Math.min(350, Math.max(120, calories * 0.45)));
  if (/(fruit|apple|banana|orange|watermelon|melon|grapes|mango|papaya|guava|salad|raita|curd|yogurt|yoghurt)/.test(n)) return Math.round(Math.min(250, Math.max(60, calories * 0.35)));
  if (/(rice|biryani|pulao|pasta|noodle|roti|bread|paratha|dosa|idli|poha|upma)/.test(n)) return Math.round(Math.min(180, Math.max(30, calories * 0.18)));
  return Math.round(Math.min(120, Math.max(0, calories * 0.08)));
}
function bmrRawUnchecked(profile: Profile): number {
  return 10 * profile.weight + 6.25 * profile.height - 5 * profile.age + bmrConstant(profile);
}
function hybridBmrUnchecked(profile: Profile): number {
  return profile.bodyFatPct === undefined ? Math.round(bmrRawUnchecked(profile)) : Math.round(370 + 21.6 * profile.weight * (1 - profile.bodyFatPct / 100));
}
/** Mifflin–St Jeor estimate in kcal/day, using kg and cm. */
export function calculateBmrRaw(profile: Profile): number {
  assertProfile(profile);
  return bmrRawUnchecked(profile);
}
export function calculateBmr(profile: Profile): number {
  assertProfile(profile);
  return Math.round(bmrRawUnchecked(profile));
}
export interface TdeeBreakdown {
  bmr: number;
  tef: number;
  steps: number;
  neatBuffer: number;
  neatBufferOnly: number;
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
 * Maintenance estimate uses the reference activity factor only.
 * TDEE equals BMR times activity factor. Steps and food TEF are not
 * added again here because Min burn today grows from real daily data.
 */
export function calculateTdeeBreakdown(profile: Profile): TdeeBreakdown {
  assertProfile(profile);
  const bmr = hybridBmrUnchecked(profile);
  const factor = normalizeActivity(profile.activity);
  const baselineSteps = BASELINE_STEPS[factor]!;
  const dailySteps = Math.round(profile.dailyStepsGoal ?? baselineSteps);
  const neatBuffer = Math.floor(bmr * 0.05);
  const maintenance = Math.round(bmr * factor);
  return { bmr, tef: 0, steps: 0, neatBuffer, neatBufferOnly: neatBuffer, maintenance, dailySteps, baselineSteps };
}

function tdeeUnchecked(profile: Profile): number {
  return Math.round(hybridBmrUnchecked(profile) * normalizeActivity(profile.activity));
}
export function calculateTdee(profile: Profile): number {
  assertProfile(profile);
  return tdeeUnchecked(profile);
}
/** Katch–McArdle uses estimated lean mass; an omitted body-fat value uses Mifflin. */
export function calculateHybridBMR(profile: Profile): number {
  assertProfile(profile);
  return hybridBmrUnchecked(profile);
}
function macrosForCaloriesUnchecked(profile: Profile, calories: number): Goals {
  if (!Number.isFinite(calories) || calories <= 0 || calories > 10000) throw new RangeError('Calories must be positive and no greater than 10,000.');
  const basis = goalBodyWeight(profile);
  const protein = Math.min(proteinGoalUnchecked(profile, basis), Math.round(calories * 0.4 / 4));
  const fat = fatGoalUnchecked(basis);
  return { calories: Math.round(calories), protein, carbs: Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4)), fat, fiber: fiberGoalUnchecked(profile), waterMl: waterGoalUnchecked(profile) };
}
function targetsForTdeeUnchecked(profile: Profile, tdee: number): Goals {
  const floor = calorieFloor(profile);
  const adjustment = effectivePacePlan({
    goal: profile.goal,
    selectedRateKg: profile.weeklyRateKg,
    weightKg: profile.weight,
    experience: profile.trainingExperience,
    maintenanceKcal: tdee,
    calorieFloorKcal: floor,
  }).dailyKcalChange;
  const calories = Math.max(floor, Math.round(tdee + adjustment));
  return macrosForCaloriesUnchecked(profile, calories);
}
/** Moderate goal adjustment, protein 1.8 g/kg, 30% fat, remaining carbohydrate. */
export function calculateGoals(profile: Profile): Goals {
  assertProfile(profile);
  return targetsForTdeeUnchecked(profile, tdeeUnchecked(profile));
}
/** Shared target allocation for baseline and reviewable adaptive maintenance estimates. */
export function calculateTargetsForTdee(profile: Profile, tdee: number): Goals {
  assertProfile(profile);
  if (!Number.isFinite(tdee) || tdee <= 0) throw new RangeError('Maintenance calories must be positive.');
  return targetsForTdeeUnchecked(profile, tdee);
}
/** Allocate a supplied calorie budget without applying the goal offset again. */
export function calculateMacrosForCalories(profile: Profile, calories: number): Goals {
  assertProfile(profile);
  return macrosForCaloriesUnchecked(profile, calories);
}
export function calculateDailyTargets(profile: Profile): Goals { return calculateGoals(profile); }
export function sumMacros(items: readonly { macros: Macros }[]): Macros {
  let calories = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;
  for (const item of items) {
    const macros = item.macros;
    calories += macros.calories;
    protein += macros.protein;
    carbs += macros.carbs;
    fat += macros.fat;
  }
  return { calories, protein, carbs, fat };
}
export function scaleMacros(macros: Macros, multiplier: number): Macros {
  if (!Number.isFinite(multiplier) || multiplier <= 0) throw new RangeError('Serving multiplier must be positive.');
  return { calories: Math.round(macros.calories * multiplier), protein: Math.round(macros.protein * multiplier * 10) / 10,
    carbs: Math.round(macros.carbs * multiplier * 10) / 10, fat: Math.round(macros.fat * multiplier * 10) / 10 };
}

/** Label rounding tolerance for a nutrient that is part of a larger total. */
export const CARB_PART_TOLERANCE_G = 0.5;
export const SATURATED_FAT_TOLERANCE_G = 0.1;

/** Fiber is part of total carbs, so it cannot pass carbs beyond rounding. */
export function fiberExceedsCarbs(fiber: number | undefined, carbs: number): boolean {
  return fiber !== undefined && Number.isFinite(fiber) && Number.isFinite(carbs)
    && fiber > carbs + CARB_PART_TOLERANCE_G;
}

/**
 * Saturated fat after total fat was edited. When the edited fat no longer
 * covers the old saturated value, saturated becomes unknown. It is never
 * clamped to the new fat and never turned into zero.
 */
export function saturatedFatAfterFatEdit(
  saturatedFat: number | undefined,
  editedFat: number,
  fatWasEdited: boolean,
): number | undefined {
  if (saturatedFat === undefined || !fatWasEdited) return saturatedFat;
  return Number.isFinite(saturatedFat) && Number.isFinite(editedFat)
    && saturatedFat <= editedFat + SATURATED_FAT_TOLERANCE_G
    ? saturatedFat
    : undefined;
}
function adherence(actual: number, goal: number): number {
  return goal > 0 ? Math.round(Math.max(0, 1 - Math.abs(actual - goal) / goal) * 100) : 0;
}
/** Averages and adherence include logged days only; missing days stay visibly empty. */
export function calculateWeeklySummary(logs: readonly FoodLog[], goals: Goals, endDate: string = localDate()): WeeklySummary {
  const dates = weekDates(endDate);
  const firstDate = dates[0]!;
  const lastDate = dates[6]!;
  const byDate = new Map<string, { macros: Macros; logged: boolean }>();
  for (const date of dates) {
    byDate.set(date, { macros: { calories: 0, protein: 0, carbs: 0, fat: 0 }, logged: false });
  }
  let lastLogDate = '';
  let lastDay: { macros: Macros; logged: boolean } | null = null;
  for (const log of logs) {
    if (log.date !== lastLogDate) {
      lastLogDate = log.date;
      lastDay = log.date < firstDate || log.date > lastDate ? null : byDate.get(log.date) ?? null;
    }
    if (!lastDay) continue;
    lastDay.logged = true;
    lastDay.macros.calories += log.macros.calories;
    lastDay.macros.protein += log.macros.protein;
    lastDay.macros.carbs += log.macros.carbs;
    lastDay.macros.fat += log.macros.fat;
  }
  const days: WeeklySummary['days'] = [];
  let count = 0;
  let adherenceTotal = 0;
  const totals: Macros = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  for (const [date, day] of byDate) {
    const dayAdherence = day.logged ? adherence(day.macros.calories, goals.calories) : 0;
    days.push({ date, macros: day.macros, logged: day.logged, adherence: dayAdherence });
    if (!day.logged) continue;
    count += 1;
    adherenceTotal += dayAdherence;
    totals.calories += day.macros.calories;
    totals.protein += day.macros.protein;
    totals.carbs += day.macros.carbs;
    totals.fat += day.macros.fat;
  }
  const average: Macros = { calories: count ? Math.round(totals.calories / count) : 0, protein: count ? Math.round(totals.protein / count) : 0,
    carbs: count ? Math.round(totals.carbs / count) : 0, fat: count ? Math.round(totals.fat / count) : 0 };
  return { days, loggedDays: count, average, adherence: count ? Math.round(adherenceTotal / count) : 0,
    proteinAdherence: count ? adherence(average.protein, goals.protein) : 0,
    carbsAdherence: count ? adherence(average.carbs, goals.carbs) : 0, fatAdherence: count ? adherence(average.fat, goals.fat) : 0 };
}
