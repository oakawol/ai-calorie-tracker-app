import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  loggedMealUnchanged,
  refinedMultiplier,
  refinementNutritionEdited,
  scaledRefinedFood,
} from '../shared/scannerRefinement';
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
