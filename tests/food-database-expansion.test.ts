import { describe, expect, it } from 'vitest';
import { getBundledIndianFoods } from '../src/services/indianFoods';
import { searchIndianFoods } from '../src/utils/foodSearch';

describe('expanded bundled food database', () => {
  const foods = getBundledIndianFoods();
  it('preserves distinct IDs and nutritional variants of the same name', () => {
    expect(foods.length).toBeGreaterThan(3400);
    expect(new Set(foods.map(food => food.id)).size).toBe(foods.length);
    const poha = foods.filter(food => food.name === 'Poha');
    expect(poha.map(food => food.serving_grams)).toContain(200);
    expect(poha.map(food => food.serving_grams)).toContain(220);
    expect(poha.map(food => food.calories)).toContain(264);
    expect(poha.map(food => food.calories)).toContain(320);
    expect(searchIndianFoods('poha', foods, [], 20).filter(food => food.name === 'Poha')).toHaveLength(2);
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
