import type { Food, MealType } from './types';

export type MealAddSaveState = 'saving' | 'saved' | 'offline' | 'failed';

export interface MealAddStatus {
  state: MealAddSaveState;
  logId: string;
  meal: MealType;
  date: string;
  foodName: string;
  message: string;
  updatedAt: number;
}

export interface RecentMealAdd {
  fingerprint: string;
  logId: string;
  at: number;
}

export const MEAL_ADD_DUPLICATE_WINDOW_MS = 1200;

function imageFingerprint(image: string | undefined): string {
  if (!image) return '';
  return `${image.length}:${image.slice(0, 32)}:${image.slice(-32)}`;
}

/**
 * Identity for one physical Add one tap. Nutrition and portion are included so
 * a genuinely different serving is never treated as the same tap.
 */
export function mealAddFingerprint(food: Food, meal: MealType, date: string): string {
  return JSON.stringify([
    date,
    meal,
    food.id,
    food.foodId ?? '',
    food.name.trim().toLowerCase(),
    food.brand?.trim().toLowerCase() ?? '',
    food.serving.trim().toLowerCase(),
    food.quantity ?? '',
    food.servingGrams ?? '',
    food.macros.calories,
    food.macros.protein,
    food.macros.carbs,
    food.macros.fat,
    food.fiber ?? '',
    food.sugar ?? '',
    food.sodiumMg ?? '',
    food.saturatedFat ?? '',
    // Optional nutrition is not cosmetic: two manual/scan adds can
    // share the four core macros yet have different hydration,
    // trans fat, added sugar or micronutrient totals.
    food.transFat ?? '',
    food.addedSugar ?? '',
    food.waterMl ?? '',
    Object.entries(food.micronutrients ?? {}).sort(([a], [b]) => a.localeCompare(b)),
    food.barcode ?? '',
    food.photoId ?? '',
    imageFingerprint(food.image),
  ]);
}

export function isDuplicateMealAdd(
  previous: RecentMealAdd | undefined,
  fingerprint: string,
  now: number,
  windowMs = MEAL_ADD_DUPLICATE_WINDOW_MS,
): boolean {
  return Boolean(previous && previous.fingerprint === fingerprint && now >= previous.at && now - previous.at <= windowMs);
}

export function mealAddStatusMessage(state: MealAddSaveState): string {
  switch (state) {
    case 'saving': return 'Saving in background';
    case 'saved': return 'Saved  ✓';
    case 'offline': return 'Offline. Queued to retry';
    case 'failed': return 'Save failed';
  }
}

export function makeMealAddStatus(
  state: MealAddSaveState,
  logId: string,
  meal: MealType,
  date: string,
  foodName: string,
  now = Date.now(),
): MealAddStatus {
  return { state, logId, meal, date, foodName, message: mealAddStatusMessage(state), updatedAt: now };
}

/** Exponential cloud retry delay with a calm ceiling. */
export function mealAddRetryDelayMs(attempt: number): number {
  const safeAttempt = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0;
  return Math.min(60_000, 2_000 * (2 ** Math.min(safeAttempt, 5)));
}
