import { QUANTITY, quantityValue } from './numericQuantity';
import { ENRICHMENT_KEYS, validLogEnrichment } from './micronutrientEnrichment';
import type { FoodLog, IndianFood, Micronutrients } from './types';

export interface MicroTarget { key: keyof Micronutrients; label: string; unit: string; rda: number; group: 'vitamins' | 'minerals' | 'other' }

export const MICRO_TARGETS: MicroTarget[] = [
  { key: 'vitamin_a_mcg', label: 'Vitamin A', unit: 'mcg', rda: 900, group: 'vitamins' },
  { key: 'vitamin_c_mg', label: 'Vitamin C', unit: 'mg', rda: 90, group: 'vitamins' },
  { key: 'vitamin_d_mcg', label: 'Vitamin D', unit: 'mcg', rda: 15, group: 'vitamins' },
  { key: 'vitamin_e_mg', label: 'Vitamin E', unit: 'mg', rda: 15, group: 'vitamins' },
  { key: 'vitamin_k_mcg', label: 'Vitamin K', unit: 'mcg', rda: 120, group: 'vitamins' },
  { key: 'vitamin_b1_mg', label: 'Vitamin B1', unit: 'mg', rda: 1.2, group: 'vitamins' },
  { key: 'vitamin_b2_mg', label: 'Vitamin B2', unit: 'mg', rda: 1.3, group: 'vitamins' },
  { key: 'vitamin_b3_mg', label: 'Vitamin B3', unit: 'mg', rda: 16, group: 'vitamins' },
  { key: 'vitamin_b6_mg', label: 'Vitamin B6', unit: 'mg', rda: 1.3, group: 'vitamins' },
  { key: 'vitamin_b12_mcg', label: 'Vitamin B12', unit: 'mcg', rda: 2.4, group: 'vitamins' },
  { key: 'folate_mcg', label: 'Folate', unit: 'mcg', rda: 400, group: 'vitamins' },
  { key: 'iron_mg', label: 'Iron', unit: 'mg', rda: 18, group: 'minerals' },
  { key: 'calcium_mg', label: 'Calcium', unit: 'mg', rda: 1000, group: 'minerals' },
  { key: 'potassium_mg', label: 'Potassium', unit: 'mg', rda: 3500, group: 'minerals' },
  { key: 'magnesium_mg', label: 'Magnesium', unit: 'mg', rda: 400, group: 'minerals' },
  { key: 'zinc_mg', label: 'Zinc', unit: 'mg', rda: 11, group: 'minerals' },
  { key: 'fiber_g', label: 'Fiber', unit: 'g', rda: 30, group: 'other' },
  { key: 'sugar_g', label: 'Sugar', unit: 'g', rda: 50, group: 'other' },
  { key: 'sodium_mg', label: 'Sodium', unit: 'mg', rda: 2300, group: 'other' },
  { key: 'saturated_fat_g', label: 'Saturated fat', unit: 'g', rda: 20, group: 'other' },
];

export interface MicroRow extends MicroTarget {
  value: number;
  valueLabel: string;
  pct: number;
  exactPct: number | null;
  pctLabel: string;
  known: boolean;
  coveragePct: number;
  coverageLabel: string;
  estimated?: boolean;
}
export interface MicroSummary {
  rows: MicroRow[];
  vitaminsPct: number | null;
  mineralsPct: number | null;
  vitaminsPctLabel: string;
  mineralsPctLabel: string;
  vitaminsEstimated?: boolean;
  mineralsEstimated?: boolean;
  vitaminsKnown: number;
  mineralsKnown: number;
  vitaminsTotal: number;
  mineralsTotal: number;
  low: MicroRow[];
  fiberG: number;
  sugarG: number;
  matched: number;
  totalEntries: number;
  coveragePct: number;
}

type NutrientKey = keyof Micronutrients;
interface Estimate {
  values: Partial<Record<NutrientKey, number>>;
  coverage: Partial<Record<NutrientKey, number>>;
  matched: boolean;
}

