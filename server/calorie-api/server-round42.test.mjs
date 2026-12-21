import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  cleanPacketSearchCandidate, mergeMixedPacketComponentEstimate,
  mergePacketSearchEstimate, normalizePacketText, openFoodFactsCandidate,
  packetCandidateWithSourceEvidence, packetIdentityMatches, packetSearchPrompt,
  parsePacketNumericValue, preserveMixedPacketEstimate, rankPacketSearchItems,
} from './packet-search.mjs';
import { voicePackAmountFromTranscript } from './server-round24.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');

const candidate = (overrides = {}) => cleanPacketSearchCandidate({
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
const estimate = {
  brand: 'Kurkure', food_name: 'Kurkure Masala Munch',
  product_variant: 'Masala Munch', price_inr: 20, claims: [],
};
const mixed = quantity => ({
  food_type: 'mixed', food_name: 'Kurkure Masala Munch and dal',
  brand: 'Kurkure', product_variant: 'Masala Munch', price_inr: 20, claims: [],
  needs_pack_weight: true, serving_description: 'mixed meal',
  estimated_calories: 492, protein_g: 13.8, carbs_g: 63.3, fat_g: 21,
  confidence: 'medium',
  ingredients: [
    {
      name: 'Kurkure Masala Munch', quantity, source: 'AI estimate',
      estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    },
    {
      name: 'Dal', quantity: '1 bowl', source: 'AI estimate',
      estimated_calories: 200, protein_g: 10, carbs_g: 30, fat_g: 5,
      fiber_g: 5, sugar_g: 2,
    },
  ],
});

test('round42 Rs20 pack price guard voice and mixed', () => {
  assert.equal(voicePackAmountFromTranscript('Rs 20 pack khaya aur dal khayi', 56.2).count, 1);
  assert.equal(voicePackAmountFromTranscript('20 rupees wala pack khaya', 56.2).count, 1);
  assert.equal(voicePackAmountFromTranscript('do Rs 20 pack khaye', 56.2).count, 2);
  assert.equal(voicePackAmountFromTranscript('Rs 20 ke do pack khaye', 56.2).count, 2);
  assert.equal(voicePackAmountFromTranscript('aadha Rs 20 pack khaya', 56.2).count, 0.5);
  assert.equal(mergeMixedPacketComponentEstimate(mixed('Rs 20 pack'), candidate(), 'voice')
    .ingredients[0].estimated_calories, 292);
  assert.equal(mergeMixedPacketComponentEstimate(mixed('2 Rs 20 packs'), candidate(), 'voice')
    .ingredients[0].estimated_calories, 584);
  assert.equal(mergeMixedPacketComponentEstimate(mixed('20 rupees wala pack'), candidate(), 'voice')
    .ingredients[0].estimated_calories, 292);
});

test('round42 plural ches shes xes chillies fries and flavour tokens', () => {
  const pairs = [
    ['Sandwiches', 'Sandwich'], ['Dishes', 'Dish'], ['Boxes', 'Box'],
    ['Chillies', 'Chilli'], ['Fries', 'Fry'], ['Peaches', 'Peach'],
  ];
  for (const [plural, singular] of pairs) {
    assert.equal(normalizePacketText(plural), normalizePacketText(singular), plural);
  }
  for (const flavour of [
    'Sriracha', 'Teriyaki', 'Chipotle', 'Pesto', 'Alfredo',
    'Makhani', 'Korma', 'Vindaloo',
  ]) {
    const acme = candidate({
      brand: 'Acme', product_name: `Chips ${flavour}`, variant: 'Classic', price_inr: undefined,
    });
    assert.equal(packetIdentityMatches(
      { brand: 'Acme', food_name: 'Acme Chips', product_variant: 'Classic', claims: [] }, acme,
    ), false, flavour);
    assert.equal(packetIdentityMatches(
      {
        brand: 'Acme', food_name: `Acme Chips ${flavour}`,
        product_variant: flavour, claims: [],
      },
      candidate({
        brand: 'Acme', product_name: `Chips ${flavour}`, variant: flavour, price_inr: undefined,
      }),
    ), true, flavour);
  }
});

test('round42 Exa dedupe keeps distinct sizes and drops true duplicates', () => {
  const items = [
    {
      title: 'Kurkure Masala Munch',
      snippet: 'Net weight 56.2 g MRP Rs 20',
      link: 'https://www.blinkit.com/prn/x/prid/1',
    },
    {
      title: 'Kurkure Masala Munch',
      snippet: 'Net weight 112.4 g MRP Rs 40',
      link: 'https://www.blinkit.com/prn/x/prid/2',
    },
    {
      title: 'Kurkure Masala Munch',
      snippet: 'Net weight 56.2 g MRP Rs 20',
      link: 'https://www.blinkit.com/prn/x/prid/3',
    },
  ];
  const ranked = rankPacketSearchItems(items, estimate);
  assert.equal(ranked.length, 2);
  assert.ok(ranked.some(item => item.snippet.includes('112.4')));
  const prompt = packetSearchPrompt(estimate, 'photo');
  assert.match(prompt, /Distinct source pack sizes use the multi size rule/);
  assert.equal((serverSource.match(/await exaPacketSearch\(/g) || []).length, 1);
  assert.ok(serverSource.indexOf('await exaPacketSearch(searchEstimate, kind)')
    < serverSource.indexOf('await openFoodFactsPacketSearch(searchEstimate)'));
});

test('round42 Hindi MRP rupees label price evidence and parse', () => {
  const per100 = 'energy 519 kcal protein 6.7 g carbohydrate 59.3 g fat 28.5 g';
  for (const price of [
    'एमआरपी रुपये 20', 'अधिकतम खुदरा मूल्य रुपये 20', 'MRP रुपये 20',
    'लेबल कीमत 20 रुपये', 'कीमत रुपये 20', 'रुपये 20',
  ]) {
    const item = {
      title: 'Kurkure Masala Munch',
      snippet: `${price}. Net weight 56.2 g. Nutrition per 100 g: ${per100}`,
      link: 'https://www.blinkit.com/prn/x/prid/1',
    };
    assert.ok(packetCandidateWithSourceEvidence(candidate(), [item], estimate), price);
  }
  assert.equal(parsePacketNumericValue('एमआरपी 20 रुपये', 100000, 'rupee'), 20);
  assert.equal(parsePacketNumericValue('कीमत रुपये 20', 100000, 'rupee'), 20);
  assert.equal(parsePacketNumericValue('MRP Rs 20', 100000, 'rupee'), 20);
  assert.ok(Number.isNaN(parsePacketNumericValue('एमआरपी 20 रुपये', 5000, 'gram')));
});

test('round42 printed optional wins once with printed badge and weight', () => {
  const printed = {
    food_type: 'back_label', brand: 'Kurkure', food_name: 'Kurkure Masala Munch',
    product_variant: 'Masala Munch', price_inr: 20, claims: [],
    needs_pack_weight: true, pack_weight_grams: 56, label_serving_grams: 28.1,
    serving_grams: 56, serving_description: '1 pack',
    estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    fiber_g: 2.4, sugar_g: 1.9, sodium_mg: 450,
    saturated_fat_g: 3.5, trans_fat_g: 0.2, added_sugar_g: 1,
    confidence: 'high', source_badges: ['back_label'],
  };
  const merged = mergePacketSearchEstimate(printed, candidate(), 'packet');
  assert.equal(merged.fiber_g, 2.4);
  assert.equal(merged.pack_weight_grams, 56);
  assert.equal(merged.needs_pack_weight, undefined);
  assert.deepEqual(merged.source_badges, ['front', 'back_label']);
  assert.equal(merged.source_url, undefined);
  const unknown = mergePacketSearchEstimate(
    { ...printed, sugar_g: undefined },
    candidate({
      nutrition_per_100g: {
        calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5, fiber_g: 3.6,
      },
      nutrition_per_pack: {
        calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16, fiber_g: 2,
      },
    }),
    'packet',
  );
  assert.equal(unknown.sugar_g, undefined);
  assert.ok(unknown.source_badges.includes('unknown'));
});

test('round42 container words in voice and mixed amounts', () => {
  for (const [text, count] of [
    ['do sachet khaye', 2], ['aadha box khaya', 0.5], ['ek tub khaya', 1],
    ['do jar khaye', 2], ['ek carton khaya', 1], ['sachet ka aadha khaya', 0.5],
  ]) {
    assert.equal(voicePackAmountFromTranscript(text, 56.2).count, count, text);
  }
  for (const quantity of ['2 sachets', 'half box', '1 tub', '2 jars', '1 carton']) {
    assert.ok(mergeMixedPacketComponentEstimate(mixed(quantity), candidate(), 'voice'), quantity);
  }
  assert.equal(mergeMixedPacketComponentEstimate(mixed('2 sachets'), candidate(), 'voice')
    .ingredients[0].estimated_calories, 584);
  assert.equal(mergeMixedPacketComponentEstimate(mixed('half box'), candidate(), 'voice')
    .ingredients[0].estimated_calories, 146);
});

test('round42 printed mixed weight stays beside needs flag', () => {
  const printedMixed = mixed('1 pack');
  printedMixed.pack_weight_grams = 56.2;
  printedMixed.fiber_g = 7;
  printedMixed.sugar_g = 3.9;
  printedMixed.ingredients[0] = {
    ...printedMixed.ingredients[0], source: 'printed label', fiber_g: 2.4, sugar_g: 1.9,
  };
  const preserved = preserveMixedPacketEstimate(printedMixed, 'photo');
  assert.equal(preserved.pack_weight_grams, 56.2);
  assert.equal(preserved.needs_pack_weight, undefined);
  assert.ok(preserved.source_badges.includes('back_label'));
  assert.equal(preserved.source_url, undefined);
  const merged = mergeMixedPacketComponentEstimate(printedMixed, candidate(), 'photo');
  assert.equal(merged.ingredients[0].fiber_g, 2.4);
  assert.equal(merged.pack_weight_grams, 56.2);
  assert.ok(!merged.source_badges.includes('web_search'));
});

test('round42 OFF quantity sugar free whole wheat is not promo', () => {
  const off = quantity => openFoodFactsCandidate({
    code: '12345678', product_name: 'Masala Munch', brands: 'Kurkure', quantity,
    labels_tags: ['en:sugar-free', 'en:whole-wheat'],
    nutriments: {
      'energy-kcal_100g': 519, proteins_100g: 6.7,
      carbohydrates_100g: 59.3, fat_100g: 28.5,
    },
  });
  for (const quantity of [
    '56.2 g Sugar Free', 'Sugar Free 56.2 g', '100% Whole Wheat 400 g',
    '400 g 100% Whole Wheat', '400 g Whole Wheat Sugar Free',
  ]) {
    assert.ok(off(quantity)?.pack_weight_g > 0, quantity);
  }
  assert.deepEqual(off('400 g Whole Wheat Sugar Free').claims, ['Sugar free', 'Whole wheat']);
  assert.equal(off('50 g + 10 g free'), null);
  assert.equal(off('20% extra 56.2 g'), null);
});

test('round42 long candidate name truncates safely', () => {
  const longName = `Masala Munch ${'Extra Long Product Name '.repeat(16)}`;
  const cleaned = candidate({ product_name: longName });
  assert.ok(cleaned.product_name.length <= 200);
  assert.ok(longName.startsWith(cleaned.product_name));
  assert.ok(!cleaned.product_name.endsWith(' '));
  const emojiName = `${'Word '.repeat(39)}😀😀😀 Tail`;
  const emojiCleaned = candidate({ product_name: emojiName });
  assert.ok(emojiCleaned.product_name.length <= 200);
  assert.ok(!/[\ud800-\udbff]$/.test(emojiCleaned.product_name));
});
