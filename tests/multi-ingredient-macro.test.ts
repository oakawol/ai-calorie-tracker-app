import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
}));
vi.mock('../src/lib/oracleAuth', () => ({ oracleScannerRequest: vi.fn() }));

import { combineFoods, recordFoodHistory } from '../shared/foodHistory';
import { ingredientTotals, scaleIngredientEstimates } from '../shared/ingredientEstimate';
import { microSummary } from '../shared/microSummary';
import { referenceVoiceMeal } from '../shared/voiceMeal';
import { validateEstimate } from '../src/services/aiMealScanner';
import type { Food, FoodLog } from '../shared/types';

const exact = referenceVoiceMeal('100gm paneer and 3 banana')!;

describe('multi ingredient macro validation', () => {
  it('accepts the exact total and keeps paneer sugar unknown', () => {
    const result = validateEstimate(exact, { requireIngredients: true });
    expect(result.estimated_calories).toBe(580);
    expect(result.protein_g).toBe(22.2);
    expect(result.carbs_g).toBe(81.9);
    expect(result.fat_g).toBe(22);
    expect(result.fiber_g).toBe(9.3);
    expect(result.sugar_g).toBeUndefined();
    expect(result.unknown_nutrients).toEqual(['sugar']);
    expect(ingredientTotals(result.ingredients!).known_sugar_g).toBe(43.2);
  });

  it('repairs the old one banana total from two ingredient cards', () => {
    const result = validateEstimate({
      ...exact,
      estimated_calories: 394,
      protein_g: 21.5,
      carbs_g: 35.8,
      fat_g: 18,
      fiber_g: 8,
      sugar_g: 19.5,
      confidence: 'high',
    }, { requireIngredients: true });
    expect(result.estimated_calories).toBe(580);
    expect(result.protein_g).toBe(22.2);
    expect(result.carbs_g).toBe(81.9);
    expect(result.confidence).toBe('medium');
  });

  it('accepts model cards with missing source and invalid optional nutrients', () => {
    const result = validateEstimate({
      ...exact,
      ingredients: exact.ingredients!.map(item => ({
        ...item,
        quantity: '',
        source: '',
        fiber_g: item.carbs_g + 10,
        sugar_g: item.carbs_g + 10,
      })),
    }, { requireIngredients: true });
    expect(result.ingredients?.[0]?.quantity).toBe('1 serving');
    expect(result.ingredients?.[0]?.source).toBe('AI estimate');
    expect(result.fiber_g).toBeUndefined();
    expect(result.sugar_g).toBeUndefined();
    expect(result.unknown_nutrients).toEqual(['fiber', 'sugar']);
  });

  it('accepts a server searched packet without ingredient cards', () => {
    const result = validateEstimate({
      food_name: 'Kurkure Jowar Puffs Chatpata Masala',
      brand: 'Kurkure',
      product_variant: 'Chatpata Masala',
      price_inr: 20,
      serving_description: '1 pack (56.2 g)',
      serving_grams: 56.2,
      pack_weight_grams: 56.2,
      estimated_calories: 292,
      protein_g: 3.8,
      carbs_g: 33.3,
      fat_g: 16,
      sugar_g: 1.9,
      sodium_mg: 362,
      saturated_fat_g: 3.5,
      source_badges: ['front', 'web_search', 'unknown'],
      confidence: 'high',
    }, { requireIngredients: true, origin: 'server', kind: 'photo' });
    expect(result.pack_weight_grams).toBe(56.2);
    expect(result.source_badges).toContain('web_search');
    expect(result.ingredients).toBeUndefined();
  });

  it('repairs missing cards and gross calorie math errors', () => {
    const { ingredients: _ingredients, ...withoutCards } = exact;
    expect(validateEstimate(withoutCards, { requireIngredients: true }).ingredients).toHaveLength(1);
    const repaired = validateEstimate({
      ...exact,
      ingredients: exact.ingredients!.map((item, index) => index === 0
        ? { ...item, estimated_calories: 900 }
        : item),
      estimated_calories: 1215,
    }, { requireIngredients: true });
    expect(repaired.estimated_calories).toBe(580);
  });

  it('scales ingredient quantity and nutrition together', () => {
    const scaled = scaleIngredientEstimates(exact.ingredients, 2)!;
    expect(scaled[0]).toMatchObject({ quantity: '200 g', estimated_calories: 530, protein_g: 36.6 });
    expect(scaled[1]).toMatchObject({ quantity: '6 medium', estimated_calories: 630, sugar_g: 86.4 });
    expect(ingredientTotals(scaled)).toMatchObject({
      estimated_calories: 1160,
      protein_g: 44.4,
      carbs_g: 163.8,
      fat_g: 44,
      fiber_g: 18.6,
      known_sugar_g: 86.4,
      unknown_nutrients: ['sugar'],
    });
  });

  it('preserves cards in history and saved routine combinations', () => {
    const food: Food = {
      id: 'paneer-banana',
      name: exact.food_name,
      serving: exact.serving_description,
      source: 'ai_scan',
      transcript: exact.transcript,
      fiber: exact.fiber_g,
      ingredients: exact.ingredients,
      missingNutrients: ['sugar'],
      macros: {
        calories: exact.estimated_calories,
        protein: exact.protein_g,
        carbs: exact.carbs_g,
        fat: exact.fat_g,
      },
    };
    const history = recordFoodHistory([], food, '2026-12-16T18:30:00.000Z');
    expect(history[0]?.ingredients).toEqual(exact.ingredients);
    expect(history[0]?.transcript).toBe('100gm paneer and 3 banana');

    const combined = combineFoods('Paneer banana meal', [food]);
    expect(combined.ingredients).toEqual(exact.ingredients);
    expect(combined.fiber).toBe(9.3);
    expect(combined.sugar).toBeUndefined();
    expect(combined.missingNutrients).toContain('sugar');
  });

  it('does not fill unknown sugar from catalogue micronutrients', () => {
    const entry: FoodLog = {
      id: 'paneer-banana-log',
      name: exact.food_name,
      serving: `1 × ${exact.serving_description} (1 serving)`,
      source: 'ai_scan',
      transcript: exact.transcript,
      fiber: exact.fiber_g,
      ingredients: exact.ingredients,
      missingNutrients: ['sugar'],
      macros: {
        calories: exact.estimated_calories,
        protein: exact.protein_g,
        carbs: exact.carbs_g,
        fat: exact.fat_g,
      },
      date: '2026-12-16',
      meal: 'snack',
      createdAt: '2026-12-16T18:30:00.000Z',
    };
    const summary = microSummary([entry], []);
    expect(summary.fiberG).toBe(9.3);
    expect(summary.rows.find(row => row.key === 'sugar_g')?.known).toBe(false);
  });

  it('shows the approved cards and checked total in both themes through shared layout', () => {
    const component = readFileSync('client/IngredientBreakdown.tsx', 'utf8');
    const screen = readFileSync('client/screens/LogScreen.tsx', 'utf8');
    const voiceCard = readFileSync('client/VoiceMealCard.tsx', 'utf8');
    expect(component).toContain('Check ingredients');
    expect(component).not.toContain("'1 Parse', '2 Breakdown', '3 Validate'");
    expect(component).toContain('Correct total · estimate');
    expect(component).toContain('✓ Totals and macro math checked');
    expect(component).toContain('Sugar {item.sugar_g === undefined');
    expect(component).toContain('useAppTheme');
    expect(screen).toContain('<IngredientBreakdown');
    expect(screen).toContain('ingredients: exactUntouched ? food.ingredients : scaleIngredientEstimates(food.ingredients, multiplier)');
    expect(voiceCard).toContain("foodFromScannerEstimate(result, { kind: 'voice' })");
    expect(voiceCard).toContain('<IngredientBreakdown');
    expect(readFileSync('shared/scannerFood.ts', 'utf8')).toContain('isMixed || isHomeMeal || (!needsPackWeight && !searchedPacket)');
    expect(readFileSync('shared/scannerFood.ts', 'utf8')).toContain('keepOptional && estimate.sugar_g !== undefined');
  });
});


describe('scanner field repair', () => {
  it('accepts numeric strings and missing confidence serving and cards', () => {
    const result = validateEstimate({
      food_name: 'Dal and rice',
      estimated_calories: '520 kcal',
      protein_g: '18 g',
      carbs_g: '82 g',
      fat_g: '12 g',
    }, { requireIngredients: true });
    expect(result.estimated_calories).toBe(520);
    expect(result.serving_description).toBe('1 serving');
    expect(result.confidence).toBe('medium');
    expect(result.ingredients).toHaveLength(1);
  });
});