const SPECIAL_INGREDIENTS: Record<string, string> = {
  banana: 'usda-173944-bananas-raw',
  kela: 'usda-173944-bananas-raw',
  oats: 'usda-2708489-oats-raw',
  oat: 'usda-2708489-oats-raw',
  oatmeal: 'usda-2708489-oats-raw',
  milk: 'usda-2705385-milk-whole',
  doodh: 'usda-2705385-milk-whole',
  'full cream milk': 'usda-2705385-milk-whole',
  'whole milk': 'usda-2705385-milk-whole',
  'amul milk': 'usda-2705385-milk-whole',
  cashew: 'usda-170162-cashew-nuts-raw',
  cashews: 'usda-170162-cashew-nuts-raw',
  kaju: 'usda-170162-cashew-nuts-raw',
  almond: 'usda-170567-almonds',
  almonds: 'usda-170567-almonds',
  badam: 'usda-170567-almonds',
  chia: 'usda-170554-chia-seeds-dried',
  'chia seed': 'usda-170554-chia-seeds-dried',
  'chia seeds': 'usda-170554-chia-seeds-dried',
};
const PIECE_GRAMS: Record<string, number> = {
  'usda-170162-cashew-nuts-raw': 1.5,
  'usda-170567-almonds': 1.2,
};
const TABLESPOON_GRAMS: Record<string, number> = {
  'usda-170554-chia-seeds-dried': 12,
  'usda-2708489-oats-raw': 5,
};
const NUMBER_WORDS: Record<string, number> = {
  half: 0.5, one: 1, ek: 1, two: 2, do: 2, three: 3, teen: 3, four: 4, char: 4, chaar: 4,
  five: 5, paanch: 5, six: 6, chhe: 6, seven: 7, saat: 7, eight: 8, aath: 8, nine: 9, nau: 9, ten: 10, das: 10,
};
const PREP_WORDS = new Set([
  'amul', 'full', 'cream', 'raw', 'cooked', 'boiled', 'fresh', 'plain', 'organic', 'homemade', 'home', 'made',
  'small', 'medium', 'large', 'big', 'ripe', 'dried', 'dry', 'roasted', 'unsalted', 'salted', 'with', 'and', 'of',
]);

function valid(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value >= 0;
}
function trimNumber(value: number, digits: number): string {
  const fixed = value.toFixed(digits);
  return fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed;
}
export function formatMicroValue(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 100) return trimNumber(value, 1);
  if (value >= 10) return trimNumber(value, 1);
  if (value >= 1) return trimNumber(value, 2);
  if (value >= 0.001) return trimNumber(value, 3);
  return trimNumber(value, 6);
}

/**
 * Sugar, sodium and saturated fat are limits, not goals to fill. Their
 * bar is yellow while under the limit and coral at or over it, never
 * green for getting close. Other nutrients keep the fill colours.
 */
export const LIMIT_MICRO_KEYS: ReadonlySet<keyof Micronutrients> = new Set([
  'sugar_g', 'sodium_mg', 'saturated_fat_g',
]);
export function microRowTone(
  key: keyof Micronutrients,
  exactPct: number | null,
): 'green' | 'yellow' | 'coral' {
  const pct = exactPct ?? 0;
  if (LIMIT_MICRO_KEYS.has(key)) return pct >= 100 ? 'coral' : 'yellow';
  return pct >= 70 ? 'green' : pct >= 35 ? 'yellow' : 'coral';
}
function percentLabel(exactPct: number | null, partial: boolean): string {
  if (exactPct === null) return 'Unknown';
  // Partial coverage is a floor, never an exact total: unknown foods can
  // only add more, so the label carries an at least marker.
  // The words show the true percent. Only the bar is capped at full.
  const prefix = partial ? '≥' : '';
  if (exactPct > 0 && exactPct < 1) return prefix + '<1%';
  return prefix + Math.round(exactPct) + '%';
}

/** Spoken percent for screen readers. Symbols become plain words. */
export function microPercentSpokenLabel(
  exactPct: number | null,
  partial: boolean,
): string {
  if (exactPct === null) return 'percent unknown';
  const prefix = partial ? 'at least ' : '';
  if (exactPct > 0 && exactPct < 1) return prefix + 'less than 1 percent';
  return prefix + Math.round(exactPct) + ' percent';
}

/** Turn a visual percent label into words a screen reader can speak. */
export function spokenMicroLabel(label: string): string {
  return label
     .replace(/≈/g, 'approximately ')
    .replace(/≥/g, 'at least ')
    .replace(/<1%/g, 'less than 1 percent')
    .replace(/%/g, ' percent');
}

/** A nutrient is only called low below this share of its daily value. */
export const LOW_MICRO_THRESHOLD_PCT = 70;
function coverageLabel(coverage: number): string {
  if (coverage <= 0) return '0%';
  if (coverage < 0.01) return '<1%';
  const rounded = Math.round(coverage * 100);
  return coverage < 1 && rounded === 100 ? '>99%' : rounded + '%';
}
function servingMultiplier(entry: FoodLog): number {
  const match = entry.serving.match(/^\s*([\d.]+)\s*[×x]/i);
  const value = match ? Number(match[1]) : 1;
  return Number.isFinite(value) && value > 0 && value <= 100 ? value : 1;
}
function normalize(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}
function singular(value: string): string {
  return value.split(' ').map(word => {
    if (word.length > 4 && word.endsWith('ies')) return word.slice(0, -3) + 'y';
    if (word.length > 3 && word.endsWith('oes')) return word.slice(0, -2);
    if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
    return word;
  }).join(' ');
}
function cleanPhrase(value: string): string {
  return singular(normalize(value)).split(' ').filter(word => word && !PREP_WORDS.has(word)).join(' ');
}

