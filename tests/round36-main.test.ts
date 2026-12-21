import { describe, expect, it } from 'vitest';

import { normalizeProduct } from '../shared/normalizeFood';
import {
  cleanPacketSearchCandidate, normalizePacketText, openFoodFactsCandidate,
  packetIdentityMatches,
} from '../shared/packetSearch';
import {
  multipackGrams, perPieceGrams, quantityBase, quantityMultiplier, servingTextGrams,
} from '../shared/quantityUnits';
import type { Food } from '../shared/types';

// Dense cookie: 500 kcal per 100 g, one cookie 15 g, a
// serving of two cookies is 30 g and 150 kcal. Pairing those
// macros with 15 g or 2 g rejects a sound serving.
const denseCookie = {
  product_name: 'Dense Cookie',
  brands: 'Test',
  code: '8901234567890',
  quantity: '150 g',
  product_quantity: 150,
  product_quantity_unit: 'g',
  serving_size: '2 cookies (15 g each)',
  nutriments: {
    'energy-kcal_100g': 500, proteins_100g: 6.7, carbohydrates_100g: 66.7, fat_100g: 23.3,
    'energy-kcal_serving': 150, proteins_serving: 2, carbohydrates_serving: 20, fat_serving: 7,
  },
};

const food = (serving: string, servingGrams?: number): Food => ({
  id: 'x', name: 'Dense Cookie', serving, servingGrams, source: 'barcode',
  macros: { calories: 150, protein: 2, carbs: 20, fat: 7 },
});

