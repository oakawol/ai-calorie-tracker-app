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
    * Math.max(0.01, multiplier);
  return delta > 0 && Number.isFinite(typedValue) && typedValue < delta - 0.001 ? 'normal' : style;
}

/** Added or removed oil and ghee also change the serving weight. */
export function cookingStyleServingGrams(
  baseGrams: number,
  style: CookingStyle,
  multiplier = 1,
): number {
  const option = COOKING_STYLE_OPTIONS.find((o) => o.id === style) ?? COOKING_STYLE_OPTIONS[1]!;
  return Math.max(0.1, Math.round((baseGrams + option.fatDeltaG * Math.max(0.01, multiplier)) * 10) / 10);
}

/**
 * Adjusts macro estimates for cooking oil, butter, or ghee without mutating the base food.
 */
export function applyCookingStyle(base: Macros, style: CookingStyle, multiplier = 1): Macros {
  const option = COOKING_STYLE_OPTIONS.find((o) => o.id === style) ?? COOKING_STYLE_OPTIONS[1]!;
  return {
    calories: Math.max(0, Math.round(base.calories + option.calorieDelta * multiplier)),
    protein: base.protein,
    carbs: base.carbs,
    fat: Math.max(0, Math.round((base.fat + option.fatDeltaG * multiplier) * 10) / 10),
  };
}
