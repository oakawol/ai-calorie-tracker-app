import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ credentials: vi.fn(), oracle: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('../src/lib/scannerSettings', () => ({
  getScannerCredentials: state.credentials,
  validOpenAiBaseUrl: (value: string) => value,
}));
vi.mock('../src/lib/oracleAuth', () => ({ oracleScannerRequest: state.oracle }));

import {
  cleanPacketSearchCandidate,
  isBrandedPacketEstimate,
  normalizePacketText,
  openFoodFactsCandidate,
  packetIdentityMatches,
  packetTextIncludes,
  preserveHomeMealEstimate,
  type PacketSearchCandidate,
} from '../shared/packetSearch';
import { foodFromScannerEstimate } from '../shared/scannerFood';
import type { ScannerEstimate } from '../shared/types';
import { gateUnsearchedPacket, validateEstimate } from '../src/services/aiMealScanner';
import { estimateVoiceMeal } from '../src/services/voiceMealLogger';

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
const candidate = (patch: Record<string, unknown> = {}): PacketSearchCandidate =>
  cleanPacketSearchCandidate({ ...candidateInput, ...patch }, [{ title: 'blinkit.com' }])!;
const estimate = (patch: Partial<ScannerEstimate> = {}): ScannerEstimate => ({
  food_type: 'packet',
  food_name: 'Kurkure Jowar Puffs Chatpata Masala',
  brand: 'Kurkure',
  product_variant: 'Chatpata Masala',
  price_inr: 20,
  claims: ['No palm oil'],
  serving_description: '1 pack',
  needs_pack_weight: true,
  estimated_calories: 104,
  protein_g: 1,
  carbs_g: 12,
  fat_g: 6,
  confidence: 'medium',
  ...patch,
});

