import type { Macros } from '../../shared/types';

export type CookingStyle = 'less_oil' | 'normal' | 'rich_tadka' | 'ghee_topped';

export interface CookingStyleOption {
  id: CookingStyle;
  label: string;
  calorieDelta: number;
  fatDeltaG: number;
  note: string;
}

export const COOKING_STYLE_OPTIONS: CookingStyleOption[] = [
  { id: 'less_oil', label: 'Less Oil', calorieDelta: -45, fatDeltaG: -5, note: '1 tsp less oil' },
  { id: 'normal', label: 'Home Normal', calorieDelta: 0, fatDeltaG: 0, note: 'Standard home tadka' },
  { id: 'rich_tadka', label: 'Rich Tadka', calorieDelta: 70, fatDeltaG: 8, note: '+1.5 tsp oil/butter' },
  { id: 'ghee_topped', label: 'Ghee Topped', calorieDelta: 90, fatDeltaG: 10, note: '+1 tbsp desi ghee' },
];

/**
 * A typed calorie or fat total below a positive cooking extra cannot be
 * stored as a negative base food. Keeping the style would clamp the base
 * to zero and then Add, Save, Bookmark, a quantity change or switching
 * to Home Normal would all lose the typed number. The honest fix is to
 * switch to Home Normal so the typed total stays exact everywhere.
 */
export function cookingStyleForTypedMacro(
  style: CookingStyle,
  key: keyof Macros,
  typedValue: number,
  multiplier = 1,
): CookingStyle {
  const option = COOKING_STYLE_OPTIONS.find((o) => o.id === style) ?? COOKING_STYLE_OPTIONS[1]!;
  const delta = (key === 'calories' ? option.calorieDelta : key === 'fat' ? option.fatDeltaG : 0)
    * Math.max(0.000001, multiplier);
  return delta > 0 && Number.isFinite(typedValue) && typedValue < delta - 0.001 ? 'normal' : style;
}

/**
 * Fat actually added or removed by a style. Less Oil cannot remove more
 * fat than the food has, so its five gram cut is capped at the scaled
 * base fat when that is known. Without a base fat the full cut stands.
 */
export function cookingStyleFatDeltaG(
  style: CookingStyle,
  multiplier = 1,
  scaledBaseFatG?: number,
): number {
  const option = COOKING_STYLE_OPTIONS.find((o) => o.id === style) ?? COOKING_STYLE_OPTIONS[1]!;
  const delta = option.fatDeltaG * Math.max(0.000001, multiplier);
  if (delta >= 0 || scaledBaseFatG === undefined || !Number.isFinite(scaledBaseFatG)) return delta;
  return -Math.min(-delta, Math.max(0, scaledBaseFatG));
}

/** Added or removed oil and ghee also change the serving weight. */
export function cookingStyleServingGrams(
  baseGrams: number,
  style: CookingStyle,
  multiplier = 1,
  scaledBaseFatG?: number,
): number {
  const delta = cookingStyleFatDeltaG(style, multiplier, scaledBaseFatG);
  return Math.max(0.1, Math.round((baseGrams + delta) * 10) / 10);
}

/**
 * Saturated fat after a cooking style changed total fat. Added or removed
 * oil and ghee carry their own saturated share, so the old saturated
 * value is no longer the total. It becomes unknown, never clamped to the
 * new fat and never kept as a fake exact number. A typed saturated
 * fat total wins and stays exact.
 */
export function saturatedFatForCookingStyle(
  saturatedFat: number | undefined,
  style: CookingStyle,
  typedByUser = false,
): number | undefined {
  // A saturated fat number typed by the user is the total for the
  // food as cooked, so it wins over the cooking style. Only an
  // untouched catalogue value becomes unknown after a style change.
  if (typedByUser) return saturatedFat;
  return style === 'normal' ? saturatedFat : undefined;
}

/**
 * Adjusts macro estimates for cooking oil, butter, or ghee without mutating the base food.
 */
export function applyCookingStyle(base: Macros, style: CookingStyle, multiplier = 1): Macros {
  const option = COOKING_STYLE_OPTIONS.find((o) => o.id === style) ?? COOKING_STYLE_OPTIONS[1]!;
  // Less Oil is capped at the fat the food really has. Removing three
  // grams of fat saves about twenty seven kilocalories, not the full
  // forty five, and the serving weight loses the same three grams.
  const fatDelta = cookingStyleFatDeltaG(style, multiplier, base.fat);
  const calorieDelta = option.fatDeltaG === 0
    ? 0
    : option.calorieDelta * (fatDelta / option.fatDeltaG);
  return {
    calories: Math.max(0, Math.round(base.calories + calorieDelta)),
    protein: base.protein,
    carbs: base.carbs,
    fat: Math.max(0, Math.round((base.fat + fatDelta) * 10) / 10),
  };
}
