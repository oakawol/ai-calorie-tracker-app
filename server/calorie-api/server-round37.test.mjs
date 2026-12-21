import assert from 'node:assert/strict';
import test from 'node:test';
import { isPrivateIpAddress, linkUrlMayBePublic } from './link-preview.mjs';
import { mentionIds } from './server-round5.mjs';
import { parseSaavnSongId } from './room-music.mjs';

test('round37 server private IP mapped and CGNAT stay blocked', () => {
  for (const address of [
    '100.64.0.1', '100.127.255.254',
    '::ffff:100.64.0.1', '::ffff:6440:1', '::ffff:127.0.0.1', '::ffff:808:808',
  ]) {
    assert.equal(isPrivateIpAddress(address), true, address);
  }
  assert.equal(isPrivateIpAddress('100.63.0.1'), false);
  assert.equal(isPrivateIpAddress('100.128.0.1'), false);
  assert.equal(linkUrlMayBePublic('https://100.64.0.1/a'), false);
  assert.equal(linkUrlMayBePublic('https://[::ffff:6440:1]/a'), false);
  assert.equal(linkUrlMayBePublic('https://example.com/a'), true);
});

test('round37 server mention dollar name pings its owner only', () => {
  const members = [
    { user_id: 'sender', display_name: 'Sender', nickname: '' },
    { user_id: 'dollar', display_name: 'A$&B', nickname: '$$Boss' },
    { user_id: 'other', display_name: 'A', nickname: '' },
  ];
  assert.deepEqual(mentionIds('hi @A$&B come', members, 'sender'), ['dollar']);
  assert.deepEqual(mentionIds('hi @$$Boss come', members, 'sender'), ['dollar']);
  assert.deepEqual(mentionIds('hi @A come', members, 'sender'), ['other']);
});

test('round37 server uppercase saavn paste parses the song id', () => {
  assert.equal(parseSaavnSongId('HTTPS://WWW.JIOSAAVN.COM/song/kesariya/5WXAlhc2'), '5WXAlhc2');
  assert.equal(parseSaavnSongId('WWW.SAAVN.COM/song/track/AbCdEf12'), 'AbCdEf12');
  assert.equal(parseSaavnSongId('HTTPS://EVILJIOSAAVN.COM/song/x/5WXAlhc2'), null);
});

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cleanPacketSearchCandidate, hasPrintedLabelSource, ingredientSourceForFlow,
  mergeMixedPacketComponentEstimate, mergePacketSearchEstimate,
  normalizePacketText, openFoodFactsCandidate,
  packetCandidateWithSourceEvidence, packetIdentityMatches,
  packetSearchQuery, packetSearchSnippet, preserveMixedPacketEstimate,
  rankPacketSearchItems,
} from './packet-search.mjs';
import { voicePackAmountFromTranscript } from './server-round24.mjs';

const r37Here = path.dirname(fileURLToPath(import.meta.url));
const r37Server = fs.readFileSync(path.join(r37Here, 'server.mjs'), 'utf8');
const r37Candidate = (overrides = {}) => cleanPacketSearchCandidate({
  exact_match: true, brand: 'Kurkure', product_name: 'Masala Munch',
  variant: 'Masala Munch', price_inr: 20, claims: [],
  pack_weight_g: 56.2, serving_size_g: 28.1, candidate_weights_g: [56.2],
  nutrition_per_100g: { calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5, fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 800 },
  nutrition_per_pack: { calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16, fiber_g: 2, sugar_g: 1.9, sodium_mg: 450 },
  source_url: 'https://www.blinkit.com/prn/x/prid/1', confidence: 'high',
  ...overrides,
});
const r37Estimate = { brand: 'Kurkure', food_name: 'Kurkure Masala Munch', product_variant: 'Masala Munch', price_inr: 20, claims: [] };
const r37Item = (snippet, title = 'Kurkure Masala Munch 56.2 g MRP Rs 20') => ({ title, snippet, link: 'https://www.blinkit.com/prn/x/prid/1' });
const r37Per100 = 'energy 519 kcal protein 6.7 g carbohydrate 59.3 g fat 28.5 g';
const r37PerPack = 'energy 292 kcal protein 3.8 g carbohydrate 33.3 g fat 16 g';
const r37PerServe = 'energy 146 kcal protein 1.9 g carbohydrate 16.7 g fat 8 g';
const r37Proves = snippet => Boolean(packetCandidateWithSourceEvidence(r37Candidate(), [r37Item(snippet)], r37Estimate));
const r37Mixed = quantity => ({
  food_type: 'mixed', brand: 'Kurkure', food_name: 'Kurkure Masala Munch with dal',
  product_variant: 'Masala Munch', price_inr: 20, claims: [], needs_pack_weight: true,
  estimated_calories: 442, protein_g: 8.8, carbs_g: 53.3, fat_g: 16.5, confidence: 'medium',
  ingredients: [
    { name: 'Kurkure Masala Munch', quantity, source: 'AI estimate', estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16 },
    { name: 'Dal', quantity: '1 bowl', source: 'AI estimate', estimated_calories: 150, protein_g: 5, carbs_g: 20, fat_g: 0.5, fiber_g: 3, sugar_g: 1 },
  ],
});

