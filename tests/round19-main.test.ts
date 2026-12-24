import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reminderPlan } from '../shared/appSettingsLogic';
import { dedupeFoods } from '../shared/normalizeFood';
import type { Food, IndianFood } from '../shared/types';
import { getBundledIndianFoods, searchIndianFoods } from '../src/services/indianFoods';
import { cacheBarcodeFood, getFoodByBarcode, searchFoods } from '../src/services/openFoodFacts';

const storage = vi.hoisted(() => new Map<string, string>());

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => { storage.set(key, value); },
    removeItem: async (key: string) => { storage.delete(key); },
  },
}));

const read = (path: string) => readFileSync(path, 'utf8');

function food(overrides: Partial<Food> = {}): Food {
  return {
    id: 'food',
    name: 'Biscuit',
    serving: '30 g',
    servingGrams: 30,
    source: 'search',
    barcode: '8901234567890',
    macros: { calories: 150, protein: 2, carbs: 20, fat: 6 },
    ...overrides,
  };
}

function indianFood(id: string, name: string, localNames: string[] = [], category = 'Main'): IndianFood {
  return {
    id,
    name,
    local_names: localNames,
    category,
    serving_label: '1 serving',
    serving_grams: 100,
    calories: 200,
    protein_g: 10,
    carbs_g: 20,
    fat_g: 8,
    fiber_g: 3,
  };
}

