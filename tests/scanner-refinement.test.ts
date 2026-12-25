import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  loggedMealUnchanged,
  refinedMultiplier,
  refinementDraftEdited,
  refinementNutritionEdited,
  scaledRefinedFood,
} from '../shared/scannerRefinement';
import { mergeFoodLogUpdate } from '../shared/chatActions';
import type { Food } from '../shared/types';

const fast: Food = {
  id: 'fast',
  name: 'Dal roti',
  serving: '1 plate (350 g)',
  servingGrams: 350,
  macros: { calories: 420, protein: 14, carbs: 60, fat: 12 },
  fiber: 8,
  source: 'ai_scan',
  image: 'data:image/jpeg;base64,photo',
};
const luna: Food = {
  id: 'luna',
  name: 'Dal roti',
  serving: '1 plate (400 g)',
  servingGrams: 400,
  macros: { calories: 667, protein: 22, carbs: 92, fat: 20 },
  source: 'ai_scan',
};

describe('background Luna refinement', () => {
  it('quantity only change is not a nutrition edit', () => {
    expect(refinementNutritionEdited(fast, {
      name: fast.name,
      baseMacros: fast.macros,
      fiber: fast.fiber,
      cookingStyle: 'normal',
    })).toBe(false);
  });

  it('protects incomplete numeric drafts while the last valid numbers remain unchanged', () => {
    const expected = { protein: '14', fiber: '8', sugar: '' };
    for (const protein of ['', '.', '14.', '14.0', '14..5']) {
      expect(refinementDraftEdited({ ...expected, protein }, expected, '350', 350)).toBe(true);
    }
    expect(refinementDraftEdited({ ...expected, fiber: '.' }, expected, '350', 350)).toBe(true);
    for (const draft of ['', '.', '350.', '350,', '5001']) {
      expect(refinementDraftEdited(expected, expected, draft, 350)).toBe(true);
    }
  });

  it('accepts a completed quantity change including a rounded unit conversion', () => {
    const expected = { protein: '4.7', fiber: '2.667', sugar: '' };
    expect(refinementDraftEdited({ ...expected }, expected, '0.3333', 1 / 3)).toBe(false);
  });

  it('typed macro name or cooking style blocks refinement', () => {
    const base = { name: fast.name, baseMacros: fast.macros, fiber: fast.fiber, cookingStyle: 'normal' };
    expect(refinementNutritionEdited(fast, { ...base, baseMacros: { ...fast.macros, calories: 500 } })).toBe(true);
    expect(refinementNutritionEdited(fast, { ...base, name: 'My dal' })).toBe(true);
    expect(refinementNutritionEdited(fast, { ...base, cookingStyle: 'moreOil' })).toBe(true);
    expect(refinementNutritionEdited(fast, { ...base, fiber: undefined })).toBe(true);
  });

  it('keeps the gram portion the user chose', () => {
    // User logged the fast 350 g plate. Luna read 400 g.
    // Multiplier 350/400 keeps 350 g with Luna numbers.
    expect(refinedMultiplier(fast, luna, 1)).toBeCloseTo(0.875);
    const scaled = scaledRefinedFood(fast, luna, refinedMultiplier(fast, luna, 1));
    expect(scaled.servingGrams).toBe(350);
    expect(scaled.macros.calories).toBe(Math.round(667 * 0.875));
    expect(scaled.id).toBe('fast');
    expect(scaled.image).toBe(fast.image);
    expect(scaled.serving).toBe(fast.serving);
  });

  it('unknown stays unknown and logged edit is detected', () => {
    const scaled = scaledRefinedFood(fast, luna, 2);
    expect(scaled.fiber).toBeUndefined();
    expect(scaled.macros.calories).toBe(1334);
    expect(loggedMealUnchanged(fast, { ...fast })).toBe(true);
    expect(loggedMealUnchanged(fast, { ...fast, macros: { ...fast.macros, calories: 999 } })).toBe(false);
    expect(loggedMealUnchanged(fast, { ...fast, name: 'Edited' })).toBe(false);
  });

  it('keeps the selected grams when a scanner only provides serving text', () => {
    const first = { ...fast, servingGrams: undefined };
    const next = { ...luna, servingGrams: undefined };
    const mult = refinedMultiplier(first, next, 0.5);
    expect(mult).toBeCloseTo(175 / 400);
    expect(scaledRefinedFood(first, next, mult).servingGrams).toBe(175);
    expect(scaledRefinedFood(fast, { ...next, serving: '1 plate' }, 1).servingGrams).toBe(350);
  });

  it('does not overwrite later changes to portion or water', () => {
    expect(loggedMealUnchanged(fast, { ...fast, servingGrams: 300 })).toBe(false);
    expect(loggedMealUnchanged(fast, { ...fast, quantity: 'half' })).toBe(false);
    expect(loggedMealUnchanged(fast, { ...fast, waterMl: 80 })).toBe(false);
    expect(loggedMealUnchanged(fast, { ...fast, favorite: true, photoId: 'uploaded' })).toBe(true);
  });

  it('clears obsolete nutrition metadata when the diary merges a refined estimate', () => {
    const log = {
      ...fast, date: '2026-01-01', meal: 'lunch' as const, createdAt: '2026-01-01T12:00:00Z',
      missingNutrients: ['sugar'], nutritionPer100g: fast.macros,
    };
    const patch = scaledRefinedFood(log, { ...luna, sugar: 4 }, 0.875);
    const saved = mergeFoodLogUpdate(log, patch);
    expect(saved.missingNutrients).toBeUndefined();
    expect(saved.nutritionPer100g).toBeUndefined();
    expect(saved.sugar).toBe(3.5);
    expect(saved.id).toBe(log.id);
  });

  it('client polls refinement and server keeps Luna alive', () => {
    const root = path.resolve(__dirname, '..');
    const scanner = fs.readFileSync(path.join(root, 'src/services/aiMealScanner.ts'), 'utf8');
    const logScreen = fs.readFileSync(path.join(root, 'client/screens/LogScreen.tsx'), 'utf8');
    const server = fs.readFileSync(path.join(root, 'server/calorie-api/server.mjs'), 'utf8');
    expect(scanner).toContain('backgroundRefine: true');
    expect(scanner).toContain("'/scanner/photo/refinement'");
    expect(logScreen).toContain('startScannerRefinement');
    expect(logScreen).toContain('refinementNutritionEdited');
    expect(logScreen).toContain('loggedMealUnchanged');
    expect(server).toContain('meal scan refinement started');
    expect(server).toContain("url.pathname === '/scanner/photo/refinement'");
    expect(server).toContain('context?.keepAlive');
    // Packet exact and printed label never refine.
    expect(server).toContain("(fastType === 'home_meal' || fastType === 'mixed')");
  });
});

describe('refinement record ownership and logged portions', () => {
  it('retains the portion label after a different estimate arrives', () => {
    const saved = { ...fast, quantity: 'half' };
    const refined = { ...luna, quantity: 'one plate' };
    expect(scaledRefinedFood(saved, refined, 0.5).quantity).toBe('half');
    expect(scaledRefinedFood(fast, refined, 0.5).quantity).toBeUndefined();
  });
  it('rechecks the current map record after asynchronous poll and meal write', () => {
    const logScreen = fs.readFileSync(path.join(path.resolve(__dirname, '..'), 'client/screens/LogScreen.tsx'), 'utf8');
    expect(logScreen).toContain('const current = () => accountOwnerRef.current === owner && scannerRefinementsRef.current.get(item.id) === record;');
    expect(logScreen).toMatch(/const result = await pollMealPhotoRefinement\(refinementId\);\s+if \(!current\(\) \|\| Date.now\(\) >= deadline\) return;/);
    expect(logScreen).toMatch(/log = await record.adding.promise;.*\n\s+if \(!current\(\)\) return;/);
  });
});
