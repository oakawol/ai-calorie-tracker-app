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