describe('round 19 main fixes', () => {
  beforeEach(() => {
    storage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('corrected barcode cache always wins dedupe over Open Food Facts', () => {
    const corrected = food({ id: 'corrected', completeness: 0.1, macros: { calories: 111, protein: 2, carbs: 20, fat: 6 } });
    const off = food({ id: 'off', completeness: 0.99, sourceName: 'Open Food Facts' });
    expect(dedupeFoods([corrected, off], new Set([corrected]))).toEqual([corrected]);
    expect(dedupeFoods([off, corrected], new Set([corrected]))).toEqual([corrected]);
  });

  it('uncorrected duplicates still keep the higher completeness record', () => {
    const weak = food({ id: 'weak', completeness: 0.2 });
    const strong = food({ id: 'strong', completeness: 0.9 });
    expect(dedupeFoods([weak, strong])).toEqual([strong]);
    expect(dedupeFoods([strong, weak])).toEqual([strong]);
  });

  it('packaged search keeps the corrected cache record for the same barcode', async () => {
    const normal = food({ completeness: 0.2 });
    await cacheBarcodeFood(normal);
    await cacheBarcodeFood(
      { ...normal, completeness: 0.1, macros: { ...normal.macros, calories: 111 } },
      true,
      'account-a',
    );
    const product = (code: string, name: string, calories: number) => ({
      code,
      product_name: name,
      completeness: 0.99,
      serving_size: '30 g',
      serving_quantity: 30,
      serving_quantity_unit: 'g',
      nutriments: {
        'energy-kcal_serving': calories,
        proteins_serving: 2,
        carbohydrates_serving: 20,
        fat_serving: 6,
      },
    });
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        hits: [
          product('8901234567890', 'Biscuit', 250),
          product('8901234567891', 'Biscuit two', 160),
          product('8901234567892', 'Biscuit three', 170),
          product('8901234567893', 'Biscuit four', 180),
          product('8901234567894', 'Biscuit five', 190),
        ],
      }),
    })));
    const results = await searchFoods('biscuit', undefined, 'account-a');
    const sameBarcode = results.filter(item => item.barcode === '8901234567890');
    expect(sameBarcode).toHaveLength(1);
    expect(sameBarcode[0]?.macros.calories).toBe(111);

    // The same search without a correction keeps the more complete record.
    const uncorrected = await searchFoods('biscuit', undefined, 'account-b');
    expect(uncorrected.find(item => item.barcode === '8901234567890')?.macros.calories).toBe(250);
  });

  it('AI Coach and WidgetSync refresh fiber when the food catalogue loads', () => {
    const coach = read('client/screens/AiChatScreen.tsx');
    expect(coach).toContain("import { microSummary, useFoodCatalogueReady } from '../MicronutrientsCard';");
    expect(coach).toContain('const catalogueReady = useFoodCatalogueReady();');
    expect(coach).toContain('}, [n.logs, today, catalogueReady]);');
    const widget = read('client/WidgetSync.tsx');
    expect(widget).toContain("import { microSummary, useFoodCatalogueReady } from './MicronutrientsCard';");
    expect(widget).toContain('const catalogueReady = useFoodCatalogueReady();');
    expect(widget).toContain('}, [catalogueReady, currentOwner, mode, n.appSettings.dayCutoffHour, n.baseGoals, n.goals, n.logs, n.profile, n.ready, n.todayDate]);');
  });

  it('two term food search matches direct scoring on the real catalogue', () => {
    const foods = getBundledIndianFoods();
    expect(foods.length).toBeGreaterThan(64);
    for (const query of ['paneer s', 'dal r', 'banana s', 'eer s', 's paneer', 'paneer sabzi']) {
      const indexed = searchIndianFoods(query, foods, [], 50);
      const directIds = new Set<string>();
      // Chunks below the index threshold score every food directly.
      for (let start = 0; start < foods.length; start += 32) {
        for (const item of searchIndianFoods(query, foods.slice(start, start + 32), [], 50)) {
          directIds.add(item.id);
        }
      }
      expect(new Set(indexed.map(item => item.id)), query).toEqual(directIds);
    }
  });

  it('two term intersection keeps phrase synonym fuzzy local and category matches in relevance order', () => {
    const crafted = [
      indianFood('paneer-salad', 'Paneer Salad'),
      indianFood('shahi-paneer', 'Shahi Paneer'),
      indianFood('paneer-only', 'Paneer Tikka'),
      indianFood('salad-only', 'Garden Salad'),
      indianFood('phrase-only', 'Shahi Paneer Sabzi'),
      indianFood('dal-curry', 'Dal Curry'),
      indianFood('local-name', 'Cottage Cheese Bowl', ['Paneer Salad']),
      indianFood('category-match', 'Paneer Bowl', [], 'Salad'),
      indianFood('three-term', 'Paneer Paneer Tikka'),
    ];
    const fillers = Array.from({ length: 80 }, (_, index) => indianFood(`filler-${index}`, `Filler Item ${index}`));
    const foods = [...crafted, ...fillers];

    const paneerS = searchIndianFoods('paneer s', foods, [], 50).map(item => item.id);
    expect(paneerS).toContain('paneer-salad');
    expect(paneerS).toContain('shahi-paneer');
    expect(paneerS).toContain('local-name');
    expect(paneerS).toContain('category-match');
    expect(paneerS).not.toContain('paneer-only');
    expect(paneerS).not.toContain('salad-only');
    expect(paneerS.indexOf('paneer-salad')).toBeLessThan(paneerS.indexOf('shahi-paneer'));
    expect(paneerS.indexOf('shahi-paneer')).toBeLessThan(paneerS.indexOf('category-match'));

    // Phrase substring relevance can score even when the first term alone
    // does not term match any word, so phrase candidates stay included.
    expect(searchIndianFoods('eer s', foods, [], 50).map(item => item.id)).toContain('phrase-only');
    // Synonym and fuzzy term matches still count for both terms.
    expect(searchIndianFoods('dal sabzi', foods, [], 50).map(item => item.id)).toContain('dal-curry');
    expect(searchIndianFoods('paner sabzi', foods, [], 50).map(item => item.id)).toContain('phrase-only');
    // A numeric token does not stop the two non numeric terms intersecting.
    expect(searchIndianFoods('paneer s 100', foods, [], 50).map(item => item.id)).toContain('paneer-salad');
    // Three terms keep the union set. A repeated term can score on its own.
    expect(searchIndianFoods('paneer paneer s', foods, [], 50).map(item => item.id)).toContain('three-term');
  });

  it('evening wake reminders spread the requested count past midnight', () => {
    const plan = reminderPlan('9:00 PM', 6, '5:00 AM');
    expect(plan).toHaveLength(6);
    expect(plan.map(item => [item.hour, item.minute])).toEqual([
      [21, 30], [22, 48], [0, 6], [1, 24], [2, 42], [4, 0],
    ]);
    for (let count = 1; count <= 6; count++) {
      const evening = reminderPlan('8:00 PM', count, '4:00 AM');
      expect(evening).toHaveLength(count);
      expect(new Set(evening.map(item => item.hour * 60 + item.minute)).size).toBe(count);
      for (const item of evening) {
        expect(item.hour).toBeGreaterThanOrEqual(0);
        expect(item.hour).toBeLessThan(24);
        expect(item.minute).toBeGreaterThanOrEqual(0);
        expect(item.minute).toBeLessThan(60);
      }
    }
    // A short evening window still keeps every requested reminder.
    expect(reminderPlan('9:00 PM', 6, '10:00 PM')).toHaveLength(6);
  });

  it('normal daytime reminder schedule is unchanged', () => {
    expect(reminderPlan('8:00 AM', 3, '11:00 PM').map(item => [item.hour, item.minute])).toEqual([
      [8, 30], [14, 45], [21, 0],
    ]);
    expect(reminderPlan('6:00 AM', 6, '11:00 PM').map(item => [item.hour, item.minute])).toEqual([
      [6, 30], [9, 0], [11, 30], [14, 0], [16, 30], [19, 0],
    ]);
    expect(reminderPlan('10:00 AM', 1, '11:00 PM')).toHaveLength(1);
  });

  it('packet scan copy is neutral in the normal flow with no dashes', () => {
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain("title: 'Reading front and back label'");
    expect(log).toContain("'Searching the web and reading the back label.'");
    expect(log).not.toContain('Reading front & back + Google');
    expect(log).not.toContain('Searching Google');
    // The badge still names Google only when the source badge says so.
    expect(log).toContain("badge === 'google_search' ? 'Google matched'");
  });

  it('Open Food Facts retry does not sleep after the final attempt', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }));
    vi.stubGlobal('fetch', fetchMock);
    const promise = getFoodByBarcode('8901234567890');
    const assertion = expect(promise).rejects.toThrow('Food lookup is temporarily unavailable (500). Please try again.');
    await vi.advanceTimersByTimeAsync(700);
    await vi.advanceTimersByTimeAsync(1400);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('Open Food Facts invalid JSON retries then gives a clean English error', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => { throw new SyntaxError('Unexpected token < in JSON at position 0'); },
    }));
    vi.stubGlobal('fetch', fetchMock);
    const promise = getFoodByBarcode('8901234567890');
    const assertion = expect(promise).rejects.toThrow(
      'Food lookup returned unreadable data. Please try again.',
    );
    await vi.advanceTimersByTimeAsync(700);
    await vi.advanceTimersByTimeAsync(1400);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('Open Food Facts abort is immediate during the retry delay', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const promise = getFoodByBarcode('8901234567890', controller.signal);
    const assertion = expect(promise).rejects.toThrow('Barcode lookup cancelled.');
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    controller.abort();
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('Open Food Facts abort is immediate during the request', async () => {
    const fetchMock = vi.fn((_url: string, init: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
      const abortError = () => {
        const error = new Error('The operation was aborted');
        error.name = 'AbortError';
        reject(error);
      };
      if (init.signal.aborted) abortError();
      else init.signal.addEventListener('abort', abortError, { once: true });
    }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const promise = getFoodByBarcode('8901234567890', controller.signal);
    const assertion = expect(promise).rejects.toThrow('Barcode lookup cancelled.');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    controller.abort();
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
