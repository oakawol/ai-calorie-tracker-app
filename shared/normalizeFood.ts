import { physicalNutritionIssues } from './nutrition';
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
  const transFat = nutrient(nutrients[`trans-fat_${basis}`]);
  const addedSugar = nutrient(nutrients[`added-sugars_${basis}`]);
  const sodiumG = nutrient(nutrients[`sodium_${basis}`]);
  const saltG = nutrient(nutrients[`salt_${basis}`]);
  const sodiumMg = sodiumG !== null ? sodiumG * 1000 : saltG !== null ? saltG * 400 : null;
  const cap = basis === '100g' ? 100 : 2000;
  return {
    ...(fiber !== null && fiber <= cap ? { fiber: round1(fiber) } : {}),
    ...(sugar !== null && sugar <= cap ? { sugar: round1(sugar) } : {}),
    ...(saturatedFat !== null && saturatedFat <= cap ? { saturatedFat: round1(saturatedFat) } : {}),
    ...(transFat !== null && transFat <= cap ? { transFat: round1(transFat) } : {}),
    ...(addedSugar !== null && addedSugar <= cap ? { addedSugar: round1(addedSugar) } : {}),
    ...(sodiumMg !== null && sodiumMg <= (basis === '100g' ? 100000 : 1000000) ? { sodiumMg: Math.round(sodiumMg) } : {}),
  };
}
type ExtraNutrients = ReturnType<typeof extraFor>;
const OPTIONAL_FIELDS = new Set(['fiber', 'sugar', 'saturatedFat', 'sodiumMg', 'transFat', 'addedSugar']);

/** Core macros must fit the serving weight and the energy limit. */
function coreIsPhysical(macros: Macros, servingGrams: number | undefined): boolean {
  return physicalNutritionIssues({ ...macros, servingGrams })
    .every(issue => OPTIONAL_FIELDS.has(issue.field));
}

/**
 * Impossible optional nutrients become unknown, never zero and never a
 * clamped guess. The dropped names are reported so the caller can warn.
 */
function cleanExtra(
  macros: Macros,
  extra: ExtraNutrients,
  servingGrams: number | undefined,
  dropped: Set<string>,
): ExtraNutrients {
  const issues = physicalNutritionIssues({ ...macros, ...extra, servingGrams });
  const bad = new Set(issues.map(issue => issue.field));
  const next = { ...extra };
  if (bad.has('fiber')) { delete next.fiber; dropped.add('fiber'); }
  if (bad.has('sugar')) { delete next.sugar; dropped.add('sugar'); }
  if (bad.has('saturatedFat')) { delete next.saturatedFat; dropped.add('saturated fat'); }
  if (bad.has('sodiumMg')) { delete next.sodiumMg; dropped.add('sodium'); }
  // Trans fat is part of total fat and added sugar is part of
  // total sugar. A value that cannot fit its total becomes
  // unknown, never zero and never a clamped guess.
  if (next.transFat !== undefined && next.transFat > macros.fat + 0.2) {
    delete next.transFat;
    dropped.add('trans fat');
  }
  if (next.addedSugar !== undefined && next.addedSugar > (next.sugar ?? macros.carbs) + 0.5) {
    delete next.addedSugar;
    dropped.add('added sugar');
  }
  return next;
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
  // Physical check on both bases. A basis whose core macros cannot fit
  // its own weight is rejected. The other basis may still be sound, and
  // a product with no sound core basis is not returned at all.
  const per100Sound = per100 && coreIsPhysical(per100, 100) ? per100 : null;
  const servingSound = servingMacros && coreIsPhysical(servingMacros, knownServingGrams)
    ? servingMacros : null;
  const useServing = Boolean(servingSound && (knownServingGrams || !per100Sound));
  const macros = useServing ? servingSound : per100Sound;
  if (!macros) return null;
  const basis = useServing ? 'serving' : '100g';
  const droppedOptional = new Set<string>();
  const per100Extra = per100Sound
    ? cleanExtra(per100Sound, extraFor(nutrients, '100g'), 100, droppedOptional)
    : {};
  const extra = cleanExtra(macros, (() => {
    const direct = extraFor(nutrients, basis);
    if (!useServing || !knownServingGrams) return direct;
    const scale = knownServingGrams / 100;
    return {
      ...(per100Extra.fiber !== undefined ? { fiber: round1(per100Extra.fiber * scale) } : {}),
      ...(per100Extra.sugar !== undefined ? { sugar: round1(per100Extra.sugar * scale) } : {}),
      ...(per100Extra.saturatedFat !== undefined ? { saturatedFat: round1(per100Extra.saturatedFat * scale) } : {}),
      ...(per100Extra.transFat !== undefined ? { transFat: round1(per100Extra.transFat * scale) } : {}),
      ...(per100Extra.addedSugar !== undefined ? { addedSugar: round1(per100Extra.addedSugar * scale) } : {}),
      ...(per100Extra.sodiumMg !== undefined ? { sodiumMg: Math.round(per100Extra.sodiumMg * scale) } : {}),
      ...direct,
    };
  })(), useServing ? knownServingGrams : 100, droppedOptional);
  if (droppedOptional.size) {
    warnings.push(`Label data for ${[...droppedOptional].join(', ')} did not fit the label totals, so it is unknown. Check the label.`);
  }
  const missingNutrients = (['fiber', 'sugar', 'sodiumMg', 'saturatedFat', 'transFat', 'addedSugar'] as const)
    .filter(key => extra[key] === undefined)
    .map(key => key === 'sodiumMg' ? 'sodium'
      : key === 'saturatedFat' ? 'saturated fat'
        : key === 'transFat' ? 'trans fat'
          : key === 'addedSugar' ? 'added sugar' : key);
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
    ...(per100Sound ? { nutritionPer100g: { ...per100Sound, ...per100Extra } } : {}),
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