describe('round36 main', () => {
  it('per piece serving weight each and per unit forms name the total', () => {
    expect(servingTextGrams('2 cookies (15 g each)')).toBe(30);
    expect(servingTextGrams('2 cookies, 15 g per cookie')).toBe(30);
    expect(servingTextGrams('15 g per piece (2 pieces)')).toBe(30);
    expect(servingTextGrams('15 g/unit, 2 units')).toBe(30);
    expect(servingTextGrams('each cookie 15 g, serving 2 cookies')).toBe(30);
    expect(servingTextGrams('1 cookie (15 g each)')).toBe(15);
    expect(servingTextGrams('2 cookies (30 g)')).toBe(30);
    expect(perPieceGrams('2 cookies (30 g)')).toBeNull();
    // No count, no total. Unknown stays unknown.
    expect(servingTextGrams('cookies (15 g each)')).toBeNull();
    expect(servingTextGrams('15 g per piece')).toBeNull();
    expect(servingTextGrams('approx 30 g')).toBeNull();
    expect(servingTextGrams('25-30 g')).toBeNull();
  });

  it('multipack forms normalize to the whole pack total', () => {
    expect(multipackGrams('6 x 50 g')).toEqual({ count: 6, perGrams: 50, totalGrams: 300 });
    expect(multipackGrams('50 g x 6')?.totalGrams).toBe(300);
    expect(multipackGrams('6 packs of 50 g')?.totalGrams).toBe(300);
    expect(multipackGrams('pack of 6, 50 g each')?.totalGrams).toBe(300);
    expect(multipackGrams('6-pack, 50 g each')?.totalGrams).toBe(300);
    expect(multipackGrams('300 g (6 x 50 g)')?.totalGrams).toBe(300);
    // Count alone or per unit weight alone is unknown.
    expect(multipackGrams('pack of 6')).toBeNull();
    expect(multipackGrams('50 g each')).toBeNull();
    expect(multipackGrams('6 x 50')).toBeNull();
  });

  it('quantityBase reads each, per unit and multipack servings', () => {
    const each = quantityBase(food('2 cookies (15 g each)'));
    expect(each.grams).toBe(30);
    expect(each.pieces).toBe(2);
    expect(quantityMultiplier('gram', 15, each)).toBe(0.5);
    expect(quantityMultiplier('piece', 1, each)).toBe(0.5);

    const perUnit = quantityBase(food('15 g per cookie (2 cookies)'));
    expect(perUnit.grams).toBe(30);
    expect(perUnit.pieces).toBe(2);

    expect(quantityBase(food('6 x 50 g')).grams).toBe(300);
    expect(quantityBase(food('50 g x 6')).grams).toBe(300);
    expect(quantityBase(food('pack of 6 (50 g each)'))).toMatchObject({ grams: 300, pieces: 6 });
    expect(quantityBase(food('2 x 1 cookie (15 g each)'))).toMatchObject({ grams: 30, pieces: 2 });
    // Unknown count stays unknown, and a known servingGrams wins.
    expect(quantityBase(food('cookies (15 g each)')).grams).toBeNull();
    expect(quantityBase(food('2 cookies (15 g each)', 28)).grams).toBe(28);
  });

  it('OFF dense cookie serving keeps its real 30 g basis', () => {
    const product = normalizeProduct(denseCookie)!;
    expect(product.serving).toBe('2 cookies (15 g each)');
    expect(product.servingGrams).toBe(30);
    expect(product.macros).toEqual({ calories: 150, protein: 2, carbs: 20, fat: 7 });
    expect(quantityBase(product)).toMatchObject({ grams: 30, pieces: 2 });
  });

  it('serving_quantity precedence over serving text, count is not grams', () => {
    // Structured exact grams win over the rounded per piece note.
    expect(normalizeProduct({
      ...denseCookie, serving_quantity: 28, serving_quantity_unit: 'g',
    })?.servingGrams).toBe(28);
    // A count unit multiplies the per piece weight.
    expect(normalizeProduct({
      ...denseCookie, serving_quantity: 2, serving_quantity_unit: 'cookies',
    })?.servingGrams).toBe(30);
    expect(normalizeProduct({
      ...denseCookie, serving_quantity: 2, serving_quantity_unit: 'unit',
    })?.servingGrams).toBe(30);
    // No unit: a bare count or bare per piece weight is not
    // the serving total, so the text total stands.
    expect(normalizeProduct({ ...denseCookie, serving_quantity: 2 })?.servingGrams).toBe(30);
    expect(normalizeProduct({ ...denseCookie, serving_quantity: 15 })?.servingGrams).toBe(30);
    // No unit and no per piece note keeps the gram meaning.
    expect(normalizeProduct({
      ...denseCookie, serving_size: '2 cookies', serving_quantity: 30,
    })?.servingGrams).toBe(30);
  });

  it('OFF multipack quantity normalizes and serving stays per unit', () => {
    for (const quantity of ['6 x 50 g', '50 g x 6', '6 packs of 50 g', 'pack of 6, 50 g each']) {
      const product = normalizeProduct({
        product_name: 'Unit Bar', brands: 'Test', code: '8901234567891',
        quantity, product_quantity: 50, product_quantity_unit: 'g',
        serving_size: '1 bar (50 g each)', serving_quantity: 1, serving_quantity_unit: 'bar',
        nutriments: {
          'energy-kcal_100g': 400, proteins_100g: 10, carbohydrates_100g: 50, fat_100g: 16.7,
          'energy-kcal_serving': 200, proteins_serving: 5, carbohydrates_serving: 25, fat_serving: 8.3,
        },
      })!;
      expect(product.quantity).toBe('300 g (6 x 50 g)');
      expect(product.servingGrams).toBe(50);
      expect(product.nutritionWarnings?.join(' ') ?? '').not.toContain('bigger than the pack');
    }
    // Per unit weight with no count: total unknown, as printed.
    const unknown = normalizeProduct({
      product_name: 'Unit Bar', code: '8901234567892', quantity: '50 g each',
      nutriments: {
        'energy-kcal_100g': 400, proteins_100g: 10, carbohydrates_100g: 50, fat_100g: 16.7,
      },
    })!;
    expect(unknown.quantity).toBe('50 g each');
    expect(unknown.serving).toBe('100 g');
  });

  it('OFF candidate serving grams follow the same rule', () => {
    const candidate = (patch: Record<string, unknown>) => openFoodFactsCandidate({
      code: '8901234567890', product_name: 'Dense Cookie', brands: 'Test',
      quantity: '150 g', serving_size: '2 cookies (15 g each)',
      nutriments: {
        'energy-kcal_100g': 500, proteins_100g: 6.7, carbohydrates_100g: 66.7, fat_100g: 23.3,
      },
      ...patch,
    });
    expect(candidate({})?.serving_size_g).toBe(30);
    expect(candidate({ serving_quantity: 28, serving_quantity_unit: 'g' })?.serving_size_g).toBe(28);
    expect(candidate({ serving_quantity: 2, serving_quantity_unit: 'cookies' })?.serving_size_g).toBe(30);
    expect(candidate({ serving_quantity: 2 })?.serving_size_g).toBe(30);
    expect(candidate({ serving_size: 'cookies (15 g each)' })?.serving_size_g).toBeUndefined();
  });

  it('short logo brand fold matches the server, ABS never becomes AB', () => {
    const candidate = (brand: string, productName: string) => cleanPacketSearchCandidate({
      exact_match: true,
      brand,
      product_name: productName,
      claims: [],
      pack_weight_g: 56.2,
      candidate_weights_g: [56.2],
      nutrition_per_100g: {
        calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5,
        fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 800,
      },
      source_name: 'Blinkit',
      source_url: 'https://www.blinkit.com/prn/x/prid/1',
      confidence: 'high',
    }, [{ title: 'blinkit.com' }])!;
    const estimate = (brand: string | undefined, foodName: string) => ({
      food_type: 'packet' as const,
      brand,
      food_name: foodName,
      claims: [],
      serving_description: '1 pack',
      estimated_calories: 292,
      protein_g: 3.8,
      carbs_g: 33.3,
      fat_g: 16,
      confidence: 'medium' as const,
    });

    // Only the known short logo forms fold below four
    // letters. A general three letter s fold would collide
    // ABS with AB, so ABS stays ABS in both directions.
    expect(normalizePacketText('ABS')).toBe('abs');
    expect(normalizePacketText('AB')).toBe('ab');
    for (const [left, right] of [['ABS', 'AB'], ['AB', 'ABS']] as const) {
      expect(packetIdentityMatches(
        estimate(left, `${left} Chips`),
        candidate(right, 'Chips'),
      )).toBe(false);
    }
    expect(packetIdentityMatches(
      estimate('ABS', 'ABS Chips'),
      candidate('ABS', 'Chips'),
    )).toBe(true);
    expect(packetIdentityMatches(
      estimate(undefined, 'ABS Chips'),
      candidate('AB', 'Chips'),
    )).toBe(false);

    // MMS and every M&M spelling are one brand identity.
    for (const form of ['MMS', "M&M's", 'M&Ms', 'M & M', 'MMs', 'MM']) {
      expect(normalizePacketText(`${form} Peanut`)).toBe('mm peanut');
      expect(packetIdentityMatches(
        estimate(form, `${form} Peanut`),
        candidate('MM', 'Peanut'),
      )).toBe(true);
    }
    expect(packetIdentityMatches(
      estimate('MM', 'MM Peanut'),
      candidate("M&M's", 'Peanut'),
    )).toBe(true);
    expect(packetIdentityMatches(
      estimate(undefined, 'MMS Peanut'),
      candidate("M&M's", 'Peanut'),
    )).toBe(true);

    // 7ups, 7up and 7 Up are one brand, and the number is
    // identity: 8 Up is another brand, never the same.
    for (const form of ['7ups', '7up', '7 Up', '7 Ups']) {
      expect(normalizePacketText(form)).toBe('7 up');
      expect(packetIdentityMatches(
        estimate(form, `${form} Lemon`),
        candidate('7 Up', 'Lemon'),
      )).toBe(true);
    }
    expect(packetIdentityMatches(
      estimate('7ups', '7ups Lemon'),
      candidate('8 Up', 'Lemon'),
    )).toBe(false);

    // Lays, Lay's and Lay are one brand.
    for (const form of ['Lays', "Lay's", 'Lay']) {
      expect(normalizePacketText(form)).toBe('lay');
      expect(packetIdentityMatches(
        estimate(form, `${form} Chips`),
        candidate('Lay', 'Chips'),
      )).toBe(true);
    }
    expect(packetIdentityMatches(
      estimate("Lay's", "Lay's Chips"),
      candidate('Lays', 'Chips'),
    )).toBe(true);
  });
});
