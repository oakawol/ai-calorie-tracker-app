import AsyncStorage from '@react-native-async-storage/async-storage';
import { canonicalBarcode, dedupeFoods, normalizeProduct } from '../../shared/normalizeFood';
import type { Food } from '../../shared/types';

const BASE = 'https://world.openfoodfacts.org';
const SEARCH_BASE = 'https://search.openfoodfacts.org';
const USER_AGENT = 'OakawolCalorieTracker/1.0 (https://oakawol.online)';
const FIELDS = [
  'code', 'product_name', 'product_name_en', 'generic_name', 'brands', 'quantity',
  'product_quantity', 'product_quantity_unit', 'serving_size', 'serving_quantity',
  'serving_quantity_unit', 'nutriments', 'nutrition_data_per', 'completeness',
  'states_tags', 'no_nutrition_data', 'image_front_small_url', 'image_small_url',
  'image_front_url', 'image_url', 'countries_tags',
].join(',');
const CACHE_KEY = 'oakawol.barcodeFoods.v1';
const CACHE_MS = 30 * 24 * 60 * 60 * 1000;

export class BarcodeNotFoundError extends Error {
  code: string;
  constructor(code: string, message = 'This barcode is not in Open Food Facts yet.') {
    super(message);
    this.name = 'BarcodeNotFoundError';
    this.code = code;
  }
}

interface CacheEntry { food: Food; savedAt: number; corrected?: boolean; accountId?: string }
type Cache = Record<string, CacheEntry>;

export interface BarcodeLookupOptions {
  accountId?: string;
  barcodeType?: string;
}

function cacheScope(accountId?: string): string {
  const clean = accountId?.trim();
  return clean ? clean : 'guest';
}
function normalCacheKey(barcode: string): string {
  return canonicalBarcode(barcode);
}
function correctedCacheKey(barcode: string, accountId?: string): string {
  return `corrected:${cacheScope(accountId)}:${canonicalBarcode(barcode)}`;
}
// A personal label correction is saved user data, not a public lookup result.
// Only public OFF results expire; account deletion/reverting still removes overrides.
function usableCacheEntry(entry: CacheEntry | undefined, now = Date.now()): entry is CacheEntry {
  return Boolean(entry && Number.isFinite(entry.savedAt) && entry.food?.barcode
    && (entry.corrected === true || now - entry.savedAt < CACHE_MS));
}
function coreBarcodeFood(food: Food): string {
  return JSON.stringify([
    food.name.trim().toLowerCase(),
    (food.brand ?? '').trim().toLowerCase(),
    food.serving.trim().toLowerCase().replace(/\s+/g, ''),
    food.servingGrams ?? null,
    food.macros.calories,
    food.macros.protein,
    food.macros.carbs,
    food.macros.fat,
    food.fiber ?? null,
    food.sugar ?? null,
    food.sodiumMg ?? null,
    food.saturatedFat ?? null,
    // Trans fat and added sugar are part of the correction. A
    // correction that changes only these two must not read as
    // unchanged and get thrown away. The missing list counts
    // too, so clearing a value to unknown is a real correction.
    food.transFat ?? food.micronutrients?.trans_fat_g ?? null,
    food.addedSugar ?? food.micronutrients?.added_sugar_g ?? null,
    [...(food.missingNutrients ?? [])].map(name => name.toLowerCase()).sort(),
  ]);
}

async function readCache(strict = false): Promise<Cache> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      if (strict) throw new Error('Saved barcode foods could not be read. Try again.');
      return {};
    }
    // Legacy entries may key a 13 digit leading zero EAN. Read them under
    // the canonical 12 digit UPC so the next write stores one form only.
    const cache: Cache = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const entry = value as CacheEntry | null;
      if (!entry || typeof entry !== 'object' || !entry.food?.barcode) {
        cache[key] = value as CacheEntry;
        continue;
      }
      const barcode = canonicalBarcode(entry.food.barcode);
      const canonicalEntry: CacheEntry = entry.food.barcode === barcode
        ? entry : { ...entry, food: { ...entry.food, barcode } };
      const canonicalKey = entry.corrected
        ? entry.accountId ? correctedCacheKey(barcode, entry.accountId) : key
        : normalCacheKey(barcode);
      const existing = cache[canonicalKey];
      if (!existing || (canonicalEntry.savedAt ?? 0) >= (existing.savedAt ?? 0)) {
        cache[canonicalKey] = canonicalEntry;
      }
    }
    return cache;
  } catch (error) {
    // A lookup may fall back to the network, but a mutation must not
    // treat a failed read as an authoritative empty cache: that would
    // overwrite offline personal corrections for every account.
    if (strict) throw error;
    return {};
  }
}
async function writeCache(cache: Cache): Promise<void> {
  const now = Date.now();
  const valid = Object.entries(cache)
    .filter(([key, entry]) => usableCacheEntry(entry, now)
      && (!entry.corrected || (entry.accountId && key === correctedCacheKey(entry.food.barcode!, entry.accountId))))
    .sort((a, b) => b[1].savedAt - a[1].savedAt);
  const corrected = valid.filter(([, entry]) => entry.corrected);
  const normal = valid.filter(([, entry]) => !entry.corrected).slice(0, 300);
  await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries([...corrected, ...normal])));
}
// Cache writes run one at a time. A correction save and an
// account deletion clear used to read the same snapshot and
// the later write could bring the cleared entries back.
let cacheWriteChain: Promise<unknown> = Promise.resolve();
function enqueueCacheWrite<T>(work: () => Promise<T>): Promise<T> {
  const run = cacheWriteChain.then(work, work);
  cacheWriteChain = run.then(() => undefined, () => undefined);
  return run;
}

