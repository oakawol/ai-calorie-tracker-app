import { readFileSync } from 'node:fs';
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
  mergeMixedPacketComponentEstimate,
  packetIdentityMatches,
  type PacketSearchCandidate,
} from '../shared/packetSearch';
import type { ScannerEstimate } from '../shared/types';
import {
  AI_LABEL_PROMPT,
  AI_MEAL_PROMPT,
  AI_PACKET_PROMPT,
  gateUnsearchedPacket,
} from '../src/services/aiMealScanner';
import { estimateVoiceMeal, statedPacketCount } from '../src/services/voiceMealLogger';

const candidateInput = {
  exact_match: true,
  brand: 'Kurkure',
  product_name: 'Masala Munch',
  variant: 'Masala Munch',
  price_inr: 20,
  claims: [],
  pack_weight_g: 56.2,
  serving_size_g: 28.1,
  candidate_weights_g: [56.2],
  nutrition_per_100g: {
    calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5,
    fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 800,
    saturated_fat_g: 6.2, trans_fat_g: 0.4, added_sugar_g: 1.8,
  },
  nutrition_per_pack: {
    calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    fiber_g: 2, sugar_g: 1.9, sodium_mg: 450,
    saturated_fat_g: 3.5, trans_fat_g: 0.2, added_sugar_g: 1,
  },
  source_name: 'Blinkit',
  source_url: 'https://www.blinkit.com/prn/x/prid/1',
  confidence: 'high',
};
const candidate = (patch: Record<string, unknown> = {}): PacketSearchCandidate =>
  cleanPacketSearchCandidate({ ...candidateInput, ...patch }, [{ title: 'blinkit.com' }])!;
const mixed = (quantity: string): ScannerEstimate => ({
  food_type: 'mixed',
  food_name: 'Kurkure Masala Munch and dal',
  brand: 'Kurkure',
  product_variant: 'Masala Munch',
  price_inr: 20,
  claims: [],
  serving_description: 'Kurkure and dal',
  estimated_calories: 400,
  protein_g: 10,
  carbs_g: 50,
  fat_g: 20,
  fiber_g: 5,
  sugar_g: 3,
  ingredients: [
    {
      name: 'Kurkure Masala Munch', quantity, source: 'label unknown',
      estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    },
    {
      name: 'Dal', quantity: '1 bowl', source: 'typical recipe estimate',
      estimated_calories: 108, protein_g: 6.2, carbs_g: 16.7, fat_g: 4,
      fiber_g: 3, sugar_g: 1.1,
    },
  ],
  confidence: 'medium',
});

describe('round44 client fraction amounts', () => {
  it('mixed fraction forms scale the exact pack once', () => {
    const cases: Array<[string, number]> = [
      ['1/2 pack', 146],
      ['2 1/2 packs', 730],
      ['dedh pack', 438],
      ['dhai pack', 730],
      ['three quarters pack', 219],
      ['two thirds pack', 195],
      ['50% pack', 146],
      ['pack ka 50 percent', 146],
      ['½ pack', 146],
      ['2½ packs', 730],
      ['⅔ pack', 195],
      ['1/2 serving', 73],
      ['50% serving', 73],
      ['½ serving', 73],
    ];
    for (const [quantity, calories] of cases) {
      const merged = mergeMixedPacketComponentEstimate(mixed(quantity), candidate(), 'photo');
      expect(merged?.ingredients?.[0]?.estimated_calories, quantity).toBe(calories);
    }
  });

  it('transcript amount forms read grams servings percent and fractions', () => {
    expect(statedPacketCount('Kurkure 1/2 pack khaya', 56.2, 28.1)).toMatchObject({ scale: 0.5 });
    expect(statedPacketCount('Kurkure 28.1 g khaya', 56.2, 28.1)).toMatchObject({ scale: 0.5 });
    expect(statedPacketCount('Kurkure 1 serving khaya', 56.2, 28.1)).toMatchObject({ scale: 0.5 });
    expect(statedPacketCount('Kurkure 2 servings khaye', 56.2, 28.1)).toMatchObject({ scale: 1 });
    expect(statedPacketCount('Kurkure 50% khaya', 56.2, 28.1)).toMatchObject({ scale: 0.5 });
    expect(statedPacketCount('Kurkure pack ka 50 percent khaya', 56.2, 28.1)).toMatchObject({ scale: 0.5 });
    expect(statedPacketCount('Kurkure dedh pack khaya', 56.2, 28.1)).toMatchObject({ scale: 1.5 });
    expect(statedPacketCount('Kurkure dhai pack khaya', 56.2, 28.1)).toMatchObject({ scale: 2.5 });
    expect(statedPacketCount('Kurkure three quarters pack khaya', 56.2, 28.1)).toMatchObject({ scale: 0.75 });
    expect(statedPacketCount('Kurkure two thirds pack khaya', 56.2, 28.1)).toMatchObject({ scale: 2 / 3 });
    expect(statedPacketCount('Kurkure ½ pack khaya', 56.2, 28.1)).toMatchObject({ scale: 0.5 });
    expect(statedPacketCount('Kurkure khaya', 56.2, 28.1)).toBeNull();
  });
});

