import { describe, expect, it } from 'vitest';
import catalogue from '../data/indian-foods.json';
import type { IndianFood } from '../shared/types';
import { searchIndianFoods } from '../src/utils/foodSearch';

const foods = catalogue as IndianFood[];
const byName = new Map(foods.map(food => [food.name, food]));
const first = (query: string) => searchIndianFoods(query, foods, [])[0]?.name;
const names = (query: string, limit = 20) => searchIndianFoods(query, foods, [], limit).map(food => food.name);

describe('world fruit catalogue', () => {
  it('has 150+ distinct plain fruits with the exact catalogue schema', () => {
    const fruitCategory = foods.filter(food => food.category === 'Fruit & fresh produce');
    expect(fruitCategory.length).toBeGreaterThanOrEqual(175);
    for (const required of ['Kiwi', 'Golden Kiwi', 'Strawberry', 'Blueberry', 'Raspberry', 'Blackberry',
      'Avocado', 'Dragon Fruit', 'Passion Fruit', 'Litchi', 'Rambutan', 'Mangosteen', 'Durian',
      'Fig', 'Dates', 'Apricot', 'Plum', 'Cherry', 'Mango', 'Banana', 'Apple']) {
      expect(byName.has(required), required).toBe(true);
    }
    for (const food of fruitCategory) {
      expect(Object.keys(food)).toEqual(['id', 'name', 'local_names', 'category', 'serving_label',
        'serving_grams', 'calories', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'micronutrients']);
      expect(food.local_names).toContain(food.name);
      expect(food.fiber_g).toBeLessThanOrEqual(food.carbs_g);
    }
  });

  it('scales standard per-100 g values to a common piece serving', () => {
    const kiwi = byName.get('Kiwi')!;
    expect(kiwi.serving_label).toContain('1 medium kiwi');
    expect(kiwi.serving_grams).toBe(75);
    expect(kiwi.calories).toBe(46); // about 61 kcal per 100 g
    for (const [name, kcalPer100] of [['Kiwi', 61], ['Strawberry', 32], ['Avocado', 160], ['Banana', 89]] as const) {
      const food = byName.get(name)!;
      expect(Math.abs(food.calories / food.serving_grams * 100 - kcalPer100), name).toBeLessThanOrEqual(2);
    }
  });
});

describe('plain fruit search ranking', () => {
  it('finds kiwi by English, Hindi and typo spellings', () => {
    expect(first('kiwi')).toBe('Kiwi');
    expect(first('kiwi fruit')).toBe('Kiwi');
    expect(first('kivi')).toBe('Kiwi');
    expect(first('kiwii')).toBe('Kiwi');
    expect(first('कीवी')).toBe('Kiwi');
  });

  it('puts the plain fruit before chaat, lassi and other prepared dishes', () => {
    expect(first('seb')).toBe('Apple');
    expect(first('सेब')).toBe('Apple');
    expect(first('kela')).toBe('Banana');
    expect(first('aam')).toBe('Mango');
    expect(first('mango')).toBe('Mango');
    expect(names('mango').indexOf('Mango')).toBeLessThan(names('mango').indexOf('Mango Lassi'));
    expect(first('apple')).toBe('Apple');
    expect(names('apple', 50).indexOf('Apple')).toBeLessThan(names('apple', 50).indexOf('Custard Apple'));
    expect(first('banana')).toBe('Banana');
  });

  it('answers a generic fruit search with plain fruits, not fruit chaat', () => {
    const fruitNames = new Set(foods.filter(food => food.category === 'Fruit & fresh produce').map(food => food.name));
    for (const query of ['fruit', 'fruits', 'phal']) {
      const results = names(query, 10);
      expect(results, query).not.toContain('Fruit Chaat');
      expect(results.slice(0, 5).every(name => fruitNames.has(name)), query).toBe(true);
    }
  });

  it('tolerates plurals, typos and Hindi names for other fruits', () => {
    expect(first('strawberries')).toBe('Strawberry');
    expect(first('strawbery')).toBe('Strawberry');
    expect(first('blueberries')).toBe('Blueberry');
    expect(first('cherries')).toBe('Cherry');
    expect(first('dragon fruit')).toBe('Dragon Fruit');
    expect(first('passion fruit')).toBe('Passion Fruit');
    expect(first('lychee')).toBe('Litchi');
    expect(first('shahtoot')).toBe('Mulberry');
    expect(first('anjeer')).toBe('Fig');
    expect(first('avacado')).toBe('Avocado');
    expect(first('angoor')).toBe('Grapes');
  });
});
