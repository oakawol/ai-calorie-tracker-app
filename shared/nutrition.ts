import { localDate, weekDates } from './dates';
import type { Food, FoodLog, Goals, Macros, MealType, Profile, WeeklySummary } from './types';
import { BULK_PROTEIN_MAX_G_PER_KG, BULK_PROTEIN_MIN_G_PER_KG, effectivePacePlan } from './pace';
import { bmrConstant, calculationBasis, calorieFloor } from './gender';
import { customNutritionTargetError, isValidFiberTarget, isValidWaterTarget, sanitizeRestoredNutritionTargets } from './profileTargets';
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
    throw new RangeError('Enter a valid adult age (18 to 100), height (100 to 250 cm), and weight (30 to 400 kg).');
  }
  if ((profile.sex !== 'male' && profile.sex !== 'female' && profile.sex !== 'transgender' && profile.sex !== 'attackHelicopter') ||
      (profile.goal !== 'lose' && profile.goal !== 'maintain' && profile.goal !== 'gain')) throw new RangeError('Choose a valid gender and goal.');
  if (profile.calculationBasis !== undefined && profile.calculationBasis !== 'male' && profile.calculationBasis !== 'female' && profile.calculationBasis !== 'average') throw new RangeError('Choose a valid calculation basis.');
  if (profile.trainingExperience !== undefined && profile.trainingExperience !== 'beginner' && profile.trainingExperience !== 'intermediate' && profile.trainingExperience !== 'advanced') throw new RangeError('Choose a valid training experience.');
  if (profile.bodyFatPct !== undefined && (!Number.isFinite(profile.bodyFatPct) || profile.bodyFatPct < 5 || profile.bodyFatPct > 60)) throw new RangeError('Body fat must be between 5 and 60 percent, or left blank.');
  if (profile.weeklyRateKg !== undefined && (!Number.isFinite(profile.weeklyRateKg) || profile.weeklyRateKg < 0 || profile.weeklyRateKg > 1 || (profile.goal !== 'maintain' && profile.weeklyRateKg === 0))) throw new RangeError('Choose a weekly rate greater than 0 and up to 1 kg, or 0 for maintenance.');
  const targetError = customNutritionTargetError(profile);
  if (targetError) throw new RangeError(targetError);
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
  if (profile.proteinGoalG !== undefined) {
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
  if (profile.fiberGoalG !== undefined) return Math.round(profile.fiberGoalG);
  const basis = calculationBasis(profile);
  if (basis === 'average') return profile.age < 50 ? 28 : 23;
  return basis === 'male' ? (profile.age < 50 ? 30 : 25) : (profile.age < 50 ? 25 : 21);
}
/** Fiber goal by calculation basis and age band. */
export function fiberGoalG(profile: Profile): number {
  assertProfile(profile);
  return fiberGoalUnchecked(profile);
}
/**
 * One fiber goal source for weekly and profile surfaces. A custom profile
 * goal wins, then a saved manual goal, then the age and basis formula.
 * A stale default in saved goals must never hide the user goal.
 */
export function resolveFiberGoalG(profile: Profile, goals?: Goals | null): number {
  if (isValidFiberTarget(profile.fiberGoalG)) {
    return Math.round(profile.fiberGoalG);
  }
  if (isValidFiberTarget(goals?.fiber)) return Math.round(goals.fiber);
  try { return fiberGoalG(sanitizeRestoredNutritionTargets(profile)); } catch { return 30; }
}
/**
 * Target weight must sit in the goal direction. Plain English with no
 * dashes, shared by both profile saves so they cannot drift apart.
 */
export function targetDirectionError(
  goal: Profile['goal'],
  weightKg: number,
  targetWeightKg: number,
): string | null {
  if (!Number.isFinite(weightKg) || !Number.isFinite(targetWeightKg)) return null;
  if (goal === 'lose' && targetWeightKg >= weightKg) {
    return 'Your target weight should be below your current weight for weight loss.';
  }
  if (goal === 'gain' && targetWeightKg <= weightKg) {
    return 'Your target weight should be above your current weight for muscle gain.';
  }
  return null;
}
/**
 * Days a maintain goal has stayed inside half a kilo of target.
 * The claim needs cover, not just two far apart weigh ins: the
 * latest weigh in must be inside the last week, and walking back
 * each in range weigh in must sit within a week of the next one.
 * A stale latest weigh in or a long uncovered gap ends the count
 * instead of stretching stable across days nobody measured.
 */
