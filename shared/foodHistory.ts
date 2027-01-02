import { canonicalBarcode } from './barcodeIdentity';
import type { Food, FoodHistoryEntry, FoodLog, SavedFood } from './types';
import { estimateCapsForGrams } from './nutrition';
import { sha256 } from './sha256';

function normalize(value: string): string { return value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim(); }
function validateFood(food: Food): void {
  // Caps scale with the known serving weight, so an honest 5 kg pack
  // can enter history. Unknown serving weight keeps the old caps.
  const caps = estimateCapsForGrams(food.servingGrams);
  if (!food.name.trim() || food.name.length > 300 || !food.serving.trim() || food.serving.length > 500 ||
      (food.brand?.length ?? 0) > 300 || (food.foodId?.length ?? 0) > 500 ||
      !Object.values(food.macros).every(value => Number.isFinite(value) && value >= 0) ||
      food.macros.calories > caps.calories || Math.max(food.macros.protein, food.macros.carbs, food.macros.fat) > caps.macro) {
    throw new RangeError('Food history requires a name, serving and finite nonnegative nutrition.');
  }
}
function foodIdentity(food: Food): string {
  return JSON.stringify([normalize(food.foodId ?? food.name), normalize(food.brand ?? ''), normalize(food.serving),
    food.macros.calories, food.macros.protein, food.macros.carbs, food.macros.fat]);
}
/** Portion and macros are part of identity: two servings must not overwrite one serving. */
export function foodHistoryKey(food: Food): string {
  validateFood(food);
  // A fixed-size key also fits PostgreSQL B-tree indexes with long Unicode names.
  return 'history:' + sha256(foodIdentity(food));
}
function normalizeServing(value: string): string {
  return normalize(value).replace(/\s+/g, '');
}

export function sameSavedFood(a: Food, b: Food): boolean {
  const barcodeA = canonicalBarcode(a.barcode);
  const barcodeB = canonicalBarcode(b.barcode);
  if (barcodeA && barcodeB) {
    return barcodeA === barcodeB && normalizeServing(a.serving) === normalizeServing(b.serving);
  }
  const foodIdA = normalize(a.foodId ?? '');
  const foodIdB = normalize(b.foodId ?? '');
  if (foodIdA && foodIdB) {
    return foodIdA === foodIdB && normalizeServing(a.serving) === normalizeServing(b.serving);
  }
  try {
    if (foodHistoryKey(a) === foodHistoryKey(b)) return true;
  } catch {
    return false;
  }
  return normalize(a.name) === normalize(b.name)
    && normalize(a.brand ?? '') === normalize(b.brand ?? '')
    && normalizeServing(a.serving) === normalizeServing(b.serving)
    && a.macros.calories === b.macros.calories
    && a.macros.protein === b.macros.protein
    && a.macros.carbs === b.macros.carbs
    && a.macros.fat === b.macros.fat;
}

const sameOptionalNumber = (a: number | undefined, b: number | undefined) =>
  a === b || (a !== undefined && b !== undefined && Number.isFinite(a) && Number.isFinite(b) && a === b);

export function sameGeneratedFoodIdentity(a: Food, b: Food): boolean {
  const per100A = a.nutritionPer100g;
  const per100B = b.nutritionPer100g;
  const samePer100 = per100A === undefined && per100B === undefined
    ? true
    : per100A !== undefined && per100B !== undefined
      && sameOptionalNumber(per100A.calories, per100B.calories)
      && sameOptionalNumber(per100A.protein, per100B.protein)
      && sameOptionalNumber(per100A.carbs, per100B.carbs)
      && sameOptionalNumber(per100A.fat, per100B.fat)
      && sameOptionalNumber(per100A.fiber, per100B.fiber)
      && sameOptionalNumber(per100A.sugar, per100B.sugar)
      && sameOptionalNumber(per100A.sodiumMg, per100B.sodiumMg)
      && sameOptionalNumber(per100A.saturatedFat, per100B.saturatedFat)
      && sameOptionalNumber(per100A.transFat, per100B.transFat)
      && sameOptionalNumber(per100A.addedSugar, per100B.addedSugar);
  return normalize(a.name) === normalize(b.name)
    && normalize(a.brand ?? '') === normalize(b.brand ?? '')
    && normalize(a.foodId ?? '') === normalize(b.foodId ?? '')
    && canonicalBarcode(a.barcode) === canonicalBarcode(b.barcode)
    && normalizeServing(a.serving) === normalizeServing(b.serving)
    && normalize(a.quantity ?? '') === normalize(b.quantity ?? '')
    && sameOptionalNumber(a.servingGrams, b.servingGrams)
    && sameOptionalNumber(a.macros.calories, b.macros.calories)
    && sameOptionalNumber(a.macros.protein, b.macros.protein)
    && sameOptionalNumber(a.macros.carbs, b.macros.carbs)
    && sameOptionalNumber(a.macros.fat, b.macros.fat)
    && sameOptionalNumber(a.fiber, b.fiber)
    && sameOptionalNumber(a.sugar, b.sugar)
    && sameOptionalNumber(a.sodiumMg, b.sodiumMg)
    && sameOptionalNumber(a.saturatedFat, b.saturatedFat)
    && sameOptionalNumber(a.transFat, b.transFat)
    && sameOptionalNumber(a.addedSugar, b.addedSugar)
    && samePer100;
}

