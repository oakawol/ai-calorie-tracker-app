import { describe, expect, it } from 'vitest';
import { openFoodFactsCandidate } from '../shared/packetSearch';
import { normalizeProduct } from '../shared/normalizeFood';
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

describe('label quantities in the diary preview', () => {
  const servingBase = (serving: string) => quantityBase({ ...momos, ingredients: undefined, serving });

  it('counts all packs when the count per pack is in parentheses', () => {
    const base = servingBase('2 packs (6 pieces each)');
    expect(base.pieces).toBe(12);
    expect(quantityMultiplier('piece', 6, base)).toBe(0.5);
    expect(servingBase('2 packs (6 pieces)').pieces).toBe(6);
  });

  it('distinguishes a piece weight from a whole serving weight', () => {
    expect(servingBase('2 eggs (50 g per egg)')).toMatchObject({ grams: 100, pieces: 2 });
    expect(servingBase('3 slices (25 g/slice)').grams).toBe(75);
    expect(servingBase('2 cookies (30 g per serving)').grams).toBe(30);
    expect(servingBase('2 cookies (30 g/serving)').grams).toBe(30);
    expect(servingBase('6-pack, 30 g per serving').grams).toBe(30);
    expect(servingBase('2 servings (30 g per serving)').grams).toBe(60);
    expect(servingBase('2 x 1 cookie (15 g each)').grams).toBe(30);
    expect(servingBase('2 x 1 cookie (30 g)').grams).toBe(30);
  });

  it('does not use the upper end of a count range as the piece count', () => {
    expect(servingBase('2–3 cookies (15 g each)')).toMatchObject({ grams: null, pieces: null });
    expect(servingBase('2–3 cookies (40 g)')).toMatchObject({ grams: 40, pieces: null });
    expect(servingBase('2–3 × 15 g').grams).toBeNull();
    expect(servingBase('15 g × 2–3').grams).toBeNull();
    expect(servingBase('2–3-pack (15 g each)')).toMatchObject({ grams: null, pieces: null });
    expect(servingBase('2–3 packs (6 pieces each)').pieces).toBeNull();
  });

  it('agrees on structured piece counts in barcode and packet search results', () => {
    const product = {
      code: '00938669', product_name: 'Oat Bread', brands: 'Example', quantity: '200 g',
      serving_quantity: 2, serving_quantity_unit: 'slices', serving_size: '25 g per slice',
      nutriments: {
        'energy-kcal_100g': 250, proteins_100g: 8, carbohydrates_100g: 45, fat_100g: 4,
        'energy-kcal_serving': 125, proteins_serving: 4, carbohydrates_serving: 22.5, fat_serving: 2,
      },
    };
    expect(normalizeProduct(product)?.servingGrams).toBe(50);
    expect(openFoodFactsCandidate(product)?.serving_size_g).toBe(50);
  });

  it('uses the per-100 g barcode basis when a structured count lacks an exact piece weight', () => {
    const cookies = (serving_size: string) => normalizeProduct({
      product_name: 'Cookies', serving_quantity: 2, serving_quantity_unit: 'cookies', serving_size,
      nutriments: {
        'energy-kcal_100g': 500, proteins_100g: 6.7, carbohydrates_100g: 66.7, fat_100g: 23.3,
        'energy-kcal_serving': 150, proteins_serving: 2, carbohydrates_serving: 20, fat_serving: 7,
      },
    });
    expect(cookies('15–20 g each')).toMatchObject({ servingGrams: 100, macros: { calories: 500 } });
    expect(cookies('about 15 g per piece')?.servingGrams).toBe(100);
    expect(cookies('15 g each')?.servingGrams).toBe(30);
    expect(cookies('30 g per serving')?.servingGrams).toBe(30);
  });

  it.each(['25 g - 30 g', '25g to 30g', '½–¾ kg', '2 × 25–30 g', '2 × approx 50 g',
    '2 × 1 plate (about 100 g)', '2 cookies (15–20 g each)'])(
    'keeps ambiguous weights unknown even for scaled labels (%s)', serving => {
      expect(servingBase(serving).grams).toBeNull();
      expect(quantityBase({ ...momos, serving, servingGrams: 48 }).grams).toBe(48);
    },
  );

  it('sums each ingredient at its total weight', () => {
    const ingredients = momos.ingredients!.map((item, i) => ({
      ...item, quantity: i === 0 ? '2 cookies (15 g each)' : '100 g',
    }));
    expect(quantityBase({ ...momos, ingredients }).grams).toBe(130);
    expect(quantityBase({ ...momos, ingredients: [...ingredients, { ...ingredients[0]!, quantity: '10-20 g' }] }).grams).toBeNull();
  });
});

describe('serving text premium audit regressions', () => {
  const serving = (text: string) => quantityBase({ ...momos, ingredients: undefined, serving: text });
  it('multiplies explicit portions and cups but never guesses a ranged count', () => {
    expect(serving('2 servings, 30 g per portion').grams).toBe(60);
    expect(serving('2 cups (as prepared, 120 g per cup)').grams).toBe(240);
    expect(serving('2–3 boxes of 6 pieces (15 g each)')).toMatchObject({ grams: null, pieces: null });
    expect(serving('2–3 cups (120 g per cup)').grams).toBeNull();
    expect(serving('2–3 boxes of 6 pieces (270 g)')).toMatchObject({ grams: 270, pieces: null });
  });
  it('handles nested multipliers and compound weights', async () => {
    const { servingTextGrams } = await import('../shared/quantityUnits');
    expect(servingTextGrams('2 × 3 × 25 g')).toBe(150);
    expect(serving('2 × 3 × 25 g').grams).toBe(150);
    expect(serving('1 lb 2 oz').grams).toBeCloseTo(510.2914, 3);
  });
});

describe('fractional and compound serving stress audit', () => {
  it.each([
    ['0.5 × 50 g', 25], ['1.5 × 50 g', 75], ['½ × 100 g', 50],
    ['100 g × ½', 50], ['50 g × 1.5', 75], ['0 × 50 g', null],
    ['1 kg 500 g', 1500], ['1 kg and 250 g', 1250],
    ['2 × 1/2 cup (120 g per cup)', 120], ['2 boxes (30 g per box)', 60],
    ['2 packets (25 g each)', 50], ['3 x 50 g each', 150],
  ])('agrees on direct parsing and preview base for %s', async (text, expected) => {
    const { servingTextGrams } = await import('../shared/quantityUnits');
    expect(servingTextGrams(text)).toBe(expected);
    expect(quantityBase({ ...momos, serving: text, ingredients: undefined }).grams).toBe(expected);
  });
});
