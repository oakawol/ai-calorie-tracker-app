import type { IndianFood } from '../../shared/types';
import { warmFoodSearchIndex } from '../utils/foodSearch';
export { searchIndianFoods } from '../utils/foodSearch';

const catalogueKey = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
function mergeCatalogues(...groups: IndianFood[][]): IndianFood[] {
  const byName = new Map<string, IndianFood>();
  for (const food of groups.flat()) {
    const key = catalogueKey(food.name);
    const current = byName.get(key);
    if (!current) {
      byName.set(key, food);
    } else {
      const aliases = [...new Set([...current.local_names, ...food.local_names])];
      byName.set(key, { ...current, local_names: aliases });
    }
  }
  return [...byName.values()];
}

/**
 * The catalogue JSON is large. It loads lazily on first real use instead of
 * during app startup, then stays cached for the whole session. The complete
 * catalogue still ships with the app and works offline.
 */
let bundled: IndianFood[] | null = null;
let loadPromise: Promise<IndianFood[]> | null = null;
const EMPTY_CATALOGUE: IndianFood[] = [];

export function isBundledFoodsLoaded(): boolean {
  return bundled !== null;
}

export function getBundledIndianFoods(): IndianFood[] {
  if (!bundled) {
    const catalogue = require('../../data/indian-foods.json') as IndianFood[];
    const extraCatalogue = require('../../data/extra-foods.json') as IndianFood[];
    const usdaCatalogue = require('../../data/usda-foods.json') as IndianFood[];
    bundled = mergeCatalogues(catalogue, extraCatalogue, usdaCatalogue);
  }
  return bundled;
}

/** Loaded catalogue only. Never triggers the lazy load during render. */
export function getLoadedBundledFoods(): IndianFood[] {
  return bundled ?? EMPTY_CATALOGUE;
}

export function getBundledFoodCount(): number { return getBundledIndianFoods().length; }

/** Loads after the current frame so first paint is never blocked. */
export async function loadIndianFoods(): Promise<IndianFood[]> {
  if (bundled) return bundled;
  loadPromise ??= new Promise<IndianFood[]>((resolve, reject) => {
    setTimeout(() => {
      try { resolve(getBundledIndianFoods()); }
      catch (error) { reject(error); }
    }, 0);
  }).catch(error => { loadPromise = null; throw error; });
  return loadPromise;
}

export function preloadIndianFoods(): void {
  void loadIndianFoods().then(foods => warmFoodSearchIndex(foods)).catch(() => undefined);
}
