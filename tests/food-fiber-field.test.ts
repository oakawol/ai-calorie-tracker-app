import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { microSummary } from '../shared/microSummary';
import { buildVoiceParsePrompt } from '../shared/voiceMeal';
import { getBundledIndianFoods, searchIndianFoods } from '../src/services/indianFoods';
import { AI_MEAL_PROMPT } from '../src/services/aiMealScanner';
import type { FoodLog } from '../shared/types';

const screen = readFileSync('client/screens/LogScreen.tsx', 'utf8');

describe('food confirm fiber and sugar fields', () => {
  it('shows all six editable numbers in the confirm grid', () => {
    expect(screen).toContain("(['calories', 'protein', 'carbs', 'fat', 'fiber', 'sugar'] as const)");
    expect(screen).toContain("fiber: 'Fiber (g)', sugar: 'Sugar (g)'");
    expect(screen).toContain('C.green, C.pink');
    expect(screen).toContain('Every number is editable. Quantity changes recalculate instantly.');
  });

  it('scales fiber and sugar with quantity and keeps unknown blank', () => {
    expect(screen).toContain("fiber: extras.fiber === undefined ? '' : String(Math.round(extras.fiber * Math.max(0.01, mult) * 10) / 10)");
    expect(screen).toContain("sugar: extras.sugar === undefined ? '' : String(Math.round(extras.sugar * Math.max(0.01, mult) * 10) / 10)");
    expect(screen).toContain("setBaseExtras(prev => ({ ...prev, [key]: undefined }))");
    expect(screen).toContain("setBaseExtras(prev => ({ ...prev, [key]: value / Math.max(0.01, multiplier) }))");
  });

  it('saves edited fiber and sugar into diary totals without stale values', () => {
    expect(screen).toContain('const fiber = baseExtras.fiber === undefined ? undefined : Math.round(baseExtras.fiber * multiplier * 10) / 10;');
    expect(screen).toContain('if (fiber !== undefined) micronutrients.fiber_g = fiber;');
    expect(screen).toContain('recalculatedPer100g(scaled, { fiber, sugar, sodiumMg, saturatedFat }, finalGrams)');
    const entry: FoodLog = {
      id: 'shake', name: 'Jhatva Shake', serving: '1.5 × 1 glass (1.5 serving)', source: 'manual',
      macros: { calories: 779, protein: 42, carbs: 67, fat: 39 }, fiber: 45, sugar: 27,
      date: '2026-12-16', meal: 'dinner', createdAt: '2026-12-16T15:00:00.000Z',
    };
    const summary = microSummary([entry], []);
    expect(summary.fiberG).toBe(45);
    expect(summary.sugarG).toBe(27);
  });

  it('carries fiber and sugar from AI voice text and correction estimates', () => {
    expect(screen).toContain('openPreview(foodFromEstimate(estimate, {}), undefined, false, target)');
    expect(readFileSync('shared/scannerFood.ts', 'utf8')).toContain('keepOptional && estimate.fiber_g !== undefined ? { fiber: estimate.fiber_g }');
    expect(readFileSync('shared/scannerFood.ts', 'utf8')).toContain('keepOptional && estimate.sugar_g !== undefined ? { sugar: estimate.sugar_g }');
    expect(screen).toContain('ingredients: next.ingredients');
  });
});


describe('fiber and sugar generation', () => {
  it('requires structured fiber and sugar in voice text correction and ordinary photo prompts', () => {
    expect(buildVoiceParsePrompt('chia seeds')).toContain('"fiber_g":0,"sugar_g":0');
    expect(buildVoiceParsePrompt('chia seeds')).toContain('one ingredient object for every distinct food');
    expect(buildVoiceParsePrompt('chia seeds')).toContain('Never use fake zero for unknown');
    expect(AI_MEAL_PROMPT).toContain('estimate fiber_g and sugar_g for every ingredient');
    expect(AI_MEAL_PROMPT).toContain('front pack photo with food_type packet and unknown pack weight');
  });

  it('finds chia seeds with real fiber and sugar and scales totals', () => {
    const chia = searchIndianFoods('chia seeds', getBundledIndianFoods(), [], 5)[0]!;
    expect(chia.name).toBe('Chia Seeds');
    expect(chia.servingGrams).toBe(12);
    expect(chia.fiber).toBe(4);
    expect(chia.sugar).toBeUndefined();
    const entry: FoodLog = {
      id: 'chia', name: chia.name, serving: '2 × 1 tablespoon (~12 g) (2 serving)', source: 'search',
      macros: { calories: 116, protein: 4, carbs: 10, fat: 7.4 }, fiber: 8, sugar: 0,
      date: '2026-12-16', meal: 'breakfast', createdAt: '2026-12-16T10:00:00.000Z',
    };
    const summary = microSummary([entry], getBundledIndianFoods());
    expect(summary.fiberG).toBe(8);
    expect(summary.sugarG).toBe(0);
    expect(summary.rows.find(row => row.key === 'sugar_g')?.known).toBe(true);
  });
});