describe('round44 exact optional and identity losses', () => {
  it('contradicting exact optional drops unknown and core stands', () => {
    const bad = candidate({
      nutrition_per_pack: { ...candidateInput.nutrition_per_pack, fiber_g: 10, sodium_mg: 2000 },
    });
    expect(bad.nutrition_per_100g.fiber_g).toBeUndefined();
    expect(bad.nutrition_per_100g.sodium_mg).toBeUndefined();
    expect(bad.nutrition_per_pack?.fiber_g).toBeUndefined();
    expect(bad.nutrition_per_pack?.sodium_mg).toBeUndefined();
    expect(bad.nutrition_per_pack?.calories_kcal).toBe(292);
    expect(bad.nutrition_per_100g.protein_g).toBeCloseTo(6.76, 1);
  });

  it('exact zero past rounding keeps the printed value', () => {
    const zero = candidate({
      nutrition_per_pack: { ...candidateInput.nutrition_per_pack, fiber_g: 0 },
    });
    expect(zero.nutrition_per_100g.fiber_g).toBe(3.6);
    expect(zero.nutrition_per_pack?.fiber_g).toBeUndefined();
    const rounded = candidate({
      nutrition_per_100g: { ...candidateInput.nutrition_per_100g, fiber_g: 0.4 },
      nutrition_per_pack: { ...candidateInput.nutrition_per_pack, fiber_g: 0 },
    });
    expect(rounded.nutrition_per_100g.fiber_g).toBe(0);
    expect(rounded.nutrition_per_pack?.fiber_g).toBe(0);
  });

  it('exact optional survives without exact core', () => {
    const optionalOnly = candidate({ nutrition_per_pack: { fiber_g: 2 } });
    expect(optionalOnly.nutrition_per_pack).toEqual({ fiber_g: 2 });
    expect(optionalOnly.nutrition_per_100g.fiber_g).toBeCloseTo(3.56, 1);
  });

  it('serving over pack drops serving and keeps core', () => {
    const served = candidate({ serving_size_g: 100 });
    expect(served.serving_size_g).toBeUndefined();
    expect(served.nutrition_per_pack?.calories_kcal).toBe(292);
    expect(served.pack_weight_g).toBe(56.2);
  });

  it('joined logo identity matches spaced logo identity', () => {
    const thums = cleanPacketSearchCandidate({
      ...candidateInput,
      brand: 'Thums Up',
      product_name: 'Cola',
      variant: undefined,
    }, [{ title: 'blinkit.com' }])!;
    const estimate: ScannerEstimate = {
      food_type: 'packet',
      food_name: 'ThumsUp Cola',
      brand: 'ThumsUp',
      price_inr: 20,
      serving_description: '1 pack',
      estimated_calories: 292,
      protein_g: 3.8,
      carbs_g: 33.3,
      fat_g: 16,
      confidence: 'high',
    };
    expect(packetIdentityMatches(estimate, thums)).toBe(true);
    expect(packetIdentityMatches(
      { ...estimate, brand: 'Thums Up', food_name: 'Thums Up Cola' },
      { ...thums, brand: 'ThumsUp', product_name: 'Cola' },
    )).toBe(true);
  });
});