// A barcode or catalogue identity can stay the same while
// the edited name or nutrition changes. The saved copy then
// needs the edited values instead of the old snapshot.
export function savedFoodNeedsUpdate(saved: Food, item: Food): boolean {
  const sameList = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return !sameGeneratedFoodIdentity(saved, item)
    || saved.source !== item.source
    || saved.scanFoodType !== item.scanFoodType
    || saved.scanInputKind !== item.scanInputKind
    || saved.scanSourceConfidence !== item.scanSourceConfidence
    || saved.completeness !== item.completeness
    || (saved.transcript ?? '') !== (item.transcript ?? '')
    || normalize(saved.category ?? '') !== normalize(item.category ?? '')
    || !sameOptionalNumber(saved.waterMl, item.waterMl)
    || Boolean(saved.needsPackWeight) !== Boolean(item.needsPackWeight)
    || (saved.image ?? '') !== (item.image ?? '')
    || (saved.photoId ?? '') !== (item.photoId ?? '')
    || (saved.generatedSpriteKey ?? '') !== (item.generatedSpriteKey ?? '')
    || normalize(saved.sourceName ?? '') !== normalize(item.sourceName ?? '')
    || (saved.sourceUrl ?? '') !== (item.sourceUrl ?? '')
    || !sameList(saved.ingredients, item.ingredients)
    || (saved.ingredientsText ?? '') !== (item.ingredientsText ?? '')
    || !sameList(saved.packSizesG, item.packSizesG)
    || !sameList(saved.micronutrients, item.micronutrients)
    || !sameList(saved.missingNutrients, item.missingNutrients)
    || !sameList(saved.nutritionWarnings, item.nutritionWarnings)
    || !sameList(saved.scanSourceBadges, item.scanSourceBadges);
}

export function findSavedFoodRoutine(savedFoods: readonly SavedFood[], food: Food): SavedFood | undefined {
  return savedFoods.find(routine => routine.foods.length === 1 && routine.foods[0] !== undefined && sameSavedFood(routine.foods[0], food));
}
/** Candidate keys are a superset of exact saved-food equality. The
 * exact comparator still resolves precedence (barcodes before food ids,
 * then history identity/name) and the lowest original order wins. */