interface CatalogueIndex {
  byId: Map<string, IndianFood>;
  byAlias: Map<string, IndianFood[]>;
  aliasesByFirstWord: Map<string, { alias: string; food: IndianFood; order: number }[]>;
  matchCache: Map<string, IndianFood | undefined>;
}
const MATCH_CACHE_LIMIT = 256;
const GENERIC_WORDS = new Set([
  'food', 'meal', 'dish', 'item', 'plate', 'bowl', 'serving', 'portion',
  'snack', 'curry', 'sabzi', 'gravy', 'lunch', 'dinner', 'breakfast', 'thali',
]);
const INDEX_CACHE = new WeakMap<readonly IndianFood[], CatalogueIndex>();
const EMPTY_CATALOGUE: readonly IndianFood[] = [];
function catalogueIndex(catalogue: readonly IndianFood[]): CatalogueIndex {
  // Every empty catalogue is the same index, so entry estimates cached
  // against it survive callers passing a fresh empty array.
  const key = catalogue.length ? catalogue : EMPTY_CATALOGUE;
  const cached = INDEX_CACHE.get(key);
  if (cached) return cached;
  const byId = new Map<string, IndianFood>();
  const byAlias = new Map<string, IndianFood[]>();
  const aliases: { alias: string; food: IndianFood }[] = [];
  for (const food of catalogue) {
    byId.set(food.id, food);
    const names = new Set([food.name, ...(food.local_names ?? [])].map(name => singular(normalize(name))).filter(Boolean));
    for (const alias of names) {
      const list = byAlias.get(alias) ?? [];
      list.push(food);
      byAlias.set(alias, list);
      aliases.push({ alias, food });
    }
  }
  aliases.sort((a, b) => b.alias.length - a.alias.length);
  // An alias can only match inside a phrase when its first word is a whole
  // word of that phrase, so bucket aliases by first word instead of
  // scanning the whole catalogue per ingredient. Order keeps the old
  // winner on a score tie: the earliest alias in the sorted list.
  const aliasesByFirstWord = new Map<string, { alias: string; food: IndianFood; order: number }[]>();
  aliases.forEach((item, order) => {
    const firstWord = item.alias.split(' ', 1)[0]!;
    const bucket = aliasesByFirstWord.get(firstWord) ?? [];
    bucket.push({ ...item, order });
    aliasesByFirstWord.set(firstWord, bucket);
  });
  const index = { byId, byAlias, aliasesByFirstWord, matchCache: new Map<string, IndianFood | undefined>() };
  INDEX_CACHE.set(key, index);
  return index;
}
function preferred(foods: IndianFood[] | undefined): IndianFood | undefined {
  if (!foods?.length) return undefined;
  return [...foods].sort((a, b) => {
    const microScore = Number(Boolean(b.micronutrients)) - Number(Boolean(a.micronutrients));
    if (microScore) return microScore;
    const usdaScore = Number(b.id.startsWith('usda-')) - Number(a.id.startsWith('usda-'));
    if (usdaScore) return usdaScore;
    return a.name.length - b.name.length;
  })[0];
}
function matchIngredient(phrase: string, index: CatalogueIndex): IndianFood | undefined {
  const cleaned = cleanPhrase(phrase);
  if (!cleaned) return undefined;
  if (index.matchCache.has(cleaned)) return index.matchCache.get(cleaned);
  const remember = (food: IndianFood | undefined): IndianFood | undefined => {
    if (index.matchCache.size >= MATCH_CACHE_LIMIT) {
      const oldest = index.matchCache.keys().next().value;
      if (oldest !== undefined) index.matchCache.delete(oldest);
    }
    index.matchCache.set(cleaned, food);
    return food;
  };
  const specialId = SPECIAL_INGREDIENTS[cleaned] ?? SPECIAL_INGREDIENTS[singular(normalize(phrase))];
  if (specialId && index.byId.has(specialId)) return remember(index.byId.get(specialId));
  const exact = preferred(index.byAlias.get(cleaned));
  if (exact) return remember(exact);
  // Generic words alone name no catalogue food. Skip the full alias scan
  // and let coverage stay partial instead of guessing a dish.
  if (cleaned.split(' ').every(word => GENERIC_WORDS.has(word))) return remember(undefined);
  const padded = ' ' + cleaned + ' ';
  let best: IndianFood | undefined;
  let bestScore = 0;
  let bestOrder = Number.POSITIVE_INFINITY;
  for (const word of new Set(cleaned.split(' '))) {
    for (const item of index.aliasesByFirstWord.get(word) ?? []) {
      if (item.alias.length < 3 || !padded.includes(' ' + item.alias + ' ')) continue;
      const score = item.alias.length * 10 + (item.food.micronutrients ? 5 : 0) + (item.food.id.startsWith('usda-') ? 2 : 0);
      if (score > bestScore || (score === bestScore && item.order < bestOrder)) {
        best = item.food; bestScore = score; bestOrder = item.order;
      }
    }
  }
  return remember(best);
}

