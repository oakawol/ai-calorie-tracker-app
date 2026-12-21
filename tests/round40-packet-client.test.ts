import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  cleanPacketSearchCandidate,
  isIdentityRescuePlaceholder,
  mergeMixedPacketComponentEstimate,
  mergePacketSearchEstimate,
  normalizePacketText,
  packetIdentityMatches,
  type PacketSearchCandidate,
} from '../shared/packetSearch';
import type { ScannerEstimate } from '../shared/types';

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
  },
  nutrition_per_pack: {
    calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    fiber_g: 2, sugar_g: 1.9, sodium_mg: 450,
  },
  source_name: 'Blinkit',
  source_url: 'https://www.blinkit.com/prn/x/prid/1',
  confidence: 'high',
};
const candidate = (patch: Record<string, unknown> = {}): PacketSearchCandidate =>
  cleanPacketSearchCandidate({ ...candidateInput, ...patch }, [{ title: 'blinkit.com' }])!;
const estimate = (patch: Partial<ScannerEstimate> = {}): ScannerEstimate => ({
  food_type: 'packet',
  food_name: 'Kurkure Masala Munch',
  brand: 'Kurkure',
  product_variant: 'Masala Munch',
  price_inr: 20,
  claims: [],
  serving_description: '1 pack',
  needs_pack_weight: true,
  estimated_calories: 1,
  protein_g: 0,
  carbs_g: 0,
  fat_g: 0,
  confidence: 'medium',
  source_badges: ['front', 'unknown'],
  ...patch,
});
const mixed = (quantity: string): ScannerEstimate => ({
  ...estimate(),
  food_type: 'mixed',
  food_name: 'Kurkure Masala Munch with dal',
  estimated_calories: 442,
  protein_g: 8.8,
  carbs_g: 53.3,
  fat_g: 16.5,
  ingredients: [
    { name: 'Kurkure Masala Munch', quantity, source: 'AI estimate', estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16 },
    { name: 'Dal', quantity: '1 bowl', source: 'AI estimate', estimated_calories: 150, protein_g: 5, carbs_g: 20, fat_g: 0.5 },
  ],
});

describe('round40 client packet fixes', () => {
  it('identity rescue placeholder merges searched core', () => {
    const rescue = estimate({ pack_weight_grams: 56.2 });
    expect(isIdentityRescuePlaceholder(rescue)).toBe(true);
    for (const kind of ['packet', 'label', 'photo']) {
      const merged = mergePacketSearchEstimate(rescue, candidate(), kind)!;
      expect(merged.estimated_calories).toBe(292);
      expect(merged.protein_g).toBe(3.8);
      expect(merged.source_badges).not.toContain('back_label');
    }
  });

  it('logo ampersand spelling and Protein plus variant stay exact', () => {
    expect(normalizePacketText('Ben & Jerry')).toBe(normalizePacketText('Ben and Jerry'));
    expect(normalizePacketText('Protein+')).toBe('protein plus');
    expect(packetIdentityMatches(
      estimate({ brand: 'Ben and Jerry', food_name: 'Ben and Jerry Chunky Monkey', product_variant: 'Chunky Monkey', price_inr: undefined }),
      candidate({ brand: "Ben & Jerry's", product_name: 'Chunky Monkey', variant: 'Chunky Monkey', price_inr: undefined }),
    )).toBe(true);
    expect(packetIdentityMatches(
      estimate({ brand: 'A and W', food_name: 'A and W Root Beer', product_variant: 'Root Beer', price_inr: undefined }),
      candidate({ brand: 'A&W', product_name: 'Root Beer', variant: 'Root Beer', price_inr: undefined }),
    )).toBe(true);
    expect(cleanPacketSearchCandidate({
      ...candidateInput,
      brand: 'A&W',
      product_name: 'Root Beer',
      variant: 'Root Beer',
      source_url: 'https://www.aw.com/root-beer',
    }, [{ title: 'aw.com' }])).not.toBeNull();
    expect(cleanPacketSearchCandidate({
      ...candidateInput,
      brand: 'Ben and Jerry',
      product_name: 'Chunky Monkey',
      variant: 'Chunky Monkey',
      source_url: 'https://www.benjerry.com/chunky-monkey',
    }, [{ title: 'benjerry.com' }])).not.toBeNull();
    expect(packetIdentityMatches(
      estimate({ brand: 'Yoga Bar', food_name: 'Yoga Bar Protein', product_variant: 'Protein', price_inr: undefined }),
      candidate({ brand: 'Yoga Bar', product_name: 'Protein+', variant: 'Protein+', price_inr: undefined }),
    )).toBe(false);
    expect(packetIdentityMatches(
      estimate({ brand: 'Yoga Bar', food_name: 'Yoga Bar Protein Plus', product_variant: 'Protein Plus', price_inr: undefined }),
      candidate({ brand: 'Yoga Bar', product_name: 'Protein+', variant: 'Protein+', price_inr: undefined }),
    )).toBe(true);
  });

  it('mixed Hindi fractions repeated share and bound amounts', () => {
    const calories = (quantity: string) =>
      mergeMixedPacketComponentEstimate(mixed(quantity), candidate(), 'voice')
        ?.ingredients?.[0]?.estimated_calories ?? null;
    expect(calories('paune do pack')).toBe(511);
    expect(calories('sawa do pack')).toBe(657);
    expect(calories('teen chauthai pack')).toBe(219);
    expect(calories('do tihai pack')).toBe(195);
    expect(calories('half pack and half pack')).toBe(292);
    expect(calories('1 pack and 1 pack')).toBe(584);
    expect(calories('my share half pack')).toBe(146);
    expect(calories('1 pack shared')).toBeNull();
    expect(calories('pack ka 150 percent hissa')).toBeNull();
    expect(calories('paune gyarah pack')).toBeNull();
    expect(calories('25 packs')).toBeNull();
  });

  it('voice typed stated amount guard is wired', () => {
    const source = readFileSync('src/services/voiceMealLogger.ts', 'utf8');
    expect(source).toContain('function statedPacketCount');
    expect(source).toContain('paune');
    expect(source).toContain('chauthai');
    expect(source).toContain('never fall back to one whole pack');
  });
});
