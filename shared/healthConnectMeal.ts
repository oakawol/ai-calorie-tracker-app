import type { FoodLog } from './types';

/** Health Connect MealType values from the installed library types. */
export function healthConnectMealType(meal: FoodLog['meal']): number {
  if (meal === 'breakfast') return 1;
  if (meal === 'lunch') return 2;
  if (meal === 'dinner') return 3;
  if (meal === 'snack') return 4;
  return 0;
}

export interface HealthConnectMass { value: number; unit: 'grams' }

/**
 * Extra nutrients for one Health Connect nutrition record.
 * Only known values are sent. Unknown stays missing, never zero.
 * A nutrient named in missingNutrients is not exported even when a
 * catalogue estimate is stored on the log.
 */
export function healthConnectMealExtras(
  log: FoodLog,
): Record<string, HealthConnectMass> {
  // Missing names in the app use plain words such as saturated fat
  // and trans fat. Match every spelling the same way, with spaces
  // and underscores removed, so unknown never exports as a value.
  const missingKey = (item: string) => item.toLowerCase().replace(/[^a-z0-9]/g, '');
  const missing = new Set((log.missingNutrients ?? []).map(missingKey));
  const micro = log.micronutrients ?? {};
  const out: Record<string, HealthConnectMass> = {};
  const grams = (
    field: string,
    value: number | undefined,
    missingNames: string[],
    maxGrams = 100000,
  ) => {
    if (value === undefined || !Number.isFinite(value) || value < 0 || value > maxGrams) return;
    if (missingNames.some(name => missing.has(missingKey(name)))) return;
    out[field] = { value, unit: 'grams' };
  };
  // Reject null and other non-numbers before division can coerce them to zero.
  const fromMg = (field: string, value: number | undefined, missingNames: string[]) => {
    if (typeof value !== 'number') return;
    grams(field, value / 1000, missingNames, 100);
  };
  const fromMcg = (field: string, value: number | undefined, missingNames: string[]) => {
    if (typeof value !== 'number') return;
    grams(field, value / 1000000, missingNames, 100);
  };

  grams('dietaryFiber', log.fiber ?? micro.fiber_g, ['fiber', 'fiber_g']);
  grams('sugar', log.sugar ?? micro.sugar_g, ['sugar', 'sugar_g']);
  grams('saturatedFat', log.saturatedFat ?? micro.saturated_fat_g, ['saturated fat', 'saturatedFat', 'saturated_fat', 'saturated_fat_g']);
  grams('transFat', log.transFat ?? micro.trans_fat_g, ['trans fat', 'transFat', 'trans_fat', 'trans_fat_g']);
  fromMg('sodium', log.sodiumMg ?? micro.sodium_mg, ['sodium', 'sodium_mg', 'sodiummg']);
  // Added sugar has no Health Connect field. It stays in the app and
  // is never folded into total sugar.
  fromMcg('vitaminA', micro.vitamin_a_mcg, ['vitamin_a', 'vitamin_a_mcg']);
  fromMg('vitaminC', micro.vitamin_c_mg, ['vitamin_c', 'vitamin_c_mg']);
  fromMcg('vitaminD', micro.vitamin_d_mcg, ['vitamin_d', 'vitamin_d_mcg']);
  fromMg('vitaminE', micro.vitamin_e_mg, ['vitamin_e', 'vitamin_e_mg']);
  fromMcg('vitaminK', micro.vitamin_k_mcg, ['vitamin_k', 'vitamin_k_mcg']);
  fromMg('thiamin', micro.vitamin_b1_mg, ['vitamin_b1', 'vitamin_b1_mg', 'thiamin']);
  fromMg('riboflavin', micro.vitamin_b2_mg, ['vitamin_b2', 'vitamin_b2_mg', 'riboflavin']);
  fromMg('niacin', micro.vitamin_b3_mg, ['vitamin_b3', 'vitamin_b3_mg', 'niacin']);
  fromMg('vitaminB6', micro.vitamin_b6_mg, ['vitamin_b6', 'vitamin_b6_mg']);
  fromMcg('vitaminB12', micro.vitamin_b12_mcg, ['vitamin_b12', 'vitamin_b12_mcg']);
  fromMcg('folate', micro.folate_mcg, ['folate', 'folate_mcg']);
  fromMg('iron', micro.iron_mg, ['iron', 'iron_mg']);
  fromMg('calcium', micro.calcium_mg, ['calcium', 'calcium_mg']);
  fromMg('potassium', micro.potassium_mg, ['potassium', 'potassium_mg']);
  fromMg('magnesium', micro.magnesium_mg, ['magnesium', 'magnesium_mg']);
  fromMg('zinc', micro.zinc_mg, ['zinc', 'zinc_mg']);
  return out;
}
