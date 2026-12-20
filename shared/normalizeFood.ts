import type { Food, Macros } from './types';

type ProductRecord = Record<string, unknown>;
function record(value: unknown): ProductRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as ProductRecord : null;
}
function nutrient(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}
function text(value: unknown): string {
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join(', ');
  return typeof value === 'string' ? value.trim() : '';
}
const round1 = (value: number) => Math.round(value * 10) / 10;

/**
 * A 13 digit EAN with a leading zero is the same product as the 12 digit
 * UPC inside it. One canonical form keeps cache, lookup and dedupe equal.
 */
export function canonicalBarcode(barcode: string | undefined | null): string {
  const clean = String(barcode ?? '').replace(/[\s-]/g, '').trim();
  return /^0\d{12}$/.test(clean) ? clean.slice(1) : clean;
}
function macrosFor(nutrients: ProductRecord, basis: '100g' | 'serving'): Macros | null {
  let calories = nutrient(nutrients[`energy-kcal_${basis}`]);
  if (calories === null) {
    const kilojoules = nutrient(nutrients[`energy-kj_${basis}`]) ?? nutrient(nutrients[`energy_${basis}`]);
    if (kilojoules !== null) calories = kilojoules / 4.184;
  }
  const protein = nutrient(nutrients[`proteins_${basis}`]);
  const carbs = nutrient(nutrients[`carbohydrates_${basis}`]);
  const fat = nutrient(nutrients[`fat_${basis}`]);
  if (calories === null || protein === null || carbs === null || fat === null) return null;
  const limit = basis === '100g' ? 100 : 2000;
  if (calories > (basis === '100g' ? 950 : 5000) || protein > limit || carbs > limit || fat > limit) return null;
  return { calories: Math.round(calories), protein: round1(protein), carbs: round1(carbs), fat: round1(fat) };
}
function extraFor(nutrients: ProductRecord, basis: '100g' | 'serving') {
  const fiber = nutrient(nutrients[`fiber_${basis}`]);
  const sugar = nutrient(nutrients[`sugars_${basis}`]);
  const saturatedFat = nutrient(nutrients[`saturated-fat_${basis}`]);
  const sodiumG = nutrient(nutrients[`sodium_${basis}`]);
  const saltG = nutrient(nutrients[`salt_${basis}`]);
  const sodiumMg = sodiumG !== null ? sodiumG * 1000 : saltG !== null ? saltG * 400 : null;
  const cap = basis === '100g' ? 100 : 2000;
  return {
    ...(fiber !== null && fiber <= cap ? { fiber: round1(fiber) } : {}),
    ...(sugar !== null && sugar <= cap ? { sugar: round1(sugar) } : {}),
    ...(saturatedFat !== null && saturatedFat <= cap ? { saturatedFat: round1(saturatedFat) } : {}),
    ...(sodiumMg !== null && sodiumMg <= 40000 ? { sodiumMg: Math.round(sodiumMg) } : {}),
  };
}
/**
 * Normalizes an Open Food Facts product.
 * Missing nutrition stays missing. It is never invented as zero.
 * A product is returned only when energy and all macros share one basis.
 */