/**
 * Account deletion clear for corrected barcode entries. A
 * correction is this account own food data inside a shared
 * cache. Only corrected entries for this account go. Normal
 * public entries and other accounts corrections stay.
 */
export function clearCorrectedBarcodeFoods(accountId: string): Promise<void> {
  if (!accountId) return Promise.resolve();
  const scope = cacheScope(accountId);
  return enqueueCacheWrite(async () => {
    const cache = await readCache(true);
    let changed = false;
    for (const [key, entry] of Object.entries(cache)) {
      if (entry?.corrected && entry.accountId === scope) {
        delete cache[key];
        changed = true;
      }
    }
    if (changed) await writeCache(cache);
  });
}

export function cacheBarcodeFood(food: Food, corrected = false, accountId?: string): Promise<void> {
  return enqueueCacheWrite(() => cacheBarcodeFoodNow(food, corrected, accountId));
}

async function cacheBarcodeFoodNow(food: Food, corrected = false, accountId?: string): Promise<void> {
  const barcode = canonicalBarcode(food.barcode);
  if (!barcode) return;
  const cache = await readCache(true);
  const { image, ...rest } = food;
  const keepImage = image && !image.startsWith('data:') ? { image } : {};
  const stored: Food = { ...rest, ...keepImage, barcode, source: 'barcode' };
  if (!corrected) {
    cache[normalCacheKey(barcode)] = { food: stored, savedAt: Date.now(), corrected: false };
    await writeCache(cache);
    return;
  }
  const normal = cache[normalCacheKey(barcode)];
  const correctionKey = correctedCacheKey(barcode, accountId);
  const existingCorrected = cache[correctionKey];
  if (usableCacheEntry(normal) && !normal.corrected && coreBarcodeFood(normal.food) === coreBarcodeFood(stored)) {
    // Logging an unchanged public label does not create a personal override.
    // Reverting a real override still has to persist the deletion.
    if (!Object.prototype.hasOwnProperty.call(cache, correctionKey)) return;
    delete cache[correctionKey];
    await writeCache(cache);
    return;
  }
  if (usableCacheEntry(existingCorrected) && coreBarcodeFood(existingCorrected.food) === coreBarcodeFood(stored)) {
    return;
  }
  cache[correctionKey] = {
    food: stored,
    savedAt: Date.now(),
    corrected: true,
    accountId: cacheScope(accountId),
  };
  await writeCache(cache);
}
async function getCachedBarcodeEntries(accountId?: string): Promise<CacheEntry[]> {
  const cache = await readCache();
  const scope = cacheScope(accountId);
  const now = Date.now();
  const byBarcode = new Map<string, CacheEntry>();
  for (const [key, entry] of Object.entries(cache)) {
    if (!usableCacheEntry(entry, now)) continue;
    const barcode = canonicalBarcode(entry.food.barcode);
    const canonicalEntry = entry.food.barcode === barcode ? entry : { ...entry, food: { ...entry.food, barcode } };
    if (entry.corrected) {
      if (key !== correctedCacheKey(barcode, accountId) || entry.accountId !== scope) continue;
      byBarcode.set(barcode, canonicalEntry);
    } else if (key === normalCacheKey(barcode) && !byBarcode.has(barcode)) {
      byBarcode.set(barcode, canonicalEntry);
    }
  }
  return [...byBarcode.values()].sort((a, b) => b.savedAt - a.savedAt);
}
export async function getCachedBarcodeFoods(accountId?: string): Promise<Food[]> {
  return (await getCachedBarcodeEntries(accountId)).map(entry => entry.food);
}

function retryDelay(ms: number, externalSignal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (externalSignal?.aborted) {
      reject(new Error('Barcode lookup cancelled.'));
      return;
    }
    const timer = setTimeout(() => {
      externalSignal?.removeEventListener('abort', abortDelay);
      resolve();
    }, ms);
    const abortDelay = () => {
      clearTimeout(timer);
      reject(new Error('Barcode lookup cancelled.'));
    };
    externalSignal?.addEventListener('abort', abortDelay, { once: true });
  });
}

