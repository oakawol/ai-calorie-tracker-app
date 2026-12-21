import type { IndianFood } from '../../shared/types';
import { warmFoodSearchIndex } from '../utils/foodSearch';
export { searchIndianFoods } from '../utils/foodSearch';

type Catalogue = readonly IndianFood[];
type CatalogueLoader = () => IndianFood[];
type SliceScheduler = (step: () => void) => void;
const EMPTY_CATALOGUE: Catalogue = Object.freeze([]);
const CATALOGUE_SLICE = 128;

/**
 * Distinct source IDs are distinct food variants, even if their normalized
 * display names match. Name-based dedup used to discard serving and nutrient
 * differences (e.g. two distinct Poha servings). Aliases are merged only
 * for repeated IDs, never borrowed from a different recipe.
 */
function addFood(byId: Map<string, IndianFood>, food: IndianFood): void {
  const current = byId.get(food.id);
  if (current) {
    const aliases = [...new Set([...current.local_names, ...food.local_names])];
    Object.freeze(aliases);
    byId.set(food.id, Object.freeze({ ...current, local_names: aliases }));
  } else {
    // Bundled source data is immutable. Avoid deep copies of thousands of
    // nutrient objects while preventing mutations through the shared cache.
    Object.freeze(food.local_names);
    if (food.micronutrients) Object.freeze(food.micronutrients);
    byId.set(food.id, Object.freeze(food));
  }
}

/** Create a coalesced, retryable offline catalogue loader. Injected
 * sources/scheduler make the lifecycle deterministic in regression tests. */
export function createCatalogueLoader(
  sources: readonly CatalogueLoader[],
  schedule: SliceScheduler = step => { setTimeout(step, 0); },
) {
  let bundled: Catalogue | null = null;
  let loadPromise: Promise<Catalogue> | null = null;
  const listeners = new Set<() => void>();
  type Build = { source: number; offset: number; group: IndianFood[] | null; byId: Map<string, IndianFood> };
  let build: Build | null = null;

  const getBuild = () => build ??= { source: 0, offset: 0, group: null, byId: new Map() };
  const advance = (state: Build, limit: number): void => {
    if (state.source >= sources.length) return;
    // Each JSON module is loaded in a separate turn when loading async.
    state.group ??= sources[state.source]!();
    const end = Math.min(state.offset + limit, state.group.length);
    while (state.offset < end) addFood(state.byId, state.group[state.offset++]!);
    if (state.offset === state.group.length) {
      state.source += 1;
      state.offset = 0;
      state.group = null;
    }
  };
  const finish = (state: Build): Catalogue => {
    bundled = Object.freeze([...state.byId.values()]);
    build = null;
    listeners.forEach(listener => { try { listener(); } catch { /* notification does not invalidate the data */ } });
    return bundled;
  };
  const get = (): Catalogue => {
    if (bundled) return bundled;
    const state = getBuild();
    try {
      while (state.source < sources.length) advance(state, Infinity);
      return finish(state);
    } catch (error) {
      build = null;
      throw error;
    }
  };
  const load = (): Promise<Catalogue> => {
    if (bundled) return Promise.resolve(bundled);
    if (loadPromise) return loadPromise;
    const job = new Promise<Catalogue>((resolve, reject) => {
      const step = () => {
        try {
          if (bundled) { resolve(bundled); return; }
          const state = getBuild();
          advance(state, CATALOGUE_SLICE);
          if (state.source >= sources.length) resolve(finish(state));
          else schedule(step);
        } catch (error) {
          build = null;
          reject(error);
        }
      };
      schedule(step);
    });
    loadPromise = job;
    // Clear both success and failure. A rejected load never poisons the
    // only shared promise, and a new attempt starts from a clean builder.
    const clear = () => { if (loadPromise === job) loadPromise = null; };
    void job.then(clear, clear);
    return job;
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  return { get, load, subscribe, loaded: () => bundled ?? EMPTY_CATALOGUE, isLoaded: () => bundled !== null };
}

const catalogue = createCatalogueLoader([
  () => require('../../data/indian-foods.json') as IndianFood[],
  () => require('../../data/extra-foods.json') as IndianFood[],
  () => require('../../data/usda-foods.json') as IndianFood[],
]);

export const isBundledFoodsLoaded = catalogue.isLoaded;
export const subscribeBundledFoodsLoaded = catalogue.subscribe;
export const getBundledIndianFoods = catalogue.get;
export const getLoadedBundledFoods = catalogue.loaded;
export const loadIndianFoods = catalogue.load;
export function getBundledFoodCount(): number { return catalogue.get().length; }
export function preloadIndianFoods(): void {
  void loadIndianFoods().then(foods => warmFoodSearchIndex(foods)).catch(() => undefined);
}
