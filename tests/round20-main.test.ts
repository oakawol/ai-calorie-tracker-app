import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseClockTime, reminderPlan } from '../shared/appSettingsLogic';
import { canonicalBarcode, dedupeFoods } from '../shared/normalizeFood';
import { fiberExceedsCarbs, saturatedFatAfterFatEdit } from '../shared/nutrition';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import type { Food, FoodLog } from '../shared/types';
import { buildWidgetSnapshot } from '../shared/widgetData';
import {
  cacheBarcodeFood,
  getCachedBarcodeFoods,
  getFoodByBarcode,
  normalizeBarcodeForLookup,
  searchFoods,
} from '../src/services/openFoodFacts';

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

function offProduct(code: string, name: string, calories: number) {
  return {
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
  };
}

function barcodeResponse() {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({ status: 1, product: offProduct('8901234567890', 'Biscuit', 150) }),
  };
}

describe('round 20 main fixes', () => {
  beforeEach(() => {
    storage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('sleep section stays removed while reminder plan still respects stored sleep time', () => {
    const settings = read('client/screens/SettingsScreen.tsx');
    expect(settings).toContain('<Field label="Waking time"');
    expect(settings).not.toContain('Sleeping time');
    expect(settings).toContain('setRemindersEnabled(automaticReminders, ownerAtTap, effectiveSettings)');
  });

  it('reminder plan never reaches sleep and drops extras when distinct minutes run out', () => {
    expect(reminderPlan('8:00 AM', 3, '11:00 PM').map(item => [item.hour, item.minute])).toEqual([
      [8, 30], [14, 45], [21, 0],
    ]);
    expect(reminderPlan('9:00 PM', 6, '5:00 AM').map(item => [item.hour, item.minute])).toEqual([
      [21, 30], [22, 48], [0, 6], [1, 24], [2, 42], [4, 0],
    ]);
    const shortEvening = reminderPlan('9:00 PM', 6, '10:00 PM');
    expect(shortEvening).toHaveLength(6);
    expect(shortEvening.every(item => item.hour === 21 && item.minute >= 30)).toBe(true);
    expect(reminderPlan('9:00 PM', 6, '9:32 PM')).toHaveLength(2);
    expect(reminderPlan('8:00 AM', 3, '8:20 AM')).toEqual([]);
    expect(reminderPlan('9:00 PM', 1, '10:00 PM').map(item => [item.hour, item.minute])).toEqual([[21, 30]]);

    for (const waking of ['12:00 AM', '6:00 AM', '8:00 AM', '12:00 PM', '5:00 PM', '9:00 PM', '11:30 PM']) {
      for (const sleeping of ['12:30 AM', '5:00 AM', '8:45 AM', '12:00 PM', '6:00 PM', '10:00 PM', '11:59 PM']) {
        const wake = parseClockTime(waking);
        let sleep = parseClockTime(sleeping, 23 * 60);
        if (sleep <= wake) sleep += 24 * 60;
        // Round38 rolls an evening wake time with no fitting
        // minute before a stored sleeping time to the next
        // day because that field cannot be edited any more.
        if (wake >= 17 * 60 && wake + 30 >= sleep) sleep += 24 * 60;
        for (let count = 1; count <= 6; count++) {
          const plan = reminderPlan(waking, count, sleeping);
          const minutes = plan.map(item => {
            let minute = item.hour * 60 + item.minute;
            if (minute < wake) minute += 24 * 60;
            return minute;
          });
          expect(new Set(minutes).size, `${waking} ${sleeping} ${count}`).toBe(minutes.length);
          expect(minutes.every(minute => minute >= wake + 30 && minute < sleep), `${waking} ${sleeping} ${count}`).toBe(true);
          const capacity = Math.max(0, sleep - (wake + 30));
          expect(plan.length, `${waking} ${sleeping} ${count}`).toBe(Math.min(count, capacity));
        }
      }
    }
  });

  it('fiber cannot pass carbs beyond label rounding in Quick Add or preview', () => {
    expect(fiberExceedsCarbs(undefined, 10)).toBe(false);
    expect(fiberExceedsCarbs(10.5, 10)).toBe(false);
    expect(fiberExceedsCarbs(10.51, 10)).toBe(true);
    expect(fiberExceedsCarbs(1, 0)).toBe(true);
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('if (fiberExceedsCarbs(optionalValues.fiber, Number(quick.carbs)))');
    expect(log).toContain('if (scaled && fiberExceedsCarbs(fiberValue, scaled.carbs))');
    expect(log).toContain("return 'Fiber cannot be more than total carbs ('");
    expect(log).toContain("setMessage('Fiber cannot be more than total carbs (' + quick.carbs + ' g). Lower fiber or raise carbs.'); return;");
  });

  it('fat edited below saturated fat makes saturated unknown and never zero', () => {
    expect(saturatedFatAfterFatEdit(4, 3, true)).toBeUndefined();
    expect(saturatedFatAfterFatEdit(4, 0, true)).toBeUndefined();
    expect(saturatedFatAfterFatEdit(4, 3.95, true)).toBe(4);
    expect(saturatedFatAfterFatEdit(4, 3, false)).toBe(4);
    expect(saturatedFatAfterFatEdit(undefined, 0, true)).toBeUndefined();
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('saturatedFatAfterFatEdit(baseExtras.saturatedFat, baseMacros.fat, baseMacros.fat !== food.macros.fat)');
    expect(log).toContain('saturatedFatAfterFatEdit(rawSaturatedFat, scaled.fat, baseMacros.fat !== food.macros.fat)');
    expect(log).toContain('delete micronutrients.saturated_fat_g;');
    expect(log).toContain('missingNutrientsAfterEdit(food, baseExtras.fiber, baseExtras.sugar, saturatedFat, baseExtras.sodiumMg, transFat, addedSugar)');
    expect(log).toContain('missingNutrientsAfterEdit(food, fiber, sugar, saturatedFat, sodiumMg, transFat, addedSugar)');
    expect(log).toContain('saturatedFat: previewSaturatedFat');
    expect(log).not.toContain('saturatedFat: Math.max(0');
  });

  it('canonical barcode joins 13 digit leading zero and 12 digit forms everywhere', async () => {
    expect(canonicalBarcode('0036000291452')).toBe('036000291452');
    expect(canonicalBarcode('036000291452')).toBe('036000291452');
    expect(canonicalBarcode('8901234567890')).toBe('8901234567890');
    expect(normalizeBarcodeForLookup('0036000291452')).toBe('036000291452');

    const corrected = food({ id: 'corrected', barcode: '036000291452', completeness: 0.1, macros: { calories: 111, protein: 2, carbs: 20, fat: 6 } });
    const off = food({ id: 'off', barcode: '0036000291452', completeness: 0.99, sourceName: 'Open Food Facts' });
    expect(dedupeFoods([off, corrected], new Set([corrected]))).toEqual([corrected]);
    expect(dedupeFoods([corrected, off], new Set([corrected]))).toEqual([corrected]);

    await cacheBarcodeFood({ ...corrected, barcode: '0036000291452' }, true, 'account-a');
    const raw = JSON.parse(storage.get('oakawol.barcodeFoods.v1') ?? '{}') as Record<string, { food: Food }>;
    expect(Object.keys(raw)).toEqual(['corrected:account-a:036000291452']);
    expect(Object.values(raw)[0]?.food.barcode).toBe('036000291452');
    expect((await getCachedBarcodeFoods('account-a'))[0]?.barcode).toBe('036000291452');

    const fetchMock = vi.fn(async () => barcodeResponse());
    vi.stubGlobal('fetch', fetchMock);
    const hit = await getFoodByBarcode('0036000291452', undefined, { accountId: 'account-a' });
    expect(hit.macros.calories).toBe(111);
    expect(hit.barcode).toBe('036000291452');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('legacy 13 digit cache entries read as canonical and rewrite canonical', async () => {
    const legacy = food({ barcode: '0036000291452', macros: { calories: 222, protein: 2, carbs: 20, fat: 6 } });
    storage.set('oakawol.barcodeFoods.v1', JSON.stringify({
      'corrected:account-a:0036000291452': { food: legacy, savedAt: Date.now(), corrected: true, accountId: 'account-a' },
      '0036000291452': { food: { ...legacy, macros: { ...legacy.macros, calories: 333 } }, savedAt: Date.now(), corrected: false },
    }));
    expect((await getCachedBarcodeFoods('account-a'))[0]).toMatchObject({ barcode: '036000291452', macros: { calories: 222 } });
    const fetchMock = vi.fn(async () => barcodeResponse());
    vi.stubGlobal('fetch', fetchMock);
    expect((await getFoodByBarcode('036000291452', undefined, { accountId: 'account-a' })).macros.calories).toBe(222);
    expect(fetchMock).not.toHaveBeenCalled();

    await cacheBarcodeFood(food({ barcode: '0036000291452', name: 'Other biscuit' }));
    const raw = JSON.parse(storage.get('oakawol.barcodeFoods.v1') ?? '{}') as Record<string, { food: Food }>;
    expect(Object.keys(raw).sort()).toEqual(['036000291452', 'corrected:account-a:036000291452']);
    expect(Object.values(raw).every(entry => entry.food.barcode === '036000291452')).toBe(true);
  });

  it('corrected pool shows by OFF barcode even when the corrected name misses the query', async () => {
    const corrected = food({ id: 'corrected', name: 'Zebra corrected', completeness: 0.1, macros: { calories: 111, protein: 2, carbs: 20, fat: 6 } });
    const hidden = food({ id: 'hidden', name: 'Zebra hidden', barcode: '8901234567899', completeness: 0.1 });
    await cacheBarcodeFood(corrected, true, 'account-a');
    await cacheBarcodeFood(hidden, true, 'account-a');
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({
        hits: [
          offProduct('8901234567890', 'Biscuit', 250),
          offProduct('8901234567891', 'Biscuit two', 160),
          offProduct('8901234567892', 'Biscuit three', 170),
          offProduct('8901234567893', 'Biscuit four', 180),
          offProduct('8901234567894', 'Biscuit five', 190),
        ],
      }),
    })));
    const results = await searchFoods('biscuit', undefined, 'account-a');
    expect(results.filter(item => item.barcode === '8901234567890')).toHaveLength(1);
    expect(results.find(item => item.barcode === '8901234567890')).toMatchObject({ name: 'Zebra corrected', macros: { calories: 111 } });
    expect(results.some(item => item.barcode === '8901234567899')).toBe(false);

    const otherAccount = await searchFoods('biscuit', undefined, 'account-b');
    expect(otherAccount.find(item => item.barcode === '8901234567890')?.macros.calories).toBe(250);
    expect(otherAccount.some(item => item.name === 'Zebra corrected')).toBe(false);
  });

  it('corrected pool also joins the global OFF results by canonical barcode', async () => {
    const corrected = food({
      id: 'corrected',
      name: 'Zebra corrected',
      barcode: '0036000291452',
      completeness: 0.1,
      macros: { calories: 111, protein: 2, carbs: 20, fat: 6 },
    });
    await cacheBarcodeFood(corrected, true, 'account-a');
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => url.includes('search.openfoodfacts.org')
        ? { hits: [offProduct('8901234567891', 'Biscuit two', 160)] }
        : { products: [offProduct('0036000291452', 'Biscuit', 250)] },
    }));
    vi.stubGlobal('fetch', fetchMock);
    const results = await searchFoods('biscuit', undefined, 'account-a');
    expect(results.filter(item => canonicalBarcode(item.barcode) === '036000291452')).toHaveLength(1);
    expect(results.find(item => canonicalBarcode(item.barcode) === '036000291452')).toMatchObject({
      name: 'Zebra corrected',
      barcode: '036000291452',
      macros: { calories: 111 },
    });
  });

  it('OFF retries network TypeError within three attempts', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce(barcodeResponse());
    vi.stubGlobal('fetch', fetchMock);
    const promise = getFoodByBarcode('8901234567890');
    await vi.advanceTimersByTimeAsync(700);
    await vi.advanceTimersByTimeAsync(1400);
    await expect(promise).resolves.toMatchObject({ name: 'Biscuit' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('OFF retries unreadable JSON and non object JSON within three attempts', async () => {
    vi.useFakeTimers();
    const unreadable = {
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => { throw new SyntaxError('Unexpected token'); },
    };
    const nonObject = {
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ['not', 'an', 'object'],
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(unreadable)
      .mockResolvedValueOnce(nonObject)
      .mockResolvedValueOnce(barcodeResponse());
    vi.stubGlobal('fetch', fetchMock);
    const promise = getFoodByBarcode('8901234567890');
    await vi.advanceTimersByTimeAsync(700);
    await vi.advanceTimersByTimeAsync(1400);
    await expect(promise).resolves.toMatchObject({ name: 'Biscuit' });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    storage.clear();
    const failing = vi.fn(async () => nonObject);
    vi.stubGlobal('fetch', failing);
    const failed = getFoodByBarcode('8901234567890');
    const assertion = expect(failed).rejects.toThrow('Food lookup returned unreadable data. Please try again.');
    await vi.advanceTimersByTimeAsync(700);
    await vi.advanceTimersByTimeAsync(1400);
    await assertion;
    expect(failing).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('OFF honors Retry After seconds and HTTP date up to five seconds', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-21T00:00:00.000Z'));
    const limited = (retryAfter: string) => ({
      ok: false,
      status: 429,
      headers: { get: (name: string) => name === 'Retry-After' ? retryAfter : null },
      json: async () => ({}),
    });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(limited('2'))
      .mockResolvedValueOnce(barcodeResponse());
    vi.stubGlobal('fetch', fetchMock);
    const promise = getFoodByBarcode('8901234567890');
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toMatchObject({ name: 'Biscuit' });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    storage.clear();
    const dateFetch = vi.fn()
      .mockResolvedValueOnce(limited(new Date(Date.now() + 3000).toUTCString()))
      .mockResolvedValueOnce(barcodeResponse());
    vi.stubGlobal('fetch', dateFetch);
    const datePromise = getFoodByBarcode('8901234567890');
    await vi.advanceTimersByTimeAsync(2999);
    expect(dateFetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(datePromise).resolves.toMatchObject({ name: 'Biscuit' });
    expect(dateFetch).toHaveBeenCalledTimes(2);
  });

  it('OFF fails fast when Retry After is above five seconds and aborts during the wait', async () => {
    vi.useFakeTimers();
    const limited = (retryAfter: string) => ({
      ok: false,
      status: 503,
      headers: { get: (name: string) => name === 'Retry-After' ? retryAfter : null },
      json: async () => ({}),
    });
    const fetchMock = vi.fn(async () => limited('6'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(getFoodByBarcode('8901234567890')).rejects.toThrow(
      'Food lookup is temporarily unavailable (503). Please try again.',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    const waitingFetch = vi.fn(async () => limited('5'));
    vi.stubGlobal('fetch', waitingFetch);
    const controller = new AbortController();
    const promise = getFoodByBarcode('8901234567890', controller.signal);
    const assertion = expect(promise).rejects.toThrow('Barcode lookup cancelled.');
    await vi.advanceTimersByTimeAsync(0);
    expect(waitingFetch).toHaveBeenCalledTimes(1);
    controller.abort();
    await assertion;
    expect(waitingFetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('OFF timeout fails fast with one attempt', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_url: string, init: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        const error = new Error('The operation was aborted');
        error.name = 'AbortError';
        reject(error);
      }, { once: true });
    }));
    vi.stubGlobal('fetch', fetchMock);
    const promise = getFoodByBarcode('8901234567890');
    const assertion = expect(promise).rejects.toThrow('Food lookup timed out. Check your connection and try again.');
    await vi.advanceTimersByTimeAsync(15000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('back label scan makes one model call while meal and packet keep fast identity', () => {
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('task: withFastIdentity(front.base64, signal => scanPacketPhotos(');
    expect(log).toContain('task: readingLabel\n        ? (signal: AbortSignal) => scanBarcodeLabelPhoto(base64, barcodeCode, \'image/jpeg\', signal)');
    expect(log).toContain(': withFastIdentity(base64, signal => scanMealPhoto(base64, \'image/jpeg\', hint, signal)),');
    expect(log).not.toContain('withFastIdentity(base64, signal => readingLabel');
    expect(log.match(/withFastIdentity\(/g)).toHaveLength(2);
    expect(log.match(/identifyMealPhoto\(/g)).toHaveLength(1);
  });

  it('widget snapshot carries fiberKnown false for unknown fiber and true when known or empty', () => {
    const baseLog: FoodLog = {
      id: '1', name: 'Dal', serving: '1 bowl', source: 'manual', date: '2026-12-14', meal: 'lunch',
      createdAt: '2026-12-14T08:00:00.000Z',
      macros: { calories: 500, protein: 20, carbs: 60, fat: 15 },
    };
    const unknown = buildWidgetSnapshot({
      logs: [baseLog],
      goals: { ...DEFAULT_GOALS, fiber: 30 },
      profile: DEFAULT_PROFILE,
      date: '2026-12-14',
    });
    expect(unknown.fiberKnown).toBe(false);
    expect(unknown.fiberOver).toBe(false);

    const known = buildWidgetSnapshot({
      logs: [{ ...baseLog, fiber: 37.1 }],
      goals: { ...DEFAULT_GOALS, fiber: 30 },
      profile: DEFAULT_PROFILE,
      date: '2026-12-14',
    });
    expect(known.fiberKnown).toBe(true);
    expect(known.fiberOver).toBe(true);

    const empty = buildWidgetSnapshot({
      logs: [],
      goals: { ...DEFAULT_GOALS, fiber: 30 },
      profile: DEFAULT_PROFILE,
      date: '2026-12-14',
    });
    expect(empty.fiberKnown).toBe(true);
    expect(empty.fiberEaten).toBe(0);

    const summaryDriven = buildWidgetSnapshot({
      logs: [{ ...baseLog, fiber: undefined }],
      goals: { ...DEFAULT_GOALS, fiber: 30 },
      profile: DEFAULT_PROFILE,
      date: '2026-12-14',
      fiberEaten: 0,
      fiberKnown: false,
    });
    expect(summaryDriven).toMatchObject({ fiberKnown: false, fiberEaten: 0, fiberOver: false });

    const widgetSync = read('client/WidgetSync.tsx');
    expect(widgetSync).toContain("fiberKnown: entries.length === 0 || (summary.rows.find(row => row.key === 'fiber_g')?.coveragePct ?? 0) >= 100");
    const android = read('plugins/widget/android/OakawolWidgetProvider.kt');
    expect(android).toContain('!json.has("fiberKnown") || json.optBoolean("fiberKnown", true)');
    expect(android).toContain('"UNKNOWN"');
    const ios = read('plugins/widget/ios/OakawolWidget.swift');
    expect(ios).toContain('var fiberKnown: Bool?');
    expect(ios).toContain('snap.fiberKnown == false ? "UNKNOWN"');
  });
});