export function maintainStableDays(
  weights: readonly { date: string; weight: number }[],
  goalWeightKg: number,
  todayDate: string,
): number {
  if (!Number.isFinite(goalWeightKg) || goalWeightKg < 30 || goalWeightKg > 400) return 0;
  const dayNumber = (date: string): number | null => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const parsed = new Date(`${date}T12:00:00Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
    return Math.round(parsed.getTime() / 86400000);
  };
  const today = dayNumber(todayDate);
  if (today === null) return 0;
  const past = weights
    .map(entry => ({ day: dayNumber(entry.date), weight: entry.weight }))
    .filter((entry): entry is { day: number; weight: number } => entry.day !== null
      && entry.day <= today
      && Number.isFinite(entry.weight) && entry.weight >= 30 && entry.weight <= 400)
    .sort((a, b) => a.day - b.day);
  const latest = past.at(-1);
  if (!latest || today - latest.day > 7) return 0;
  const low = goalWeightKg - 0.5;
  const high = goalWeightKg + 0.5;
  let firstStableDay: number | null = null;
  let nextDay = latest.day;
  for (let index = past.length - 1; index >= 0; index -= 1) {
    const entry = past[index]!;
    if (entry.weight < low || entry.weight > high) break;
    if (nextDay - entry.day > 7) break;
    firstStableDay = entry.day;
    nextDay = entry.day;
  }
  return firstStableDay === null ? 0 : latest.day - firstStableDay + 1;
}
/**
 * Total water from food plus beverages, not an instruction to drink this
 * volume of plain water. Keep the existing weight estimate only within
 * the published adult adequate-intake reference band (EFSA 2.0/2.5 L;
 * National Academies 2.7/3.7 L). The cap is for automatic app goals and
 * not a physiological upper limit: heat, sport and medical guidance vary.
 * https://www.efsa.europa.eu/en/press/news/nda100326
 * https://www.nationalacademies.org/read/10925/chapter/6
 */
function automaticWaterRange(profile: Profile): [number, number] {
  const basis = calculationBasis(profile);
  return basis === 'female' ? [2000, 2700] : basis === 'male' ? [2500, 3700] : [2250, 3200];
}
function waterGoalUnchecked(profile: Profile): number {
  if (profile.waterGoalMl !== undefined) return Math.round(profile.waterGoalMl);
  const [low, high] = automaticWaterRange(profile);
  return Math.min(high, Math.max(low, Math.ceil(profile.weight * 50 / 250) * 250));
}
export function waterGoalMl(profile: Profile): number {
  assertProfile(profile);
  return waterGoalUnchecked(profile);
}
/** One total-water goal source for every screen. Custom profile goal wins. */
export function resolveWaterGoalMl(profile: Profile, goals?: Goals | null): number {
  if (isValidWaterTarget(profile.waterGoalMl)) return Math.round(profile.waterGoalMl);
  if (isValidWaterTarget(goals?.waterMl)) {
    if (goals?.manualGoals) return Math.round(goals.waterMl);
    // Older automatic goals may have been calculated before the reference
    // cap. Don't mistake those saved defaults for a custom target.
    const [low, high] = automaticWaterRange(profile);
    return Math.round(Math.min(high, Math.max(low, goals.waterMl)));
  }
  try { return waterGoalMl(sanitizeRestoredNutritionTargets(profile)); } catch { return 2500; }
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
  // For a low manual budget, protein and fat cannot together exceed
  // the calorie target. Carbs receive the nonnegative remainder.
  const fat = Math.min(fatGoalUnchecked(basis), Math.max(0, Math.floor((calories - protein * 4) / 9)));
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

/**
 * Only a typed or changed extra can block a macro edit.
 * An untouched extra that no longer fits becomes unknown at save.
 * It is never clamped and never turned into zero.
 */
export function changedExtraExceedsParent(
  changed: boolean,
  value: number | undefined,
  parent: number,
  toleranceG: number,
): boolean {
  return changed && value !== undefined && Number.isFinite(value) && Number.isFinite(parent)
    && value > parent + toleranceG;
}

/**
 * Large pack estimate caps scale with the known serving, pack or
 * ingredient weight, same formula as the server estimateCapsForGrams.
 * A flat 20000 kcal cap rejected an honest 5 kg pack: at 9.5 kcal per
 * gram a 5 kg pack can honestly hold 47510 kcal, and its carbs or fat
 * can honestly pass the old 3000 g macro cap. With no known weight the
 * old caps stay, so a meal of unknown weight cannot claim large pack
 * numbers. Sodium scales at 400 mg per gram of known weight. The
 * weight is clamped at 5000 g, the largest pack or serving weight the
 * scanner accepts, exactly like the server.
 */
export function estimateCapsForGrams(grams?: number | null): {
  calories: number; macro: number; optional: number; sodiumMg: number;
} {
  const known = Number(grams);
  const weight = Number.isFinite(known) && known > 0 ? Math.min(known, 5000) : 0;
  return {
    calories: Math.max(20000, weight * 9.5 + 10),
    macro: Math.max(3000, weight + Math.max(0.5, weight * 0.02)),
    optional: Math.max(1000, weight + Math.max(0.5, weight * 0.02)),
    sodiumMg: Math.max(100000, weight * 400),
  };
}

export interface PhysicalNutritionInput {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Optional nutrients stay undefined when unknown. Unknown is never zero. */
  fiber?: number;
  sugar?: number;
  saturatedFat?: number;
  sodiumMg?: number;
  servingGrams?: number;
}

export type PhysicalNutritionField =
  | 'calories' | 'protein' | 'carbs' | 'fat'
  | 'fiber' | 'sugar' | 'saturatedFat' | 'sodiumMg' | 'servingGrams';

export interface PhysicalNutritionIssue {
  field: PhysicalNutritionField;
  message: string;
}

const roundPhysical = (value: number): number => Math.round(value * 10) / 10;

/**
 * Shared physical nutrition check for Quick Add, the confirm preview and
 * scanner validation.
 *
 * Fiber and sugar are both parts of total carbs, so each one and their
 * sum must fit inside carbs. Saturated fat must fit inside total fat.
 * When serving grams are known, no macro can pass the serving weight,
 * protein plus carbs plus fat cannot pass the serving weight, sodium
 * cannot pass the serving weight, and calories cannot pass about nine
 * kilocalories per gram. Small allowances cover label rounding: half a
 * gram on carb parts, a little room on each macro, and the larger of
 * ten kilocalories or half a kilocalorie per gram on energy.
 *
 * Optional nutrients are checked only when present. A missing optional
 * value is unknown and is never treated as zero here.
 */
export function physicalNutritionIssues(
  input: PhysicalNutritionInput,
  options: { carbPartToleranceG?: number; saturatedFatToleranceG?: number } = {},
): PhysicalNutritionIssue[] {
  const carbTolerance = options.carbPartToleranceG ?? CARB_PART_TOLERANCE_G;
  const saturatedTolerance = options.saturatedFatToleranceG ?? SATURATED_FAT_TOLERANCE_G;
  const issues: PhysicalNutritionIssue[] = [];
  const core: [PhysicalNutritionField, string, number][] = [
    ['calories', 'Calories', input.calories],
    ['protein', 'Protein', input.protein],
    ['carbs', 'Carbs', input.carbs],
    ['fat', 'Fat', input.fat],
  ];
  for (const [field, label, value] of core) {
    if (!Number.isFinite(value) || value < 0) {
      issues.push({ field, message: label + ' must be a valid number.' });
    }
  }
  const optional: [PhysicalNutritionField, string, number | undefined][] = [
    ['fiber', 'Fiber', input.fiber],
    ['sugar', 'Sugar', input.sugar],
    ['saturatedFat', 'Saturated fat', input.saturatedFat],
    ['sodiumMg', 'Sodium', input.sodiumMg],
  ];
  for (const [field, label, value] of optional) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      issues.push({ field, message: label + ' must be a valid number or stay blank if unknown.' });
    }
  }
  if (issues.length) return issues;

  if (input.fiber !== undefined && input.fiber > input.carbs + carbTolerance) {
    issues.push({
      field: 'fiber',
      message: 'Fiber cannot be more than total carbs (' + roundPhysical(input.carbs) + ' g). Lower fiber or raise carbs.',
    });
  }
  if (input.sugar !== undefined && input.sugar > input.carbs + carbTolerance) {
    issues.push({
      field: 'sugar',
      message: 'Sugar cannot be more than total carbs (' + roundPhysical(input.carbs) + ' g). Lower sugar or raise carbs.',
    });
  }
  if (input.fiber !== undefined && input.sugar !== undefined
    && input.fiber + input.sugar > input.carbs + carbTolerance
    && !issues.some(issue => issue.field === 'fiber' || issue.field === 'sugar')) {
    // Neither part alone proves which reading is wrong, so both fields
    // are named. Scanner callers drop both to unknown, never to zero.
    const message = 'Fiber plus sugar cannot be more than total carbs (' + roundPhysical(input.carbs)
      + ' g). Lower fiber or sugar, or raise carbs.';
    issues.push({ field: 'fiber', message }, { field: 'sugar', message });
  }
  if (input.saturatedFat !== undefined && input.saturatedFat > input.fat + saturatedTolerance) {
    issues.push({
      field: 'saturatedFat',
      message: 'Saturated fat cannot be more than total fat (' + roundPhysical(input.fat) + ' g). Lower saturated fat or raise fat.',
    });
  }

  const serving = input.servingGrams;
  if (serving !== undefined) {
    if (!Number.isFinite(serving) || serving <= 0) {
      issues.push({ field: 'servingGrams', message: 'Serving grams must be a valid number or stay blank if unknown.' });
      return issues;
    }
    const eachTolerance = Math.max(0.5, serving * 0.02);
    const gramFields: [PhysicalNutritionField, string, number | undefined][] = [
      ['protein', 'Protein', input.protein],
      ['carbs', 'Carbs', input.carbs],
      ['fat', 'Fat', input.fat],
      ['fiber', 'Fiber', input.fiber],
      ['sugar', 'Sugar', input.sugar],
      ['saturatedFat', 'Saturated fat', input.saturatedFat],
    ];
    for (const [field, label, value] of gramFields) {
      if (value !== undefined && value > serving + eachTolerance
        && !issues.some(issue => issue.field === field)) {
        issues.push({
          field,
          message: label + ' cannot be more than the serving weight (' + roundPhysical(serving)
            + ' g). Lower ' + label.toLowerCase() + ' or raise serving grams.',
        });
      }
    }
    const macroSum = input.protein + input.carbs + input.fat;
    if (macroSum > serving + Math.max(1.5, serving * 0.05)) {
      issues.push({
        field: 'servingGrams',
        message: 'Protein plus carbs plus fat (' + roundPhysical(macroSum)
          + ' g) cannot be more than the serving weight (' + roundPhysical(serving)
          + ' g). Lower the macros or raise serving grams.',
      });
    }
    const calorieLimit = serving * 9 + Math.max(10, serving * 0.5);
    if (input.calories > calorieLimit) {
      issues.push({
        field: 'calories',
        message: 'Calories cannot be more than about 9 kcal per gram of this serving ('
          + roundPhysical(serving) + ' g). Lower calories or raise serving grams.',
      });
    }
    if (input.sodiumMg !== undefined && input.sodiumMg > serving * 1000 + Math.max(10, serving * 10)) {
      issues.push({
        field: 'sodiumMg',
        message: 'Sodium cannot be more than the serving weight. Lower sodium or raise serving grams.',
      });
    }
  }
  return issues;
}

/** First physical nutrition problem as a user message, or null when sound. */
export function physicalNutritionError(
  input: PhysicalNutritionInput,
  options: { carbPartToleranceG?: number; saturatedFatToleranceG?: number } = {},
): string | null {
  return physicalNutritionIssues(input, options)[0]?.message ?? null;
}

/**
 * Last physical check before a food enters the diary, a saved routine or
 * an edited log, including direct adds and voice cards that never pass
 * the confirm preview. Impossible core macros throw so nothing false is
 * saved. Impossible optional nutrients become unknown in every copy
 * (direct field, micronutrients and per 100 g) and are named missing.
 * A blank optional nutrient stays blank. Unknown is never zero.
 */
export function checkedFoodNutrition<T extends Food>(food: T): T {
  const servingGrams = food.servingGrams !== undefined
    && Number.isFinite(food.servingGrams) && food.servingGrams > 0
    ? food.servingGrams : undefined;
  const optional = {
    fiber: food.fiber ?? food.micronutrients?.fiber_g,
    sugar: food.sugar ?? food.micronutrients?.sugar_g,
    saturatedFat: food.saturatedFat ?? food.micronutrients?.saturated_fat_g,
    sodiumMg: food.sodiumMg ?? food.micronutrients?.sodium_mg,
  };
  const issues = physicalNutritionIssues({
    calories: food.macros.calories,
    protein: food.macros.protein,
    carbs: food.macros.carbs,
    fat: food.macros.fat,
    ...optional,
    servingGrams,
  });
  const optionalFields = new Set(['fiber', 'sugar', 'saturatedFat', 'sodiumMg']);
  const core = issues.find(issue => !optionalFields.has(issue.field));
  if (core) throw new Error(core.message);
  const dropped = new Set<string>(issues.map(issue => issue.field));
  // These newer label fields must also be checked at the last diary
  // boundary, not only inside the barcode/preview UI. A voice card,
  // saved routine or direct edit can bypass that UI entirely.
  const transFat = food.transFat ?? food.micronutrients?.trans_fat_g;
  const addedSugar = food.addedSugar ?? food.micronutrients?.added_sugar_g;
  const sugarLimit = !dropped.has('sugar') && optional.sugar !== undefined
    ? optional.sugar : food.macros.carbs;
  if (transFat !== undefined && (!Number.isFinite(transFat) || transFat < 0
    || transFat > food.macros.fat + 0.2)) dropped.add('transFat');
  if (addedSugar !== undefined && (!Number.isFinite(addedSugar) || addedSugar < 0
    || addedSugar > sugarLimit + CARB_PART_TOLERANCE_G)) dropped.add('addedSugar');
  const ingredients = food.ingredients?.map(item => {
    const dropFiber = item.fiber_g !== undefined
      && (!Number.isFinite(item.fiber_g) || item.fiber_g < 0 || item.fiber_g > item.carbs_g + CARB_PART_TOLERANCE_G);
    const dropSugar = item.sugar_g !== undefined
      && (!Number.isFinite(item.sugar_g) || item.sugar_g < 0 || item.sugar_g > item.carbs_g + CARB_PART_TOLERANCE_G);
    const dropBoth = item.fiber_g !== undefined && item.sugar_g !== undefined
      && item.fiber_g + item.sugar_g > item.carbs_g + CARB_PART_TOLERANCE_G;
    if (!dropFiber && !dropSugar && !dropBoth) return item;
    const next = { ...item };
    if (dropFiber || dropBoth) delete next.fiber_g;
    if (dropSugar || dropBoth) delete next.sugar_g;
    return next;
  });
  const ingredientsChanged = ingredients?.some((item, index) => item !== food.ingredients?.[index]);
  if (!dropped.size && !ingredientsChanged && servingGrams === food.servingGrams) return food;
  const micronutrients = { ...(food.micronutrients ?? {}) };
  const per100 = food.nutritionPer100g ? { ...food.nutritionPer100g } : undefined;
  const missing = new Set(food.missingNutrients ?? []);
  const clear = (field: string, microKey: string, per100Key: string, missingName: string) => {
    if (!dropped.has(field)) return;
    delete (micronutrients as Record<string, number | undefined>)[microKey];
    if (per100) delete (per100 as Record<string, number | undefined>)[per100Key];
    missing.add(missingName);
  };
  clear('fiber', 'fiber_g', 'fiber', 'fiber');
  clear('sugar', 'sugar_g', 'sugar', 'sugar');
  clear('saturatedFat', 'saturated_fat_g', 'saturatedFat', 'saturated fat');
  clear('sodiumMg', 'sodium_mg', 'sodiumMg', 'sodium');
  clear('transFat', 'trans_fat_g', 'transFat', 'trans fat');
  clear('addedSugar', 'added_sugar_g', 'addedSugar', 'added sugar');
  return {
    ...food,
    ...(servingGrams === undefined ? { servingGrams: undefined } : {}),
    ...(dropped.has('fiber') ? { fiber: undefined } : {}),
    ...(dropped.has('sugar') ? { sugar: undefined } : {}),
    ...(dropped.has('saturatedFat') ? { saturatedFat: undefined } : {}),
    ...(dropped.has('sodiumMg') ? { sodiumMg: undefined } : {}),
    ...(dropped.has('transFat') ? { transFat: undefined } : {}),
    ...(dropped.has('addedSugar') ? { addedSugar: undefined } : {}),
    ...(Object.keys(micronutrients).length ? { micronutrients } : { micronutrients: undefined }),
    ...(per100 ? { nutritionPer100g: per100 } : {}),
    ...(missing.size ? { missingNutrients: [...missing] } : {}),
    ...(ingredientsChanged ? { ingredients } : {}),
  };
}

/**
 * Weekly goal check wording by goal type. Plain English with no dashes.
 * At or under goal is good news only for weight loss. Maintenance wants
 * close to goal and weight gain wants at or above goal.
 */
export function weeklyGoalMessage(
  goal: Profile['goal'],
  averageCalories: number,
  goalCalories: number,
  loggedDays: number,
): string {
  if (loggedDays === 0) {
    return 'No food logs this week, so goal alignment cannot be judged honestly yet.';
  }
  const average = Math.round(averageCalories);
  const target = Math.round(goalCalories);
  const difference = Math.abs(average - target);
  if (goal === 'gain') {
    return average >= target
      ? 'Average logged calories ' + average + ' kcal sit at or above your ' + target
        + ' kcal goal. That supports steady weight gain.'
      : 'Average logged calories ' + average + ' kcal sit below your ' + target
        + ' kcal goal by ' + difference + ' kcal. Adding a nourishing snack can help you gain weight.';
  }
  if (goal === 'maintain') {
    const closeBand = Math.max(100, Math.round(target * 0.05));
    if (difference <= closeBand) {
      return 'Average logged calories ' + average + ' kcal sit close to your ' + target
        + ' kcal goal. That supports steady maintenance.';
    }
    return average < target
      ? 'Average logged calories ' + average + ' kcal sit below your ' + target
        + ' kcal goal by ' + difference + ' kcal. Eating a little more can help you maintain weight.'
      : 'Average logged calories ' + average + ' kcal sit above your ' + target
        + ' kcal goal by ' + difference + ' kcal. Small trims can help you maintain weight.';
  }
  return average <= target
    ? 'Average logged calories ' + average + ' kcal sit at or under your ' + target
      + ' kcal goal. That supports steady weight loss.'
    : 'Average logged calories ' + average + ' kcal sit above your ' + target
      + ' kcal goal by ' + difference + ' kcal. Small trims beat big bans.';
}
/**
 * Honest wording for the confirmed complete days estimate. Days the user
 * already confirmed are never described as missing. A zero estimate says
 * why, and maintenance is judged from the same confirmed days.
 */
export function weeklyCompletedMessage(input: {
  goal: Profile['goal'];
  completedDays: number;
  estimatedKg: number | null;
  completedAverageCalories: number | null;
  maintenanceCalories: number | null;
  formatWeight: (kg: number) => string;
}): string {
  const { goal, completedDays, estimatedKg, completedAverageCalories, maintenanceCalories } = input;
  const noun = goal === 'gain' ? 'weight gain' : goal === 'maintain' ? 'maintenance' : 'fat loss';
  if (!completedDays || completedAverageCalories === null || !maintenanceCalories) {
    return ' Confirm complete days to estimate ' + noun + ' from full diary days only.';
  }
  const daysText = completedDays + ' confirmed complete ' + (completedDays === 1 ? 'day' : 'days');
  if (goal === 'maintain') {
    const difference = Math.round(completedAverageCalories - maintenanceCalories);
    const closeBand = Math.max(100, Math.round(maintenanceCalories * 0.05));
    if (Math.abs(difference) <= closeBand) {
      return ' Confirmed complete days average close to maintenance, so weight should hold steady from ' + daysText + '.';
    }
    return difference < 0
      ? ' Confirmed complete days average below maintenance by ' + Math.abs(difference) + ' kcal a day from ' + daysText + ', so weight may drift down.'
      : ' Confirmed complete days average above maintenance by ' + difference + ' kcal a day from ' + daysText + ', so weight may drift up.';
  }
  if (estimatedKg !== null && estimatedKg > 0) {
    return ' Estimated ' + noun + ' this week about ' + input.formatWeight(estimatedKg) + ' from ' + daysText + '.';
  }
  return goal === 'gain'
    ? ' No estimated weight gain yet from ' + daysText + ' because confirmed complete days average at or below maintenance.'
    : ' No estimated fat loss yet from ' + daysText + ' because confirmed complete days average at or above maintenance.';
}
function adherence(actual: number, goal: number): number | null {
  // No goal means adherence is unknown, never zero percent.
  return goal > 0 ? Math.round(Math.max(0, 1 - Math.abs(actual - goal) / goal) * 100) : null;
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
    const date = log.date;
    if (date !== lastLogDate) {
      lastLogDate = date;
      lastDay = date < firstDate || date > lastDate ? null : byDate.get(date) ?? null;
    }
    if (!lastDay) continue;
    lastDay.logged = true;
    const macros = log.macros;
    lastDay.macros.calories += macros.calories;
    lastDay.macros.protein += macros.protein;
    lastDay.macros.carbs += macros.carbs;
    lastDay.macros.fat += macros.fat;
  }
  const days: WeeklySummary['days'] = [];
  let count = 0;
  let adherenceTotal = 0;
  let adherenceCount = 0;
  let proteinAdherenceTotal = 0;
  let proteinAdherenceCount = 0;
  let carbsAdherenceTotal = 0;
  let carbsAdherenceCount = 0;
  let fatAdherenceTotal = 0;
  let fatAdherenceCount = 0;
  const totals: Macros = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  for (const [date, day] of byDate) {
    const dayAdherence = day.logged ? adherence(day.macros.calories, goals.calories) : null;
    days.push({ date, macros: day.macros, logged: day.logged, adherence: dayAdherence });
    if (!day.logged) continue;
    count += 1;
    if (dayAdherence !== null) { adherenceTotal += dayAdherence; adherenceCount += 1; }
    // Macro adherence is judged day by day, then averaged. Judging the
    // weekly average hid one very low day and one very high day.
    const proteinAdherence = adherence(day.macros.protein, goals.protein);
    if (proteinAdherence !== null) { proteinAdherenceTotal += proteinAdherence; proteinAdherenceCount += 1; }
    const carbsAdherence = adherence(day.macros.carbs, goals.carbs);
    if (carbsAdherence !== null) { carbsAdherenceTotal += carbsAdherence; carbsAdherenceCount += 1; }
    const fatAdherence = adherence(day.macros.fat, goals.fat);
    if (fatAdherence !== null) { fatAdherenceTotal += fatAdherence; fatAdherenceCount += 1; }
    totals.calories += day.macros.calories;
    totals.protein += day.macros.protein;
    totals.carbs += day.macros.carbs;
    totals.fat += day.macros.fat;
  }
  const average: Macros = { calories: count ? Math.round(totals.calories / count) : 0, protein: count ? Math.round(totals.protein / count) : 0,
    carbs: count ? Math.round(totals.carbs / count) : 0, fat: count ? Math.round(totals.fat / count) : 0 };
  // No logged days means adherence is unknown, never zero percent.
  return { days, loggedDays: count, average,
    adherence: adherenceCount ? Math.round(adherenceTotal / adherenceCount) : null,
    proteinAdherence: proteinAdherenceCount ? Math.round(proteinAdherenceTotal / proteinAdherenceCount) : null,
    carbsAdherence: carbsAdherenceCount ? Math.round(carbsAdherenceTotal / carbsAdherenceCount) : null,
    fatAdherence: fatAdherenceCount ? Math.round(fatAdherenceTotal / fatAdherenceCount) : null };
}
