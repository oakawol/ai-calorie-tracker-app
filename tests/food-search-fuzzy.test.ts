import { describe, expect, it } from 'vitest';
import catalogue from '../data/indian-foods.json';
import type { IndianFood } from '../shared/types';
import { searchIndianFoods } from '../src/utils/foodSearch';
const foods = catalogue as IndianFood[];
describe('fuzzy food search', () => {
  it('finds paneer dishes for paneer sabzi', () => {
    const names = searchIndianFoods('paneer sabzi', foods, []).map(f => f.name);
    expect(names.length).toBeGreaterThan(3);
    expect(names.slice(0, 5).join(' ')).toMatch(/Paneer/);
  }, 30000);
  it('tolerates typos and hindi spellings', () => {
    expect(searchIndianFoods('paner sabji', foods, []).slice(0, 5).map(f => f.name).join(' ')).toMatch(/Paneer/);
    expect(searchIndianFoods('aloo sabzi', foods, []).length).toBeGreaterThan(0);
    expect(searchIndianFoods('daal chawal', foods, []).length).toBeGreaterThan(0);
  }, 30000);
});
