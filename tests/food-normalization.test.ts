import { describe, expect, it } from 'vitest';
import { dedupeFoods, normalizeProduct } from '../shared/normalizeFood';
const nutrients = { 'energy-kcal_100g': 400, proteins_100g: 20, carbohydrates_100g: 50, fat_100g: 10 };
describe('Open Food Facts normalization', () => {
  it('uses a complete serving basis without mixing in values per 100 g', () => {
    const food = normalizeProduct({ product_name: 'Oats', code: '123', serving_size: '30 g', nutriments: { ...nutrients, 'energy-kcal_serving': 120, proteins_serving: 6, carbohydrates_serving: 15, fat_serving: 3 } });
    expect(food?.serving).toBe('30 g');
    expect(food?.macros).toEqual({ calories: 120, protein: 6, carbs: 15, fat: 3 });
    expect(food?.id).toBe('off-123');
  });
  it('falls back to a consistent 100 g basis when serving data is partial', () => {
    const food = normalizeProduct({ product_name: 'Oats', serving_size: '30 g', nutriments: { ...nutrients, 'energy-kcal_serving': 120 } });
    expect(food?.serving).toBe('100 g');
    expect(food?.macros.calories).toBe(400);
    expect(food?.macros.protein).toBe(20);
  });
  it('converts kilojoules and accepts numeric API strings', () => {
    expect(normalizeProduct({ product_name_en: 'Rice', nutriments: { 'energy_100g': '418.4', proteins_100g: '2.15', carbohydrates_100g: '20', fat_100g: 0 } })?.macros).toEqual({ calories: 100, protein: 2.2, carbs: 20, fat: 0 });
  });
  it.each([null, {}, { product_name: 'Unknown', nutriments: {} }, { product_name: 'Missing protein', nutriments: { ...nutrients, proteins_100g: undefined } }, { product_name: 'Whitespace', nutriments: { ...nutrients, fat_100g: ' ' } }, { product_name: 'Invalid', nutriments: { ...nutrients, fat_100g: -1 } }])('omits incomplete or invalid products instead of inventing macros: %j', product => {
    expect(normalizeProduct(product)).toBeNull();
  });
  it('keeps brand quantity per 100 g fiber sugar sodium and saturated fat', () => {
    const food = normalizeProduct({
      product_name: 'Parle-G Biscuit', brands: 'Parle', code: '8901719134845',
      quantity: '45 g', product_quantity: 45, product_quantity_unit: 'g',
      serving_size: '15 g', serving_quantity: 15, serving_quantity_unit: 'g', completeness: 0.7,
      nutriments: {
        'energy-kcal_100g': 448, proteins_100g: 7, carbohydrates_100g: 78.4, fat_100g: 11.8,
        fiber_100g: 0.7, sugars_100g: 25.5, 'saturated-fat_100g': 6.2, salt_100g: 0.74,
        'energy-kcal_serving': 67.2, proteins_serving: 1.1, carbohydrates_serving: 11.8, fat_serving: 1.8,
        fiber_serving: 0.1, sugars_serving: 3.8, 'saturated-fat_serving': 0.9, salt_serving: 0.11,
      },
    });
    expect(food?.brand).toBe('Parle');
    expect(food?.quantity).toBe('45 g');
    expect(food?.barcode).toBe('8901719134845');
    expect(food?.nutritionPer100g).toMatchObject({ calories: 448, fiber: 0.7, sugar: 25.5, sodiumMg: 296, saturatedFat: 6.2 });
    expect(food?.sodiumMg).toBe(44);
    expect(food?.sourceName).toBe('Open Food Facts');
  });
  it('warns on impossible serving and missing nutrients without inventing zero', () => {
    const food = normalizeProduct({
      product_name: 'Wafers', code: '12345678', product_quantity: 25, product_quantity_unit: 'g',
      serving_size: '30 g', serving_quantity: 30, serving_quantity_unit: 'g',
      nutriments: { ...nutrients, 'energy-kcal_serving': 150, proteins_serving: 2, carbohydrates_serving: 15, fat_serving: 9 },
    });
    expect(food?.fiber).toBeUndefined();
    expect(food?.missingNutrients).toContain('fiber');
    expect(food?.nutritionWarnings?.join(' ')).toContain('bigger than the pack');
  });
  it('dedupes barcode products and keeps the more complete record', () => {
    const weak = normalizeProduct({ product_name: 'Biscuit', code: '12345678', completeness: 0.4, nutriments: nutrients });
    const strong = normalizeProduct({ product_name: 'Biscuit', code: '12345678', completeness: 0.9, nutriments: nutrients });
    expect(dedupeFoods([weak!, strong!])).toEqual([strong]);
  });
});
