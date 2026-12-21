import { describe, expect, it } from 'vitest';
import { parseScannerNumber } from '../shared/ingredientEstimate';
import {
  canonicalPacketClaim,
  cleanPacketSearchCandidate,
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
  estimated_calories: 292,
  protein_g: 3.8,
  carbs_g: 33.3,
  fat_g: 16,
  confidence: 'high',
  ...patch,
});

describe('round41 client packet fixes', () => {
  it('flavour tokens stay exact on client', () => {
    for (const flavour of [
      'Paneer Tikka', 'Aloo Bhujia', 'Barbeque', 'Barbecue', 'Vinegar',
      'Butter', 'Ghee', 'Korean', 'Mexican', 'Hakka', 'Punjabi',
      'Tadka', 'Biryani', 'Fiery', 'Hot',
    ]) {
      expect(packetIdentityMatches(
        estimate({ brand: 'Acme', food_name: 'Acme Chips', product_variant: 'Classic', price_inr: undefined }),
        candidate({ brand: 'Acme', product_name: `Chips ${flavour}`, variant: 'Classic', price_inr: undefined }),
      )).toBe(false);
      expect(packetIdentityMatches(
        estimate({
          brand: 'Acme', food_name: `Acme Chips ${flavour}`,
          product_variant: flavour, price_inr: undefined,
        }),
        candidate({ brand: 'Acme', product_name: `Chips ${flavour}`, variant: flavour, price_inr: undefined }),
      )).toBe(true);
    }
    expect(packetIdentityMatches(
      estimate({ brand: 'Acme', food_name: 'Acme Chips Barbeque', product_variant: 'Barbeque', price_inr: undefined }),
      candidate({ brand: 'Acme', product_name: 'Chips Barbecue', variant: 'Barbecue', price_inr: undefined }),
    )).toBe(true);
  });

  it('plural identity folds ies and oes on client', () => {
    for (const [plural, singular] of [
      ['Strawberries', 'Strawberry'], ['Tomatoes', 'Tomato'],
      ['Mangoes', 'Mango'], ['Candies', 'Candy'],
      ['Cookies', 'Cookie'], ['Brownies', 'Brownie'],
    ] as const) {
      expect(normalizePacketText(plural)).toBe(normalizePacketText(singular));
      expect(packetIdentityMatches(
        estimate({
          brand: 'Acme', food_name: `Acme ${plural} Bar`,
          product_variant: plural, price_inr: undefined,
        }),
        candidate({
          brand: 'Acme', product_name: `${singular} Bar`,
          variant: singular, price_inr: undefined,
        }),
      )).toBe(true);
    }
  });

  it('claims organic natural whole wheat and fat match on client', () => {
    for (const [left, right] of [
      ['100 percent organic', 'Organic'], ['100% organic', 'Organic'],
      ['100 percent natural', 'Natural'], ['All natural', 'Natural'],
      ['100 percent whole wheat', 'Whole wheat'], ['Wholewheat', 'Whole wheat'],
      ['Whole wheat flour', 'Whole wheat'], ['Fat free', 'No fat'],
      ['Zero fat', 'No fat'], ['0g fat', 'No fat'], ['Fat 0 g', 'No fat'],
      ['Saturated fat free', 'No saturated fat'],
    ] as const) {
      expect(canonicalPacketClaim(left)).toBe(canonicalPacketClaim(right));
      expect(packetIdentityMatches(
        estimate({ claims: [left] }), candidate({ claims: [right] }),
      )).toBe(true);
    }
    expect(canonicalPacketClaim('Low fat')).not.toBe(canonicalPacketClaim('No fat'));
    expect(canonicalPacketClaim('No saturated fat')).not.toBe(canonicalPacketClaim('No fat'));
  });

  it('Hindi numeric units read exact and approx stays unknown', () => {
    expect(parseScannerNumber('56.2 ग्राम', 'gram')).toBe(56.2);
    expect(parseScannerNumber('250 मिलीलीटर', 'gram')).toBe(250);
    expect(parseScannerNumber('20 रुपये', 'rupee')).toBe(20);
    expect(parseScannerNumber('रु 20', 'rupee')).toBe(20);
    expect(parseScannerNumber('५६.२ ग्राम', 'gram')).toBe(56.2);
    expect(parseScannerNumber('लगभग 56.2 ग्राम', 'gram')).toBeNaN();
  });
});
