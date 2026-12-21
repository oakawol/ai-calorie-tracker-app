import { estimateCapsForGrams, physicalNutritionIssues } from './nutrition';
import type { IngredientEstimate, ScannerEstimate, UnknownNutrient } from './types';

const BAD_WORDS = new Set(['null', 'undefined', 'unknown', 'none', 'nan']);
export const round1 = (value: number): number => Math.round(value * 10) / 10;

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text || text.length > max || BAD_WORDS.has(text.toLowerCase())) return null;
  return text;
}

/**
 * Parse the first number token of a scanner value.
 *
 * A comma is a thousands separator when it groups digits the way a
 * label prints them: western groups ("1,200", "1,234,567") and Indian
 * groups ("1,20,000", "12,34,567"), each with an optional decimal part
 * ("1,200.5"). Reading "1,200" as a decimal comma turned a 1200 kcal
 * or 1200 mg label value into 1.2. A comma that does not form a valid
 * group stays a decimal comma: "2,5" is 2.5 and "1,20" is 1.2, never
 * 120. A string with no leading digit ("unknown", "<1") is NaN, which
 * callers treat as unknown, never zero.
 */
const GROUPED_NUMBER = /^-?(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d+)?$/;
export type ScannerNumberUnit = 'plain' | 'gram' | 'mg' | 'kcal' | 'rupee';
const PLAIN_UNIT_FACTORS: Record<string, Record<string, number>> = {
  gram: {
    g: 1, gm: 1, gms: 1, gram: 1, grams: 1, gramme: 1, grammes: 1,
    ml: 1, millilitre: 1, millilitres: 1, milliliter: 1, milliliters: 1,
    kg: 1000, kilogram: 1000, kilograms: 1000, kilogramme: 1000, kilogrammes: 1000,
    l: 1000, litre: 1000, litres: 1000, liter: 1000, liters: 1000,
    cl: 10, centilitre: 10, centilitres: 10, centiliter: 10, centiliters: 10,
    oz: 28.349523125, ounce: 28.349523125, ounces: 28.349523125,
    'fl oz': 29.5735295625, floz: 29.5735295625,
    'fluid ounce': 29.5735295625, 'fluid ounces': 29.5735295625,
    lb: 453.59237, lbs: 453.59237, pound: 453.59237, pounds: 453.59237,
    mg: 0.001, milligram: 0.001, milligrams: 0.001,
    'ग्राम': 1, 'ग्रा': 1, 'मिलीलीटर': 1, 'मिली': 1,
    'किलोग्राम': 1000, 'किलो': 1000, 'लीटर': 1000, 'मिलीग्राम': 0.001,
  },
  mg: {
    mg: 1, milligram: 1, milligrams: 1, 'मिलीग्राम': 1,
    g: 1000, gm: 1000, gms: 1000, gram: 1000, grams: 1000, gramme: 1000, grammes: 1000,
    'ग्राम': 1000, 'ग्रा': 1000,
    kg: 1000000, kilogram: 1000000, kilograms: 1000000, 'किलोग्राम': 1000000, 'किलो': 1000000,
  },
  kcal: { kcal: 1, cal: 1, calorie: 1, calories: 1, kj: 1 / 4.184, kilojoule: 1 / 4.184, kilojoules: 1 / 4.184, 'किलो कैलोरी': 1, 'कैलोरी': 1 },
  rupee: { rs: 1, inr: 1, rupee: 1, rupees: 1, 'रुपये': 1, 'रुपया': 1, 'रु': 1 },
};
// One plain unit beside one number is one exact value. A
// range or approx or bound or negated string stays unknown.
export function parseScannerNumber(value: unknown, unit: ScannerNumberUnit = 'plain'): number {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return NaN;
  let text = value.trim().toLowerCase()
    .replace(/[\u0966-\u096f]/g, digit => String(digit.charCodeAt(0) - 0x0966))
    .replace(/\s+/g, ' ');
  if (!text) return NaN;
  if (/^(?:~|≈|±|<|>|≤|≥)/.test(text)) return NaN;
  if (/\b(?:approx\.?|approximately|about|around|roughly|nearly|almost|at least|at most|more than|less than|up to|not|never|lagbhag|or more|or less|onwards)\b|लगभग|करीब/.test(text)) return NaN;
  if (/^\d[\d.,]*\s*(?:-|\u2013|\u2014|\bto\b|\/)\s*\d/.test(text)) return NaN;
  text = text.replace(/\s*\(\s*\d+(?:\.\d+)?\s*%\s*\)\s*$/, '');
  // A printed price label names the rupee field only. Hindi
  // MRP words and rupee words before the figure stay exact.
  if (unit === 'rupee') {
    text = text.replace(/^(?:mrp|एमआरपी|अधिकतम खुदरा मूल्य|लेबल कीमत|कीमत|मूल्य|दाम|label price|printed price)\s*[:\-]?\s*/, '');
  }
  let prefixUnit = '';
  const prefix = /^(rs\.?|inr|₹|रुपये|रुपया|रु\.?)(?=\s|\d)\s*/.exec(text);
  if (prefix) {
    prefixUnit = 'rs';
    text = text.slice(prefix[0].length);
  }
  const match = /^(-?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?|\d+(?:[.,]\d+)?))\s*([a-z\u0900-\u097f][a-z\u0900-\u097f ]*|\/-|₹)?$/.exec(text);
  if (!match) return NaN;
  const token = match[1]!;
  const number = GROUPED_NUMBER.test(token)
    ? Number(token.replace(/,/g, ''))
    : Number(token.replace(',', '.'));
  const suffix = (match[2] || '').trim().replace(/\.$/, '');
  if (!suffix && !prefixUnit) return number;
  if (unit === 'plain') {
    const known = Object.values(PLAIN_UNIT_FACTORS).some(table => suffix in table)
      || suffix === '/-' || suffix === '₹' || prefixUnit === 'rs';
    return known ? number : NaN;
  }
  if (prefixUnit) return unit === 'rupee' && !suffix ? number : NaN;
  if (suffix === '/-' || suffix === '₹') return unit === 'rupee' ? number : NaN;
  const factor = PLAIN_UNIT_FACTORS[unit]?.[suffix];
  return factor === undefined ? NaN : number * factor;
}