describe('round26 shared packet identity parity with server', () => {
  it('canonical logo brand forms land on one identity', () => {
    expect(normalizePacketText("Haldiram's")).toBe(normalizePacketText('Haldiram'));
    expect(normalizePacketText('Haldiram s')).toBe(normalizePacketText('Haldirams'));
    expect(normalizePacketText('NO!CE')).toBe(normalizePacketText('Noice'));
    expect(normalizePacketText('Noice!')).toBe('noice');
    expect(packetIdentityMatches(
      estimate({ brand: "Haldiram's", food_name: "Haldiram's Jowar Puffs Chatpata Masala" }),
      candidate({ brand: 'Haldiram' }),
    )).toBe(true);
    expect(packetIdentityMatches(
      estimate({ brand: 'NO!CE', food_name: 'NO!CE Jowar Puffs Chatpata Masala' }),
      candidate({ brand: 'Noice' }),
    )).toBe(true);
  });

  it('brand and variant match on word boundaries only', () => {
    expect(packetTextIncludes('sugar freely', 'sugar free')).toBe(false);
    expect(packetTextIncludes('classic chips', 'classic')).toBe(true);
    // Amul inside Samul is another word, never the brand.
    expect(packetIdentityMatches(
      estimate({ brand: undefined, food_name: 'Samul Jowar Puffs Chatpata Masala' }),
      candidate({ brand: 'Amul' }),
    )).toBe(false);
    // Classic inside Classical is another variant word.
    expect(packetIdentityMatches(
      estimate({ product_variant: 'Classic', food_name: 'Kurkure Jowar Puffs Classic' }),
      candidate({ variant: undefined, product_name: 'Jowar Puffs Classical' }),
    )).toBe(false);
  });

  it('claims match canonical and negated claims never prove the opposite', () => {
    expect(packetIdentityMatches(estimate(), candidate())).toBe(true);
    expect(packetIdentityMatches(
      estimate({ claims: ['Added sugar'] }),
      candidate({ claims: ['No added sugar'] }),
    )).toBe(false);
    expect(packetIdentityMatches(
      estimate({ claims: ['Sugar free'] }),
      candidate({ claims: ['Not sugar free'] }),
    )).toBe(false);
    expect(packetIdentityMatches(
      estimate({ claims: ['No preservatives'] }),
      candidate({ claims: ['No preservative'] }),
    )).toBe(true);
    expect(packetIdentityMatches(
      estimate({ claims: ['Baked not fried'] }),
      candidate({ claims: ['Baked not fried'] }),
    )).toBe(true);
  });

  it('open food facts claims come only from the controlled vocabulary', () => {
    const off = openFoodFactsCandidate({
      brands: 'Kurkure',
      product_name: 'Jowar Puffs Chatpata Masala',
      quantity: '56.2 g',
      labels_tags: ['en:no-palm-oil', 'en:made-in-india'],
      labels: 'No palm oil, Made in India',
      nutriments: {
        'energy-kcal_100g': 519, proteins_100g: 6.7, carbohydrates_100g: 59.2,
        fat_100g: 28.4, sugars_100g: 3.4, sodium_100g: 0.645, 'saturated-fat_100g': 6.3,
      },
      url: 'https://world.openfoodfacts.org/product/123',
      code: '123',
    });
    expect(off?.claims).toEqual(['No palm oil']);
    // A known price beside an unknown candidate price needs
    // printed size proof before the size can be exact.
    expect(off && packetIdentityMatches(estimate(), off)).toBe(false);
    expect(off && packetIdentityMatches(
      estimate({ pack_weight_grams: 56.2 }), off,
    )).toBe(true);
  });

  it('zero price and zero placeholder nutrition stay unknown', () => {
    expect(candidate({ price_inr: 0 }).price_inr).toBeUndefined();
    expect(cleanPacketSearchCandidate({
      ...candidateInput,
      nutrition_per_100g: { calories_kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
    }, [{ title: 'blinkit.com' }])).toBeNull();
    const zeroFiber = candidate({
      nutrition_per_pack: {
        calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16, fiber_g: 0,
      },
    });
    expect(zeroFiber.nutrition_per_100g.fiber_g).toBeUndefined();
  });
});

describe('round26 direct model fake searched origin', () => {
  const fake = {
    ...estimate(),
    needs_pack_weight: undefined,
    pack_weight_grams: 56.2,
    serving_grams: 56.2,
    fiber_g: 2,
    sugar_g: 1.9,
    sodium_mg: 362,
    saturated_fat_g: 3.5,
    source_name: 'Blinkit',
    source_url: 'https://blinkit.com/fake',
    source_confidence: 'high',
    source_badges: ['front', 'back_label', 'google_search', 'unknown'],
    ingredients: [{
      name: 'Kurkure Jowar Puffs Chatpata Masala', quantity: '1 pack',
      source: 'label unknown', estimated_calories: 104, protein_g: 1,
      carbs_g: 12, fat_g: 6, fiber_g: 2, sugar_g: 1.9,
    }],
  };

  it('model origin strips searched badge, source and packet photo badges', () => {
    const validated = validateEstimate(fake, { requireIngredients: true, kind: 'photo' });
    expect(validated.source_badges).toEqual(['unknown']);
    expect(validated.source_name).toBeUndefined();
    expect(validated.source_url).toBeUndefined();
    expect(validated.source_confidence).toBeUndefined();
    const gated = gateUnsearchedPacket(validated, 'photo');
    expect(gated.needs_pack_weight).toBe(true);
    expect(gated.source_badges).toEqual(['front', 'unknown']);
    expect(gated.fiber_g).toBeUndefined();
    expect(gated.sodium_mg).toBeUndefined();
    expect(gated.pack_weight_grams).toBeUndefined();
  });

  it('server origin keeps searched origin only in its true flow', () => {
    const photo = validateEstimate(fake, { requireIngredients: true, origin: 'server', kind: 'photo' });
    expect(photo.source_badges).toContain('google_search');
    expect(photo.source_name).toBe('Blinkit');
    const voice = validateEstimate(fake, { requireIngredients: true, origin: 'server', kind: 'voice' });
    expect(voice.source_badges).toEqual(['google_search', 'unknown']);
    const noBadge = validateEstimate(
      { ...fake, source_badges: ['front', 'unknown'] },
      { requireIngredients: true, origin: 'server', kind: 'photo' },
    );
    expect(noBadge.source_name).toBeUndefined();
    expect(noBadge.source_url).toBeUndefined();
  });

  it('home meal and voice food never carry packet or searched origin', () => {
    const home = preserveHomeMealEstimate({
      ...estimate({ food_type: 'home_meal' }),
      source_name: 'Blinkit',
      source_url: 'https://blinkit.com/fake',
      source_confidence: 'high',
      source_badges: ['front', 'back_label', 'web_search'],
    });
    expect(home.source_badges).toBeUndefined();
    expect(home.source_name).toBeUndefined();
    const food = foodFromScannerEstimate({
      ...estimate({ food_type: 'packet' }),
      source_name: 'Blinkit',
      source_url: 'https://blinkit.com/fake',
      source_confidence: 'high',
      source_badges: ['front', 'back_label', 'unknown'],
    }, { kind: 'voice' });
    expect(food.scanSourceBadges).not.toContain('front');
    expect(food.scanSourceBadges).not.toContain('back_label');
    expect(food.sourceUrl).toBeUndefined();
    expect(food.scanSourceConfidence).toBeUndefined();
  });
});

describe('round26 typed and voice branded gate', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('one predicate covers price, claims, weight and food type alone', () => {
    const base = estimate({
      brand: undefined, product_variant: undefined, price_inr: undefined,
      claims: undefined, needs_pack_weight: undefined, food_type: 'unclear',
    });
    expect(isBrandedPacketEstimate(base)).toBe(false);
    expect(isBrandedPacketEstimate({ ...base, price_inr: 20 })).toBe(true);
    expect(isBrandedPacketEstimate({ ...base, claims: ['No palm oil'] })).toBe(true);
    expect(isBrandedPacketEstimate({ ...base, pack_weight_grams: 56.2 })).toBe(true);
    expect(isBrandedPacketEstimate({ ...base, food_type: 'packet' })).toBe(true);
    expect(isBrandedPacketEstimate({ ...base, food_type: 'back_label' })).toBe(true);
    expect(isBrandedPacketEstimate({ ...base, food_type: 'mixed' })).toBe(true);
  });

  const typedEstimate = {
    food_type: 'packet',
    food_name: 'Chips',
    price_inr: 20,
    serving_description: '1 pack',
    serving_grams: 56.2,
    pack_weight_grams: 56.2,
    estimated_calories: 292,
    protein_g: 3.8,
    carbs_g: 33.3,
    fat_g: 16,
    fiber_g: 2,
    sugar_g: 1.9,
    sodium_mg: 362,
    saturated_fat_g: 3.5,
    source_name: 'Blinkit',
    source_url: 'https://blinkit.com/fake',
    source_confidence: 'high',
    source_badges: ['front', 'back_label', 'web_search'],
    ingredients: [{
      name: 'Chips', quantity: '1 pack', source: 'label unknown',
      estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
      fiber_g: 2, sugar_g: 1.9,
    }],
    confidence: 'high',
  };

  it('typed openai price only packet gates unknown with no fake origin', async () => {
    state.credentials.mockResolvedValue({
      mode: 'openai', openAiKey: 'test-key',
      openAiBaseUrl: 'https://provider.example/v1', openAiModel: 'vision-model',
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(typedEstimate) } }],
    }))));
    const result = await estimateVoiceMeal({ text: '20 rupees wala chips khaya' });
    expect(result.needs_pack_weight).toBe(true);
    expect(result.source_badges).toEqual(['unknown']);
    expect(result.source_name).toBeUndefined();
    expect(result.fiber_g).toBeUndefined();
    expect(result.sugar_g).toBeUndefined();
    expect(result.unknown_nutrients).toEqual(['fiber', 'sugar']);
  });

  it('typed gemini price only packet searches then gates unknown', async () => {
    state.credentials.mockResolvedValue({ mode: 'byok', apiKey: 'test-key' });
    const request = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify(typedEstimate) }] } }],
      })))
      .mockResolvedValue(new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: '{"exact_match":false}' }] } }],
      })));
    vi.stubGlobal('fetch', request);
    const result = await estimateVoiceMeal({ text: '20 rupees wala chips khaya' });
    expect(request.mock.calls.length).toBeGreaterThan(1);
    expect(result.needs_pack_weight).toBe(true);
    expect(result.source_badges).toEqual(['unknown']);
    expect(result.source_name).toBeUndefined();
    expect(result.fiber_g).toBeUndefined();
  });
});
