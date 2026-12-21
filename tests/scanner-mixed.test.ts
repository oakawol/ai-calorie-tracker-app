import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ storage: new Map<string, string>(), get: vi.fn(), set: vi.fn(), remove: vi.fn(), oracle: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: state.get,
  setItemAsync: state.set,
  deleteItemAsync: state.remove,
}));
vi.mock('../src/lib/oracleAuth', () => ({ oracleScannerRequest: state.oracle }));

import {
  cleanPacketSearchCandidate,
  mergeMixedPacketComponentEstimate,
  mergePacketSearchEstimate,
  preserveMixedPacketEstimate,
} from '../shared/packetSearch';
import { foodFromScannerEstimate } from '../shared/scannerFood';
import type { ScannerEstimate } from '../shared/types';

const candidateInput = {
  exact_match: true,
  brand: 'Kurkure',
  product_name: 'Jowar Puffs',
  variant: 'Chatpata Masala',
  price_inr: 20,
  claims: ['Made with No Palm Oil'],
  pack_weight_g: 56.2,
  serving_size_g: 20,
  candidate_weights_g: [56.2],
  nutrition_per_100g: {
    calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4,
    sugar_g: 3.4, sodium_mg: 645, saturated_fat_g: 6.3,
  },
  source_name: 'Blinkit',
  source_url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634',
  confidence: 'high',
};
const candidate = () => cleanPacketSearchCandidate(candidateInput, [{ title: 'blinkit.com' }])!;

const mixedEstimate = (): ScannerEstimate => ({
  food_type: 'mixed',
  food_name: 'Dal rice and Kurkure Jowar Puffs Chatpata Masala',
  brand: 'Kurkure',
  product_variant: 'Chatpata Masala',
  price_inr: 20,
  claims: ['Made with No Palm Oil'],
  serving_description: '1 plate dal rice and 1 pack Kurkure',
  serving_grams: 406.2,
  quantity: '1 plate and 1 pack',
  needs_pack_weight: true,
  estimated_calories: 554,
  protein_g: 17,
  carbs_g: 84,
  fat_g: 17,
  unknown_nutrients: ['fiber', 'sugar'],
  ingredients: [
    { name: 'Dal', quantity: '1 katori', source: 'typical recipe estimate', estimated_calories: 180, protein_g: 10, carbs_g: 24, fat_g: 5, fiber_g: 6, sugar_g: 2 },
    { name: 'Rice', quantity: '1 plate', source: 'typical recipe estimate', estimated_calories: 270, protein_g: 6, carbs_g: 48, fat_g: 6, fiber_g: 2, sugar_g: 1 },
    { name: 'Kurkure Jowar Puffs Chatpata Masala', quantity: '1 pack', source: 'label unknown', estimated_calories: 104, protein_g: 1, carbs_g: 12, fat_g: 6 },
  ],
  confidence: 'medium',
  source_badges: ['front', 'unknown'],
});

const homeEstimate = (): ScannerEstimate => ({
  food_type: 'home_meal',
  food_name: 'Paneer and roti',
  brand: 'Amul',
  serving_description: '100 g paneer and 2 roti',
  serving_grams: 160,
  needs_pack_weight: true,
  pack_weight_grams: 500,
  estimated_calories: 505,
  protein_g: 24.3,
  carbs_g: 45.2,
  fat_g: 24.8,
  fiber_g: 4,
  sugar_g: 2,
  ingredients: [
    { name: 'Paneer', quantity: '100 g', source: 'typical recipe estimate', estimated_calories: 265, protein_g: 18.3, carbs_g: 1.2, fat_g: 20.8, fiber_g: 0, sugar_g: 1 },
    { name: 'Roti', quantity: '2 roti', source: 'typical recipe estimate', estimated_calories: 240, protein_g: 6, carbs_g: 44, fat_g: 4, fiber_g: 4, sugar_g: 1 },
  ],
  confidence: 'medium',
  source_badges: ['front', 'unknown'],
});

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  state.storage.clear();
  state.get.mockImplementation(async (name: string) => state.storage.get(name) ?? null);
  state.set.mockImplementation(async (name: string, value: string) => { state.storage.set(name, value); });
  state.remove.mockImplementation(async (name: string) => { state.storage.delete(name); });
});