function cleanNumber(value: unknown, max: number, unit: ScannerNumberUnit = 'gram'): number | null {
  const number = parseScannerNumber(value, unit);
  return Number.isFinite(number) && number >= 0 && number <= max ? number : null;
}

/**
 * Macro calories are a plausibility check, not a fake exact identity.
 * Fiber is counted at about two calories per gram. Food labels and USDA
 * values can differ from simple four four nine math, so only gross errors
 * are rejected.
 */
export function macroCaloriesPlausible(
  calories: number,
  protein: number,
  carbs: number,
  fat: number,
  fiber?: number,
): boolean {
  if (![calories, protein, carbs, fat].every(value => Number.isFinite(value) && value >= 0)) return false;
  if (fiber !== undefined && (!Number.isFinite(fiber) || fiber < 0 || fiber > carbs + 0.2)) return false;
  const knownFiber = fiber ?? 0;
  const macroCalories = protein * 4 + Math.max(0, carbs - knownFiber) * 4 + knownFiber * 2 + fat * 9;
  const tolerance = Math.max(80, Math.max(calories, macroCalories) * 0.25);
  return Math.abs(calories - macroCalories) <= tolerance;
}

/**
 * Impossible optional nutrients become unknown, never clamped and never
 * a fake zero. This uses the shared physical nutrition check: fiber and
 * sugar are parts of carbs on their own and together, saturated fat is
 * part of total fat, and no optional nutrient or sodium value can pass
 * the serving weight. The rest of the scan stays usable and the missing
 * nutrient is reported unknown by the caller. Core macros stay for the
 * confirm preview, where the same shared check blocks saving until the
 * user fixes them.
 */
