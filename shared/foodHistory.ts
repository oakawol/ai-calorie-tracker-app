import type { Food, FoodHistoryEntry, FoodLog } from './types';
import { sha256 } from './sha256';

function normalize(value: string): string { return value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim(); }
function validateFood(food: Food): void {
  if (!food.name.trim() || food.name.length > 300 || !food.serving.trim() || food.serving.length > 500 ||
      (food.brand?.length ?? 0) > 300 || (food.foodId?.length ?? 0) > 500 ||
      !Object.values(food.macros).every(value => Number.isFinite(value) && value >= 0) ||
      food.macros.calories > 20000 || Math.max(food.macros.protein, food.macros.carbs, food.macros.fat) > 3000) {
    throw new RangeError('Food history requires a name, serving and finite nonnegative nutrition.');
  }
}
/** Portion and macros are part of identity: two servings must not overwrite one serving. */
export function foodHistoryKey(food: Food): string {
  validateFood(food);
  // A fixed-size key also fits PostgreSQL B-tree indexes with long Unicode names.
  return 'history:' + sha256(JSON.stringify([normalize(food.foodId ?? food.name), normalize(food.brand ?? ''), normalize(food.serving),
    food.macros.calories, food.macros.protein, food.macros.carbs, food.macros.fat]));
}
function snapshot(food: Food): Food {
  return { id: foodHistoryKey(food), foodId: food.foodId, name: food.name.trim(), brand: food.brand, serving: food.serving,
    source: food.source, image: food.image, photoId: food.photoId, waterMl: food.waterMl, favorite: food.favorite, generatedSpriteKey: food.generatedSpriteKey, generatedImagePending: food.generatedImagePending, category: food.category, barcode: food.barcode, quantity: food.quantity, servingGrams: food.servingGrams, nutritionPer100g: food.nutritionPer100g ? { ...food.nutritionPer100g } : undefined, fiber: food.fiber, sugar: food.sugar, sodiumMg: food.sodiumMg, saturatedFat: food.saturatedFat, micronutrients: food.micronutrients ? { ...food.micronutrients } : undefined, sourceName: food.sourceName, sourceUrl: food.sourceUrl, completeness: food.completeness, missingNutrients: food.missingNutrients ? [...food.missingNutrients] : undefined, nutritionWarnings: food.nutritionWarnings ? [...food.nutritionWarnings] : undefined, transcript: food.transcript, needsPackWeight: food.needsPackWeight, scanSourceBadges: food.scanSourceBadges ? [...food.scanSourceBadges] : undefined, scanSourceConfidence: food.scanSourceConfidence, ingredients: food.ingredients ? food.ingredients.map(item => ({ ...item })) : undefined, macros: { ...food.macros } };
}
function timestamp(value: string): number {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw new RangeError('A valid food history timestamp is required.');
  return time;
}
function recentOrder(a: FoodHistoryEntry, b: FoodHistoryEntry): number {
  return Date.parse(b.lastLoggedAt) - Date.parse(a.lastLoggedAt) || b.logCount - a.logCount || a.id.localeCompare(b.id);
}

/** Call once after a successful new log, never during hydration or a render. */
export function recordFoodHistory(history: readonly FoodHistoryEntry[], food: Food, loggedAt: string): FoodHistoryEntry[] {
  timestamp(loggedAt);
  const key = foodHistoryKey(food);
  const previous = history.find(entry => foodHistoryKey(entry) === key);
  const newer = !previous || timestamp(loggedAt) >= timestamp(previous.lastLoggedAt);
  const next: FoodHistoryEntry = { ...snapshot(newer ? food : previous!),
    lastLoggedAt: newer ? loggedAt : previous!.lastLoggedAt, logCount: (previous?.logCount ?? 0) + 1 };
  return [...history.filter(entry => foodHistoryKey(entry) !== key), next].sort(recentOrder);
}

/**
 * Reconstruct legacy logs and reconcile durable history without recounting them.
 * Counts use max(existing, visible logs), because deleted logs remain in history.
 * New writes must use recordFoodHistory, not sum these overlapping snapshots.
 */
export function buildFoodHistory(logs: readonly FoodLog[], existing: readonly FoodHistoryEntry[] = []): FoodHistoryEntry[] {
  const visible = new Map<string, FoodHistoryEntry>();
  for (const log of logs) {
    const key = foodHistoryKey(log); timestamp(log.createdAt);
    const previous = visible.get(key);
    const newer = !previous || timestamp(log.createdAt) >= timestamp(previous.lastLoggedAt);
    visible.set(key, { ...snapshot(newer ? log : previous!), lastLoggedAt: newer ? log.createdAt : previous!.lastLoggedAt, logCount: (previous?.logCount ?? 0) + 1 });
  }
  for (const entry of existing) {
    const key = foodHistoryKey(entry); timestamp(entry.lastLoggedAt);
    if (!Number.isInteger(entry.logCount) || entry.logCount < 1) throw new RangeError('Food history counts must be positive integers.');
    const previous = visible.get(key);
    const newer = !previous || timestamp(entry.lastLoggedAt) >= timestamp(previous.lastLoggedAt);
    visible.set(key, { ...snapshot(newer ? entry : previous!), lastLoggedAt: newer ? entry.lastLoggedAt : previous!.lastLoggedAt, logCount: Math.max(entry.logCount, previous?.logCount ?? 0) });
  }
  return [...visible.values()].sort(recentOrder);
}
export function frequentFoods(history: readonly FoodHistoryEntry[], limit = 20): FoodHistoryEntry[] {
  return [...history].sort((a, b) => b.logCount - a.logCount || recentOrder(a, b)).slice(0, Math.max(0, limit));
}