describe('mixed packet component merge', () => {
  it('merges search into the packet ingredient only and preserves the meal', () => {
    const estimate = mixedEstimate();
    const merged = mergeMixedPacketComponentEstimate(estimate, candidate(), 'photo');
    expect(merged).toMatchObject({
      food_type: 'mixed',
      serving_description: '1 plate dal rice and 1 pack Kurkure',
      serving_grams: 406.2,
      quantity: '1 plate and 1 pack',
      pack_weight_grams: 56.2,
      estimated_calories: 742,
      protein_g: 19.8,
      carbs_g: 105.3,
      fat_g: 27,
      sugar_g: 4.9,
      unknown_nutrients: ['fiber'],
      source_badges: ['front', 'google_search', 'unknown'],
    });
    expect(merged?.needs_pack_weight).toBeUndefined();
    expect(merged?.fiber_g).toBeUndefined();
    expect(merged?.sodium_mg).toBeUndefined();
    expect(merged?.ingredients?.[0]).toEqual(estimate.ingredients?.[0]);
    expect(merged?.ingredients?.[1]).toEqual(estimate.ingredients?.[1]);
    expect(merged?.ingredients?.[2]).toMatchObject({
      quantity: '1 pack (56.2 g)',
      estimated_calories: 292,
      protein_g: 3.77,
      carbs_g: 33.27,
      fat_g: 15.96,
      sugar_g: 1.91,
    });
    expect(merged?.ingredients?.[2]?.fiber_g).toBeUndefined();
    // The whole-pack entry point delegates to the component merge for mixed.
    expect(mergePacketSearchEstimate(estimate, candidate(), 'photo')?.serving_description)
      .toBe('1 plate dal rice and 1 pack Kurkure');
  });

  it('scales searched nutrition to an explicit gram amount eaten', () => {
    const estimate = mixedEstimate();
    estimate.ingredients![2]!.quantity = '30 g';
    const merged = mergeMixedPacketComponentEstimate(estimate, candidate(), 'photo');
    expect(merged?.ingredients?.[2]).toMatchObject({
      quantity: '30 g',
      estimated_calories: 156,
      protein_g: 2.01,
      carbs_g: 17.76,
      fat_g: 8.52,
      sugar_g: 1.02,
    });
    expect(merged?.serving_description).toBe(estimate.serving_description);
  });

  it('uses exact per-pack values for the component instead of rounded per-100g values', () => {
    const superYou = cleanPacketSearchCandidate({
      exact_match: true,
      brand: 'SuperYou',
      product_name: 'Multigrain Protein Chips',
      variant: 'Noodle Masala',
      price_inr: 40,
      claims: ['10g Protein'],
      pack_weight_g: 40,
      serving_size_g: 40,
      candidate_weights_g: [40],
      nutrition_per_100g: {
        calories_kcal: 422, protein_g: 25, carbs_g: 62.5, fat_g: 7.275,
        fiber_g: 7.5, sugar_g: 0.1, sodium_mg: 700, saturated_fat_g: 0.45,
      },
      nutrition_per_pack: {
        calories_kcal: 167, protein_g: 10, carbs_g: 25.8, fat_g: 2.61,
        fiber_g: 3, sugar_g: 0.04, sodium_mg: 280, saturated_fat_g: 0.18,
      },
      source_name: 'Zepto',
      source_url: 'https://www.zepto.com/pn/superyou-multigrain-masala-chips/pvid/example',
      confidence: 'high',
    })!;
    const estimate: ScannerEstimate = {
      food_type: 'mixed',
      food_name: 'Dal and SuperYou Multigrain Protein Chips Noodle Masala',
      brand: 'SuperYou',
      product_variant: 'Noodle Masala',
      price_inr: 40,
      serving_description: '1 katori dal and 1 pack SuperYou',
      needs_pack_weight: true,
      estimated_calories: 350,
      protein_g: 20,
      carbs_g: 49,
      fat_g: 8,
      ingredients: [
        { name: 'Dal', quantity: '1 katori', source: 'typical recipe estimate', estimated_calories: 180, protein_g: 10, carbs_g: 24, fat_g: 5, fiber_g: 6, sugar_g: 2 },
        { name: 'SuperYou Multigrain Protein Chips Noodle Masala', quantity: '1 pack', source: 'label unknown', estimated_calories: 170, protein_g: 10, carbs_g: 25, fat_g: 3 },
      ],
      confidence: 'medium',
      source_badges: ['front', 'unknown'],
    };
    const merged = mergeMixedPacketComponentEstimate(estimate, superYou, 'photo');
    expect(merged?.ingredients?.[1]).toMatchObject({
      estimated_calories: 167, protein_g: 10, carbs_g: 25.8, fat_g: 2.61, fiber_g: 3, sugar_g: 0.04,
    });
    expect(merged?.estimated_calories).toBe(347);
    expect(merged?.fiber_g).toBe(9);
  });

  it('printed label values win and search only fills the missing component sugar', () => {
    const estimate: ScannerEstimate = {
      food_type: 'mixed',
      food_name: 'Dal and Kurkure Jowar Puffs Chatpata Masala',
      brand: 'Kurkure',
      product_variant: 'Chatpata Masala',
      price_inr: 20,
      serving_description: '1 katori dal and 1 pack Kurkure',
      pack_weight_grams: 56.2,
      estimated_calories: 470,
      protein_g: 13.7,
      carbs_g: 57,
      fat_g: 20.9,
      ingredients: [
        { name: 'Dal', quantity: '1 katori', source: 'typical recipe estimate', estimated_calories: 180, protein_g: 10, carbs_g: 24, fat_g: 5, fiber_g: 6, sugar_g: 2 },
        { name: 'Kurkure Jowar Puffs Chatpata Masala', quantity: '1 pack', source: 'printed label', estimated_calories: 290, protein_g: 3.7, carbs_g: 33, fat_g: 15.9, fiber_g: 1.2 },
      ],
      confidence: 'high',
      source_badges: ['front', 'back_label', 'unknown'],
    };
    const merged = mergeMixedPacketComponentEstimate(estimate, candidate(), 'photo');
    expect(merged?.ingredients?.[1]).toMatchObject({
      source: 'printed label',
      estimated_calories: 290,
      protein_g: 3.7,
      carbs_g: 33,
      fat_g: 15.9,
      fiber_g: 1.2,
      sugar_g: 1.91,
    });
    expect(merged?.estimated_calories).toBe(470);
    expect(merged?.fiber_g).toBe(7.2);
  });

  it('never merges when the amount eaten or component is not safely identifiable', () => {
    const bowl = mixedEstimate();
    bowl.ingredients![2]!.quantity = '1 bowl chips';
    expect(mergeMixedPacketComponentEstimate(bowl, candidate(), 'photo')).toBeNull();

    const twoBranded = mixedEstimate();
    twoBranded.ingredients!.push({
      name: 'Kurkure Jowar Puffs Chatpata Masala', quantity: '1 pack', source: 'label unknown',
      estimated_calories: 150, protein_g: 2, carbs_g: 18, fat_g: 8,
    });
    expect(mergeMixedPacketComponentEstimate(twoBranded, candidate(), 'photo')).toBeNull();
  });

  it('preserves ingredients, serving and core totals with needs_pack_weight and unknown', () => {
    const estimate = mixedEstimate();
    estimate.ingredients![2] = { ...estimate.ingredients![2]!, fiber_g: 2, sugar_g: 1 };
    estimate.fiber_g = 10;
    estimate.sugar_g = 4;
    estimate.sodium_mg = 900;
    const preserved = preserveMixedPacketEstimate(estimate, 'photo');
    expect(preserved).toMatchObject({
      food_type: 'mixed',
      serving_description: estimate.serving_description,
      serving_grams: 406.2,
      estimated_calories: 554,
      protein_g: 17,
      carbs_g: 84,
      fat_g: 17,
      needs_pack_weight: true,
      unknown_nutrients: ['fiber', 'sugar'],
      source_badges: ['front', 'unknown'],
    });
    expect(preserved.ingredients?.[0]).toEqual(estimate.ingredients?.[0]);
    expect(preserved.ingredients?.[2]?.fiber_g).toBeUndefined();
    expect(preserved.ingredients?.[2]?.sugar_g).toBeUndefined();
    expect(preserved.fiber_g).toBeUndefined();
    expect(preserved.sugar_g).toBeUndefined();
    expect(preserved.sodium_mg).toBeUndefined();
  });
});