const RETRY_AFTER_CAP_MS = 5000;

function retryAfterMs(response: Response): number | null {
  try {
    const value = response.headers?.get?.('Retry-After')?.trim();
    if (!value) return null;
    if (/^\d+(?:\.\d+)?$/.test(value)) return Math.round(Number(value) * 1000);
    const date = Date.parse(value);
    return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
  } catch {
    return null;
  }
}

async function request(url: string, externalSignal?: AbortSignal): Promise<Record<string, unknown>> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const abortFromCaller = () => controller.abort();
    if (externalSignal?.aborted) controller.abort();
    else externalSignal?.addEventListener('abort', abortFromCaller, { once: true });
    let retryable = false;
    let delayMs = 700 * (attempt + 1);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      });
      if (response.ok) {
        let data: unknown;
        try {
          data = await response.json();
        } catch (error) {
          if (externalSignal?.aborted) throw new Error('Barcode lookup cancelled.');
          if (error instanceof Error && error.name === 'AbortError') {
            throw new Error('Food lookup timed out. Check your connection and try again.');
          }
          lastError = new Error('Food lookup returned unreadable data. Please try again.');
          retryable = true;
        }
        if (!retryable) {
          if (!data || typeof data !== 'object' || Array.isArray(data)) {
            lastError = new Error('Food lookup returned unreadable data. Please try again.');
            retryable = true;
          } else {
            if (externalSignal?.aborted) throw new Error('Barcode lookup cancelled.');
            if (controller.signal.aborted) throw new Error('Food lookup timed out. Check your connection and try again.');
            return data as Record<string, unknown>;
          }
        }
      } else {
        lastError = new Error(`Food lookup is temporarily unavailable (${response.status}). Please try again.`);
        if (response.status !== 429 && response.status < 500) throw lastError;
        const retryAfter = retryAfterMs(response);
        // A long server wait fails fast instead of holding the scan open.
        if (retryAfter !== null && retryAfter > RETRY_AFTER_CAP_MS) throw lastError;
        if (retryAfter !== null) delayMs = retryAfter;
        retryable = true;
      }
    } catch (error) {
      if (externalSignal?.aborted) throw new Error('Barcode lookup cancelled.');
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('Food lookup timed out. Check your connection and try again.');
      }
      if (error === lastError) throw error;
      if (error instanceof TypeError) {
        lastError = new Error('Food lookup could not reach the network. Please try again.');
        retryable = true;
      } else {
        throw error;
      }
    } finally { clearTimeout(timeout); externalSignal?.removeEventListener('abort', abortFromCaller); }
    if (externalSignal?.aborted) throw new Error('Barcode lookup cancelled.');
    if (!retryable) throw lastError ?? new Error('Food lookup failed. Please try again.');
    // No sleep after the final attempt. That wait only delayed the error.
    if (attempt < 2) await retryDelay(delayMs, externalSignal);
  }
  throw lastError ?? new Error('Food lookup failed. Please try again.');
}

