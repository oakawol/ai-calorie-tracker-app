import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  cleanPacketSearchCandidate,
  isBrandedPacketEstimate,
  mergePacketSearchEstimate,
  normalizePacketText,
  packetIdentityMatches,
  packetTextIncludes,
  preserveHomeMealEstimate,
  preserveMixedPacketEstimate,
} from './packet-search.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');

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
const candidate = (patch = {}) =>
  cleanPacketSearchCandidate({ ...candidateInput, ...patch }, [{ title: 'blinkit.com' }]);
const estimate = (patch = {}) => ({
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

test('round26 server canonical logo brand and word boundaries', () => {
  assert.equal(normalizePacketText("Haldiram's"), normalizePacketText('Haldiram'));
  assert.equal(normalizePacketText('Haldiram s'), normalizePacketText('Haldirams'));
  assert.equal(normalizePacketText('NO!CE'), normalizePacketText('Noice'));
  assert.equal(packetTextIncludes('sugar freely', 'sugar free'), false);
  assert.equal(packetIdentityMatches(
    estimate({ brand: "Haldiram's", food_name: "Haldiram's Jowar Puffs Chatpata Masala" }),
    candidate({ brand: 'Haldiram' }),
  ), true);
  assert.equal(packetIdentityMatches(
    estimate({ brand: undefined, food_name: 'Samul Jowar Puffs Chatpata Masala' }),
    candidate({ brand: 'Amul' }),
  ), false);
  assert.equal(packetIdentityMatches(
    estimate({ product_variant: 'Classic', food_name: 'Kurkure Jowar Puffs Classic' }),
    candidate({ variant: undefined, product_name: 'Jowar Puffs Classical' }),
  ), false);
});

test('round26 server claims negation never proves the opposite claim', () => {
  assert.equal(packetIdentityMatches(estimate(), candidate()), true);
  assert.equal(packetIdentityMatches(
    estimate({ claims: ['Added sugar'] }),
    candidate({ claims: ['No added sugar'] }),
  ), false);
  assert.equal(packetIdentityMatches(
    estimate({ claims: ['Sugar free'] }),
    candidate({ claims: ['Not sugar free'] }),
  ), false);
  assert.equal(packetIdentityMatches(
    estimate({ claims: ['Baked not fried'] }),
    candidate({ claims: ['Baked not fried'] }),
  ), true);
});

test('round26 server branded predicate covers every typed voice signal', () => {
  const base = estimate({
    brand: undefined, product_variant: undefined, price_inr: undefined,
    claims: undefined, needs_pack_weight: undefined, food_type: 'unclear',
  });
  assert.equal(isBrandedPacketEstimate(base), false);
  for (const patch of [
    { brand: 'Kurkure' },
    { product_variant: 'Chatpata Masala' },
    { price_inr: 20 },
    { claims: ['No palm oil'] },
    { pack_weight_grams: 56.2 },
    { needs_pack_weight: true },
    { food_type: 'packet' },
    { food_type: 'back_label' },
    { food_type: 'mixed' },
  ]) {
    assert.equal(isBrandedPacketEstimate({ ...base, ...patch }), true, JSON.stringify(patch));
  }
  // The server voice gate uses this one predicate, and a branded
  // voice item searches once even with invented complete values.
  assert.match(serverSource, /const branded = isBrandedPacketEstimate\(estimate\);/);
  assert.match(serverSource, /kind === 'photo' \|\| kind === 'voice'/);
});

test('round26 server home meal strips searched and packet origin', () => {
  const home = preserveHomeMealEstimate({
    ...estimate({ food_type: 'home_meal' }),
    source_name: 'Blinkit',
    source_url: 'https://blinkit.com/fake',
    source_confidence: 'high',
    source_badges: ['front', 'back_label', 'web_search'],
  });
  assert.equal(home.source_badges, undefined);
  assert.equal(home.source_name, undefined);
  assert.equal(home.source_url, undefined);
  assert.equal(home.source_confidence, undefined);
});

test('round26 server voice merge never carries front or back badges', () => {
  const merged = mergePacketSearchEstimate({
    ...estimate(),
    source_badges: ['front', 'back_label', 'unknown'],
  }, candidate(), 'voice');
  assert.deepEqual(merged.source_badges, ['google_search', 'unknown']);
  assert.equal(merged.source_badges.includes('front'), false);
  assert.equal(merged.source_badges.includes('back_label'), false);
  assert.equal(merged.source_name, 'Blinkit');
});

test('round26 server mixed voice preserve strips packet photo badges', () => {
  const preserved = preserveMixedPacketEstimate({
    ...estimate({ food_type: 'mixed' }),
    serving_description: '1 pack and roti',
    ingredients: [
      {
        name: 'Kurkure Jowar Puffs Chatpata Masala', quantity: '1 pack',
        source: 'label unknown', estimated_calories: 104, protein_g: 1,
        carbs_g: 12, fat_g: 6,
      },
      {
        name: 'Roti', quantity: '1 roti', source: 'typical recipe estimate',
        estimated_calories: 100, protein_g: 3, carbs_g: 18, fat_g: 2,
        fiber_g: 2, sugar_g: 1,
      },
    ],
    source_badges: ['front', 'back_label'],
  }, 'voice');
  assert.deepEqual(preserved.source_badges, ['unknown']);
});

test('round26 server printed merge with no search fill strips source origin', () => {
  const merged = mergePacketSearchEstimate({
    ...estimate({ needs_pack_weight: undefined }),
    pack_weight_grams: 56.2,
    serving_grams: 56.2,
    serving_description: '1 pack (56.2 g)',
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
  }, candidate(), 'packet');
  assert.deepEqual(merged.source_badges, ['front', 'back_label', 'unknown']);
  assert.equal(merged.source_name, undefined);
  assert.equal(merged.source_url, undefined);
  assert.equal(merged.source_confidence, undefined);
});

test('round26 server model schema never asks for searched origin', () => {
  const schema = serverSource.slice(
    serverSource.indexOf('const SCANNER_SCHEMA'),
    serverSource.indexOf('const PHOTO_PROMPT'),
  );
  assert.equal(schema.includes('source_name'), false);
  assert.equal(schema.includes('source_url'), false);
  assert.equal(schema.includes('google_search'), false);
  assert.equal(schema.includes('web_search'), false);
  assert.equal(schema.includes('open_food_facts'), false);
});