test('round37 packet scoop cup counted basis', () => {
  for (const snippet of [
    `Per scoop: ${r37PerServe}. Serving size: 1 scoop (28.1 g)`,
    `Per cup: ${r37PerServe}. Serving size: 1 cup (28.1 g)`,
    `Nutrition per scoop (28.1 g): ${r37PerServe}`,
    `1 scoop (28.1 g): ${r37PerServe}`,
    `Serving size: 2 scoops (56.2 g). Per serving: ${r37PerPack}`,
  ]) assert.equal(r37Proves(snippet), true, snippet);
  assert.equal(r37Proves(`Per scoop: ${r37Per100}`), false);
  assert.equal(r37Proves(`Per cup: ${r37Per100}`), false);
  assert.equal(r37Proves(`Per scoop: ${r37PerServe}`), false);
  for (const [quantity, calories] of [['1 scoop', 146], ['2 scoops', 292], ['1 cup', 146], ['2 cups', 292], ['half scoop', 73]]) {
    const merged = mergeMixedPacketComponentEstimate(r37Mixed(quantity), r37Candidate(), 'voice');
    assert.ok(merged, quantity);
    assert.equal(merged.ingredients[0].estimated_calories, calories, quantity);
  }
  assert.equal(voicePackAmountFromTranscript('2 scoops khaye', 56.2, 28.1).grams, 56.2);
  assert.equal(voicePackAmountFromTranscript('scoop size 28.1 gram, 2 scoops khaye', 56.2, null).grams, 56.2);
  assert.equal(voicePackAmountFromTranscript('approx 2 cups piye', 56.2, 28.1).ambiguous, true);
  assert.equal(voicePackAmountFromTranscript('2 scoops khaye', 56.2, null).ambiguous, true);
});

test('round37 packet other size per pack section optional', () => {
  const supported = snippet => packetCandidateWithSourceEvidence(r37Candidate(), [r37Item(snippet)], r37Estimate);
  for (const snippet of [
    `Nutrition per 100 g: ${r37Per100}. For 200 g pack: fiber 2 g sugar 1.9 g sodium 450 mg`,
    `Nutrition per 100 g: ${r37Per100}. Per pack (200 g): fiber 2 g sugar 1.9 g sodium 450 mg`,
    `Other size 200 g: per pack fiber 2 g sugar 1.9 g sodium 450 mg. Nutrition per 100 g: ${r37Per100}`,
    `Nutrition per pack: ${r37PerPack}. Also available 200 g pack: fiber 2 g sugar 1.9 g sodium 450 mg`,
    `Nutrition per 100 g: ${r37Per100}. 200 g pack nutrition: ${r37PerPack} fiber 2 g`,
  ]) {
    const result = supported(snippet);
    assert.ok(result, snippet);
    assert.equal(result.nutrition_per_pack?.fiber_g, undefined, snippet);
    assert.equal(result.nutrition_per_pack?.sodium_mg, undefined, snippet);
  }
  const sameSize = supported(`Nutrition per pack (56.2 g): ${r37PerPack} fiber 2 g sugar 1.9 g sodium 450 mg`);
  assert.equal(sameSize.nutrition_per_pack.fiber_g, 2);
  assert.equal(sameSize.nutrition_per_pack.sodium_mg, 450);
});

