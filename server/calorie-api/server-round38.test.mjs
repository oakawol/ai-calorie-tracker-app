import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseSaavnSongId } from './room-music.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');

test('round38 server music pasted share text extracts the first real link', () => {
  assert.equal(
    parseSaavnSongId('Listen to Kesariya by Arijit Singh on JioSaavn https://www.jiosaavn.com/song/kesariya/5WXAlhc2?utm_source=share'),
    '5WXAlhc2',
  );
  assert.equal(
    parseSaavnSongId('Check this song (https://www.jiosaavn.com/song/kesariya/5WXAlhc2).'),
    '5WXAlhc2',
  );
  assert.equal(
    parseSaavnSongId('Check www.jiosaavn.com/song/kesariya/5WXAlhc2 now'),
    '5WXAlhc2',
  );
  assert.equal(
    parseSaavnSongId('https://www.jiosaavn.com/song/first/AbCd1234 https://www.jiosaavn.com/song/second/5WXAlhc2'),
    'AbCd1234',
  );
  assert.equal(parseSaavnSongId('Listen https://eviljiosaavn.com/song/x/AbCd1234 now'), null);
  assert.equal(parseSaavnSongId('Listen https://fake-saavn.com/song/x/AbCd1234 now'), null);
  assert.equal(
    parseSaavnSongId('https://eviljiosaavn.com/song/x/AbCd1234 https://www.jiosaavn.com/song/kesariya/5WXAlhc2'),
    '5WXAlhc2',
  );
});

test('round38 server game notice rides only to the targeted player', () => {
  assert.match(serverSource, /gameNotice\.userIds\.includes\(member\.user_id\)/);
  assert.match(serverSource, /\.\.\.\(noticeForMember \? \{ gameNotice: noticeForMember \} : \{\}\)/);
  assert.match(
    serverSource,
    /const localNotice = notice && roomMember\(roomId, user\.id\)\?\.send_silently !== 1/,
  );
  assert.match(serverSource, /\{ \.\.\.notice, version: after\.version \}/);
  assert.match(
    serverSource,
    /broadcastGameMessage\(roomId, updatedRow, 'message_update', null, localNotice\)/,
  );
  assert.match(serverSource, /if \(notice\) void sendGamePush\(room, notice, messageId, user\.id\)/);
});

test('round38 server secret game push copy stays exact', () => {
  assert.match(serverSource, /const SECRET_NOTIFICATION_TEXT = 'Check your steps\.';/);
  const gamePush = serverSource.slice(
    serverSource.indexOf('async function sendGamePush'),
    serverSource.indexOf('async function sendRoomPush'),
  );
  assert.match(gamePush, /title: secret \? SECRET_NOTIFICATION_TEXT/);
  assert.match(gamePush, /body: secret \? SECRET_NOTIFICATION_TEXT/);
  assert.match(gamePush, /data: secret/);
  assert.match(gamePush, /url: '\/', type: 'secret_steps', secret: true/);
  assert.match(gamePush, /member\.muted !== 1/);
  assert.match(gamePush, /isRoomOpenInForeground\(member\.user_id, room\.id\)/);
});

import {
  canonicalPacketClaim, cleanPacketSearchCandidate, mergeMixedPacketComponentEstimate,
  mergePacketSearchEstimate, normalizePacketText, openFoodFactsCandidate,
  packetCandidateWithSourceEvidence, packetIdentityMatches, packetManufacturerDomains,
  packetSearchQuery, rankPacketSearchItems,
} from './packet-search.mjs';

