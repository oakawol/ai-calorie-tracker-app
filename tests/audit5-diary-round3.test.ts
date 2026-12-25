import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { cacheBarcodeFood, getFoodByBarcode, searchFoods } from '../src/services/openFoodFacts';

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => { storage.set(key, value); },
  },
}));
const product = (name: string) => ({
  code: '8901234567890', product_name: name, serving_size: '30 g',
  serving_quantity: 30, serving_quantity_unit: 'g',
  nutriments: { 'energy-kcal_serving': 150, proteins_serving: 2, carbohydrates_serving: 20, fat_serving: 6 },
});
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const unavailable = { ok: false, status: 403 };
describe('audit round 3: packaged search tolerates one endpoint outage', () => {
  beforeEach(() => storage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('preserves available regional products when global fallback fails', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(ok({ hits: [product('Indian biscuit')] }))
      .mockResolvedValueOnce(unavailable);
    vi.stubGlobal('fetch', fetchMock);
    await expect(searchFoods('biscuit')).resolves.toMatchObject([{ name: 'Indian biscuit' }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('uses global search when the preferred regional endpoint is unavailable', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(unavailable)
      .mockResolvedValueOnce(ok({ products: [product('Global biscuit')] }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(searchFoods('biscuit')).resolves.toMatchObject([{ name: 'Global biscuit' }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('honours account-corrected records for partial results, even with changed name', async () => {
    await cacheBarcodeFood({
      id: 'corrected', name: 'Updated label', barcode: '8901234567890', serving: '30 g',
      source: 'barcode', macros: { calories: 140, protein: 2, carbs: 20, fat: 6 },
    }, true, 'owner');
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(ok({ hits: [product('Indian biscuit')] }))
      .mockResolvedValueOnce(unavailable));
    await expect(searchFoods('biscuit', undefined, 'owner')).resolves.toMatchObject([{ name: 'Updated label', macros: { calories: 140 } }]);
  });

  it('does not resume a canceled request from cached or partial results', async () => {
    const controller = new AbortController();
    const mock = vi.fn();
    vi.stubGlobal('fetch', mock);
    controller.abort();
    await expect(searchFoods('biscuit', controller.signal)).rejects.toThrow(/cancelled/);
    await expect(getFoodByBarcode('8901234567890', controller.signal)).rejects.toThrow(/cancelled/);
    expect(mock).not.toHaveBeenCalled();

    const during = new AbortController();
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(ok({ hits: [product('Indian biscuit')] }))
      .mockImplementationOnce(async () => { during.abort(); return unavailable; }));
    await expect(searchFoods('biscuit', during.signal)).rejects.toThrow(/cancelled/);
  });
});