describe('food_type authority in client scanner', () => {
  it('home_meal never packet searches or whole merges, even with brand signals', async () => {
    const scanner = await import('../src/services/aiMealScanner');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const enriched = await scanner.enrichEstimateWithOwnKeyPacketSearch(
      homeEstimate(), [], 'test-key', new AbortController().signal, 'photo',
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(enriched.needs_pack_weight).toBeUndefined();
    expect(enriched.pack_weight_grams).toBeUndefined();
    expect(enriched.ingredients).toHaveLength(2);
    expect(mergePacketSearchEstimate(homeEstimate(), candidate(), 'photo')).toBeNull();
    expect(scanner.gateUnsearchedPacket(homeEstimate(), 'photo').serving_description)
      .toBe('100 g paneer and 2 roti');
  });

  it('mixed enrich searches once and merges only the packet component', async () => {
    const scanner = await import('../src/services/aiMealScanner');
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{
        content: { parts: [{ text: JSON.stringify(candidateInput) }] },
        groundingMetadata: {
          webSearchQueries: ['Kurkure Jowar Puffs Chatpata Masala 20 INR'],
          groundingChunks: [{ web: { uri: candidateInput.source_url, title: 'blinkit.com' } }],
        },
      }],
    })));
    vi.stubGlobal('fetch', fetchMock);
    const enriched = await scanner.enrichEstimateWithOwnKeyPacketSearch(
      mixedEstimate(),
      [{ base64: 'AAAA'.repeat(30), mimeType: 'image/jpeg' }],
      'test-key',
      new AbortController().signal,
      'photo',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(enriched.serving_description).toBe('1 plate dal rice and 1 pack Kurkure');
    expect(enriched.estimated_calories).toBe(742);
    expect(enriched.ingredients).toHaveLength(3);
    expect(scanner.gateUnsearchedPacket(enriched, 'photo').needs_pack_weight).toBeUndefined();
  });

  it('mixed enrich preserves the meal when the amount eaten is unsafe', async () => {
    const scanner = await import('../src/services/aiMealScanner');
    const estimate = mixedEstimate();
    estimate.ingredients![2]!.quantity = '1 bowl chips';
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{
        content: { parts: [{ text: JSON.stringify(candidateInput) }] },
        groundingMetadata: {
          webSearchQueries: ['Kurkure Jowar Puffs Chatpata Masala 20 INR'],
          groundingChunks: [{ web: { uri: candidateInput.source_url, title: 'blinkit.com' } }],
        },
      }],
    })));
    vi.stubGlobal('fetch', fetchMock);
    const enriched = await scanner.enrichEstimateWithOwnKeyPacketSearch(
      estimate,
      [{ base64: 'AAAA'.repeat(30), mimeType: 'image/jpeg' }],
      'test-key',
      new AbortController().signal,
      'photo',
    );
    expect(enriched).toMatchObject({
      food_type: 'mixed',
      serving_description: estimate.serving_description,
      estimated_calories: 554,
      needs_pack_weight: true,
      source_badges: ['front', 'unknown'],
    });
    expect(enriched.ingredients).toHaveLength(3);
    expect(enriched.ingredients?.[2]?.quantity).toBe('1 bowl chips');
  });

  it('mixed ingredients are mandatory in validation and prompt', async () => {
    const scanner = await import('../src/services/aiMealScanner');
    expect(scanner.AI_MEAL_PROMPT).toContain('For mixed, ingredients are mandatory');
    expect(scanner.AI_MEAL_PROMPT).toContain('at least two separate ingredient objects');
    expect(scanner.AI_MEAL_PROMPT).toContain('never only the pack');
    expect(() => scanner.validateEstimate({
      ...mixedEstimate(),
      ingredients: undefined,
    }, { requireIngredients: true })).toThrow('mixed meal ingredient');
    expect(() => scanner.validateEstimate({
      ...mixedEstimate(),
      ingredients: [mixedEstimate().ingredients![2]],
    }, { requireIngredients: true })).toThrow('mixed meal ingredient');
  });

  it('BYOK clean keeps a merged mixed meal and does not search a home meal', async () => {
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('byok', 'AIza' + 'A'.repeat(35));
    const scanner = await import('../src/services/aiMealScanner');
    const image = 'AAAA'.repeat(30);

    const homeFetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(homeEstimate()) }] } }],
    })));
    vi.stubGlobal('fetch', homeFetch);
    const home = await scanner.scanMealPhoto(image);
    expect(homeFetch).toHaveBeenCalledTimes(1);
    expect(home.food_type).toBe('home_meal');
    expect(home.needs_pack_weight).toBeUndefined();
    expect(home.ingredients).toHaveLength(2);

    const mixedFetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify(mixedEstimate()) }] } }],
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        candidates: [{
          content: { parts: [{ text: JSON.stringify(candidateInput) }] },
          groundingMetadata: {
            webSearchQueries: ['Kurkure Jowar Puffs Chatpata Masala 20 INR'],
            groundingChunks: [{ web: { uri: candidateInput.source_url, title: 'blinkit.com' } }],
          },
        }],
      })));
    vi.stubGlobal('fetch', mixedFetch);
    const mixed = await scanner.scanMealPhoto(image);
    expect(mixedFetch).toHaveBeenCalledTimes(2);
    expect(mixed.food_type).toBe('mixed');
    expect(mixed.serving_description).toBe('1 plate dal rice and 1 pack Kurkure');
    expect(mixed.ingredients).toHaveLength(3);
    expect(mixed.estimated_calories).toBe(742);
  });
});