function savedLookupKeys(food: Food): string[] {
  const serving = normalizeServing(food.serving);
  const barcode = canonicalBarcode(food.barcode);
  const foodId = normalize(food.foodId ?? '');
  const macros = [food.macros.calories, food.macros.protein, food.macros.carbs, food.macros.fat];
  const brand = normalize(food.brand ?? '');
  const keys = [
    JSON.stringify(['identity', normalize(food.foodId ?? food.name), brand, serving, ...macros]),
    JSON.stringify(['name', normalize(food.name), brand, serving, ...macros]),
  ];
  if (barcode) keys.push(JSON.stringify(['barcode', barcode, serving]));
  if (foodId) keys.push(JSON.stringify(['id', foodId, serving]));
  return keys;
}
export function createSavedFoodLookup(
  savedFoods: readonly SavedFood[],
  combined: readonly { routine: SavedFood; combined: Food }[] = [],
): (food: Food) => SavedFood | undefined {
  const buckets = new Map<string, { order: number; routine: SavedFood; food: Food }[]>();
  let order = 0;
  const add = (routine: SavedFood, food: Food) => {
    const entry = { order: order++, routine, food };
    for (const key of savedLookupKeys(food)) {
      let bucket = buckets.get(key);
      if (!bucket) { bucket = []; buckets.set(key, bucket); }
      bucket.push(entry);
    }
  };
  // Exact single-food matches must take priority over combined ones.
  for (const routine of savedFoods) {
    if (routine.foods.length === 1 && routine.foods[0]) add(routine, routine.foods[0]);
  }
  for (const entry of combined) add(entry.routine, entry.combined);
  return food => {
    let best: { order: number; routine: SavedFood; food: Food } | undefined;
    const tested = new Set<number>();
    for (const key of savedLookupKeys(food)) {
      for (const candidate of buckets.get(key) ?? []) {
        if (best && candidate.order >= best.order) break;
        if (tested.has(candidate.order)) continue;
        tested.add(candidate.order);
        if (sameSavedFood(candidate.food, food)) best = candidate;
      }
    }
    return best?.routine;
  };
}
const HISTORY_ID = /^history:[0-9a-f]{64}$/;
function entryKey(entry: FoodHistoryEntry): string {
  // Snapshot entries carry their key as the id so no hash is needed
  // Older entries fall back to a fresh key from their own fields
  if (HISTORY_ID.test(entry.id)) { validateFood(entry); return entry.id; }
  return foodHistoryKey(entry);
}
function snapshot(food: Food, key: string): Food {
  return { id: key, foodId: food.foodId, name: food.name.trim(), brand: food.brand, serving: food.serving,
    source: food.source, image: food.image, photoId: food.photoId, waterMl: food.waterMl, favorite: food.favorite, generatedSpriteKey: food.generatedSpriteKey, generatedImagePending: food.generatedImagePending, category: food.category, barcode: food.barcode, quantity: food.quantity, servingGrams: food.servingGrams, nutritionPer100g: food.nutritionPer100g ? { ...food.nutritionPer100g } : undefined, fiber: food.fiber, sugar: food.sugar, sodiumMg: food.sodiumMg, saturatedFat: food.saturatedFat, transFat: food.transFat, addedSugar: food.addedSugar, micronutrients: food.micronutrients ? { ...food.micronutrients } : undefined, sourceName: food.sourceName, sourceUrl: food.sourceUrl, completeness: food.completeness, missingNutrients: food.missingNutrients ? [...food.missingNutrients] : undefined, nutritionWarnings: food.nutritionWarnings ? [...food.nutritionWarnings] : undefined, transcript: food.transcript, needsPackWeight: food.needsPackWeight, scanFoodType: food.scanFoodType, scanInputKind: food.scanInputKind, scanSourceBadges: food.scanSourceBadges ? [...food.scanSourceBadges] : undefined, scanSourceConfidence: food.scanSourceConfidence, ingredients: food.ingredients ? food.ingredients.map(item => ({ ...item })) : undefined, ingredientsText: food.ingredientsText, packSizesG: food.packSizesG ? [...food.packSizesG] : undefined, macros: { ...food.macros } };
}
function timestamp(value: string): number {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw new RangeError('A valid food history timestamp is required.');
  return time;
}
export function sortRecentFoodHistory(entries: readonly FoodHistoryEntry[]): FoodHistoryEntry[] {
  // Parse each timestamp once instead of once per comparison
  return entries.map(entry => ({ entry, time: Date.parse(entry.lastLoggedAt) }))
    .sort((a, b) => b.time - a.time || b.entry.logCount - a.entry.logCount || a.entry.id.localeCompare(b.entry.id))
    .map(item => item.entry);
}

/** Call once after a successful new log, never during hydration or a render. */
export function recordFoodHistory(history: readonly FoodHistoryEntry[], food: Food, loggedAt: string): FoodHistoryEntry[] {
  const loggedTime = timestamp(loggedAt);
  const key = foodHistoryKey(food);
  // One pass finds the old entry and keeps every other entry
  let previous: FoodHistoryEntry | undefined;
  const rest: FoodHistoryEntry[] = [];
  for (const entry of history) {
    if (entryKey(entry) === key) { if (!previous) previous = entry; }
    else rest.push(entry);
  }
  const newer = !previous || loggedTime >= timestamp(previous.lastLoggedAt);
  const next: FoodHistoryEntry = { ...snapshot(newer ? food : previous!, key),
    lastLoggedAt: newer ? loggedAt : previous!.lastLoggedAt, logCount: (previous?.logCount ?? 0) + 1 };
  rest.push(next);
  return sortRecentFoodHistory(rest);
}