/** A routine is logged as one named snapshot with the sum of its saved portions. */
export function combineFoods(name: string, foods: readonly Food[]): Food {
  if (!name.trim() || name.trim().length > 300 || foods.length === 0 || foods.length > 30) throw new RangeError('Name your routine and include 1–30 foods.');
  foods.forEach(validateFood);
  const macros = foods.reduce((sum, food) => ({ calories: sum.calories + food.macros.calories, protein: sum.protein + food.macros.protein,
    carbs: sum.carbs + food.macros.carbs, fat: sum.fat + food.macros.fat }), { calories: 0, protein: 0, carbs: 0, fat: 0 });
  if (macros.calories > 20000 || Math.max(macros.protein, macros.carbs, macros.fat) > 3000) throw new RangeError('This routine exceeds the supported meal size.');
  const optionalTotal = (key: 'fiber' | 'sugar' | 'sodiumMg' | 'saturatedFat' | 'waterMl') => {
    const values = foods.map(food => food[key]);
    if (values.some(value => value === undefined || !Number.isFinite(value) || value < 0)) return undefined;
    return Math.round((values as number[]).reduce((sum, value) => sum + value, 0) * 10) / 10;
  };
  const fiber = optionalTotal('fiber');
  const sugar = optionalTotal('sugar');
  const sodiumMg = optionalTotal('sodiumMg');
  const saturatedFat = optionalTotal('saturatedFat');
  const waterMl = optionalTotal('waterMl');
  // A combined micronutrient is only known when every food reports it.
  // Summing the foods that happen to report a value would present a partial
  // total as the whole meal, so unknown stays unknown here too.
  const micronutrients: Food['micronutrients'] = {};
  const microKeys = new Set(foods.flatMap(food => Object.keys(food.micronutrients ?? {})));
  for (const key of microKeys) {
    const values = foods.map(food => food.micronutrients?.[key as keyof NonNullable<Food['micronutrients']>]);
    if (values.some(value => value === undefined || !Number.isFinite(value) || value < 0)) continue;
    micronutrients[key as keyof NonNullable<Food['micronutrients']>] =
      Math.round((values as number[]).reduce((sum, value) => sum + value, 0) * 1000) / 1000;
  }
  // A partial ingredient list would not sum to the routine macros.
  const ingredients = foods.every(food => food.ingredients?.length)
    ? foods.flatMap(food => food.ingredients ?? []).map(item => ({ ...item }))
    : [];
  const servingGrams = foods.every(food => food.servingGrams !== undefined && Number.isFinite(food.servingGrams) && food.servingGrams > 0)
    ? Math.round(foods.reduce((sum, food) => sum + food.servingGrams!, 0) * 10) / 10
    : undefined;
  const missingNutrients = [
    ...(fiber === undefined && foods.some(food => food.fiber === undefined) ? ['fiber'] : []),
    ...(sugar === undefined && foods.some(food => food.sugar === undefined) ? ['sugar'] : []),
    ...(sodiumMg === undefined && foods.some(food => food.sodiumMg === undefined) ? ['sodium'] : []),
    ...(saturatedFat === undefined && foods.some(food => food.saturatedFat === undefined) ? ['saturated fat'] : []),
  ];
  const food: Food = { id: '', name: name.trim(), serving: foods.length === 1 ? foods[0]!.serving : `1 routine (${foods.length} foods)`,
    source: foods.length === 1 ? foods[0]!.source : 'manual', macros,
    ...(servingGrams !== undefined && foods.length > 1 ? { servingGrams } : {}),
    ...(foods.some(food => food.needsPackWeight) ? { needsPackWeight: true } : {}),
    ...(ingredients.length ? { ingredients } : {}),
    ...(missingNutrients.length ? { missingNutrients } : {}),
    ...(fiber !== undefined ? { fiber } : {}), ...(sugar !== undefined ? { sugar } : {}),
    ...(sodiumMg !== undefined ? { sodiumMg: Math.round(sodiumMg) } : {}),
    ...(saturatedFat !== undefined ? { saturatedFat } : {}), ...(waterMl !== undefined ? { waterMl: Math.round(waterMl) } : {}), ...(Object.keys(micronutrients).length ? { micronutrients } : {}),
    // One saved food keeps its identity, so a packaged favourite still
    // previews with gram quantity, per 100 g values and label rules.
    ...(foods.length === 1 ? {
      image: foods[0]!.image, photoId: foods[0]!.photoId, brand: foods[0]!.brand, foodId: foods[0]!.foodId,
      category: foods[0]!.category, barcode: foods[0]!.barcode, quantity: foods[0]!.quantity,
      servingGrams: foods[0]!.servingGrams, generatedSpriteKey: foods[0]!.generatedSpriteKey,
      favorite: foods[0]!.favorite, sourceName: foods[0]!.sourceName, sourceUrl: foods[0]!.sourceUrl,
      scanSourceBadges: foods[0]!.scanSourceBadges ? [...foods[0]!.scanSourceBadges] : undefined,
      scanSourceConfidence: foods[0]!.scanSourceConfidence,
      nutritionWarnings: foods[0]!.nutritionWarnings ? [...foods[0]!.nutritionWarnings] : undefined,
      transcript: foods[0]!.transcript,
      ...(foods[0]!.nutritionPer100g ? { nutritionPer100g: { ...foods[0]!.nutritionPer100g } } : {}),
    } : {}) };
  return { ...food, id: foodHistoryKey(food) };
}