test('round37 packet category numeric single letter identity', () => {
  const identity = (foodName, productName, brand = 'Brand') => packetIdentityMatches(
    { brand, food_name: foodName, claims: [] },
    r37Candidate({ brand, product_name: productName, variant: undefined, price_inr: undefined }),
  );
  assert.equal(identity('Brand Biscuit 7', 'Biscuit'), false);
  assert.equal(identity('Brand Biscuit 7', 'Biscuit 7'), true);
  assert.equal(identity('Brand Biscuit 7', 'Biscuit 8'), false);
  assert.equal(identity('Brand Chips 7', 'Chips'), false);
  assert.equal(identity('Parle G', 'G', 'Parle'), true);
  assert.equal(identity('Parle G', 'H', 'Parle'), false);
  assert.equal(identity('Parle G Biscuit', 'Biscuit', 'Parle'), false);
  assert.equal(identity('Brand Vitamin D', 'Vitamin'), false);
  assert.equal(identity('Brand Vitamin D', 'Vitamin D'), true);
  assert.equal(identity('Brand Biscuit 56 g', 'Biscuit'), true);
});

test('round37 packet printed strip search failure', () => {
  assert.match(r37Server, /Printed back label values survive a failed search\n {6}\/\/ in the packet flow too/);
  assert.match(r37Server, /if \(!\(clean\.serving_grams > 0\)\) \{/);
  assert.match(r37Server, /Printed values surviving a failed search carry no\n {4}\/\/ searched origin or searched badge/);
  assert.match(r37Server, /kind === 'packet' \|\| kind === 'label'\) && estimate\.pack_weight_grams > 0/);
  assert.match(r37Server, /delete kept\.source_name;/);
});

test('round37 packet printed per serve optional conversion', () => {
  const printedWhole = {
    food_type: 'back_label', brand: 'Kurkure', food_name: 'Kurkure Masala Munch',
    product_variant: 'Masala Munch', price_inr: 20, claims: [], pack_weight_grams: 56.2,
    serving_grams: 56.2, label_serving_grams: 28.1, serving_description: '1 pack (56.2 g)',
    estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    fiber_g: 1, sugar_g: 1, sodium_mg: 225, confidence: 'high', source_badges: ['back_label'],
  };
  const whole = mergePacketSearchEstimate(printedWhole, r37Candidate(), 'photo');
  assert.equal(whole.fiber_g, 2);
  assert.equal(whole.sugar_g, 2);
  assert.equal(whole.sodium_mg, 450);
  const serve = mergePacketSearchEstimate({
    ...printedWhole, serving_grams: 28.1, serving_description: '1 serving',
    estimated_calories: 146, protein_g: 1.9, carbs_g: 16.7, fat_g: 8,
    fiber_g: 2, sugar_g: 1.9, sodium_mg: 450,
  }, r37Candidate(), 'photo');
  assert.equal(serve.fiber_g, 1);
  assert.equal(serve.sodium_mg, 225);
  const exact = mergePacketSearchEstimate(
    { ...printedWhole, fiber_g: 2, sugar_g: 1.9, sodium_mg: 450 }, r37Candidate(), 'photo',
  );
  assert.equal(exact.fiber_g, 2);
  assert.equal(exact.sodium_mg, 450);
});

const r37Off = (overrides = {}) => openFoodFactsCandidate({
  code: '12345678', product_name: 'Masala Munch', brands: 'Kurkure', quantity: '56.2 g',
  nutriments: { 'energy-kcal_100g': 519, proteins_100g: 6.7, carbohydrates_100g: 59.3, fat_100g: 28.5 },
  ...overrides,
});