/**
 * Reconstruct legacy logs and reconcile durable history without recounting them.
 * Counts use max(existing, visible logs), because deleted logs remain in history.
 * New writes must use recordFoodHistory, not sum these overlapping snapshots.
 */
export function buildFoodHistory(logs: readonly FoodLog[], existing: readonly FoodHistoryEntry[] = []): FoodHistoryEntry[] {
  const visible = new Map<string, { source: Food; loggedAt: string; logCount: number; time: number }>();
  // Repeat logs of one food share one hash through this cache
  const keyCache = new Map<string, string>();
  const cachedKey = (food: Food): string => {
    validateFood(food);
    const identity = foodIdentity(food);
    let key = keyCache.get(identity);
    if (!key) { key = 'history:' + sha256(identity); keyCache.set(identity, key); }
    return key;
  };
  // Preserve validation for every snapshot the former per-log builder
  // would materialize, including malformed JSON lists on older winners.
  // The actual detached nutrition/ingredient copy is only needed once
  // for the final winner per identity.
  const validateSnapshotLists = (food: Food) => {
    for (const list of [food.missingNutrients, food.nutritionWarnings, food.scanSourceBadges, food.packSizesG]) {
      if (list && typeof list[Symbol.iterator] !== 'function') throw new TypeError('Invalid food history list.');
    }
    if (food.ingredients && typeof food.ingredients.map !== 'function') throw new TypeError('Invalid food history ingredients.');
  };
  for (const log of logs) {
    const key = cachedKey(log);
    const time = timestamp(log.createdAt);
    const previous = visible.get(key);
    if (!previous) {
      validateSnapshotLists(log);
      visible.set(key, { source: log, loggedAt: log.createdAt, logCount: 1, time });
    } else {
      if (time >= previous.time) {
        validateSnapshotLists(log);
        previous.source = log; previous.loggedAt = log.createdAt; previous.time = time;
      }
      previous.logCount++;
    }
  }
  for (const entry of existing) {
    const key = entryKey(entry);
    const time = timestamp(entry.lastLoggedAt);
    if (!Number.isInteger(entry.logCount) || entry.logCount < 1) throw new RangeError('Food history counts must be positive integers.');
    const previous = visible.get(key);
    if (!previous) {
      validateSnapshotLists(entry);
      visible.set(key, { source: entry, loggedAt: entry.lastLoggedAt, logCount: entry.logCount, time });
    } else {
      if (time >= previous.time) {
        validateSnapshotLists(entry);
        previous.source = entry; previous.loggedAt = entry.lastLoggedAt; previous.time = time;
      }
      previous.logCount = Math.max(entry.logCount, previous.logCount);
    }
  }
  return [...visible.entries()]
    .sort(([aKey, a], [bKey, b]) => b.time - a.time || b.logCount - a.logCount || aKey.localeCompare(bKey))
    .map(([key, item]) => ({ ...snapshot(item.source, key), lastLoggedAt: item.loggedAt, logCount: item.logCount }));
}
interface FrequentCandidate { entry: FoodHistoryEntry; time: number; index: number }
/** Negative when a ranks before b: count, then recency, then id, then input order. */
function frequentRank(a: FrequentCandidate, b: FrequentCandidate): number {
  return b.entry.logCount - a.entry.logCount || b.time - a.time
    || a.entry.id.localeCompare(b.entry.id) || a.index - b.index;
}