interface IngredientClause { quantity: number; unit: string; phrase: string }
const QUANTITY_PATTERN = `(${QUANTITY}|half|one|two|three|four|five|six|seven|eight|nine|ten|ek|do|teen|char|chaar|paanch|chhe|saat|aath|nau|das)`;
const WEIGHT_VOLUME_UNIT_PATTERN = '(kg|kilograms?|g|gm|gms|grams?|ml|millilitres?|milliliters?|litres?|liters?|l)';
const WEIGHT_VOLUME_UNITS = new Set([
  'g', 'gm', 'gms', 'gram', 'grams',
  'ml', 'millilitre', 'millilitres', 'milliliter', 'milliliters',
  'kg', 'kilogram', 'kilograms',
  'l', 'litre', 'litres', 'liter', 'liters',
]);
const CLAUSE_REGEX = new RegExp(`^${QUANTITY_PATTERN}\\s*(kg|kilograms?|g|gm|gms|grams?|ml|millilitres?|milliliters?|litres?|liters?|l|tablespoons?|tbsp|teaspoons?|tsp|cups?|glass(?:es)?|bowls?|katori|handfuls?|pieces?|pcs?|slices?|servings?|portions?)?\\s+(.+)$`, 'i');
const BARE_SERVING_REGEX = new RegExp(`^${QUANTITY_PATTERN}\\s*${WEIGHT_VOLUME_UNIT_PATTERN}$`, 'i');
function parseClauseQuantity(match: RegExpMatchArray): number | null {
  const token = match[1]!;
  const quantity = NUMBER_WORDS[token.toLowerCase()] ?? quantityValue(token);
  return quantity !== null && Number.isFinite(quantity) && quantity > 0 && quantity <= 10000 ? quantity : null;
}
function parseClause(raw: string): IngredientClause | null {
  const text = raw.trim().replace(/\([^)]*\)\s*$/, '').trim();
  if (!text) return null;
  const match = text.match(CLAUSE_REGEX);
  if (!match) return null;
  const quantity = parseClauseQuantity(match);
  if (quantity === null) return null;
  return { quantity, unit: (match[2] ?? '').toLowerCase(), phrase: match[3] ?? '' };
}
function parseBareWeightVolume(raw: string): IngredientClause | null {
  const text = raw.trim().replace(/\([^)]*\)\s*$/, '').trim();
  if (!text) return null;
  const match = text.match(BARE_SERVING_REGEX);
  if (!match) return null;
  const quantity = parseClauseQuantity(match);
  if (quantity === null) return null;
  return { quantity, unit: (match[2] ?? '').toLowerCase(), phrase: '' };
}
function clauseGrams(clause: IngredientClause, food: IndianFood): number | null {
  const unit = clause.unit;
  const q = clause.quantity;
  if (['g', 'gm', 'gms', 'gram', 'grams', 'ml', 'millilitre', 'millilitres', 'milliliter', 'milliliters'].includes(unit)) return q;
  if (['kg', 'kilogram', 'kilograms', 'l', 'litre', 'litres', 'liter', 'liters'].includes(unit)) return q * 1000;
  if (['tablespoon', 'tablespoons', 'tbsp'].includes(unit)) {
    const tbspMatch = food.serving_label.match(/(?:(\d+(?:\.\d+)?)\s*)?(?:tablespoons?|tbsp)/i);
    const count = Number(tbspMatch?.[1]);
    const grams = TABLESPOON_GRAMS[food.id] ?? (tbspMatch && food.serving_grams > 0 ? food.serving_grams / (count > 0 ? count : 1) : 15);
    return q * grams;
  }
  if (['teaspoon', 'teaspoons', 'tsp'].includes(unit)) {
    if (TABLESPOON_GRAMS[food.id]) return q * TABLESPOON_GRAMS[food.id]! / 3;
    const tspMatch = food.serving_label.match(/(?:(\d+(?:\.\d+)?)\s*)?(?:teaspoons?|tsp)/i);
    if (tspMatch && food.serving_grams > 0) {
      const tspCount = Number(tspMatch[1]);
      return q * food.serving_grams / (tspCount > 0 ? tspCount : 1);
    }
    const tbspMatch = food.serving_label.match(/(?:(\d+(?:\.\d+)?)\s*)?(?:tablespoons?|tbsp)/i);
    const tbspCount = Number(tbspMatch?.[1]);
    const grams = tbspMatch && food.serving_grams > 0 ? food.serving_grams / (tbspCount > 0 ? tbspCount : 1) : 15;
    return q * grams / 3;
  }
  if (['cup', 'cups', 'glass', 'glasses', 'bowl', 'bowls', 'katori'].includes(unit)) {
    const label = food.serving_label.toLowerCase();
    const unitWord = unit.startsWith('glass') ? 'glass' : unit.startsWith('bowl') ? 'bowl' : unit.startsWith('cup') ? 'cup' : 'katori';
    const unitMatch = label.match(new RegExp(`(?:(\\d+(?:\\.\\d+)?)\\s*)?${unitWord}(?:s|es)?\\b`, 'i'));
    const count = Number(unitMatch?.[1]);
    return q * (unitMatch && food.serving_grams > 0 ? food.serving_grams / (count > 0 ? count : 1) : 240);
  }
  if (['handful', 'handfuls'].includes(unit)) return q * (food.serving_grams > 0 ? food.serving_grams : 25);
  // An explicit serving is the catalogue serving, even for a nut with a
  // separate per-piece weight, or a serving described as a handful.
  if (['serving', 'servings', 'portion', 'portions'].includes(unit)) {
    return food.serving_grams > 0 ? q * food.serving_grams : null;
  }
  if (PIECE_GRAMS[food.id]) return q * PIECE_GRAMS[food.id]!;
  if (/handful/i.test(food.serving_label)) return null;
  if (food.serving_grams <= 0) return null;
  // Catalogue servings often bundle pieces. A serving of three pieces at
  // one hundred grams means one piece is a third of the serving weight.
  // A bare count with no unit reads as pieces only when the serving label
  // itself counts pieces. Unknown piece weight stays unknown so coverage
  // shows partial instead of inventing a full serving per piece.
  // Some catalogue portions count the food itself ("2 idli", "3 small
  // dosa", "6 momos"). Do not parse a volume, a range or a composite
  // description such as "2 egg omelette" as a number of whole items.
  const pieceCount = food.serving_label.match(/(\d+(?:\.\d+)?)\s*(?:pieces?|pcs?|slices?)/i)
    ?? (unit === '' || ['piece', 'pieces', 'pc', 'pcs'].includes(unit)
      ? food.serving_label.match(/^\s*(\d+(?:\.\d+)?)\s+(?:(?:small|medium|large)\s+)?(?:idlis?|dosas?|puris?|vadas?|bajjis?|momos?|kebabs?|rolls?|nests?|spirals?|chillas?|theplas?)(?:\s*\(\s*\d+(?:\.\d+)?\s*g\s*\))?\s*$/i)
      : null);
  const pieceUnit = ['piece', 'pieces', 'pc', 'pcs', 'slice', 'slices'].includes(unit);
  if (pieceUnit || (unit === '' && pieceCount)) {
    if (!pieceCount) return null;
    const count = Number(pieceCount[1]);
    return count > 0 ? q * food.serving_grams / count : null;
  }
  return q * food.serving_grams;
}
function ingredientText(entry: FoodLog): string {
  const serving = entry.serving.replace(/^\s*[\d.]+\s*[×x]\s*/i, '').replace(/\s*\([^)]*serving[^)]*\)\s*$/i, '').trim();
  if (serving.includes(',') || serving.includes(';') || serving.includes('+')) return serving;
  if (entry.transcript && /[,;+]/.test(entry.transcript)) return entry.transcript;
  if (entry.quantity && /[,;+]/.test(entry.quantity)) return entry.quantity;
  return serving;
}
function ingredientEstimate(entry: FoodLog, index: CatalogueIndex): Estimate | null {
  // Raw count comes first. An unparsed ingredient must stay in the
  // denominator, or coverage wrongly reaches one hundred percent.
  const breakdownRaw = entry.ingredients?.length
    ? entry.ingredients.map(item => `${item.quantity} ${item.name}`)
    : [];
  const breakdownClauses = breakdownRaw
    .map(parseClause)
    .filter((clause): clause is IngredientClause => Boolean(clause));
  const text = ingredientText(entry);
  const textRaw = text.split(/\s*(?:,|;|\+)\s*/).filter(part => part.trim().length > 0);
  const useBreakdown = breakdownRaw.length > 0;
  const rawCount = useBreakdown ? breakdownRaw.length : textRaw.length;
  const clauses = useBreakdown
    ? breakdownClauses
    : textRaw.map(parseClause).filter((clause): clause is IngredientClause => Boolean(clause));
  const entryMultiplier = servingMultiplier(entry);
  const multiplier = useBreakdown ? 1 : entryMultiplier;
  const parsed: { food: IndianFood; grams: number }[] = [];
  let totalGrams = 0;
  let unknownGrams = false;
  for (const clause of clauses) {
    const food = matchIngredient(clause.phrase, index);
    if (!food) continue;
    const grams = clauseGrams(clause, food);
    if (!grams || grams <= 0) { unknownGrams = true; continue; }
    parsed.push({ food, grams: grams * multiplier });
    totalGrams += grams * multiplier;
  }
  if (!parsed.length) {
    const cleanedServing = entry.serving.replace(/^\s*[\d.]+\s*[×x]\s*/i, '');
    const servingClause = parseBareWeightVolume(cleanedServing) ?? parseClause(cleanedServing);
    const food = matchIngredient(entry.name, index);
    if (servingClause && food && WEIGHT_VOLUME_UNITS.has(servingClause.unit)) {
      const grams = clauseGrams({ ...servingClause, phrase: entry.name }, food);
      if (grams) { parsed.push({ food, grams: grams * entryMultiplier }); totalGrams = grams * entryMultiplier; }
    }
  }
  if (!parsed.length || totalGrams <= 0) {
    // A matched food with unknown piece weight must not fall back to a
    // full catalogue serving. Unknown stays unknown and partial.
    return unknownGrams ? { values: {}, coverage: {}, matched: false } : null;
  }
  const values: Estimate['values'] = {};
  const coverage: Estimate['coverage'] = {};
  const allClausesMatched = rawCount > 0
    && clauses.length === rawCount
    && parsed.length === clauses.length
    && !unknownGrams;
  for (const target of MICRO_TARGETS) {
    let value = 0;
    let knownGrams = 0;
    let known = false;
    for (const item of parsed) {
      const raw = target.key === 'fiber_g'
        ? item.food.micronutrients?.fiber_g ?? item.food.fiber_g
        : item.food.micronutrients?.[target.key];
      if (!valid(raw) || item.food.serving_grams <= 0) continue;
      known = true;
      knownGrams += item.grams;
      value += raw * item.grams / item.food.serving_grams;
    }
    if (known) {
      values[target.key] = value;
      coverage[target.key] = allClausesMatched ? Math.min(1, knownGrams / totalGrams) : Math.min(0.99, knownGrams / totalGrams);
    }
  }
  return Object.keys(values).length ? { values, coverage, matched: true } : null;
}
function catalogueEstimate(entry: FoodLog, index: CatalogueIndex): Estimate | null {
  const food = (entry.foodId ? index.byId.get(entry.foodId) : undefined)
    ?? preferred(index.byAlias.get(singular(normalize(entry.name))));
  if (!food) return null;
  // An exact logged portion in grams scales the catalogue serving by
  // grams, so a tiny portion counts tiny micros instead of a full
  // serving. Serving grams already include any quantity multiplier.
  const scale = valid(entry.servingGrams) && entry.servingGrams > 0 && food.serving_grams > 0
    ? entry.servingGrams / food.serving_grams
    : servingMultiplier(entry);
  const values: Estimate['values'] = {};
  const coverage: Estimate['coverage'] = {};
  for (const target of MICRO_TARGETS) {
    const raw = target.key === 'fiber_g' ? food.micronutrients?.fiber_g ?? food.fiber_g : food.micronutrients?.[target.key];
    if (!valid(raw)) continue;
    values[target.key] = raw * scale;
    coverage[target.key] = 1;
  }
  return Object.keys(values).length ? { values, coverage, matched: true } : null;
}
function per100Value(entry: FoodLog, key: 'fiber' | 'sugar' | 'sodiumMg' | 'saturatedFat'): number | undefined {
  const value = entry.nutritionPer100g?.[key];
  const grams = entry.servingGrams;
  return valid(value) && valid(grams) && grams > 0 ? value * grams / 100 : undefined;
}

