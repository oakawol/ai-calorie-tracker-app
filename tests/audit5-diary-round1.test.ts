import { describe, expect, it } from 'vitest';
import { buildFoodHistory, combineFoods, recordFoodHistory, savedFoodNeedsUpdate } from '../shared/foodHistory';
import { foodSnapshot } from '../src/lib/accountData';
import type { Food, FoodLog } from '../shared/types';

const at = '2026-12-25T07:00:00.000Z';
const pack = (): Food => ({
  id: 'pack', name: 'Oats', serving: '100 g', servingGrams: 100, source: 'ai_scan',
  macros: { calories: 380, protein: 13, carbs: 67, fat: 7 },
  ingredientsText: 'Rolled oats', packSizesG: [400, 1000, 2500],
});
describe('audit round 1: package details survive diary paths', () => {
  it('retains and detaches package details when a scanned meal is logged or saved', () => {
    const original = pack();
    const snapshot = foodSnapshot(original);
    expect(snapshot).toMatchObject({ ingredientsText: 'Rolled oats', packSizesG: [400, 1000, 2500] });
    original.packSizesG!.push(5000);
    expect(snapshot.packSizesG).toEqual([400, 1000, 2500]);
  });

  it('retains label details through recent history recording and hydration', () => {
    const original = pack();
    const log: FoodLog = { ...foodSnapshot(original), id: 'meal', date: '2026-12-25', meal: 'breakfast', createdAt: at };
    const recent = recordFoodHistory([], log, at);
    expect(recent[0]).toMatchObject({ ingredientsText: 'Rolled oats', packSizesG: [400, 1000, 2500] });
    expect(buildFoodHistory([log], recent)).toEqual(recent);
    log.packSizesG!.push(5000);
    expect(recent[0]!.packSizesG).toEqual([400, 1000, 2500]);
  });

  it('retains single saved package metadata but never claims a combined meal has these package sizes', () => {
    const original = pack();
    const combined = combineFoods('Oats', [original]);
    expect(combined).toMatchObject({ ingredientsText: 'Rolled oats', packSizesG: [400, 1000, 2500] });
    original.packSizesG!.push(5000);
    expect(combined.packSizesG).toEqual([400, 1000, 2500]);
    expect(combineFoods('Oats and oats', [original, pack()]).packSizesG).toBeUndefined();
  });

  it('recognizes newer label information even if the macro identity did not change', () => {
    const original = pack();
    expect(savedFoodNeedsUpdate(original, { ...original })).toBe(false);
    expect(savedFoodNeedsUpdate(original, { ...original, ingredientsText: 'Wholegrain oats' })).toBe(true);
    expect(savedFoodNeedsUpdate(original, { ...original, packSizesG: [400, 1000] })).toBe(true);
  });
});