test('round37 packet OFF quantity first weight guards 1 pack', () => {
  for (const quantity of [
    '1 pack 56.2 g', '1 pack (56.2 g)', '56.2 g (1 pack)', '1 x 56.2 g',
    'pack of 1 56.2 g', '1 packet 56.2 g', 'Serving 28.1 g, net weight 56.2 g',
    '28.1 g serving, 56.2 g pack', 'Gross weight 60 g, net 56.2 g',
    'Protein 6.7 g, 56.2 g', '6.7 g protein, pack 56.2 g', 'Drained 30 g, net 56.2 g',
  ]) assert.equal(r37Off({ quantity }).pack_weight_g, 56.2, quantity);
  for (const quantity of [
    '2 packs 112.4 g', 'pack of 6 56.2 g', '6 x 56.2 g',
    'Serving 28.1 g', 'Gross weight 60 g', 'Drained 30 g', 'Protein 6.7 g',
  ]) assert.equal(r37Off({ quantity }), null, quantity);
});

test('round37 packet Hindi identity cache OFF english name', () => {
  assert.equal(normalizePacketText('कुरकुरे मसाला मंच'), 'कुरकुरे मसाला मंच');
  assert.notEqual(normalizePacketText('कुरकुरे मसाला मंच'), normalizePacketText('कुरकुरे टमाटर'));
  assert.match(packetSearchQuery({ brand: 'Kurkure', food_name: 'कुरकुरे मसाला मंच', price_inr: 20 }), /कुरकुरे मसाला मंच/);
  const hindi = {
    brand: 'Kurkure', food_name: 'कुरकुरे मसाला मंच', product_variant: 'मसाला मंच',
    price_inr: 20, pack_weight_grams: 56.2, claims: [],
  };
  assert.equal(packetIdentityMatches(hindi, r37Candidate()), true);
  assert.equal(packetIdentityMatches({ brand: 'Kurkure', food_name: 'कुरकुरे मसाला मंच', claims: [] }, r37Candidate()), false);
  assert.equal(packetIdentityMatches({ ...hindi, price_inr: 25 }, r37Candidate()), false);
  const off = r37Off({
    product_name: 'मसाला मंच', product_name_en: 'Masala Munch',
    brands: 'कुरकुरे', brands_en: 'Kurkure',
  });
  assert.equal(off.brand, 'Kurkure');
  assert.equal(off.product_name, 'Masala Munch');
  assert.match(r37Server, /product_name_en,generic_name_en,brands,brands_en/);
});

