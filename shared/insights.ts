import type { FoodLog, Goals, Micronutrients, Profile } from './types';
import { calculateTdeeBreakdown, sumMacros } from './nutrition';

export interface BurnSlice { key: string; label: string; note: string; kcal: number; share: number }
export interface ActivityBurn { total: number; slices: BurnSlice[]; dailySteps: number }

const EXERCISE_SHARE: Record<number, number> = { 1.2: 0, 1.375: 0.25, 1.55: 0.45, 1.725: 0.6, 1.9: 0.7 };

export function activityBurnBreakdown(profile: Profile): ActivityBurn {
  const base = calculateTdeeBreakdown(profile);
  const exercise = Math.round(base.neatAndExercise * (EXERCISE_SHARE[profile.activity] ?? 0.3));
  const cardio = Math.round(exercise * 0.6);
  const strength = exercise - cardio;
  const neat = base.neatAndExercise - exercise;
  const raw: [string, string, string, number][] = [
    ['bmr', 'BMR', 'Resting body energy', base.bmr],
    ['neat', 'NEAT', 'Everyday movement at home and work', neat],
    ['steps', 'Steps', `${base.dailySteps.toLocaleString()} steps planned`, base.steps],
    ['cardio', 'Cardio', 'Walking fast, cycling, running and sport', cardio],
    ['strength', 'Strength', 'Weights and resistance training', strength],
    ['tef', 'TEF', 'Digestion, about 10 percent', base.tef],
  ];
  const total = raw.reduce((sum, row) => sum + row[3], 0);
  return {
    total,
    dailySteps: base.dailySteps,
    slices: raw.map(([key, label, note, kcal]) => ({ key, label, note, kcal, share: total > 0 ? kcal / total : 0 })),
  };
}

export function stepsDistanceKm(steps: number, heightCm: number): number {
  if (!Number.isFinite(steps) || steps <= 0 || !Number.isFinite(heightCm) || heightCm <= 0) return 0;
  const strideMeters = heightCm * 0.415 / 100;
  return Math.round(steps * strideMeters / 10) / 100;
}

export type RangeStatus = 'low' | 'in range' | 'high';
export interface NutrientRow {
  key: string; label: string; value: number; unit: string;
  rangeLabel: string; status: RangeStatus; fill: number; topFood: string | null; topShare: number;
}

function statusFor(value: number, low: number, high: number): RangeStatus {
  if (value < low) return 'low';
  if (value > high) return 'high';
  return 'in range';
}
function topContributor(entries: readonly FoodLog[], valueOf: (entry: FoodLog) => number): { name: string | null; share: number } {
  let best: FoodLog | null = null; let bestValue = 0; let total = 0;
  for (const entry of entries) {
    const value = valueOf(entry);
    total += value;
    if (value > bestValue) { bestValue = value; best = entry; }
  }
  return { name: best?.name ?? null, share: total > 0 ? Math.round(bestValue / total * 100) : 0 };
}

export function nutrientOverview(
  entries: readonly FoodLog[],
  goals: Goals,
  waterMl: number,
  waterTargetMl: number,
  microOf: (entry: FoodLog) => Partial<Micronutrients> | undefined,
): NutrientRow[] {
  const macros = sumMacros(entries);
  const microTotal = (key: keyof Micronutrients) => entries.reduce((sum, entry) => sum + (microOf(entry)?.[key] ?? 0), 0);
  const fiber = microTotal('fiber_g');
  const sugar = microTotal('sugar_g');
  const sodium = microTotal('sodium_mg');
  const rows: [string, string, number, string, number, number, string, (e: FoodLog) => number][] = [
    ['calories', 'Calories', macros.calories, 'kcal', goals.calories * 0.9, goals.calories * 1.1, `${Math.round(goals.calories * 0.9)} to ${Math.round(goals.calories * 1.1)} kcal`, e => e.macros.calories],
    ['protein', 'Protein', macros.protein, 'g', goals.protein * 0.9, goals.protein * 1.6, `at least ${Math.round(goals.protein * 0.9)} g`, e => e.macros.protein],
    ['carbs', 'Carbs', macros.carbs, 'g', goals.carbs * 0.8, goals.carbs * 1.2, `${Math.round(goals.carbs * 0.8)} to ${Math.round(goals.carbs * 1.2)} g`, e => e.macros.carbs],
    ['fat', 'Fat', macros.fat, 'g', goals.fat * 0.8, goals.fat * 1.2, `${Math.round(goals.fat * 0.8)} to ${Math.round(goals.fat * 1.2)} g`, e => e.macros.fat],
    ['fiber', 'Fiber', Math.round(fiber * 10) / 10, 'g', 25, 60, '25 g or more', e => microOf(e)?.fiber_g ?? 0],
    ['sugar', 'Sugar', Math.round(sugar * 10) / 10, 'g', 0, 50, '50 g or less', e => microOf(e)?.sugar_g ?? 0],
    ['sodium', 'Sodium', Math.round(sodium), 'mg', 0, 2300, '2,300 mg or less', e => microOf(e)?.sodium_mg ?? 0],
    ['water', 'Water', waterMl, 'ml', waterTargetMl, waterTargetMl * 1.6, `${waterTargetMl.toLocaleString()} ml or more`, () => 0],
  ];
  return rows.map(([key, label, value, unit, low, high, rangeLabel, valueOf]) => {
    const top = key === 'water' ? { name: null, share: 0 } : topContributor(entries, valueOf);
    return {
      key, label, value: Math.round(value * 10) / 10, unit, rangeLabel,
      status: statusFor(value, low, high),
      fill: high > 0 ? Math.min(1, value / high) : 0,
      topFood: top.name, topShare: top.share,
    };
  });
}

