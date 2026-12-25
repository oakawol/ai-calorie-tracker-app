import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { cacheBarcodeFood, clearCorrectedBarcodeFoods, getCachedBarcodeFoods, getFoodByBarcode } from '../src/services/openFoodFacts';
import type { Food } from '../shared/types';
const mock = vi.hoisted(() => ({ data: '', failRead: false, failWrite: false }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async () => { if (mock.failRead) throw new Error('read failed'); return mock.data || null; },
  setItem: async (_key: string, value: string) => { if (mock.failWrite) throw new Error('write failed'); mock.data = value; },
} }));
const food: Food = { id: 'barcode', name: 'Corrected oats', barcode: '036000291452', serving: '30 g', source: 'barcode', macros: { calories: 120, protein: 5, carbs: 18, fat: 3 } };
beforeEach(() => { mock.data = ''; mock.failRead = mock.failWrite = false; });
afterEach(() => vi.unstubAllGlobals());
describe('saved barcode corrections fail closed on storage failure', () => {
  it('preserves other accounts and public entries during a failed read followed by retry', async () => {
    await cacheBarcodeFood(food, true, 'a');
    await cacheBarcodeFood({ ...food, name: 'Public oats' });
    const previous = mock.data;
    mock.failRead = true;
    await expect(cacheBarcodeFood({ ...food, name: 'B oats' }, true, 'b')).rejects.toThrow('read failed');
    expect(mock.data).toBe(previous);
    mock.failRead = false;
    await cacheBarcodeFood({ ...food, name: 'B oats' }, true, 'b');
    expect(await getCachedBarcodeFoods('a')).toMatchObject([{ name: 'Corrected oats' }]);
    expect(await getCachedBarcodeFoods('b')).toMatchObject([{ name: 'B oats' }]);
    expect(await getCachedBarcodeFoods('c')).toMatchObject([{ name: 'Public oats' }]);
  });
  it('does not claim a failed correction save or deletion succeeded', async () => {
    await cacheBarcodeFood(food, true, 'a');
    const previous = mock.data;
    mock.failWrite = true;
    await expect(cacheBarcodeFood({ ...food, name: 'New name' }, true, 'a')).rejects.toThrow('write failed');
    await expect(clearCorrectedBarcodeFoods('a')).rejects.toThrow('write failed');
    expect(mock.data).toBe(previous);
    mock.failWrite = false;
    await clearCorrectedBarcodeFoods('a');
    expect(await getCachedBarcodeFoods('a')).toEqual([]);
  });
  it('online barcode lookup still returns the result if caching fails', async () => {
    await cacheBarcodeFood(food, true, 'a');
    const previous = mock.data;
    mock.failRead = true;
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({
      status: 1, product: { code: '036000291452', product_name: 'Public oats', serving_size: '30 g', serving_quantity: 30, serving_quantity_unit: 'g', nutriments: { 'energy-kcal_serving': 120, proteins_serving: 5, carbohydrates_serving: 18, fat_serving: 3 } },
    }) }));
    expect(await getFoodByBarcode('036000291452')).toMatchObject({ name: 'Public oats' });
    expect(mock.data).toBe(previous);
  });
});