const r38Candidate = (overrides = {}) => cleanPacketSearchCandidate({
  exact_match: true, brand: 'Kurkure', product_name: 'Masala Munch',
  variant: 'Masala Munch', price_inr: 20, claims: [],
  pack_weight_g: 56.2, serving_size_g: 28.1, candidate_weights_g: [56.2],
  nutrition_per_100g: { calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5, fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 800 },
  nutrition_per_pack: { calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16, fiber_g: 2, sugar_g: 1.9, sodium_mg: 450 },
  source_url: 'https://www.blinkit.com/prn/x/prid/1', confidence: 'high',
  ...overrides,
});
const r38Estimate = { brand: 'Kurkure', food_name: 'Kurkure Masala Munch', product_variant: 'Masala Munch', price_inr: 20, claims: [] };
const r38Item = (snippet, title = 'Kurkure Masala Munch 56.2 g MRP Rs 20') => ({
  title, snippet, link: 'https://www.blinkit.com/prn/x/prid/1',
});
const r38Per100 = 'energy 519 kcal protein 6.7 g carbohydrate 59.3 g fat 28.5 g';
const r38Proves = snippet => Boolean(packetCandidateWithSourceEvidence(r38Candidate(), [r38Item(snippet)], r38Estimate));
const r38Off = (overrides = {}) => openFoodFactsCandidate({
  code: '12345678', product_name: 'Masala Munch', brands: 'Kurkure', quantity: '56.2 g',
  nutriments: { 'energy-kcal_100g': 519, proteins_100g: 6.7, carbohydrates_100g: 59.3, fat_100g: 28.5 },
  ...overrides,
});

test('round38 packet regional scripts identity cache query', () => {
  const names = [
    'குர்குரே மசாலா மஞ்ச்', 'কুরকুরে মসলা', 'કુરકુરે મસાલા',
    'ਕੁਰਕੁਰੇ ਮਸਾਲਾ', 'ಕುರ್ಕುರೆ ಮಸಾಲಾ', 'കുർകുരെ മസാല', 'కుర్కురే మసాలా',
  ];
  const keys = new Set();
  for (const name of names) {
    assert.equal(normalizePacketText(name), name);
    assert.ok(normalizePacketText(name).length > 0);
    keys.add(normalizePacketText(name));
    assert.match(packetSearchQuery({ brand: 'Kurkure', food_name: name, price_inr: 20 }), new RegExp(name.split(' ')[0]));
    assert.equal(packetIdentityMatches({
      brand: 'Kurkure', food_name: name, product_variant: name,
      price_inr: 20, pack_weight_grams: 56.2, claims: [],
    }, r38Candidate()), true, name);
    assert.equal(packetIdentityMatches({
      brand: 'Kurkure', food_name: name, product_variant: name, claims: [],
    }, r38Candidate()), false, name);
  }
  assert.equal(keys.size, names.length);
  assert.notEqual(normalizePacketText('குர்குரே மசாலா'), normalizePacketText('குர்குரே தக்காளி'));
  const regionalOff = r38Off({
    product_name: 'மசாலா மஞ்ச்', product_name_en: 'Masala Munch',
    brands: 'குர்குரே', brands_en: 'Kurkure',
  });
  assert.equal(regionalOff.brand, 'Kurkure');
  assert.equal(regionalOff.product_name, 'Masala Munch');
  assert.match(serverSource, /exact-pack-v7/);
});

test('round38 packet Exa query dedupe boundaries survive substring', () => {
  const query = packetSearchQuery({
    brand: 'Lay', food_name: 'Layer Cake 200 g Rs 200', product_variant: 'Chocolate',
    pack_weight_grams: 20, price_inr: 20,
  });
  assert.match(query, /\bLay\b/);
  assert.match(query, /20 g/);
  assert.match(query, /Rs 20$/);
  assert.match(packetSearchQuery({
    brand: 'Brand', food_name: 'Brand Chocolatey Bar 156.2 g',
    product_variant: 'Chocolate', pack_weight_grams: 56.2, price_inr: 20,
  }), /Chocolate 56\.2 g Rs 20$/);
  assert.equal(packetSearchQuery({
    brand: 'Kurkure', food_name: 'Kurkure Masala Munch 56.2 g Rs 20',
    product_variant: 'Masala Munch', pack_weight_grams: 56.2, price_inr: 20,
  }), 'Kurkure Masala Munch 56.2 g Rs 20');
  assert.match(packetSearchQuery({
    brand: 'Kurkure', food_name: 'Kurkure No sugar added snack', claims: ['No sugar'],
  }), /No sugar$/);
});