interface EntryEstimate {
  values: Estimate['values'];
  coverage: Estimate['coverage'];
  hasValues: boolean;
  estimated?: Set<NutrientKey>;
}
/**
 * A logged entry is immutable once recorded, so its resolved nutrient
 * values depend only on the entry object and the catalogue index. Cache
 * them in a WeakMap: repeat summaries over the same diary skip the
 * ingredient parsing and catalogue matching for every unchanged entry,
 * and entries that leave the diary are collected with their estimates.
 */
const ENTRY_ESTIMATE_CACHE = new WeakMap<FoodLog, WeakMap<readonly IndianFood[], EntryEstimate>>();
function entryEstimate(entry: FoodLog, catalogue: readonly IndianFood[], getIndex: () => CatalogueIndex): EntryEstimate {
  let byIndex = ENTRY_ESTIMATE_CACHE.get(entry);
  const cached = byIndex?.get(catalogue);
  if (cached) return cached;
  // Every catalogue value would be overwritten by an explicit stored
  // value below. Preserve the same direct, missing and home-meal rules
  // without building an offline catalogue index for a fully known day.
  const storedMicro = entry.micronutrients;
  const needsEstimate = !storedMicro || !MICRO_TARGETS.every(target => valid(storedMicro[target.key]));
  const index = needsEstimate ? getIndex() : undefined;
  const estimate = index ? ingredientEstimate(entry, index) ?? catalogueEstimate(entry, index) : null;
  const values: Estimate['values'] = { ...(estimate?.values ?? {}) };
  const coverage: Estimate['coverage'] = { ...(estimate?.coverage ?? {}) };
  if (entry.scanFoodType === 'home_meal' || entry.scanFoodType === 'mixed') {
    // Salt, oil and ghee amounts in a home meal are unknown. Catalogue
    // ingredient values must not create an exact sodium or saturated
    // fat total. Direct stored values below still count.
    if (!valid(entry.sodiumMg) && !valid(entry.micronutrients?.sodium_mg)) {
      delete values.sodium_mg;
      delete coverage.sodium_mg;
    }
    if (!valid(entry.saturatedFat) && !valid(entry.micronutrients?.saturated_fat_g)) {
      delete values.saturated_fat_g;
      delete coverage.saturated_fat_g;
    }
  }
  for (const target of MICRO_TARGETS) {
    const stored = entry.micronutrients?.[target.key];
    if (valid(stored)) { values[target.key] = stored; coverage[target.key] = 1; }
  }
  const missingKeys = new Set<NutrientKey>();
  for (const missing of entry.missingNutrients ?? []) {
    const key = ({ fiber: 'fiber_g', fiber_g: 'fiber_g', sugar: 'sugar_g', sugar_g: 'sugar_g', sodium: 'sodium_mg', sodiumMg: 'sodium_mg', sodium_mg: 'sodium_mg', 'saturated fat': 'saturated_fat_g', saturatedFat: 'saturated_fat_g', saturated_fat: 'saturated_fat_g', saturated_fat_g: 'saturated_fat_g' } as Record<string, NutrientKey>)[missing];
    if (key && !valid(entry.micronutrients?.[key])) { missingKeys.add(key); delete values[key]; delete coverage[key]; }
  }
  if (entry.ingredients?.some(item => item.fiber_g === undefined) && !valid(entry.fiber)) {
    delete values.fiber_g;
    delete coverage.fiber_g;
  }
  if (entry.ingredients?.some(item => item.sugar_g === undefined) && !valid(entry.sugar)) {
    delete values.sugar_g;
    delete coverage.sugar_g;
  }
  const direct: [NutrientKey, number | undefined][] = [
    ['fiber_g', valid(entry.fiber) ? entry.fiber : per100Value(entry, 'fiber')],
    ['sugar_g', valid(entry.sugar) ? entry.sugar : per100Value(entry, 'sugar')],
    ['sodium_mg', valid(entry.sodiumMg) ? entry.sodiumMg
      : entry.scanFoodType === 'home_meal' || entry.scanFoodType === 'mixed' ? undefined : per100Value(entry, 'sodiumMg')],
    ['saturated_fat_g', valid(entry.saturatedFat) ? entry.saturatedFat
      : entry.scanFoodType === 'home_meal' || entry.scanFoodType === 'mixed' ? undefined : per100Value(entry, 'saturatedFat')],
  ];
  for (const [key, value] of direct) {
    if (!valid(value) || missingKeys.has(key)) continue;
    values[key] = value;
    coverage[key] = 1;
  }
  // Enrichment is deliberately separate from scanned/user-entered nutrients.
  // It fills only the missing result of the existing trusted resolution chain.
  // A true direct zero is already valid and is never overwritten.
  const enrichment = validLogEnrichment(entry);
  let estimated: Set<NutrientKey> | undefined;
  if (enrichment) for (const key of ENRICHMENT_KEYS) {
    const value = enrichment.values[key];
    if (!valid(value) || valid(values[key])) continue;
    // Explicit direct/printed sodium (including a zero) always wins, even
    // if a historical missing flag caused an earlier value to be hidden.
    if (key === 'sodium_mg' && (valid(entry.sodiumMg) || valid(storedMicro?.sodium_mg) || valid(per100Value(entry, 'sodiumMg')))) continue;
    values[key] = value;
    coverage[key] = 1;
    (estimated ??= new Set()).add(key);
  }
  const resolved: EntryEstimate = { values, coverage, ...(estimated ? { estimated } : {}), hasValues: Object.keys(values).length > 0 };
  if (!byIndex) {
    byIndex = new WeakMap();
    ENTRY_ESTIMATE_CACHE.set(entry, byIndex);
  }
  byIndex.set(catalogue, resolved);
  return resolved;
}