export function normalizeProduct(value: unknown): Food | null {
  const product = record(value);
  if (!product) return null;
  const name = text(product.product_name) || text(product.product_name_en) || text(product.generic_name);
  const nutrients = record(product.nutriments);
  if (!name || !nutrients || product.no_nutrition_data) return null;
  const per100 = macrosFor(nutrients, '100g');
  const servingMacros = macrosFor(nutrients, 'serving');
  const servingQuantity = nutrient(product.serving_quantity);
  const servingUnit = text(product.serving_quantity_unit) || 'g';
  const servingText = text(product.serving_size);
  const productQuantity = nutrient(product.product_quantity);
  const productUnit = text(product.product_quantity_unit);
  const quantity = text(product.quantity) || (productQuantity ? `${productQuantity} ${productUnit || 'g'}` : '');
  const warnings: string[] = [];
  if (servingQuantity && productQuantity && servingUnit === productUnit && servingQuantity > productQuantity) {
    warnings.push('Serving size is bigger than the pack. Check the label.');
  }
  if (per100) {
    const atwater = per100.protein * 4 + per100.carbs * 4 + per100.fat * 9;
    if (atwater > 20 && Math.abs(atwater - per100.calories) / Math.max(atwater, per100.calories) > 0.35) {
      warnings.push('Calories and macros do not fully agree. Check the label.');
    }
  }
  const servingUnitKeyEarly = servingUnit.toLowerCase().replace(/[^a-z]/g, '');
  const servingTextGrams = (() => {
    const match = servingText.toLowerCase().match(/(\d+(?:\.\d+)?)\s*(kg|g|ml|l|oz|lbs?)\b/);
    if (!match) return undefined;
    const value = Number(match[1]);
    const unit = match[2]!;
    return unit === 'kg' || unit === 'l' ? value * 1000 : unit === 'oz' ? value * 28.349523125
      : unit.startsWith('lb') ? value * 453.59237 : value;
  })();
  const servingQuantityGrams = !servingQuantity ? undefined
    : servingUnitKeyEarly === 'g' || servingUnitKeyEarly === 'gram' || servingUnitKeyEarly === 'grams' || servingUnitKeyEarly === 'ml' ? servingQuantity
    : servingUnitKeyEarly === 'kg' || servingUnitKeyEarly === 'l' || servingUnitKeyEarly === 'litre' || servingUnitKeyEarly === 'liter' ? servingQuantity * 1000
    : servingUnitKeyEarly === 'oz' ? servingQuantity * 28.349523125
    : servingUnitKeyEarly === 'lb' || servingUnitKeyEarly === 'lbs' ? servingQuantity * 453.59237 : undefined;
  const knownServingGrams = servingQuantityGrams ?? servingTextGrams;
  // Per-serve macros with unknown serving grams must not be paired with the
  // pack quantity as their gram base. The per-100g basis keeps grams exact.
  const useServing = Boolean(servingMacros && (knownServingGrams || !per100));
  const macros = useServing ? servingMacros : per100;
  if (!macros) return null;
  const basis = useServing ? 'serving' : '100g';
  const per100Extra = extraFor(nutrients, '100g');
  const extra = (() => {
    const direct = extraFor(nutrients, basis);
    if (!useServing || !knownServingGrams) return direct;
    const scale = knownServingGrams / 100;
    return {
      ...(per100Extra.fiber !== undefined ? { fiber: round1(per100Extra.fiber * scale) } : {}),
      ...(per100Extra.sugar !== undefined ? { sugar: round1(per100Extra.sugar * scale) } : {}),
      ...(per100Extra.saturatedFat !== undefined ? { saturatedFat: round1(per100Extra.saturatedFat * scale) } : {}),
      ...(per100Extra.sodiumMg !== undefined ? { sodiumMg: Math.round(per100Extra.sodiumMg * scale) } : {}),
      ...direct,
    };
  })();
  const missingNutrients = (['fiber', 'sugar', 'sodiumMg', 'saturatedFat'] as const)
    .filter(key => extra[key] === undefined)
    .map(key => key === 'sodiumMg' ? 'sodium' : key === 'saturatedFat' ? 'saturated fat' : key);
  if (missingNutrients.length) warnings.push(`Missing on label data: ${missingNutrients.join(', ')}.`);
  const rawCode = text(product.code) || text(product._id);
  const code = canonicalBarcode(rawCode);
  const image = text(product.image_front_small_url) || text(product.image_small_url) ||
    text(product.image_front_url) || text(product.image_url);
  const brand = text(product.brands).replace(/^xx:/, '');
  const completeness = nutrient(product.completeness);
  const servingGrams = !useServing ? 100 : knownServingGrams;
  return {
    id: code ? `off-${code}` : `off-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    ...(brand ? { brand } : {}),
    ...(image ? { image } : {}),
    source: 'search',
    category: 'Packaged food',
    ...(code ? { barcode: code } : {}),
    ...(quantity ? { quantity } : {}),
    ...(servingGrams ? { servingGrams } : {}),
    serving: useServing ? servingText || `${servingQuantity} ${servingUnit}` : '100 g',
    macros,
    ...extra,
    ...(per100 ? { nutritionPer100g: { ...per100, ...per100Extra } } : {}),
    sourceName: 'Open Food Facts',
    ...(rawCode ? { sourceUrl: `https://world.openfoodfacts.org/product/${rawCode}` } : {}),
    ...(completeness !== null ? { completeness: Math.min(1, completeness) } : {}),
    ...(missingNutrients.length ? { missingNutrients } : {}),
    ...(warnings.length ? { nutritionWarnings: warnings } : {}),
  };
}
export function dedupeFoods(foods: readonly Food[], correctedFoods?: ReadonlySet<Food>): Food[] {
  const seen = new Map<string, Food>();
  for (const food of foods) {
    const key = canonicalBarcode(food.barcode) || `${food.name.toLowerCase()}|${(food.brand ?? '').toLowerCase()}|${food.serving.toLowerCase()}`;
    const current = seen.get(key);
    if (!current) {
      seen.set(key, food);
      continue;
    }
    // A barcode the user corrected on this phone always wins over the
    // Open Food Facts record for the same barcode, however complete that
    // record claims to be. Uncorrected duplicates still keep whichever
    // record is more complete.
    const foodCorrected = Boolean(correctedFoods?.has(food));
    const currentCorrected = Boolean(correctedFoods?.has(current));
    if (foodCorrected && !currentCorrected) seen.set(key, food);
    else if (!currentCorrected && (food.completeness ?? 0) > (current.completeness ?? 0)) seen.set(key, food);
  }
  return [...seen.values()];
}
