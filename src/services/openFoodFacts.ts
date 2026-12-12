import { normalizeProduct } from '../../shared/normalizeFood';
import type { Food } from '../../shared/types';

const BASE = 'https://world.openfoodfacts.org';
const FIELDS = 'code,product_name,product_name_en,brands,serving_size,serving_quantity,nutriments,image_front_small_url,image_small_url';
async function request(path: string): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${BASE}${path}`, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Food lookup is temporarily unavailable (${response.status}). Please try again.`);
    return await response.json();
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('Food lookup timed out. Check your connection and try again.');
    throw error;
  } finally { clearTimeout(timeout); }
}
export async function searchFoods(query: string): Promise<Food[]> {
  if (query.trim().length < 2) return [];
  const params = new URLSearchParams({ search_terms: query.trim(), search_simple: '1', action: 'process', json: '1', page_size: '20', fields: FIELDS });
  const data = await request(`/cgi/search.pl?${params}`);
  return (Array.isArray(data.products) ? data.products : []).map(normalizeProduct).filter((food): food is Food => food !== null);
}
export async function getFoodByBarcode(barcode: string): Promise<Food> {
  const code = barcode.trim();
  if (!/^\d{8,14}$/.test(code)) throw new Error('Enter a valid 8–14 digit product barcode.');
  const data = await request(`/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`);
  if (data.status !== 1) throw new Error('This barcode is not in Open Food Facts yet. Try Quick Add instead.');
  const food = normalizeProduct(data.product);
  if (!food) throw new Error('This product has incomplete nutrition information. Please use Quick Add.');
  return { ...food, source: 'barcode' };
}