export function dropImpossibleOptionalNutrients<T extends {
  estimated_calories?: number;
  protein_g?: number;
  carbs_g: number;
  fat_g: number;
  fiber_g?: number;
  sugar_g?: number;
  saturated_fat_g?: number;
  trans_fat_g?: number;
  added_sugar_g?: number;
  sodium_mg?: number;
  serving_grams?: number;
  pack_weight_grams?: number;
  food_type?: ScannerEstimate['food_type'];
  unknown_nutrients?: UnknownNutrient[];
}>(estimate: T): T {
  const servingGrams = estimate.serving_grams
    ?? (estimate.food_type === 'packet' || estimate.food_type === 'back_label'
      ? estimate.pack_weight_grams
      : undefined);
  const issues = physicalNutritionIssues({
    calories: estimate.estimated_calories ?? 0,
    protein: estimate.protein_g ?? 0,
    carbs: estimate.carbs_g,
    fat: estimate.fat_g,
    fiber: estimate.fiber_g,
    sugar: estimate.sugar_g,
    saturatedFat: estimate.saturated_fat_g,
    sodiumMg: estimate.sodium_mg,
    servingGrams,
  }, { carbPartToleranceG: 0.2, saturatedFatToleranceG: 0.2 });
  const dropFiber = issues.some(issue => issue.field === 'fiber');
  const dropSugar = issues.some(issue => issue.field === 'sugar');
  const dropSaturated = issues.some(issue => issue.field === 'saturatedFat');
  const dropSodium = issues.some(issue => issue.field === 'sodiumMg');
  // Trans fat is part of total fat and added sugar is part of
  // sugar, or of carbs when total sugar itself is unknown. An
  // impossible value stays unknown, never clamped.
  const dropTransFat = estimate.trans_fat_g !== undefined
    && estimate.trans_fat_g > estimate.fat_g + 0.2;
  const dropAddedSugar = estimate.added_sugar_g !== undefined
    && estimate.added_sugar_g > (estimate.sugar_g ?? estimate.carbs_g) + 0.2;
  if (!dropFiber && !dropSugar && !dropSaturated && !dropSodium
    && !dropTransFat && !dropAddedSugar) return estimate;
  const next = { ...estimate };
  if (dropFiber) delete next.fiber_g;
  if (dropSugar) delete next.sugar_g;
  if (dropSaturated) delete next.saturated_fat_g;
  if (dropSodium) delete next.sodium_mg;
  if (dropTransFat) delete next.trans_fat_g;
  if (dropAddedSugar) delete next.added_sugar_g;
  const unknown = new Set<UnknownNutrient>(next.unknown_nutrients ?? []);
  if (dropFiber) unknown.add('fiber');
  if (dropSugar) unknown.add('sugar');
  if (unknown.size) next.unknown_nutrients = [...unknown];
  return next;
}


/**
 * True zero drinks only. Water, lemon water, black coffee,
 * unsweetened tea and clearly named diet or zero sugar drinks
 * can honestly be zero calories with zero macros. Any other all
 * zero food stays incomplete, because unknown must never become
 * a fake zero. Sweet, milk, honey, juice, tonic and coconut
 * water names never qualify.
 */
export function isTrueZeroDrink(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const name = value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!name) return false;
  if (/\b(coconut|milk|latte|cappuccino|mocha|juice|smoothie|shake|beer|wine|alcohol|honey|jaggery|gur|syrup|tonic|sharbat|panna|mojito|kombucha|cream|condensed|malt|protein)\b/.test(name)) return false;
  if (/\b(sweetened|sweet|sugar added|with sugar)\b/.test(name) && !/\b(zero sugar|sugar free|no sugar)\b/.test(name)) return false;
  if (/^(plain |mineral |sparkling |still |soda |club |drinking )?water( bottle| glass)?$/.test(name)) return true;
  if (/^(lemon|lime|nimbu|cucumber|mint|jeera|ajwain|saunf|detox|infused) water$/.test(name)) return true;
  if (/^(lemon|lime|cucumber|mint) infused water$/.test(name)) return true;
  if (/\bblack (coffee|tea|chai)\b/.test(name)) return true;
  if (/^(espresso|americano|black americano|iced americano|filter coffee black)$/.test(name)) return true;
  if (/\b(coffee|tea|chai) (without sugar|no sugar|sugar free)$/.test(name)
    && !/\bchai\b/.test(name.replace(/\b(without sugar|no sugar|sugar free)\b/g, ''))) return true;
  if (/\b(unsweetened|no sugar|sugar free) (coffee|tea|green tea|black tea|herbal tea)\b/.test(name)) return true;
  if (/^(green|herbal|peppermint|chamomile|hibiscus|lemongrass) tea$/.test(name)) return true;
  if (/^(plain|club) soda$/.test(name)) return true;
  if (/\b(diet|zero sugar|sugar free|zero calorie|no sugar) (coke|cola|pepsi|soda|drink|energy drink|lemonade|iced tea|sprite|fanta|limca|thums up)\b/.test(name)) return true;
  if (/\b(coke|pepsi|sprite|fanta|cola|soda|limca) zero( sugar)?\b/.test(name)) return true;
  if (/^pepsi black$/.test(name)) return true;
  return false;
}

