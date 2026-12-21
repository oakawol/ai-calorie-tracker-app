import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getBundledIndianFoods, isBundledFoodsLoaded, loadIndianFoods } from '../src/services/indianFoods';

const service = readFileSync('src/services/indianFoods.ts', 'utf8');
const microCard = readFileSync('client/MicronutrientsCard.tsx', 'utf8');

describe('lazy food catalogue', () => {
  it('does not import catalogue JSON at module load', () => {
    expect(service).not.toContain("import catalogue from");
    expect(service).toContain("require('../../data/indian-foods.json')");
    expect(microCard).not.toContain('const FOODS =');
  });

  it('loads the full catalogue on demand and caches it', async () => {
    const foods = await loadIndianFoods();
    expect(isBundledFoodsLoaded()).toBe(true);
    expect(foods.length).toBeGreaterThan(3000);
    expect(getBundledIndianFoods()).toBe(foods);
  });
});

it('keeps search results identical when warming is interrupted by typing', async () => {
  const { searchIndianFoods, warmFoodSearchIndex } = await import('../src/utils/foodSearch');
  const foods = getBundledIndianFoods().slice(0, 400);
  const reference = searchIndianFoods('paneer', [...foods], [], 20);
  const steps: (() => void)[] = [];
  const warming = warmFoodSearchIndex(foods, step => steps.push(step));
  expect(warmFoodSearchIndex(foods, step => steps.push(step))).toBe(warming);
  expect(steps.length).toBe(1);
  steps.shift()!(); // warm only one slice
  expect(steps.length).toBe(1);
  expect(searchIndianFoods('paneer', foods, [], 20)).toEqual(reference);
  while (steps.length) steps.shift()!();
  await warming;
  expect(searchIndianFoods('paneer', foods, [], 20)).toEqual(reference);
});

describe('retryable catalogue loader lifecycle', () => {
  it('coalesces concurrent loading, rejects thrown source reads, and retries cleanly', async () => {
    const { createCatalogueLoader } = await import('../src/services/indianFoods');
    const sample = getBundledIndianFoods()[0]!;
    let reads = 0;
    const steps: (() => void)[] = [];
    const loading = createCatalogueLoader([() => {
      reads++;
      if (reads === 1) throw new Error('bad catalogue');
      return [sample];
    }], step => steps.push(step));
    const a = loading.load();
    const b = loading.load();
    expect(a).toBe(b);
    const rejection = expect(a).rejects.toThrow('bad catalogue');
    steps.shift()!();
    await rejection;
    expect(loading.isLoaded()).toBe(false);
    const retry = loading.load();
    expect(retry).not.toBe(a);
    steps.shift()!();
    expect(await retry).toEqual([sample]);
    expect(loading.get()).toBe(await retry);
    expect(reads).toBe(2);
  });
  it('yields between slices and preserves the one immutable cache on a sync access during loading', async () => {
    const { createCatalogueLoader } = await import('../src/services/indianFoods');
    const sample = getBundledIndianFoods().slice(0, 300);
    const steps: (() => void)[] = [];
    const loading = createCatalogueLoader([() => [...sample]], step => steps.push(step));
    const pending = loading.load();
    steps.shift()!();
    expect(loading.isLoaded()).toBe(false);
    expect(steps).toHaveLength(1);
    const result = loading.get();
    steps.shift()!();
    expect(await pending).toBe(result);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result[0])).toBe(true);
    expect(Object.isFrozen(result[0]!.local_names)).toBe(true);
    expect(result.length).toBe(sample.length);
  });
});
