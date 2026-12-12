import catalogue from '../../data/indian-foods.json';
import type { IndianFood } from '../../shared/types';
import { supabase } from '../lib/supabase';
export { searchIndianFoods } from '../utils/foodSearch';

const bundled = catalogue as IndianFood[];
let refreshed: IndianFood[] | undefined;
let pending: Promise<IndianFood[]> | undefined;
export function getBundledIndianFoods(): IndianFood[] { return bundled; }

function validFood(row: unknown): row is IndianFood {
  if (!row || typeof row !== 'object') return false;
  const f = row as Record<string, unknown>;
  return ['id', 'name', 'category', 'serving_label'].every(key => typeof f[key] === 'string' && String(f[key]).trim().length > 0) &&
    Array.isArray(f.local_names) && f.local_names.every(name => typeof name === 'string') &&
    ['serving_grams', 'calories', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g'].every(key => typeof f[key] === 'number' && Number.isFinite(f[key]) && Number(f[key]) >= 0) && Number(f.serving_grams) > 0;
}

/** Fetch once per app session, then fuzzy-search locally without network latency. */
export async function loadIndianFoods(): Promise<IndianFood[]> {
  if (!supabase) return bundled;
  if (refreshed) return refreshed;
  if (pending) return pending;
  const client = supabase;
  pending = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const combined = new Map(bundled.map(food => [food.id, food]));
      for (let offset = 0; offset < 5000; offset += 1000) {
        const { data, error } = await client.from('indian_foods').select('id,name,local_names,category,serving_label,serving_grams,calories,protein_g,carbs_g,fat_g,fiber_g').order('id').range(offset, offset + 999).abortSignal(controller.signal);
        if (error) throw error;
        for (const row of data ?? []) if (validFood(row)) combined.set(row.id, row);
        if (!data || data.length < 1000) break;
      }
      refreshed = [...combined.values()]; return refreshed;
    } catch { return bundled; } finally { clearTimeout(timer); pending = undefined; }
  })();
  return pending;
}