export function cleanIngredientEstimates(value: unknown): IngredientEstimate[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length < 1 || value.length > 30) {
    throw new Error('The ingredient breakdown was incomplete. Please try again.');
  }
  return value.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('The ingredient breakdown was incomplete. Please try again.');
    }
    const data = item as Record<string, unknown>;
    const name = cleanText(data.name, 120);
    const quantity = cleanText(data.quantity, 80) ?? '1 serving';
    const source = cleanText(data.source, 120) ?? 'AI estimate';
    // Caps scale with a stated ingredient weight, same as the server,
    // so an honest 5 kg pack ingredient is not rejected by a flat
    // calorie cap. One clear gram amount only: a quantity naming two
    // weights proves neither, so the old caps stay and an impossible
    // value still fails instead of becoming a guessed weight.
    const quantityGrams = [...quantity.toLowerCase().replace(/,/g, '')
      .matchAll(/(\d+(?:\.\d+)?)\s*(kg|kilogrammes?|kilograms?|grammes?|grams?|gms?|gm|g|ml|cl|centilitres?|centiliters?|fluid ounces?|fl\s*oz|ounces?|oz)\b/g)]
      .map(match => Number(match[1]) * (PLAIN_UNIT_FACTORS.gram![match[2]!.replace(/\s+/g, ' ')] || 1))
      .filter(value => Number.isFinite(value) && value > 0 && value <= 5000);
    const caps = estimateCapsForGrams(quantityGrams.length === 1 ? quantityGrams[0] : 0);
    let calories = cleanNumber(data.estimated_calories, caps.calories, 'kcal');
    const protein = cleanNumber(data.protein_g, caps.macro);
    const carbs = cleanNumber(data.carbs_g, caps.macro);
    const fat = cleanNumber(data.fat_g, caps.macro);
    let fiber = data.fiber_g === undefined ? undefined : cleanNumber(data.fiber_g, caps.optional) ?? undefined;
    let sugar = data.sugar_g === undefined ? undefined : cleanNumber(data.sugar_g, caps.optional) ?? undefined;
    if (carbs !== null && fiber !== undefined && fiber > carbs + 0.2) fiber = undefined;
    if (carbs !== null && sugar !== undefined && sugar > carbs + 0.2) sugar = undefined;
    // Fiber plus sugar together must also fit inside carbs. When the sum
    // is impossible neither reading can be trusted, so both stay unknown.
    if (carbs !== null && fiber !== undefined && sugar !== undefined && fiber + sugar > carbs + 0.2) {
      fiber = undefined;
      sugar = undefined;
    }
    if (calories !== null && protein !== null && carbs !== null && fat !== null &&
        !macroCaloriesPlausible(calories, protein, carbs, fat, fiber)) {
      const knownFiber = fiber ?? 0;
      calories = Math.round(protein * 4 + Math.max(0, carbs - knownFiber) * 4 + knownFiber * 2 + fat * 9);
    }
    if (!name || calories === null || protein === null || carbs === null || fat === null ||
        (calories === 0 && protein === 0 && carbs === 0 && fat === 0 && !isTrueZeroDrink(name))) {
      throw new Error('The ingredient breakdown was incomplete. Please try again.');
    }
    return {
      name,
      quantity,
      source,
      estimated_calories: Math.round(calories),
      protein_g: round1(protein),
      carbs_g: round1(carbs),
      fat_g: round1(fat),
      ...(fiber !== undefined ? { fiber_g: round1(fiber) } : {}),
      ...(sugar !== undefined ? { sugar_g: round1(sugar) } : {}),
    };
  });
}

