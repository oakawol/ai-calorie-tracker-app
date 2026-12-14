import { describe, expect, it } from 'vitest';
import catalogue from '../data/indian-foods.json';
import extraCatalogue from '../data/extra-foods.json';
import usdaCatalogue from '../data/usda-foods.json';
import type { IndianFood } from '../shared/types';
import { searchIndianFoods } from '../src/utils/foodSearch';

describe('expanded bundled food database', () => {
  const byName = new Map<string, IndianFood>();
  for (const food of [...catalogue, ...extraCatalogue, ...usdaCatalogue] as IndianFood[]) {
    const key = food.name.toLowerCase();
    const current = byName.get(key);
    byName.set(key, current ? { ...current, local_names: [...new Set([...current.local_names, ...food.local_names])] } : food);
  }
  const foods = [...byName.values()];
  it('has a large deduplicated catalogue', () => {
    expect(foods.length).toBeGreaterThan(2300);
    expect(new Set(foods.map(food => food.name.toLowerCase())).size).toBe(foods.length);
  });
  it.each([
    ['maggi', 'Instant Masala Noodles'],
    ['pizza', 'Veg Pizza'],
    ['burger', 'Veg Burger'],
    ['whey', 'Whey Protein Powder'],
    ['soya chaap', 'Soya Chaap Curry'],
    ['cold coffee', 'Cold Coffee'],
    ['thali', 'Veg Thali'],
    ['kiwi', 'Kiwi'],
    ['roti', 'Roti'],
    ['dal', 'Dal Tadka'],
  ])('finds %s as %s', (query, expected) => {
    const results = searchIndianFoods(query, foods, [], 20);
    expect(results.map(food => food.name)).toContain(expected);
  });
  it('gives every food a category for its sprite', () => {
    const results = searchIndianFoods('paneer', foods, [], 20);
    expect(results.length).toBeGreaterThan(0);
    expect(results.every(food => Boolean(food.category))).toBe(true);
  });
});