test('round38 packet duplicate retailer pages reserve slots one Exa', () => {
  const rankedEstimate = { ...r38Estimate, pack_weight_grams: 56.2, claims: ['No palm oil'] };
  const dup = (host, at) => ({
    title: 'Kurkure Masala Munch 56.2 g MRP Rs 20 No palm oil',
    snippet: 'Kurkure Masala Munch 56.2 g MRP Rs 20 No palm oil tasty crunchy snack protein nutrition',
    link: `https://www.${host}/p/${at}`,
  });
  const core = {
    title: 'Masala Munch nutrition table',
    snippet: `Nutrition per 100 g: ${r38Per100}`,
    link: 'https://www.bigbasket.com/pd/1',
  };
  const manufacturer = {
    title: 'Kurkure products', snippet: 'Kurkure official range',
    link: 'https://www.pepsico.in/products',
  };
  const ranked = rankPacketSearchItems([
    dup('blinkit.com', 1), dup('blinkit.com', 2), dup('zepto.com', 1), dup('zepto.com', 2),
    dup('swiggy.com', 1), dup('bigbasket.com', 9), dup('amazon.in', 1), manufacturer, core,
  ], rankedEstimate);
  assert.equal(ranked.filter(entry => entry.link.includes('blinkit.com')).length, 1);
  assert.equal(ranked.filter(entry => entry.link.includes('zepto.com')).length, 1);
  assert.ok(ranked.slice(0, 5).includes(core));
  assert.ok(ranked.slice(0, 5).includes(manufacturer));
  assert.equal((serverSource.match(/await exaPacketSearch\(/g) || []).length, 1);
  assert.match(serverSource, /rankPacketSearchItems\(items, estimate\)\.slice\(0, 5\)/);
});

test('round38 packet unconfigured Exa extraction providerError no negative cache', () => {
  assert.match(serverSource, /if \(!EXA_API_KEY \|\| \(!AI_GATEWAY_API_KEY && !GEMINI_API_KEY && !POLLINATIONS_API_KEY\)\) return \{ candidate: null, providerError: true \};/);
  assert.match(serverSource, /if \(!extractionAttempts\.length\) return \{ candidate: null, providerError: true \};/);
  assert.match(serverSource, /else if \(!providerError\) cachePacketCandidate\(searchEstimate, null, 'none'\)/);
  const extraction = serverSource.slice(serverSource.indexOf('const extractionAttempts'));
  assert.ok(extraction.indexOf('pollinationsTextJson') < extraction.indexOf('vercelTextJson'));
  const exaAt = serverSource.indexOf('await exaPacketSearch(searchEstimate, kind)');
  const offAt = serverSource.indexOf('await openFoodFactsPacketSearch(searchEstimate)');
  assert.ok(exaAt > 0 && offAt > exaAt);
  assert.match(serverSource, /context\.packetSearchOnce = \{ promise \}/);
});

test('round38 packet OFF quantity serving split approx conversion grammes', () => {
  for (const quantity of [
    '56.2 grammes', '0.0562 kilogrammes', '28.1 g serving / 56.2 g pack',
    '2 servings x 28.1 g', '2 x 28.1 grammes servings', '28.1 g x 2 servings',
    '2 servings of 28.1 g each', '56.2 g, approx 2 servings',
  ]) assert.equal(r38Off({ quantity }).pack_weight_g, 56.2, quantity);
  for (const quantity of [
    'approx 56.2 g', 'approx 2 servings x 28.1 g', '50-60 g',
    '2 packs x 28.1 g', '100 g, 2 servings x 28.1 g',
  ]) assert.equal(r38Off({ quantity }), null, quantity);
  for (const servingSize of [
    '28.1 grammes', '28.1 g per serving', 'per serving 28.1 g', '1/2 pack',
    'half pack', '2 servings per pack', 'servings per container: 2',
    '56.2 g pack, serving 28.1 g',
  ]) assert.equal(r38Off({ serving_size: servingSize }).serving_size_g, 28.1, servingSize);
  assert.equal(r38Off({ serving_size: 'approx 1/2 pack' }).serving_size_g, undefined);
  assert.equal(r38Off({ serving_size: 'approx 28.1 g' }).serving_size_g, undefined);
  assert.equal(r38Off({ serving_quantity: 28.1, serving_quantity_unit: 'grammes' }).serving_size_g, 28.1);
  assert.equal(r38Off({ quantity: '2 oz', serving_size: '1 oz' }).pack_weight_g, 56.7);
  assert.equal(r38Off({ quantity: '2 oz', serving_size: '1 oz' }).serving_size_g, 28.3);
});

test('round38 packet other size price cannot prove candidate price', () => {
  for (const snippet of [
    `200 g pack MRP Rs 20. Nutrition per 100 g: ${r38Per100}`,
    `Also available 200 g pack for Rs 20. Nutrition per 100 g: ${r38Per100}`,
    `Family size MRP Rs 20. Nutrition per 100 g: ${r38Per100}`,
    `MRP Rs 20 for 200 g pack. Nutrition per 100 g: ${r38Per100}`,
  ]) {
    const result = packetCandidateWithSourceEvidence(
      r38Candidate(), [r38Item(snippet, 'Kurkure Masala Munch 56.2 g')], r38Estimate,
    );
    assert.equal(result, null, snippet);
  }
  for (const snippet of [
    `56.2 g pack MRP Rs 20. Nutrition per 100 g: ${r38Per100}`,
    `Serving 28.1 g. MRP Rs 20. Nutrition per 100 g: ${r38Per100}`,
    `200 g pack MRP Rs 60, 56.2 g pack MRP Rs 20. Nutrition per 100 g: ${r38Per100}`,
  ]) {
    const result = packetCandidateWithSourceEvidence(
      r38Candidate(), [r38Item(snippet, 'Kurkure Masala Munch 56.2 g')], r38Estimate,
    );
    assert.ok(result, snippet);
  }
});

test('round38 packet printed label merge search filled identity provenance', () => {
  const printed = {
    food_type: 'back_label', brand: 'Kurkure', food_name: 'Kurkure Masala Munch',
    product_variant: 'Masala Munch', price_inr: 20, claims: ['No palm oil'],
    pack_weight_grams: 56.2, label_serving_grams: 28.1, serving_grams: 56.2,
    estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    fiber_g: 2, sugar_g: 1.9, sodium_mg: 450, saturated_fat_g: 8,
    trans_fat_g: 0, added_sugar_g: 1, confidence: 'high', source_badges: ['back_label'],
  };
  const searched = { ...r38Candidate({ claims: ['No palm oil'] }), source_kind: 'web_search' };
  const full = mergePacketSearchEstimate(printed, searched, 'photo');
  assert.deepEqual(full.source_badges, ['back_label']);
  assert.equal(full.source_name, undefined);
  assert.equal(full.estimated_calories, 292);
  const identityFilled = mergePacketSearchEstimate({
    ...printed, product_variant: undefined, price_inr: undefined, claims: [],
    pack_weight_grams: undefined, label_serving_grams: undefined,
  }, searched, 'photo');
  assert.equal(identityFilled.estimated_calories, 292);
  assert.equal(identityFilled.price_inr, 20);
  assert.equal(identityFilled.pack_weight_grams, 56.2);
  assert.deepEqual(identityFilled.claims, ['No palm oil']);
  assert.equal(identityFilled.source_name, 'Blinkit');
  assert.ok(identityFilled.source_badges.includes('back_label'));
  assert.ok(identityFilled.source_badges.includes('web_search'));
  const mixed = mergeMixedPacketComponentEstimate({
    food_type: 'mixed', brand: 'Kurkure', food_name: 'Kurkure Masala Munch with dal',
    claims: [], estimated_calories: 442, protein_g: 8.8, carbs_g: 53.3, fat_g: 16.5,
    confidence: 'medium', source_badges: ['back_label'],
    ingredients: [
      { name: 'Kurkure Masala Munch', quantity: '1 pack', source: 'printed label', estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16, fiber_g: 2, sugar_g: 1.9 },
      { name: 'Dal', quantity: '1 bowl', source: 'AI estimate', estimated_calories: 150, protein_g: 5, carbs_g: 20, fat_g: 0.5, fiber_g: 3, sugar_g: 1 },
    ],
  }, searched, 'photo');
  assert.ok(mixed);
  assert.equal(mixed.source_name, 'Blinkit');
  assert.ok(mixed.source_badges.includes('web_search'));
});

test('round38 packet claim equivalents', () => {
  const pairs = [
    ['No maida', 'Maida free'], ['Without maida', 'Maida free'],
    ['100% whole grain', 'Whole grain'], ['Made with whole grains', 'Whole grain'],
    ['Pure veg', 'Vegetarian'], ['Pure vegetarian', 'Vegetarian'], ['100% veg', 'Vegetarian'],
    ['No onion no garlic', 'No onion and garlic'],
    ['No onion garlic', 'Onion garlic free'],
    ['Without onion or garlic', 'No onion no garlic'],
    ['Refined sugar free', 'No refined sugar'],
    ['Without refined sugar', 'Refined sugar free'],
  ];
  for (const [left, right] of pairs) {
    assert.equal(canonicalPacketClaim(left), canonicalPacketClaim(right), `${left} / ${right}`);
    assert.equal(packetIdentityMatches(
      { ...r38Estimate, claims: [left] }, { ...r38Candidate(), claims: [right] },
    ), true, `${left} / ${right}`);
  }
  assert.notEqual(canonicalPacketClaim('No refined sugar'), canonicalPacketClaim('No sugar'));
  assert.notEqual(canonicalPacketClaim('No maida'), canonicalPacketClaim('No sugar'));
  assert.equal(r38Off({ labels_tags: ['en:maida-free', 'en:pure-veg', 'en:refined-sugar-free'] }).claims.length, 3);
});

test('round38 packet logo accent manufacturer domains tables', () => {
  assert.equal(normalizePacketText('Häagen-Dazs'), normalizePacketText('Haagen Dazs'));
  assert.ok(packetManufacturerDomains('Häagen-Dazs').includes('haagen-dazs.com'));
  assert.deepEqual(packetManufacturerDomains('M&M'), ['mms.com', 'mars.com']);
  assert.deepEqual(packetManufacturerDomains("M&M's"), ['mms.com', 'mars.com']);
  assert.deepEqual(packetManufacturerDomains('MM'), ['mms.com', 'mars.com']);
  const flat = packetCandidateWithSourceEvidence(r38Candidate(), [r38Item(
    'Nutrient Per 100 g Per pack Energy (kcal) 519 292 Protein (g) 6.7 3.8 '
    + 'Carbohydrate (g) 59.3 33.3 Fat (g) 28.5 16 Fiber (g) 3.6 2 Sugar (g) 3.4 1.9 Sodium (mg) 800 450',
  )], r38Estimate);
  assert.ok(flat);
  assert.equal(flat.nutrition_per_pack.fiber_g, 2);
  assert.equal(flat.nutrition_per_pack.sodium_mg, 450);
  assert.equal(r38Proves(
    'Nutrient Per pack Per 100 g Energy 292 519 Protein 3.8 6.7 Carbohydrate 33.3 59.3 Fat 16 28.5',
  ), true);
  assert.equal(r38Proves(
    'Nutrient Per serving (28.1 g) Per 100 g Energy 146 519 Protein 1.9 6.7 Carbohydrate 16.7 59.3 Fat 8 28.5',
  ), true);
  assert.equal(r38Proves(
    'Nutrient Per 100 g Per pack Energy 292 519 Protein 3.8 6.7 Carbohydrate 33.3 59.3 Fat 16 28.5',
  ), false);
  const hindi = packetCandidateWithSourceEvidence(r38Candidate(), [r38Item(
    'पोषण प्रति 100 ग्राम: ऊर्जा ५१९ किलो कैलोरी प्रोटीन 6.7 ग्राम कार्बोहाइड्रेट 59.3 ग्राम '
    + 'वसा 28.5 ग्राम फाइबर 3.6 ग्राम शर्करा 3.4 ग्राम सोडियम 800 मिलीग्राम',
  )], r38Estimate);
  assert.ok(hindi);
  assert.ok(Math.abs(hindi.nutrition_per_100g.sodium_mg - 800) < 1);
  assert.equal(r38Proves(
    'पोषण प्रति 100 ग्राम प्रति पैक ऊर्जा 519 292 प्रोटीन 6.7 3.8 कार्बोहाइड्रेट 59.3 33.3 वसा 28.5 16',
  ), true);
  assert.equal(r38Proves(`Nutrition per 100 grammes: ${r38Per100}`), true);
});