export function validBarcodeChecksum(code: string): boolean {
  if (!/^\d+$/.test(code)) return false;
  if (![8, 12, 13, 14].includes(code.length)) return true;
  const digits = code.split('').map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

export function expandUpcE(code: string): string {
  const clean = code.replace(/[\s-]/g, '').trim();
  if (!/^\d{8}$/.test(clean)) throw new Error('Enter a valid UPC E barcode.');
  const numberSystem = clean[0]!;
  if (numberSystem !== '0' && numberSystem !== '1') {
    throw new Error('UPC E barcode number system is not supported for food lookup.');
  }
  const digits = clean.slice(1, 7);
  const check = clean[7]!;
  const last = digits[5]!;
  let manufacturer = '';
  let product = '';
  if (last === '0' || last === '1' || last === '2') {
    manufacturer = `${digits[0]}${digits[1]}${last}00`;
    product = `00${digits[2]}${digits[3]}${digits[4]}`;
  } else if (last === '3') {
    manufacturer = `${digits[0]}${digits[1]}${digits[2]}00`;
    product = `000${digits[3]}${digits[4]}`;
  } else if (last === '4') {
    manufacturer = `${digits[0]}${digits[1]}${digits[2]}${digits[3]}0`;
    product = `0000${digits[4]}`;
  } else {
    manufacturer = digits.slice(0, 5);
    product = `0000${last}`;
  }
  return `${numberSystem}${manufacturer}${product}${check}`;
}

export function normalizeBarcodeForLookup(barcode: string, barcodeType?: string): string {
  const type = (barcodeType ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (type === 'code128') {
    throw new Error('Code 128 barcodes are not supported for food lookup. Scan the EAN or UPC barcode on the packet.');
  }
  const clean = barcode.replace(/[\s-]/g, '').trim();
  if (type === 'upce') return expandUpcE(clean);
  if (!/^\d{8,14}$/.test(clean)) throw new Error('Enter a valid 8 to 14 digit product barcode.');
  return canonicalBarcode(clean);
}

export async function searchFoods(query: string, signal?: AbortSignal, accountId?: string): Promise<Food[]> {
  if (signal?.aborted) throw new Error('Barcode lookup cancelled.');
  const clean = query.trim();
  if (clean.length < 2) return [];
  const allCachedEntries = await getCachedBarcodeEntries(accountId);
  if (signal?.aborted) throw new Error('Barcode lookup cancelled.');
  const cachedEntries = allCachedEntries.filter(entry =>
    `${entry.food.name} ${entry.food.brand ?? ''}`.toLowerCase().includes(clean.toLowerCase()));
  // Every corrected entry for this account is in the pool. It is shown
  // when the query matches it or when its barcode is in the OFF results,
  // even if the corrected name no longer matches the query words.
  const correctedEntries = allCachedEntries.filter(entry => entry.corrected);
  const correctedFoods = new Set(correctedEntries.map(entry => entry.food));
  const shownCached = (offFoods: readonly Food[]): Food[] => {
    const offBarcodes = new Set(offFoods.map(food => canonicalBarcode(food.barcode)).filter(Boolean));
    const shown = new Map<Food, Food>();
    for (const entry of correctedEntries) {
      if (offBarcodes.has(canonicalBarcode(entry.food.barcode))) shown.set(entry.food, entry.food);
    }
    for (const entry of cachedEntries) shown.set(entry.food, entry.food);
    return [...shown.values()];
  };
  let india: Food[] = [];
  const results = (offFoods: Food[]) => dedupeFoods([...shownCached(offFoods), ...offFoods], correctedFoods).slice(0, 30);
  try {
    const params = new URLSearchParams({
      q: `${clean} countries:"en:india"`,
      page_size: '30',
      fields: FIELDS,
    });
    const data = await request(`${SEARCH_BASE}/search?${params}`, signal);
    const hits = Array.isArray(data.hits) ? data.hits : [];
    india = hits.map(normalizeProduct).filter((food): food is Food => food !== null);
    if (india.length >= 5) return results(india);
  } catch (error) {
    if (signal?.aborted) throw error;
    // India is preferred, but an unavailable regional endpoint must not
    // prevent the existing global search from finding the product.
  }
  try {
    const globalParams = new URLSearchParams({
      search_terms: clean, search_simple: '1', action: 'process', json: '1',
      page_size: '30', fields: FIELDS,
    });
    const global = await request(`${BASE}/cgi/search.pl?${globalParams}`, signal);
    const products = (Array.isArray(global.products) ? global.products : [])
      .map(normalizeProduct).filter((food): food is Food => food !== null);
    return results([...india, ...products]);
  } catch (error) {
    if (signal?.aborted) throw error;
    // A fallback outage must never discard already usable India results
    // or account-scoped corrected/cached products.
    const available = results(india);
    if (available.length) return available;
    throw new Error('Packaged food search is temporarily unavailable. Your saved barcode foods still work offline.');
  }
}

export async function getFoodByBarcode(barcode: string, signal?: AbortSignal, options: BarcodeLookupOptions = {}): Promise<Food> {
  if (signal?.aborted) throw new Error('Barcode lookup cancelled.');
  const code = normalizeBarcodeForLookup(barcode, options.barcodeType);
  if (!validBarcodeChecksum(code)) throw new Error('Barcode check digit does not match. Scan again or type it carefully.');
  const cache = await readCache();
  if (signal?.aborted) throw new Error('Barcode lookup cancelled.');
  const correctedHit = cache[correctedCacheKey(code, options.accountId)];
  if (usableCacheEntry(correctedHit) && correctedHit.corrected && correctedHit.accountId === cacheScope(options.accountId)) {
    return correctedHit.food;
  }
  const hit = cache[normalCacheKey(code)];
  if (usableCacheEntry(hit) && !hit.corrected) return hit.food;
  const data = await request(`${BASE}/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`, signal);
  if (data.status !== 1) throw new BarcodeNotFoundError(code);
  const food = normalizeProduct(data.product);
  if (!food) {
    throw new BarcodeNotFoundError(code, 'Product found, but nutrition is incomplete on the label data. Add it from the packet label.');
  }
  const result = { ...food, barcode: code, source: 'barcode' as const };
  // A failed cache read/write cannot invalidate a product retrieved
  // from the network. Do not discard personal corrections to cache it.
  await cacheBarcodeFood(result).catch(() => undefined);
  if (signal?.aborted) throw new Error('Barcode lookup cancelled.');
  return result;
}
