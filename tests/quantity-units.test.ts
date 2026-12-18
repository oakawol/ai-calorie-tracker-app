import { describe, expect, it } from 'vitest';
import { approxQuantityGrams, quantityBase, quantityForMultiplier, quantityMultiplier } from '../shared/quantityUnits';
import type { Food } from '../shared/types';

const momos: Food = {
  id: 'momos', name: 'Paneer momos', serving: '1 plate', source: 'ai_scan',
  macros: { calories: 420, protein: 16, carbs: 48, fat: 18 },
  ingredients: [
    { name: 'Momo dough', quantity: '120 g', source: 'test', estimated_calories: 210, protein_g: 5, carbs_g: 42, fat_g: 2 },
    { name: 'Paneer filling', quantity: '120 g', source: 'test', estimated_calories: 210, protein_g: 11, carbs_g: 6, fat_g: 16 },
  ],
};

describe('quantity units', () => {
  it('derives plate grams from ingredients and opens in grams', () => {
    const base = quantityBase(momos);
    expect(base.grams).toBe(240);
    expect(base.plates).toBe(1);
    expect(quantityForMultiplier('gram', 1, base)).toBe(240);
    expect(quantityMultiplier('gram', 120, base)).toBe(0.5);
    expect(approxQuantityGrams(0.5, base)).toBe(120);
  });

  it('keeps piece count separate from one plate', () => {
    const base = quantityBase({ ...momos, serving: '1 plate (8 pieces)' });
    expect(base.pieces).toBe(8);
    expect(quantityMultiplier('piece', 4, base)).toBe(0.5);
    expect(quantityForMultiplier('piece', 0.5, base)).toBe(4);
  });
});