export function frequentFoods(history: readonly FoodHistoryEntry[], limit = 20): FoodHistoryEntry[] {
  const cap = Math.min(history.length, Math.floor(limit));
  if (!(cap > 0)) return [];
  // Bounded selection: a heap holding only the best cap entries, worst of
  // them at the root, instead of sorting the whole history for a short
  // list. The rank order above is the old sort order, ties included.
  const heap: FrequentCandidate[] = [];
  const swap = (a: number, b: number) => {
    const held = heap[a]!;
    heap[a] = heap[b]!;
    heap[b] = held;
  };
  for (let index = 0; index < history.length; index += 1) {
    const entry = history[index]!;
    // Count ranks before every other field. Lower-count rows cannot
    // displace even the worst selected row, regardless of their date.
    if (heap.length >= cap && entry.logCount < heap[0]!.entry.logCount) continue;
    const candidate: FrequentCandidate = { entry, time: Date.parse(entry.lastLoggedAt), index };
    if (heap.length < cap) {
      heap.push(candidate);
      let child = heap.length - 1;
      while (child > 0) {
        const parent = (child - 1) >> 1;
        if (frequentRank(heap[child]!, heap[parent]!) <= 0) break;
        swap(child, parent);
        child = parent;
      }
    } else if (frequentRank(candidate, heap[0]!) < 0) {
      heap[0] = candidate;
      let parent = 0;
      for (;;) {
        const left = parent * 2 + 1;
        const right = left + 1;
        let worst = parent;
        if (left < heap.length && frequentRank(heap[left]!, heap[worst]!) > 0) worst = left;
        if (right < heap.length && frequentRank(heap[right]!, heap[worst]!) > 0) worst = right;
        if (worst === parent) break;
        swap(parent, worst);
        parent = worst;
      }
    }
  }
  return heap.sort(frequentRank).map(item => item.entry);
}