describe('LogScreen food conversion for mixed meals', () => {
  it('mixed needs_pack_weight is not a whole pack in preview food', () => {
    const food = foodFromScannerEstimate(mixedEstimate());
    expect(food).toMatchObject({
      name: 'Dal rice and Kurkure Jowar Puffs Chatpata Masala',
      serving: '1 plate dal rice and 1 pack Kurkure',
      servingGrams: 406.2,
      quantity: '1 plate and 1 pack',
      needsPackWeight: true,
      scanFoodType: 'mixed',
      macros: { calories: 554, protein: 17, carbs: 84, fat: 17 },
    });
    expect(food.ingredients).toHaveLength(3);
    expect(food.category).toBeUndefined();
    expect(food.nutritionWarnings?.[0]).toContain('mixed meal ingredients, serving and totals are preserved');
    expect(food.missingNutrients).toEqual(expect.arrayContaining(['fiber', 'sugar', 'sodium', 'saturated fat']));
  });

  it('searched mixed food keeps ingredients and meal serving grams', () => {
    const merged = mergeMixedPacketComponentEstimate(mixedEstimate(), candidate(), 'photo')!;
    const food = foodFromScannerEstimate(merged);
    expect(food.serving).toBe('1 plate dal rice and 1 pack Kurkure');
    expect(food.servingGrams).toBe(406.2);
    expect(food.quantity).toBe('1 plate and 1 pack');
    expect(food.ingredients).toHaveLength(3);
    expect(food.sugar).toBe(4.9);
    expect(food.fiber).toBeUndefined();
    expect(food.category).toBeUndefined();
    expect(food.sourceName).toContain('Exact packet part matched from Blinkit');
    expect(food.nutritionPer100g?.calories).toBe(Math.round(742 * 100 / 406.2));
  });

  it('home meal with a brand is not converted to a whole pack', () => {
    const food = foodFromScannerEstimate(homeEstimate());
    expect(food.serving).toBe('100 g paneer and 2 roti');
    expect(food.servingGrams).toBe(160);
    expect(food.needsPackWeight).toBeUndefined();
    expect(food.ingredients).toHaveLength(2);
    expect(food.scanFoodType).toBe('home_meal');
  });

  it('LogScreen uses the shared conversion and never offers whole-pack replacement for mixed', () => {
    const log = readFileSync('client/screens/LogScreen.tsx', 'utf8');
    expect(log).toContain('foodFromScannerEstimate(estimate, options)');
    expect(log).toContain("item.scanFoodType !== 'mixed'");
    expect(log).toContain("food.scanFoodType !== 'mixed'");
    expect(log).toContain('Exact packet part matched from');
  });
});