export interface IngredientTotals {
  estimated_calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g?: number;
  sugar_g?: number;
  known_fiber_g: number;
  known_sugar_g: number;
  unknown_nutrients: UnknownNutrient[];
}

export function ingredientTotals(ingredients: readonly IngredientEstimate[]): IngredientTotals {
  const sum = (key: 'estimated_calories' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fiber_g' | 'sugar_g') =>
    ingredients.reduce((total, item) => total + (item[key] ?? 0), 0);
  const unknown: UnknownNutrient[] = [
     ...(!ingredients.length || ingredients.some(item => item.fiber_g === undefined) ? ['fiber' as const] : []),
     ...(!ingredients.length || ingredients.some(item => item.sugar_g === undefined) ? ['sugar' as const] : []),
  ];
  const knownFiber = round1(sum('fiber_g'));
  const knownSugar = round1(sum('sugar_g'));
  return {
    estimated_calories: Math.round(sum('estimated_calories')),
    protein_g: round1(sum('protein_g')),
    carbs_g: round1(sum('carbs_g')),
    fat_g: round1(sum('fat_g')),
    ...(unknown.includes('fiber') ? {} : { fiber_g: knownFiber }),
    ...(unknown.includes('sugar') ? {} : { sugar_g: knownSugar }),
    known_fiber_g: knownFiber,
    known_sugar_g: knownSugar,
    unknown_nutrients: unknown,
  };
}

function close(actual: number, expected: number, tolerance: number): boolean {
  return Math.abs(actual - expected) <= tolerance;
}

/**
 * Validate a model total against its ingredient cards. Small rounding
 * differences are normalized to the card sum. A dropped banana or a total
 * copied from one ingredient is rejected so the caller can retry or use a
 * fallback model. Unknown fiber or sugar stays unknown in the total.
 */
export function normalizeEstimateIngredients(
  estimate: ScannerEstimate,
  options: { requireIngredients?: boolean; stripIngredients?: boolean } = {},
): ScannerEstimate {
  if (options.stripIngredients) {
    const { ingredients: _ingredients, ...clean } = estimate;
    const plausible = dropImpossibleOptionalNutrients(clean);
    if (!macroCaloriesPlausible(plausible.estimated_calories, plausible.protein_g, plausible.carbs_g, plausible.fat_g, plausible.fiber_g)) {
      throw new Error('The nutrition total did not match its macros. Please try again.');
    }
    return plausible;
  }
  const ingredients = estimate.ingredients;
  // Mixed means packaged plus unpackaged food. One combined ingredient can
  // never prove both parts, so the caller must retry or use a fallback model
  // instead of letting packet search replace the whole meal.
  if (estimate.food_type === 'mixed' && (ingredients?.length ?? 0) < 2) {
    throw new Error('The mixed meal ingredient breakdown was incomplete. Please try again.');
  }
  if (!ingredients?.length) {
    estimate = dropImpossibleOptionalNutrients(estimate);
    const searchedPacket = estimate.source_badges?.some(badge => badge === 'google_search' || badge === 'web_search' || badge === 'open_food_facts');
    const needsPackWeight = estimate.food_type === 'home_meal' ? false : estimate.needs_pack_weight;
    if (options.requireIngredients && !needsPackWeight && !searchedPacket) {
      const { needs_pack_weight: _needs, pack_weight_grams: _packWeight, ...homeEstimate } = estimate;
      return normalizeEstimateIngredients({
        ...(estimate.food_type === 'home_meal' ? homeEstimate : estimate),
        confidence: estimate.confidence === 'high' ? 'medium' : estimate.confidence,
        ingredients: [{
          name: estimate.food_name,
          quantity: estimate.serving_description || '1 serving',
          source: 'AI estimate',
          estimated_calories: estimate.estimated_calories,
          protein_g: estimate.protein_g,
          carbs_g: estimate.carbs_g,
          fat_g: estimate.fat_g,
          ...(estimate.fiber_g !== undefined ? { fiber_g: estimate.fiber_g } : {}),
          ...(estimate.sugar_g !== undefined ? { sugar_g: estimate.sugar_g } : {}),
        }],
      }, options);
    }
    if (!macroCaloriesPlausible(
      estimate.estimated_calories,
      estimate.protein_g,
      estimate.carbs_g,
      estimate.fat_g,
      estimate.fiber_g,
    )) {
      throw new Error('The nutrition total did not match its macros. Please try again.');
    }
    if (estimate.food_type === 'home_meal') {
      const { needs_pack_weight: _needs, pack_weight_grams: _packWeight, ...homeMeal } = estimate;
      return homeMeal;
    }
    return estimate;
  }

  const totals = ingredientTotals(ingredients);
  const calorieTolerance = Math.max(3, ingredients.length);
  const macroTolerance = Math.max(0.25, ingredients.length * 0.11);
  const totalMismatch = !close(estimate.estimated_calories, totals.estimated_calories, calorieTolerance) ||
    !close(estimate.protein_g, totals.protein_g, macroTolerance) ||
    !close(estimate.carbs_g, totals.carbs_g, macroTolerance) ||
    !close(estimate.fat_g, totals.fat_g, macroTolerance);
  if (!macroCaloriesPlausible(
    totals.estimated_calories,
    totals.protein_g,
    totals.carbs_g,
    totals.fat_g,
    totals.fiber_g,
  )) {
    const knownFiber = totals.fiber_g ?? 0;
    totals.estimated_calories = Math.round(
      totals.protein_g * 4 + Math.max(0, totals.carbs_g - knownFiber) * 4 + knownFiber * 2 + totals.fat_g * 9,
    );
  }

  const {
    fiber_g: _fiber,
    sugar_g: _sugar,
    unknown_nutrients: _unknown,
    needs_pack_weight: _needsPackWeight,
    pack_weight_grams: _packWeightGrams,
    ...rest
  } = estimate;
  return dropImpossibleOptionalNutrients({
    ...rest,
    ...(estimate.food_type !== 'home_meal' && estimate.needs_pack_weight ? { needs_pack_weight: estimate.needs_pack_weight } : {}),
    ...(estimate.food_type !== 'home_meal' && estimate.pack_weight_grams !== undefined
      ? { pack_weight_grams: estimate.pack_weight_grams }
      : {}),
    ...(totalMismatch && estimate.confidence === 'high' ? { confidence: 'medium' as const } : {}),
    estimated_calories: totals.estimated_calories,
    protein_g: totals.protein_g,
    carbs_g: totals.carbs_g,
    fat_g: totals.fat_g,
    ...(totals.fiber_g !== undefined ? { fiber_g: totals.fiber_g } : {}),
    ...(totals.sugar_g !== undefined ? { sugar_g: totals.sugar_g } : {}),
    ingredients: ingredients.map(item => ({ ...item })),
    ...(totals.unknown_nutrients.length ? { unknown_nutrients: totals.unknown_nutrients } : {}),
  });
}

const VULGAR_FRACTIONS: Record<string, number> = {
  '¼': 1 / 4, '½': 1 / 2, '¾': 3 / 4, '⅐': 1 / 7, '⅑': 1 / 9, '⅒': 1 / 10,
  '⅓': 1 / 3, '⅔': 2 / 3, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5,
  '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8,
};
const VULGAR = Object.keys(VULGAR_FRACTIONS).join('');
/** Decimal, fraction, mixed fraction, or vulgar fraction quantity token. */
const QUANTITY = `(?:\\d+\\s+\\d+(?:\\.\\d+)?\\s*\\/\\s*\\d+(?:\\.\\d+)?|\\d+\\s*[${VULGAR}]|\\d+(?:\\.\\d+)?\\s*\\/\\s*\\d+(?:\\.\\d+)?|[${VULGAR}]|\\d+(?:\\.\\d+)?|\\.\\d+)`;

function quantityValue(token: string): number | null {
  const text = token.trim();
  const vulgar = VULGAR_FRACTIONS[text[text.length - 1]!];
  if (vulgar !== undefined) {
    const whole = text.slice(0, -1).trim();
    const value = (whole ? Number(whole) : 0) + vulgar;
    return Number.isFinite(value) ? value : null;
  }
  const mixed = text.match(/^(\d+)\s+(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (mixed) {
    const denominator = Number(mixed[3]);
    return denominator > 0 ? Number(mixed[1]) + Number(mixed[2]) / denominator : null;
  }
  const fraction = text.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (fraction) {
    const denominator = Number(fraction[2]);
    return denominator > 0 ? Number(fraction[1]) / denominator : null;
  }
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function formatQuantity(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function scaleBracketText(text: string, scale: number): string {
  // A bracketed weight is part of the quantity: 2 pieces (100 g)
  // doubled is 4 pieces (200 g), never 4 pieces (100 g). A percent
  // in brackets is a share, not an amount, so it stays as written.
  return text.replace(/\(([^()]*)\)|\[([^\[\]]*)\]/g, (whole, round: string | undefined, square: string | undefined) => {
    const inner = (round ?? square ?? '').trim();
    const open = whole.startsWith('[') ? '[' : '(';
    const close = open === '[' ? ']' : ')';
    if (!inner || inner.includes('%')) return whole;
    const about = inner.match(/^(about|approx\.?|around|~)\s+(.+)$/i);
    const body = about ? about[2]! : inner;
    if (!new RegExp(`^${QUANTITY}(?:\\s|$)`).test(body)) return whole;
    const scaled = scaleQuantityText(body, scale);
    return `${open}${about ? `${about[1]} ` : ''}${scaled}${close}`;
  });
}

function scaleQuantityText(quantity: string, scale: number): string {
  const text = scaleBracketText(quantity.trim(), scale);
  // A range scales at both ends: "100-150 g" doubled is "200-300 g",
  // and each end may itself be a decimal, fraction, or mixed fraction.
  const range = text.match(new RegExp(`^(${QUANTITY})(?:\\s*([a-zA-Z]+))?\\s*(-|\\u2013|\\u2014|to)\\s*(${QUANTITY})\\s*(.*)$`, 'i'));
  if (range) {
    const first = quantityValue(range[1]!);
    const second = quantityValue(range[4]!);
    if (first !== null && second !== null) {
      const separator = range[3]!.toLowerCase() === 'to' ? ' to ' : range[3]!;
      const head = `${formatQuantity(first * scale)}${range[2] ? ` ${range[2]}` : ''}${separator}${formatQuantity(second * scale)}`;
      return range[5] ? `${head} ${range[5]}` : head;
    }
  }
  const match = text.match(new RegExp(`^(${QUANTITY})\\s*(.*)$`));
  const value = match ? quantityValue(match[1]!) : null;
  if (!match || value === null) {
    // A quantity that is only a bracketed amount already scaled
    // inside the brackets. Adding a multiplier in front would
    // count the same change twice.
    if (text !== quantity.trim()) return text;
    return `${formatQuantity(scale)} × ${quantity}`;
  }
  const formatted = formatQuantity(value * scale);
  return match[2] ? `${formatted} ${match[2]}` : formatted;
}

export function scaleIngredientEstimates(
  ingredients: readonly IngredientEstimate[] | undefined,
  multiplier: number,
): IngredientEstimate[] | undefined {
  if (!ingredients?.length) return undefined;
  const scale = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1;
  return ingredients.map(item => ({
    ...item,
    quantity: scale === 1 ? item.quantity : scaleQuantityText(item.quantity, scale),
    estimated_calories: Math.round(item.estimated_calories * scale),
    protein_g: round1(item.protein_g * scale),
    carbs_g: round1(item.carbs_g * scale),
    fat_g: round1(item.fat_g * scale),
    ...(item.fiber_g !== undefined ? { fiber_g: round1(item.fiber_g * scale) } : {}),
    ...(item.sugar_g !== undefined ? { sugar_g: round1(item.sugar_g * scale) } : {}),
  }));
}
