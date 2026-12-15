import catalogue from '../../data/indian-foods.json';
import extraCatalogue from '../../data/extra-foods.json';
import usdaCatalogue from '../../data/usda-foods.json';
import type { IndianFood } from '../../shared/types';
export { searchIndianFoods } from '../utils/foodSearch';

function mergeCatalogues(...groups: IndianFood[][]): IndianFood[] {
  const byName = new Map<string, IndianFood>();
  for (const group of groups) {
    for (const food of group) {
      const key = food.name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
      const current = byName.get(key);
      if (!current) {
        byName.set(key, food);
      } else {
        const aliases = [...new Set([...current.local_names, ...food.local_names])];
        byName.set(key, { ...current, local_names: aliases });
      }
    }
  }
  return [...byName.values()];
}

const bundled = mergeCatalogues(
  catalogue as IndianFood[],
  extraCatalogue as IndianFood[],
  usdaCatalogue as IndianFood[],
);
export function getBundledIndianFoods(): IndianFood[] { return bundled; }
export function getBundledFoodCount(): number { return bundled.length; }

/** The complete catalogue ships with the app and works offline. */
export async function loadIndianFoods(): Promise<IndianFood[]> {
  return bundled;
}