export interface MicroGroup { title: string; note: string; items: { key: keyof Micronutrients; label: string; unit: string; rda: number }[] }
export const MICRO_GROUPS: MicroGroup[] = [
  { title: 'Energy and blood', note: 'B vitamins and iron help energy and healthy blood.', items: [
    { key: 'vitamin_b1_mg', label: 'Vitamin B1', unit: 'mg', rda: 1.2 },
    { key: 'vitamin_b2_mg', label: 'Vitamin B2', unit: 'mg', rda: 1.3 },
    { key: 'vitamin_b3_mg', label: 'Vitamin B3', unit: 'mg', rda: 16 },
    { key: 'vitamin_b6_mg', label: 'Vitamin B6', unit: 'mg', rda: 1.3 },
    { key: 'vitamin_b12_mcg', label: 'Vitamin B12', unit: 'mcg', rda: 2.4 },
    { key: 'iron_mg', label: 'Iron', unit: 'mg', rda: 18 },
  ]},
  { title: 'Bones and muscles', note: 'Calcium, vitamin D and magnesium support bones and muscles.', items: [
    { key: 'calcium_mg', label: 'Calcium', unit: 'mg', rda: 1000 },
    { key: 'vitamin_d_mcg', label: 'Vitamin D', unit: 'mcg', rda: 15 },
    { key: 'magnesium_mg', label: 'Magnesium', unit: 'mg', rda: 400 },
  ]},
  { title: 'Immunity and skin', note: 'Vitamins A, C and E plus zinc support immunity and skin.', items: [
    { key: 'vitamin_a_mcg', label: 'Vitamin A', unit: 'mcg', rda: 900 },
    { key: 'vitamin_c_mg', label: 'Vitamin C', unit: 'mg', rda: 90 },
    { key: 'vitamin_e_mg', label: 'Vitamin E', unit: 'mg', rda: 15 },
    { key: 'zinc_mg', label: 'Zinc', unit: 'mg', rda: 11 },
  ]},
  { title: 'Heart and fluids', note: 'Potassium, sodium and fiber matter for heart and fluid balance.', items: [
    { key: 'potassium_mg', label: 'Potassium', unit: 'mg', rda: 3500 },
    { key: 'sodium_mg', label: 'Sodium', unit: 'mg', rda: 2300 },
    { key: 'fiber_g', label: 'Fiber', unit: 'g', rda: 30 },
  ]},
];

export interface BalanceScores { nutrition: number; activity: number; recovery: number; recoveryPartial: boolean }
const clamp100 = (value: number) => Math.max(0, Math.min(100, Math.round(value)));

export function balanceScores(input: {
  entries: readonly FoodLog[]; goals: Goals; waterMl: number; waterTargetMl: number;
  fiberG: number; steps: number | null; stepsGoal: number;
  sleepMinutes: number | null; workouts: number | null;
}): BalanceScores {
  const macros = sumMacros(input.entries);
  const calorieFit = input.goals.calories > 0 ? 100 - Math.min(100, Math.abs(macros.calories - input.goals.calories) / input.goals.calories * 160) : 0;
  const proteinFit = input.goals.protein > 0 ? Math.min(100, macros.protein / input.goals.protein * 100) : 0;
  const fiberFit = Math.min(100, input.fiberG / 25 * 100);
  const variety = Math.min(100, new Set(input.entries.map(e => e.name.toLowerCase())).size * 20);
  const nutrition = input.entries.length ? clamp100(calorieFit * 0.4 + proteinFit * 0.3 + fiberFit * 0.2 + variety * 0.1) : 0;
  const stepsFit = input.steps === null ? 0 : Math.min(100, input.steps / Math.max(1, input.stepsGoal) * 100);
  const workoutFit = input.workouts === null ? stepsFit : Math.min(100, input.workouts * 60 + stepsFit * 0.4);
  const activity = clamp100(stepsFit * 0.7 + workoutFit * 0.3);
  const waterFit = Math.min(100, input.waterMl / Math.max(1, input.waterTargetMl) * 100);
  const sleepFit = input.sleepMinutes === null ? null
    : input.sleepMinutes >= 420 && input.sleepMinutes <= 540 ? 100
    : Math.max(0, 100 - Math.abs(input.sleepMinutes - 480) / 4);
  const recovery = sleepFit === null ? clamp100(waterFit) : clamp100(sleepFit * 0.7 + waterFit * 0.3);
  return { nutrition, activity, recovery, recoveryPartial: sleepFit === null };
}
