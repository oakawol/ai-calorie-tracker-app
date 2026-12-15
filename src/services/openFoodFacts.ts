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

interface CacheEntry { food: Food; savedAt: number; corrected?: boolean }
type Cache = Record<string, CacheEntry>;

async function readCache(): Promise<Cache> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed as Cache : {};
  } catch { return {}; }
}
async function writeCache(cache: Cache): Promise<void> {
  try {
    const entries = Object.entries(cache).sort((a, b) => b[1].savedAt - a[1].savedAt).slice(0, 300);
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch { /* cache is optional */ }
}
export async function cacheBarcodeFood(food: Food, corrected = false): Promise<void> {
  if (!food.barcode) return;
  const cache = await readCache();
  const { image, ...rest } = food;
  const keepImage = image && !image.startsWith('data:') ? { image } : {};
  cache[food.barcode] = { food: { ...rest, ...keepImage, source: 'barcode' }, savedAt: Date.now(), corrected };
  await writeCache(cache);
}
export async function getCachedBarcodeFoods(): Promise<Food[]> {
  const cache = await readCache();
  return Object.values(cache).sort((a, b) => b.savedAt - a.savedAt).map(entry => entry.food);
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
      if (response.ok) return await response.json();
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
    await new Promise(resolve => setTimeout(resolve, 700 * (attempt + 1)));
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

export async function searchFoods(query: string, signal?: AbortSignal): Promise<Food[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];
  const cached = (await getCachedBarcodeFoods()).filter(food =>
    `${food.name} ${food.brand ?? ''}`.toLowerCase().includes(clean.toLowerCase()));
  try {
    const params = new URLSearchParams({
      q: `${clean} countries:"en:india"`,
      page_size: '30',
      fields: FIELDS,
    });
    const data = await request(`${SEARCH_BASE}/search?${params}`, signal);
    const hits = Array.isArray(data.hits) ? data.hits : [];
    const india = hits.map(normalizeProduct).filter((food): food is Food => food !== null);
    if (india.length >= 5) return dedupeFoods([...cached, ...india]).slice(0, 30);
    const globalParams = new URLSearchParams({
      search_terms: clean, search_simple: '1', action: 'process', json: '1',
      page_size: '30', fields: FIELDS,
    });
    const global = await request(`${BASE}/cgi/search.pl?${globalParams}`, signal);
    const products = (Array.isArray(global.products) ? global.products : [])
      .map(normalizeProduct).filter((food): food is Food => food !== null);
    return dedupeFoods([...cached, ...india, ...products]).slice(0, 30);
  } catch (error) {
    if (signal?.aborted) throw error;
    if (cached.length) return cached;
    throw new Error('Packaged food search is temporarily unavailable. Your saved barcode foods still work offline.');
  }
}

export async function getFoodByBarcode(barcode: string, signal?: AbortSignal): Promise<Food> {
  const code = barcode.replace(/[\s-]/g, '').trim();
  if (!/^\d{8,14}$/.test(code)) throw new Error('Enter a valid 8–14 digit product barcode.');
  if (!validBarcodeChecksum(code)) throw new Error('Barcode check digit does not match. Scan again or type it carefully.');
  const cache = await readCache();
  const hit = cache[code];
  if (hit && (hit.corrected || Date.now() - hit.savedAt < CACHE_MS)) return hit.food;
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
