import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanPacketSearchCandidate } from './packet-search.mjs';

const rawCandidate = (overrides = {}) => ({
  exact_match: true, brand: 'Kurkure', product_name: 'Masala Munch',
  variant: 'Masala Munch', price_inr: 20, claims: [],
  pack_weight_g: 56.2, serving_size_g: 28.1, candidate_weights_g: [56.2],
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
  source_url: 'https://www.blinkit.com/prn/x/prid/1', confidence: 'high',
  ...overrides,
});
const candidate = (overrides = {}) => cleanPacketSearchCandidate(rawCandidate(overrides));

test('round44 contradicting exact optional drops unknown and core stands', () => {
  const bad = candidate({
    nutrition_per_pack: {
      ...rawCandidate().nutrition_per_pack, fiber_g: 10, sodium_mg: 2000,
    },
  });
  assert.ok(bad);
  assert.equal(bad.nutrition_per_100g.fiber_g, undefined);
  assert.equal(bad.nutrition_per_100g.sodium_mg, undefined);
  assert.equal(bad.nutrition_per_pack.fiber_g, undefined);
  assert.equal(bad.nutrition_per_pack.sodium_mg, undefined);
  assert.equal(bad.nutrition_per_pack.calories_kcal, 292);
});

test('round44 exact zero past rounding keeps the printed value', () => {
  const zero = candidate({
    nutrition_per_pack: { ...rawCandidate().nutrition_per_pack, fiber_g: 0 },
  });
  assert.ok(zero);
  assert.equal(zero.nutrition_per_100g.fiber_g, 3.6);
  assert.equal(zero.nutrition_per_pack.fiber_g, undefined);
  const rounded = candidate({
    nutrition_per_100g: { ...rawCandidate().nutrition_per_100g, fiber_g: 0.4 },
    nutrition_per_pack: { ...rawCandidate().nutrition_per_pack, fiber_g: 0 },
  });
  assert.ok(rounded);
  assert.equal(rounded.nutrition_per_100g.fiber_g, 0);
  assert.equal(rounded.nutrition_per_pack.fiber_g, 0);
});

test('round44 exact optional without exact core still checks the printed basis', () => {
  const bad = candidate({ nutrition_per_pack: { fiber_g: 10 } });
  assert.ok(bad);
  assert.equal(bad.nutrition_per_100g.fiber_g, undefined);
  assert.equal(bad.nutrition_per_pack, undefined);
  assert.equal(bad.nutrition_per_100g.calories_kcal, 519);
  const good = candidate({ nutrition_per_pack: { fiber_g: 2 } });
  assert.ok(good);
  assert.deepEqual(good.nutrition_per_pack, { fiber_g: 2 });
});

test('round44 serving over pack drops serving and keeps core', () => {
  const served = candidate({ serving_size_g: 100 });
  assert.ok(served);
  assert.equal(served.serving_size_g, undefined);
  assert.equal(served.nutrition_per_pack.calories_kcal, 292);
});
