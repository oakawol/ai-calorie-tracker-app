import type { IndianFood } from '../../shared/types';
export { searchIndianFoods } from '../utils/foodSearch';

const catalogueKey = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
function enrichMissingMicronutrients(
  food: IndianFood,
  candidatesByName: ReadonlyMap<string, IndianFood[]>,
): IndianFood {
  if (food.micronutrients?.sugar_g !== undefined || food.serving_grams <= 0) return food;
  const names = new Set([food.name, ...food.local_names].map(catalogueKey));
  const density = food.calories / food.serving_grams;
  const candidates = new Map<string, IndianFood>();
  for (const name of names) {
    for (const candidate of candidatesByName.get(name) ?? []) candidates.set(candidate.id, candidate);
  }
  const match = [...candidates.values()]
    .filter(candidate => candidate.id !== food.id && candidate.serving_grams > 0 &&
      candidate.micronutrients?.sugar_g !== undefined)
    .sort((a, b) => Math.abs(a.calories / a.serving_grams - density) - Math.abs(b.calories / b.serving_grams - density))[0];
  if (!match?.micronutrients) return food;
  const matchDensity = match.calories / match.serving_grams;
  if (density <= 0 || Math.abs(matchDensity - density) / density > 0.35) return food;
  const scale = food.serving_grams / match.serving_grams;
  const micronutrients = { ...(food.micronutrients ?? {}) };
  for (const [key, value] of Object.entries(match.micronutrients)) {
    if (micronutrients[key as keyof typeof micronutrients] === undefined && Number.isFinite(value)) {
      micronutrients[key as keyof typeof micronutrients] = Math.round(value * scale * 1000) / 1000;
    }
  }
  micronutrients.fiber_g = food.fiber_g;
  return { ...food, micronutrients };
}
function mergeCatalogues(...groups: IndianFood[][]): IndianFood[] {
  const all = groups.flat();
  const byName = new Map<string, IndianFood>();
  for (const food of all) {
    const key = catalogueKey(food.name);
    const current = byName.get(key);
    if (!current) {
      byName.set(key, food);
    } else {
      const aliases = [...new Set([...current.local_names, ...food.local_names])];
      byName.set(key, { ...current, local_names: aliases });
    }
  }
  const candidatesByName = new Map<string, IndianFood[]>();
  for (const candidate of all) {
    for (const name of new Set([candidate.name, ...candidate.local_names].map(catalogueKey))) {
      const matches = candidatesByName.get(name);
      if (matches) matches.push(candidate);
      else candidatesByName.set(name, [candidate]);
    }
  }
  return [...byName.values()].map(food => enrichMissingMicronutrients(food, candidatesByName));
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
  loadPromise ??= new Promise<IndianFood[]>(resolve => {
    setTimeout(() => resolve(getBundledIndianFoods()), 0);
  });
  return loadPromise;
}

export function preloadIndianFoods(): void {
  void loadIndianFoods().catch(() => undefined);
}