/** A routine is logged as one named snapshot with the sum of its saved portions. */
export function combineFoods(name: string, foods: readonly Food[]): Food {
  if (!name.trim() || name.trim().length > 300 || foods.length === 0 || foods.length > 30) throw new RangeError('Name your routine and include 1 to 30 foods.');
  foods.forEach(validateFood);
  const macros = foods.reduce((sum, food) => ({ calories: sum.calories + food.macros.calories, protein: sum.protein + food.macros.protein,
    carbs: sum.carbs + food.macros.carbs, fat: sum.fat + food.macros.fat }), { calories: 0, protein: 0, carbs: 0, fat: 0 });
  // The combined weight is known only when every food weight is
  // known. A partial sum must not raise the caps, so a routine with
  // any unknown weight keeps the old caps, same as its servingGrams
  // below stays unknown.
  const servingGrams = foods.every(food => food.servingGrams !== undefined && Number.isFinite(food.servingGrams) && food.servingGrams > 0)
    ? Math.round(foods.reduce((sum, food) => sum + food.servingGrams!, 0) * 10) / 10
    : undefined;
  const caps = estimateCapsForGrams(servingGrams);
  if (macros.calories > caps.calories || Math.max(macros.protein, macros.carbs, macros.fat) > caps.macro) throw new RangeError('This routine exceeds the supported meal size.');
  // Some saved meals carry label values on the food, others in micronutrients.
  // Read once per ingredient, never add both copies, and never treat a value
  // explicitly marked missing as known (e.g. an old catalogue estimate).
  const missing = new Set<string>();
  for (const food of foods) {
    for (const label of food.missingNutrients ?? []) missing.add(label.toLowerCase().replace(/[^a-z0-9]/g, ''));
  }
  const aliases = {
    fiber: ['fiber_g', 'fiber'], sugar: ['sugar_g', 'sugar'],
    sodiumMg: ['sodium_mg', 'sodium'], saturatedFat: ['saturated_fat_g', 'saturatedfat'],
    transFat: ['trans_fat_g', 'transfat'], addedSugar: ['added_sugar_g', 'addedsugar'],
  } as const;
  const microKeys = new Set(foods.flatMap(food => Object.keys(food.micronutrients ?? {})));
  const micronutrients: Food['micronutrients'] = {};
  const roundKnown = (total: number, scale: number) =>
    Math.round(total * scale) / scale || total; // A positive trace is not a known zero.
  const optionalTotal = (key: keyof typeof aliases | 'waterMl') => {
    const alias = key === 'waterMl' ? undefined : aliases[key];
    if (alias) {
      microKeys.delete(alias[0]); // Written from the same source values below.
      if (missing.has(alias[1]) || missing.has(alias[0].replace(/_/g, ''))) return undefined;
    }
    let total = 0;
    for (const food of foods) {
      const value = food[key] ?? (alias ? food.micronutrients?.[alias[0]] : undefined);
      if (value === undefined || !Number.isFinite(value) || value < 0) return undefined;
      total += value;
    }
    if (alias && foods.some(food => food.micronutrients?.[alias[0]] !== undefined)) {
      micronutrients[alias[0]] = roundKnown(total, 1000);
    }
    // Preserve saved-serving display precision, without turning a positive
    // nutrient trace into a measured zero. Water keeps its existing integer ml.
    const tenths = Math.round(total * 10) / 10;
    if (key === 'waterMl') return Math.round(tenths);
    return (key === 'sodiumMg' ? Math.round(tenths) : tenths) || total;
  };
  const fiber = optionalTotal('fiber');
  const sugar = optionalTotal('sugar');
  const sodiumMg = optionalTotal('sodiumMg');
  const saturatedFat = optionalTotal('saturatedFat');
  const transFat = optionalTotal('transFat');
  const addedSugar = optionalTotal('addedSugar');
  const waterMl = optionalTotal('waterMl');
  // A combined micronutrient is only known when every food reports it.
  for (const key of microKeys) {
    const values = foods.map(food => food.micronutrients?.[key as keyof NonNullable<Food['micronutrients']>]);
    if (values.some(value => value === undefined || !Number.isFinite(value) || value < 0)) continue;
    micronutrients[key as keyof NonNullable<Food['micronutrients']>] =
      roundKnown((values as number[]).reduce((sum, value) => sum + value, 0), 1000);
  }
  // A partial ingredient list would not sum to the routine macros.
  const ingredients = foods.every(food => food.ingredients?.length)
    ? foods.flatMap(food => food.ingredients ?? []).map(item => ({ ...item }))
    : [];
  const missingNutrients = [
    ...(fiber === undefined ? ['fiber'] : []),
    ...(sugar === undefined ? ['sugar'] : []),
    ...(sodiumMg === undefined ? ['sodium'] : []),
    ...(saturatedFat === undefined ? ['saturated fat'] : []),
    ...(transFat === undefined ? ['trans fat'] : []),
    ...(addedSugar === undefined ? ['added sugar'] : []),
  ];
  const food: Food = { id: '', name: name.trim(), serving: foods.length === 1 ? foods[0]!.serving : `1 routine (${foods.length} foods)`,
    source: foods.length === 1 ? foods[0]!.source : 'manual', macros,
    ...(servingGrams !== undefined && foods.length > 1 ? { servingGrams } : {}),
    ...(foods.some(food => food.needsPackWeight) ? { needsPackWeight: true } : {}),
    ...(ingredients.length ? { ingredients } : {}),
    ...(missingNutrients.length ? { missingNutrients } : {}),
    ...(fiber !== undefined ? { fiber } : {}), ...(sugar !== undefined ? { sugar } : {}),
    ...(sodiumMg !== undefined ? { sodiumMg } : {}),
    ...(saturatedFat !== undefined ? { saturatedFat } : {}), ...(transFat !== undefined ? { transFat } : {}), ...(addedSugar !== undefined ? { addedSugar } : {}), ...(waterMl !== undefined ? { waterMl } : {}), ...(Object.keys(micronutrients).length ? { micronutrients } : {}),
    // One saved food keeps its identity, so a packaged favourite still
    // previews with gram quantity, per 100 g values and label rules.
    ...(foods.length === 1 ? {
      image: foods[0]!.image, photoId: foods[0]!.photoId, brand: foods[0]!.brand, foodId: foods[0]!.foodId,
      category: foods[0]!.category, barcode: foods[0]!.barcode, quantity: foods[0]!.quantity,
      ingredientsText: foods[0]!.ingredientsText, packSizesG: foods[0]!.packSizesG ? [...foods[0]!.packSizesG] : undefined,
      servingGrams: foods[0]!.servingGrams, generatedSpriteKey: foods[0]!.generatedSpriteKey,
      favorite: foods[0]!.favorite, sourceName: foods[0]!.sourceName, sourceUrl: foods[0]!.sourceUrl, completeness: foods[0]!.completeness, scanFoodType: foods[0]!.scanFoodType, scanInputKind: foods[0]!.scanInputKind,
      scanSourceBadges: foods[0]!.scanSourceBadges ? [...foods[0]!.scanSourceBadges] : undefined,
      scanSourceConfidence: foods[0]!.scanSourceConfidence,
      nutritionWarnings: foods[0]!.nutritionWarnings ? [...foods[0]!.nutritionWarnings] : undefined,
      transcript: foods[0]!.transcript,
      ...(foods[0]!.nutritionPer100g ? { nutritionPer100g: { ...foods[0]!.nutritionPer100g } } : {}),
    } : {}) };
  return { ...food, id: foodHistoryKey(food) };
}