describe('round44 gate and photo schema', () => {
  it('voice back label claim gates unknown', () => {
    const gated = gateUnsearchedPacket({
      food_type: 'back_label',
      food_name: 'Chips',
      serving_description: '1 pack',
      estimated_calories: 292,
      protein_g: 3.8,
      carbs_g: 33.3,
      fat_g: 16,
      fiber_g: 2,
      sugar_g: 1.9,
      confidence: 'high',
    }, 'voice');
    expect(gated.needs_pack_weight).toBe(true);
    expect(gated.source_badges).toEqual(['unknown']);
    expect(gated.fiber_g).toBeUndefined();
    expect(gated.sugar_g).toBeUndefined();
  });

  it('photo prompts and schema carry trans and added sugar', () => {
    for (const prompt of [AI_MEAL_PROMPT, AI_LABEL_PROMPT, AI_PACKET_PROMPT]) {
      expect(prompt).toContain('"trans_fat_g": number');
      expect(prompt).toContain('"added_sugar_g": number');
    }
    const source = readFileSync('src/services/aiMealScanner.ts', 'utf8');
    expect(source).toContain("trans_fat_g: { type: 'number' }, added_sugar_g: { type: 'number' }");
    expect(source).toContain("['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g', 'trans_fat_g', 'added_sugar_g']");
    expect(source.match(/estimate\.trans_fat_g === undefined \|\| estimate\.added_sugar_g === undefined/g)).toHaveLength(2);
  });
});

describe('round44 byok typed and voice amount', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  const modelEstimate = {
    food_type: 'packet',
    food_name: 'Kurkure Masala Munch',
    brand: 'Kurkure',
    product_variant: 'Masala Munch',
    price_inr: 20,
    claims: [],
    needs_pack_weight: true,
    serving_description: '2 packs',
    estimated_calories: 584,
    protein_g: 7.6,
    carbs_g: 66.6,
    fat_g: 32,
    fiber_g: 4,
    sugar_g: 3.8,
    ingredients: [{
      name: 'Kurkure Masala Munch', quantity: '2 packs', source: 'label unknown',
      estimated_calories: 584, protein_g: 7.6, carbs_g: 66.6, fat_g: 32,
      fiber_g: 4, sugar_g: 3.8,
    }],
    confidence: 'medium',
  };
  const gemini = (value: unknown, grounded = false) => new Response(JSON.stringify({
    candidates: [{
      content: { parts: [{ text: JSON.stringify(value) }] },
      ...(grounded ? {
        groundingMetadata: {
          groundingChunks: [{ web: { uri: 'https://www.blinkit.com/prn/x/prid/1', title: 'blinkit.com' } }],
        },
      } : {}),
    }],
  }));
  const run = async (text: string) => {
    state.credentials.mockResolvedValue({ mode: 'byok', apiKey: 'test-key' });
    const request = vi.fn()
      .mockResolvedValueOnce(gemini(modelEstimate))
      .mockResolvedValue(gemini(candidateInput, true));
    vi.stubGlobal('fetch', request);
    const result = await estimateVoiceMeal({ text });
    expect(request).toHaveBeenCalledTimes(2);
    return result;
  };

  it('stated grams scale all ten nutrients and model text proves nothing', async () => {
    const result = await run('Kurkure Masala Munch 28.1 g khaya');
    expect(result.estimated_calories).toBe(146);
    expect(result.protein_g).toBe(1.9);
    expect(result.fiber_g).toBe(1);
    expect(result.sugar_g).toBe(1);
    expect(result.sodium_mg).toBe(225);
    expect(result.saturated_fat_g).toBe(1.8);
    expect(result.trans_fat_g).toBe(0.1);
    expect(result.added_sugar_g).toBe(0.5);
    expect(result.serving_grams).toBe(28.1);
  });

  it('stated servings and percent scale the exact pack', async () => {
    expect((await run('Kurkure Masala Munch 1 serving khaya')).estimated_calories).toBe(146);
    expect((await run('Kurkure Masala Munch 50% khaya')).estimated_calories).toBe(146);
    expect((await run('Kurkure Masala Munch 1/2 pack khaya')).estimated_calories).toBe(146);
  });

  it('no stated amount stays one pack beside model two packs', async () => {
    const result = await run('Kurkure Masala Munch khaya');
    expect(result.estimated_calories).toBe(292);
    expect(result.trans_fat_g).toBe(0.2);
    expect(result.added_sugar_g).toBe(1);
  });
});
