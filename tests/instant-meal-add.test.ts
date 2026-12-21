import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  isDuplicateMealAdd,
  makeMealAddStatus,
  mealAddFingerprint,
  mealAddRetryDelayMs,
  mealAddStatusMessage,
} from '../shared/instantMealAdd';
import type { Food } from '../shared/types';

const chia: Food = {
  id: 'chia',
  name: 'Chia seeds',
  serving: '1 serving',
  source: 'search',
  macros: { calories: 138, protein: 5, carbs: 12, fat: 9 },
  fiber: 10,
  sugar: 0,
};

describe('instant meal add', () => {
  it('guards the same physical tap for every meal without blocking a later serving', () => {
    for (const meal of ['breakfast', 'lunch', 'snack', 'dinner'] as const) {
      const fingerprint = mealAddFingerprint(chia, meal, '2026-12-16');
      const previous = { fingerprint, logId: 'log-1', at: 10_000 };
      expect(isDuplicateMealAdd(previous, fingerprint, 10_001)).toBe(true);
      expect(isDuplicateMealAdd(previous, fingerprint, 11_200)).toBe(true);
      expect(isDuplicateMealAdd(previous, fingerprint, 11_201)).toBe(false);
    }
  });

  it('treats another meal date portion or nutrition value as a different add', () => {
    const base = mealAddFingerprint(chia, 'breakfast', '2026-12-16');
    expect(mealAddFingerprint(chia, 'lunch', '2026-12-16')).not.toBe(base);
    expect(mealAddFingerprint(chia, 'breakfast', '2026-12-15')).not.toBe(base);
    expect(mealAddFingerprint({ ...chia, serving: '2 serving' }, 'breakfast', '2026-12-16')).not.toBe(base);
    expect(mealAddFingerprint({ ...chia, fiber: 11 }, 'breakfast', '2026-12-16')).not.toBe(base);
  });

  it('uses the exact approved status copy', () => {
    expect(mealAddStatusMessage('saving')).toBe('Saving in background');
    expect(mealAddStatusMessage('saved')).toBe('Saved  ✓');
    expect(mealAddStatusMessage('offline')).toBe('Offline. Queued to retry');
    expect(mealAddStatusMessage('failed')).toBe('Save failed');
    expect(makeMealAddStatus('saved', 'log-1', 'dinner', '2026-12-16', 'Chia seeds', 123)).toEqual({
      state: 'saved',
      logId: 'log-1',
      meal: 'dinner',
      date: '2026-12-16',
      foodName: 'Chia seeds',
      message: 'Saved  ✓',
      updatedAt: 123,
    });
  });

  it('retries cloud saving with bounded backoff', () => {
    expect([0, 1, 2, 3, 4, 5, 20].map(mealAddRetryDelayMs)).toEqual([
      2_000,
      4_000,
      8_000,
      16_000,
      32_000,
      60_000,
      60_000,
    ]);
  });

  it('applies food before phone storage and keeps failure rollback explicit', () => {
    const store = readFileSync('src/store.tsx', 'utf8');
    const addStart = store.indexOf('async addFood(rawFood, meal');
    const addEnd = store.indexOf('async deleteFood', addStart);
    const addFood = store.slice(addStart, addEnd);
    const mutateStart = store.indexOf('async function mutate');
    const mutateEnd = store.indexOf('function cleanupOrphanPhotos', mutateStart);
    const mutate = store.slice(mutateStart, mutateEnd);
    expect(mutate.indexOf('apply(next)')).toBeGreaterThan(-1);
    expect(mutate.indexOf('apply(next)')).toBeLessThan(mutate.indexOf('persist(dataToPersist'));
    expect(addFood).toContain('mutate applies the next diary synchronously');
    expect(addFood).toContain('hapticStrongSelection');
    expect(addFood).toContain('isDuplicateMealAdd');
    expect(store).toContain("makeMealAddStatus('offline'");
    expect(store).toContain('Could not save. Food removed. Totals restored.');
    expect(store).toContain('mealAddRetryDelayMs');
  });

  it('shows the approved status pill highlight and Add one action in Nutrition', () => {
    const screen = readFileSync('client/screens/LogScreen.tsx', 'utf8');
    expect(screen).toContain('MealAddStatusPill');
    expect(screen).toContain('>Add</Text>');
    expect(screen).toContain("accessibilityLabel={'Add ' + m.label}");
    expect(screen).toContain("title={editingLog ? 'Save changes' : '+ Add one to ' + mealLabel(confirmMeal)}");
    expect(screen).toContain('n.mealAddStatus?.logId === entry.id');
    expect(screen).toContain('Could not save');
    expect(screen).toContain('Food removed. Totals restored.');
    expect(screen).not.toContain('await resolvePhoto(item);\n              await saveBarcodeCorrection();\n              await n.addFood');
  });
});
