import { describe, expect, it } from 'vitest';
import { diaryValuesEqual } from '../shared/diaryMerge';
import { buildFoodHistory, foodHistoryKey, recordFoodHistory } from '../shared/foodHistory';
import type { Food, FoodHistoryEntry, FoodLog } from '../shared/types';
import { getBundledIndianFoods } from '../src/services/indianFoods';
import { searchIndianFoods } from '../src/utils/foodSearch';

const food: Food = {
  id: 'paneer-bowl', foodId: 'paneer-bowl', name: 'Paneer Bowl', serving: '1 bowl',
  source: 'manual', macros: { calories: 320, protein: 18, carbs: 12, fat: 22 },
};
const other: Food = {
  id: 'dal-bowl', foodId: 'dal-bowl', name: 'Dal Bowl', serving: '1 bowl',
  source: 'manual', macros: { calories: 240, protein: 11, carbs: 32, fat: 7 },
};

describe('round 5 food search caches', () => {
  it('returns the same ranking for a repeated query', () => {
    const foods = getBundledIndianFoods();
    const first = searchIndianFoods('paneer sabzi', foods, [], 20).map(item => item.id);
    searchIndianFoods('aloo sabzi', foods, [], 20);
    searchIndianFoods('daal chawal', foods, [], 20);
    const repeat = searchIndianFoods('paneer sabzi', foods, [], 20).map(item => item.id);
    expect(first.length).toBeGreaterThan(0);
    expect(repeat).toEqual(first);
  }, 60000);

  it('returns the same ranking when typing prefixes repeat', () => {
    const foods = getBundledIndianFoods();
    const query = 'paneer sabzi';
    const prefixes = Array.from({ length: query.length }, (_, index) => query.slice(0, index + 1));
    const first = prefixes.map(prefix => searchIndianFoods(prefix, foods, [], 20).map(item => item.id));
    const repeat = prefixes.map(prefix => searchIndianFoods(prefix, foods, [], 20).map(item => item.id));
    expect(repeat).toEqual(first);
    expect(first[first.length - 1]?.length).toBeGreaterThan(0);
  }, 60000);

  it('returns the same ranking for one letter terms', () => {
    const foods = getBundledIndianFoods();
    for (const query of ['p', 'paneer s', 'p sabzi']) {
      const first = searchIndianFoods(query, foods, [], 20).map(item => item.id);
      const repeat = searchIndianFoods(query, foods, [], 20).map(item => item.id);
      expect(repeat, query).toEqual(first);
    }
  }, 60000);
});

describe('round 5 food history identity', () => {
  it('matches a snapshot entry by its history id without a duplicate', () => {
    const history = recordFoodHistory(recordFoodHistory([], other, '2026-12-18T08:00:00.000Z'), food, '2026-12-19T08:00:00.000Z');
    expect(history[0]?.id).toBe(foodHistoryKey(food));
    const next = recordFoodHistory(history, food, '2026-12-20T08:00:00.000Z');
    expect(next).toHaveLength(2);
    expect(next[0]?.id).toBe(foodHistoryKey(food));
    expect(next[0]?.logCount).toBe(2);
  });

  it('falls back to recomputing the key for legacy entries', () => {
    const legacy: FoodHistoryEntry = {
      ...food, id: 'legacy-row-1', lastLoggedAt: '2026-12-19T08:00:00.000Z', logCount: 4,
    };
    const next = recordFoodHistory([legacy], food, '2026-12-20T08:00:00.000Z');
    expect(next).toHaveLength(1);
    expect(next[0]?.id).toBe(foodHistoryKey(food));
    expect(next[0]?.logCount).toBe(5);
    const built = buildFoodHistory([], [legacy]);
    expect(built).toHaveLength(1);
    expect(built[0]?.id).toBe(foodHistoryKey(food));
    expect(built[0]?.logCount).toBe(4);
  });

  it('counts repeat logs of one food once per log in a build', () => {
    const logs: FoodLog[] = Array.from({ length: 30 }, (_, index) => ({
      ...(index % 2 ? other : food),
      id: `log-${index}`,
      date: '2026-12-20',
      meal: 'lunch' as const,
      createdAt: new Date(Date.UTC(2026, 11, 1) + index * 3600000).toISOString(),
    }));
    const built = buildFoodHistory(logs);
    expect(built).toHaveLength(2);
    expect(built.map(entry => entry.logCount).sort()).toEqual([15, 15]);
    expect(buildFoodHistory(logs, built)).toEqual(built);
  });
});

describe('round 5 diary equality', () => {
  it('keeps the stable meaning for field order and missing fields', () => {
    expect(diaryValuesEqual({ a: 1, b: { c: 2 } }, { b: { c: 2 }, a: 1 })).toBe(true);
    expect(diaryValuesEqual({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(diaryValuesEqual({ a: 1 }, { a: 2 })).toBe(false);
    expect(diaryValuesEqual([1, [2, 3]], [1, [2, 3]])).toBe(true);
    expect(diaryValuesEqual([1, [2, 3]], [1, [2, 4]])).toBe(false);
  });

  it('keeps the stable meaning for values JSON cannot hold', () => {
    expect(diaryValuesEqual({ a: Number.NaN }, { a: null })).toBe(true);
    expect(diaryValuesEqual([undefined], [null])).toBe(false);
    const sparse: unknown[] = [];
    sparse.length = 1;
    expect(diaryValuesEqual(sparse, [undefined])).toBe(false);
    expect(diaryValuesEqual(sparse, [])).toBe(true);
  });
});
