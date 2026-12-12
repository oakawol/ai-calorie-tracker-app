import { describe, expect, it } from 'vitest';
import { normalizeProduct } from '../shared/normalizeFood';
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
});
