import AsyncStorage from '@react-native-async-storage/async-storage';
import { dedupeFoods, normalizeProduct } from '../../shared/normalizeFood';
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
  return barcode;
}
function correctedCacheKey(barcode: string, accountId?: string): string {
  return `corrected:${cacheScope(accountId)}:${barcode}`;
}
function cacheEntryFresh(entry: CacheEntry | undefined, now = Date.now()): entry is CacheEntry {
  return Boolean(entry && Number.isFinite(entry.savedAt) && now - entry.savedAt < CACHE_MS && entry.food?.barcode);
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
  ]);
}

async function readCache(): Promise<Cache> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed as Cache : {};
  } catch { return {}; }
}
async function writeCache(cache: Cache): Promise<void> {
  try {
    const now = Date.now();
    const entries = Object.entries(cache)
      .filter(([key, entry]) => cacheEntryFresh(entry, now)
        && (!entry.corrected || (entry.accountId && key === correctedCacheKey(entry.food.barcode!, entry.accountId))))
      .sort((a, b) => b[1].savedAt - a[1].savedAt)
      .slice(0, 300);
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch { return; }
}
export async function cacheBarcodeFood(food: Food, corrected = false, accountId?: string): Promise<void> {
  if (!food.barcode) return;
  const cache = await readCache();
  const { image, ...rest } = food;
  const keepImage = image && !image.startsWith('data:') ? { image } : {};
  const stored: Food = { ...rest, ...keepImage, source: 'barcode' };
  if (!corrected) {
    cache[normalCacheKey(food.barcode)] = { food: stored, savedAt: Date.now(), corrected: false };
    await writeCache(cache);
    return;
  }
  const normal = cache[normalCacheKey(food.barcode)];
  const existingCorrected = cache[correctedCacheKey(food.barcode, accountId)];
  if (cacheEntryFresh(normal) && !normal.corrected && coreBarcodeFood(normal.food) === coreBarcodeFood(stored)) {
    delete cache[correctedCacheKey(food.barcode, accountId)];
    await writeCache(cache);
    return;
  }
  if (cacheEntryFresh(existingCorrected) && coreBarcodeFood(existingCorrected.food) === coreBarcodeFood(stored)) {
    return;
  }
  cache[correctedCacheKey(food.barcode, accountId)] = {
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
    if (!cacheEntryFresh(entry, now)) continue;
    const barcode = entry.food.barcode!;
    if (entry.corrected) {
      if (key !== correctedCacheKey(barcode, accountId) || entry.accountId !== scope) continue;
      byBarcode.set(barcode, entry);
    } else if (key === normalCacheKey(barcode) && !byBarcode.has(barcode)) {
      byBarcode.set(barcode, entry);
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

async function request(url: string, externalSignal?: AbortSignal): Promise<Record<string, unknown>> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const abortFromCaller = () => controller.abort();
    if (externalSignal?.aborted) controller.abort();
    else externalSignal?.addEventListener('abort', abortFromCaller, { once: true });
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
          throw new Error('Food lookup returned unreadable data. Please try again.');
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          throw new Error('Food lookup returned unreadable data. Please try again.');
        }
        return data as Record<string, unknown>;
      }
      lastError = new Error(`Food lookup is temporarily unavailable (${response.status}). Please try again.`);
      if (response.status !== 429 && response.status < 500) throw lastError;
    } catch (error) {
      if (externalSignal?.aborted) throw new Error('Barcode lookup cancelled.');
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('Food lookup timed out. Check your connection and try again.');
      }
      lastError = error instanceof Error ? error : new Error('Food lookup failed.');
      if (!/temporarily unavailable \((429|5\d\d)\)/.test(lastError.message)) throw lastError;
    } finally { clearTimeout(timeout); externalSignal?.removeEventListener('abort', abortFromCaller); }
    if (externalSignal?.aborted) throw new Error('Barcode lookup cancelled.');
    // No sleep after the final attempt. That wait only delayed the error.
    if (attempt < 2) await retryDelay(700 * (attempt + 1), externalSignal);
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
  return clean;
}

export async function searchFoods(query: string, signal?: AbortSignal, accountId?: string): Promise<Food[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];
  const cachedEntries = (await getCachedBarcodeEntries(accountId)).filter(entry =>
    `${entry.food.name} ${entry.food.brand ?? ''}`.toLowerCase().includes(clean.toLowerCase()));
  const cached = cachedEntries.map(entry => entry.food);
  const correctedFoods = new Set(cachedEntries.filter(entry => entry.corrected).map(entry => entry.food));
  try {
    const params = new URLSearchParams({
      q: `${clean} countries:"en:india"`,
      page_size: '30',
      fields: FIELDS,
    });
    const data = await request(`${SEARCH_BASE}/search?${params}`, signal);
    const hits = Array.isArray(data.hits) ? data.hits : [];
    const india = hits.map(normalizeProduct).filter((food): food is Food => food !== null);
    if (india.length >= 5) return dedupeFoods([...cached, ...india], correctedFoods).slice(0, 30);
    const globalParams = new URLSearchParams({
      search_terms: clean, search_simple: '1', action: 'process', json: '1',
      page_size: '30', fields: FIELDS,
    });
    const global = await request(`${BASE}/cgi/search.pl?${globalParams}`, signal);
    const products = (Array.isArray(global.products) ? global.products : [])
      .map(normalizeProduct).filter((food): food is Food => food !== null);
    return dedupeFoods([...cached, ...india, ...products], correctedFoods).slice(0, 30);
  } catch (error) {
    if (signal?.aborted) throw error;
    if (cached.length) return cached;
    throw new Error('Packaged food search is temporarily unavailable. Your saved barcode foods still work offline.');
  }
}

export async function getFoodByBarcode(barcode: string, signal?: AbortSignal, options: BarcodeLookupOptions = {}): Promise<Food> {
  const code = normalizeBarcodeForLookup(barcode, options.barcodeType);
  if (!validBarcodeChecksum(code)) throw new Error('Barcode check digit does not match. Scan again or type it carefully.');
  const cache = await readCache();
  const correctedHit = cache[correctedCacheKey(code, options.accountId)];
  if (cacheEntryFresh(correctedHit) && correctedHit.corrected && correctedHit.accountId === cacheScope(options.accountId)) {
    return correctedHit.food;
  }
  const hit = cache[normalCacheKey(code)];
  if (cacheEntryFresh(hit) && !hit.corrected) return hit.food;
  const data = await request(`${BASE}/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`, signal);
  if (data.status !== 1) throw new BarcodeNotFoundError(code);
  const food = normalizeProduct(data.product);
  if (!food) {
    throw new BarcodeNotFoundError(code, 'Product found, but nutrition is incomplete on the label data. Add it from the packet label.');
  }
  const result = { ...food, barcode: code, source: 'barcode' as const };
  await cacheBarcodeFood(result);
  return result;
}