export function microSummary(entries: readonly FoodLog[], catalogue: readonly IndianFood[] = EMPTY_CATALOGUE): MicroSummary {
  // A fresh or empty day has no ingredients to match. Do not build its
  // full offline alias index just to render the empty summary.
  let index: CatalogueIndex | undefined;
  const key = catalogue.length ? catalogue : EMPTY_CATALOGUE;
  const getIndex = () => index ??= catalogueIndex(key);
  const totals = new Map<NutrientKey, number>();
  const coverageTotals = new Map<NutrientKey, number>();
  const estimatedKeys = new Set<NutrientKey>();
  let matched = 0;
  for (const entry of entries) {
    const { values, coverage, hasValues, estimated } = entryEstimate(entry, key, getIndex);
    if (estimated) for (const nutrient of estimated) estimatedKeys.add(nutrient);
    if (hasValues) matched += 1;
    for (const target of MICRO_TARGETS) {
      const value = values[target.key];
      if (!valid(value)) continue;
      totals.set(target.key, (totals.get(target.key) ?? 0) + value);
      coverageTotals.set(target.key, (coverageTotals.get(target.key) ?? 0) + (coverage[target.key] ?? 0));
    }
  }
  const rows: MicroRow[] = MICRO_TARGETS.map(target => {
    const coverage = entries.length ? Math.min(1, Math.max(0, (coverageTotals.get(target.key) ?? 0) / entries.length)) : 1;
    const known = coverage > 0;
    const exactValue = Math.max(0, totals.get(target.key) ?? 0);
    const valueScale = exactValue >= 1 || exactValue <= 0 ? 10 : exactValue >= 0.01 ? 1000 : 1000000;
    const value = Math.round(exactValue * valueScale) / valueScale;
    const exactPct = known ? exactValue / target.rda * 100 : null;
    return {
      ...target,
      value,
      valueLabel: estimatedKeys.has(target.key) ? '≈' + formatMicroValue(value) + (coverage < 1 ? ' partial' : '') : (known && coverage < 1 ? '≥' : '') + formatMicroValue(value),
      // Bar percent stays capped at full. exactPct and pctLabel keep
      // the true percent for words and accessibility.
      pct: exactPct === null ? 0 : Math.min(100, Math.round(exactPct)),
      exactPct,
      pctLabel: estimatedKeys.has(target.key) ? '≈' + percentLabel(exactPct, false) + (coverage < 1 ? ' partial' : '') : percentLabel(exactPct, known && coverage < 1),
      known,
      // Consumers use 100 as complete (including the native widget).
      // Do not round a nonzero missing fraction into a claim of certainty.
      coveragePct: coverage === 1 ? 100 : Math.min(99.9, Math.round(coverage * 1000) / 10),
      coverageLabel: coverageLabel(coverage),
      ...(estimatedKeys.has(target.key) ? { estimated: true } : {}),
    };
  });
  const groupRows = (group: MicroTarget['group']) => rows.filter(row => row.group === group);
  const knownGroupRows = (group: MicroTarget['group']) => groupRows(group).filter(row => row.known && row.exactPct !== null);
  const groupExactPct = (group: MicroTarget['group']): number | null => {
    const knownRows = knownGroupRows(group);
    return knownRows.length
      ? knownRows.reduce((sum, row) => sum + (row.exactPct ?? 0), 0) / knownRows.length
      : null;
  };
  const groupPct = (group: MicroTarget['group']): number | null => {
    const exact = groupExactPct(group);
    return exact === null ? null : Math.round(exact);
  };
  const groupPctLabel = (group: MicroTarget['group']): string => {
    const exact = groupExactPct(group);
    if (exact === null) return 'Unknown';
    const known = knownGroupRows(group);
    const total = groupRows(group).length;
    const estimated = known.some(row => row.estimated);
    if (known.length < total) {
      return (estimated ? '≈' : '') + `${percentLabel(exact, false)} partial ${known.length} of ${total} known`;
    }
    if (estimated) return '≈' + percentLabel(exact, false) + (known.some(row => row.coveragePct < 100) ? ' partial' : '');
    return percentLabel(exact, known.some(row => row.coveragePct < 100));
  };
  const byLowest = (a: MicroRow, b: MicroRow) =>
    (a.exactPct ?? Number.POSITIVE_INFINITY) - (b.exactPct ?? Number.POSITIVE_INFINITY)
    || b.coveragePct - a.coveragePct;
  // Low chips use a real threshold. The lowest nutrient at or above
  // the threshold is not low and never gets a low chip.
  const isLow = (row: MicroRow) =>
    row.known && row.exactPct !== null && row.exactPct < LOW_MICRO_THRESHOLD_PCT;
  const lowVitamins = knownGroupRows('vitamins').filter(isLow).sort(byLowest).slice(0, 2);
  const lowMinerals = knownGroupRows('minerals').filter(isLow).sort(byLowest).slice(0, 2);
  const lowKeys = new Set([...lowVitamins, ...lowMinerals].map(row => row.key));
  const lowFill = rows
    .filter(row => row.group !== 'other' && isLow(row) && !lowKeys.has(row.key))
    .sort(byLowest)
    .slice(0, Math.max(0, 4 - lowVitamins.length - lowMinerals.length));
  const low = entries.length ? [...lowVitamins, ...lowMinerals, ...lowFill] : [];
  const roundedCoverage = rows.length
    ? Math.round(rows.reduce((sum, row) => sum + row.coveragePct, 0) / rows.length) : 0;
  const coveragePct = roundedCoverage === 100 && rows.some(row => row.coveragePct < 100)
    ? 99 : roundedCoverage;
  return {
    rows,
    vitaminsPct: groupPct('vitamins'),
    mineralsPct: groupPct('minerals'),
    vitaminsPctLabel: groupPctLabel('vitamins'),
    mineralsPctLabel: groupPctLabel('minerals'),
    ...(rows.some(row => row.group === 'vitamins' && row.estimated) ? { vitaminsEstimated: true } : {}),
    ...(rows.some(row => row.group === 'minerals' && row.estimated) ? { mineralsEstimated: true } : {}),
    vitaminsKnown: knownGroupRows('vitamins').length,
    mineralsKnown: knownGroupRows('minerals').length,
    vitaminsTotal: groupRows('vitamins').length,
    mineralsTotal: groupRows('minerals').length,
    low,
    fiberG: Math.round((rows.find(row => row.key === 'fiber_g')?.value ?? 0) * 10) / 10,
    sugarG: Math.round((rows.find(row => row.key === 'sugar_g')?.value ?? 0) * 10) / 10,
    matched,
    totalEntries: entries.length,
    coveragePct,
  };
}
