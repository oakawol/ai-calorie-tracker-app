import { healthConnectMealExtras } from './healthConnectMeal';
import type { FoodLog } from './types';

/**
 * Extra nutrients both health stores can hold, in grams.
 * Android writes them in one Nutrition record. Apple Health
 * writes one sample per type. The values come from the same
 * known only extras, so unknown stays missing on both phones
 * and a true known zero stays zero on both phones.
 * Trans fat and added sugar have no Apple Health type and no
 * Health Connect added sugar field, so they stay in the app.
 */
export const HEALTH_EXTRA_NUTRIENT_TYPES = [
  ['dietaryFiber', 'HKQuantityTypeIdentifierDietaryFiber', 'fiber'],
  ['sugar', 'HKQuantityTypeIdentifierDietarySugar', 'sugar'],
  ['saturatedFat', 'HKQuantityTypeIdentifierDietaryFatSaturated', 'saturated fat'],
  ['sodium', 'HKQuantityTypeIdentifierDietarySodium', 'sodium'],
  ['vitaminA', 'HKQuantityTypeIdentifierDietaryVitaminA', 'vitamin A'],
  ['vitaminC', 'HKQuantityTypeIdentifierDietaryVitaminC', 'vitamin C'],
  ['vitaminD', 'HKQuantityTypeIdentifierDietaryVitaminD', 'vitamin D'],
  ['vitaminE', 'HKQuantityTypeIdentifierDietaryVitaminE', 'vitamin E'],
  ['vitaminK', 'HKQuantityTypeIdentifierDietaryVitaminK', 'vitamin K'],
  ['thiamin', 'HKQuantityTypeIdentifierDietaryThiamin', 'thiamin'],
  ['riboflavin', 'HKQuantityTypeIdentifierDietaryRiboflavin', 'riboflavin'],
  ['niacin', 'HKQuantityTypeIdentifierDietaryNiacin', 'niacin'],
  ['vitaminB6', 'HKQuantityTypeIdentifierDietaryVitaminB6', 'vitamin B6'],
  ['vitaminB12', 'HKQuantityTypeIdentifierDietaryVitaminB12', 'vitamin B12'],
  ['folate', 'HKQuantityTypeIdentifierDietaryFolate', 'folate'],
  ['iron', 'HKQuantityTypeIdentifierDietaryIron', 'iron'],
  ['calcium', 'HKQuantityTypeIdentifierDietaryCalcium', 'calcium'],
  ['potassium', 'HKQuantityTypeIdentifierDietaryPotassium', 'potassium'],
  ['magnesium', 'HKQuantityTypeIdentifierDietaryMagnesium', 'magnesium'],
  ['zinc', 'HKQuantityTypeIdentifierDietaryZinc', 'zinc'],
] as const;

export type HealthExtraNutrientType =
  typeof HEALTH_EXTRA_NUTRIENT_TYPES[number][1];

export interface HealthExtraNutrientValue {
  type: HealthExtraNutrientType;
  label: string;
  /** Grams, or undefined when unknown. Zero is a known true zero. */
  grams: number | undefined;
}

export function healthExtraNutrientValues(log: FoodLog): HealthExtraNutrientValue[] {
  const extras = healthConnectMealExtras(log);
  return HEALTH_EXTRA_NUTRIENT_TYPES.map(([field, type, label]) => ({
    type,
    label,
    grams: extras[field]?.value,
  }));
}