test('round37 packet Exa shortlist nutrition snippet windows', () => {
  const filler = 'protein snack tasty crunchy '.repeat(260);
  const table = 'Nutrition per 100 g: energy 519 kcal protein 6.7 g carbohydrate 59.3 g fat 28.5 g fiber 3.6 g sugar 3.4 g sodium 800 mg';
  const snippet = packetSearchSnippet(`Kurkure Masala Munch 56.2 g MRP Rs 20 ${filler} ${table} ${filler}`);
  assert.ok(snippet.length <= 2500);
  assert.ok(snippet.includes(table), snippet);
  assert.ok(snippet.includes('Kurkure Masala Munch'));
  const generic = r37Item('Nutrition protein carbohydrate fat sugar sodium tasty snack');
  const labelled = r37Item(`Nutrition per 100 g: ${r37Per100} fiber 3.6 g`);
  assert.equal(rankPacketSearchItems([generic, labelled], r37Estimate)[0], labelled);
  assert.match(r37Server, /packetSearchSnippet\(\[item\.highlights, item\.text\]/);
  assert.match(r37Server, /rankPacketSearchItems\(items, estimate\)\.slice\(0, 5\)/);
});

test('round37 packet approx serving flavour headings printed negation', () => {
  for (const snippet of [
    `Approx serving size: 28.1 g. Per serving: ${r37PerServe}`,
    `Approximately serving size 28.1 g. Per serving: ${r37PerServe}`,
    `Serving size approx: 28.1 g. Per serving: ${r37PerServe}`,
  ]) assert.equal(r37Proves(snippet), false, snippet);
  for (const snippet of [
    `Vanilla not available. Nutrition per 100 g: ${r37Per100}`,
    `No vanilla flavour. Nutrition per 100 g: ${r37Per100}`,
    `Not vanilla. Nutrition per 100 g: ${r37Per100}`,
  ]) assert.equal(r37Proves(snippet), true, snippet);
  const choc = r37Candidate({ brand: 'Brand', product_name: 'Chocolate Bar', variant: 'Chocolate', price_inr: 50 });
  assert.equal(Boolean(packetCandidateWithSourceEvidence(choc, [{
    title: 'Brand Chocolate Bar 56.2 g MRP Rs 50',
    snippet: `Not vanilla, chocolate nutrition per 100 g: ${r37Per100}`,
    link: 'https://www.blinkit.com/prn/x/prid/1',
  }], { brand: 'Brand', food_name: 'Brand Chocolate Bar', product_variant: 'Chocolate', price_inr: 50, claims: [] })), true);
  for (const source of [
    'printed label unavailable', 'printed label missing',
    'back label unreadable', 'label unavailable', 'nutrition label missing',
  ]) {
    assert.equal(hasPrintedLabelSource(source), false, source);
    assert.equal(ingredientSourceForFlow(source, 'photo'), 'AI estimate', source);
  }
  assert.equal(hasPrintedLabelSource('printed label'), true);
});

test('round37 packet OFF salt sodium conflict mixed preserve totals unknown', () => {
  const nutriments = extra => ({
    'energy-kcal_100g': 519, proteins_100g: 6.7, carbohydrates_100g: 59.3, fat_100g: 28.5, ...extra,
  });
  const conflict = r37Off({ nutriments: nutriments({ sodium_100g: 0.8, salt_100g: 1 }) });
  assert.ok(conflict);
  assert.equal(conflict.nutrition_per_100g.sodium_mg, undefined);
  assert.equal(r37Off({ nutriments: nutriments({ sodium_100g: 0.8, salt_100g: 2 }) }).nutrition_per_100g.sodium_mg, 800);
  assert.equal(r37Off({ nutriments: nutriments({ salt_100g: 2 }) }).nutrition_per_100g.sodium_mg, 800);
  const preserved = preserveMixedPacketEstimate({
    ...r37Mixed('1 pack'), needs_pack_weight: undefined,
    fiber_g: 5, sugar_g: 2.9, source_badges: ['back_label'],
    ingredients: [
      { name: 'Kurkure Masala Munch', quantity: '1 pack', source: 'printed label', estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16, fiber_g: 2 },
      { name: 'Dal', quantity: '1 bowl', source: 'AI estimate', estimated_calories: 150, protein_g: 5, carbs_g: 20, fat_g: 0.5, fiber_g: 3, sugar_g: 1 },
    ],
  }, 'photo');
  assert.equal(preserved.fiber_g, 5);
  assert.equal(preserved.sugar_g, undefined);
  assert.deepEqual(preserved.unknown_nutrients, ['sugar']);
  assert.ok(preserved.source_badges.includes('unknown'));
});

test('round37 packet Luna Exa OFF once unknown printed wins logo', () => {
  const extraction = r37Server.slice(r37Server.indexOf('const extractionAttempts'));
  assert.ok(extraction.indexOf('pollinationsTextJson') < extraction.indexOf('vercelTextJson'));
  const exaAt = r37Server.indexOf('await exaPacketSearch(searchEstimate, kind)');
  const offAt = r37Server.indexOf('await openFoodFactsPacketSearch(searchEstimate)');
  assert.ok(exaAt > 0 && offAt > exaAt);
  assert.match(r37Server, /packetSearchOnce: null/);
  assert.match(r37Server, /context\.packetSearchOnce = \{ promise \}/);
  assert.doesNotMatch(r37Server, /googleapis\.com\/customsearch/);
  const merged = mergePacketSearchEstimate({
    food_type: 'back_label', brand: 'Kurkure', food_name: 'Kurkure Masala Munch',
    product_variant: 'Masala Munch', price_inr: 20, claims: [], pack_weight_grams: 56.2,
    serving_grams: 56.2, serving_description: '1 pack (56.2 g)',
    estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    fiber_g: 2, confidence: 'high', source_badges: ['back_label'],
  }, r37Candidate(), 'photo');
  assert.equal(merged.estimated_calories, 292);
  assert.equal(merged.fiber_g, 2);
  assert.equal(merged.sugar_g, 1.9);
  assert.equal(normalizePacketText("Haldiram's"), normalizePacketText('Haldirams'));
  assert.equal(packetSearchQuery({ brand: 'Haldiram', food_name: "Haldiram's Aloo Bhujia" }), "Haldiram's Aloo Bhujia");
});
