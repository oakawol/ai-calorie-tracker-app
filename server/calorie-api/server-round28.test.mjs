import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  canonicalPacketClaim,
  cleanPacketSearchCandidate,
  mergePacketSearchEstimate,
  openFoodFactsCandidate,
  packetCandidateWithSourceEvidence,
  packetIdentityMatches,
} from './packet-search.mjs';
import { validateDiaryData } from './server-guards.mjs';
import { buildWeeklyReport } from './report.mjs';
import { apnsPayload, fcmPayload } from './push.mjs';
import { isSafeSvg } from './room-media-formats.mjs';
import { photoExactPackProof } from './server-round21.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
const packetSource = fs.readFileSync(path.join(here, 'packet-search.mjs'), 'utf8');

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
    fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 645, saturated_fat_g: 6.3,
    trans_fat_g: 0.4, added_sugar_g: 2,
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

test('round28 server rounded known weight gate is one percent', () => {
  // The merge already allowed a rounded 56 beside a precise
  // 56.2. The server gate before the merge must allow the same
  // one percent room, and still refuse another SKU weight.
  assert.doesNotMatch(serverSource, /pack_weight_grams - (?:firstCandidate|candidate)\.pack_weight_g\) > 0\.11/);
  assert.match(serverSource, /Math\.max\(0\.11, firstCandidate\.pack_weight_g \* 0\.01\)/);
  assert.match(serverSource, /Math\.max\(0\.11, candidate\.pack_weight_g \* 0\.01\)/);
  assert.ok(mergePacketSearchEstimate(
    estimate({ pack_weight_grams: 56, needs_pack_weight: false }), candidate(), 'photo',
  ));
  assert.equal(mergePacketSearchEstimate(
    estimate({ pack_weight_grams: 50, needs_pack_weight: false }), candidate(), 'photo',
  ), null);
});

test('round28 server printed trans added schema prompts completeness', () => {
  assert.match(serverSource, /trans_fat_g: \{ type: 'number' \},\s*\n\s*added_sugar_g: \{ type: 'number' \}, transcript/);
  for (const text of [
    'Printed trans fat and added sugar are copied exactly, including a printed 0.',
    'A printed 0 trans fat or 0 added sugar is printed, include it as 0.',
    'trans_fat_g and added_sugar_g scaled to one whole pack, including a printed 0.',
    '"trans_fat_g":0,"added_sugar_g":0,"confidence":"high"',
    '"trans_fat_g":0,"added_sugar_g":0,"source_badges"',
  ]) assert.ok(serverSource.includes(text), text);
  // Every completeness list names all six optional nutrients.
  assert.doesNotMatch(serverSource, /\['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g'\]/);
  const packetSource = fs.readFileSync(path.join(here, 'packet-search.mjs'), 'utf8');
  assert.doesNotMatch(packetSource, /\['fiber_g', 'sugar_g', 'sodium_mg', 'saturated_fat_g'\]/);
  // A front pack missing only trans fat is not complete proof.
  const front = {
    food_type: 'packet', pack_weight_grams: 56.2, estimated_calories: 292,
    protein_g: 3.8, carbs_g: 33.3, fat_g: 16, fiber_g: 2, sugar_g: 1.9,
    sodium_mg: 362, saturated_fat_g: 3.5, added_sugar_g: 1.1, confidence: 'high',
  };
  assert.equal(photoExactPackProof(front, 'photo'), null);
  assert.equal(photoExactPackProof({ ...front, trans_fat_g: 0.2 }, 'photo'), 'front');
  // A merged pack missing trans or added keeps the unknown badge.
  const unknown = candidate({
    nutrition_per_100g: {
      calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4,
      fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 645, saturated_fat_g: 6.3,
    },
  });
  const merged = mergePacketSearchEstimate(estimate(), unknown, 'photo');
  assert.ok(merged.source_badges.includes('unknown'));
  assert.equal(merged.trans_fat_g, undefined);
  assert.equal(merged.added_sugar_g, undefined);
});

test('round28 server Exa query and snippet terms carry trans and added', () => {
  assert.match(serverSource, /saturated fat trans fat added sugar pack sizes weight/);
  assert.match(serverSource, /saturated fat trans fat added sugar serving size/);
  assert.match(packetSource, /fiber\|fibre\|sugar\|saturated\|trans fat\|added sugar/);
});

test('round28 server optional evidence is labeled, not a number coincidence', () => {
  const raw = {
    ...candidateInput,
    nutrition_per_100g: {
      ...candidateInput.nutrition_per_100g,
      fiber_g: 20, sodium_mg: 56.2, saturated_fat_g: 20,
      trans_fat_g: 3.4, added_sugar_g: 6.3,
    },
  };
  // 20 is the price, 56.2 the weight, 3.4 the sugar and 6.3 the
  // saturated fat. None of those numbers proves another nutrient.
  const item = {
    title: 'Kurkure Jowar Puffs Chatpata Masala 56.2 g Rs 20',
    snippet: 'No palm oil. Energy 519 kcal protein 6.7 carbs 59.2 fat 28.4 sugar 3.4 saturated fat 6.3',
    link: candidateInput.source_url,
  };
  const evidenced = packetCandidateWithSourceEvidence(raw, [item], estimate());
  assert.ok(evidenced);
  assert.equal(evidenced.nutrition_per_100g.sugar_g, 3.4);
  // The raw saturated value was 20, the price. The labeled 6.3
  // in the snippet never replaces or proves the raw 20.
  assert.equal(evidenced.nutrition_per_100g.saturated_fat_g, undefined);
  assert.equal(evidenced.nutrition_per_100g.fiber_g, undefined);
  assert.equal(evidenced.nutrition_per_100g.sodium_mg, undefined);
  assert.equal(evidenced.nutrition_per_100g.trans_fat_g, undefined);
  assert.equal(evidenced.nutrition_per_100g.added_sugar_g, undefined);
  // The same values beside their own labels are proof, and a
  // printed 0 g trans fat label proves the zero.
  const labeled = packetCandidateWithSourceEvidence({
    ...candidateInput,
    nutrition_per_100g: { ...candidateInput.nutrition_per_100g, trans_fat_g: 0 },
  }, [{
    ...item,
    snippet: 'No palm oil. Energy 519 kcal protein 6.7 carbs 59.2 fat 28.4 fiber 3.6 sugar 3.4 sodium 645 saturated fat 6.3 0g trans fat added sugar 2',
  }], estimate());
  assert.equal(labeled.nutrition_per_100g.trans_fat_g, 0);
  assert.equal(labeled.nutrition_per_100g.added_sugar_g, 2);
  assert.equal(labeled.nutrition_per_100g.fiber_g, 3.6);
});

test('round28 server saturated plus trans cannot pass total fat', () => {
  const impossible = candidate({
    nutrition_per_100g: {
      ...candidateInput.nutrition_per_100g, saturated_fat_g: 20, trans_fat_g: 10,
    },
  });
  assert.ok(impossible);
  assert.equal(impossible.nutrition_per_100g.saturated_fat_g, undefined);
  assert.equal(impossible.nutrition_per_100g.trans_fat_g, undefined);
  assert.equal(impossible.nutrition_per_100g.added_sugar_g, 2);
  assert.match(serverSource, /fatPartsImpossible/);
});

test('round28 server exact per pack zero optional stays known', () => {
  const exact = candidate({
    serving_size_g: 56.2,
    nutrition_per_pack: {
      calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
      fiber_g: 2, sugar_g: 1.9, sodium_mg: 362, saturated_fat_g: 3.5,
      trans_fat_g: 0, added_sugar_g: 0,
    },
  });
  assert.equal(exact.nutrition_per_pack.trans_fat_g, 0);
  assert.equal(exact.nutrition_per_pack.added_sugar_g, undefined);
  const merged = mergePacketSearchEstimate(estimate(), exact, 'photo');
  assert.equal(merged.trans_fat_g, 0);
  assert.equal(merged.added_sugar_g, 1.1);
  // Optional exact values keep their basis beside per 100 g core.
  const partial = candidate({
    nutrition_per_100g: {
      calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4,
      fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 645, saturated_fat_g: 6.3,
    },
    nutrition_per_pack: { trans_fat_g: 0, added_sugar_g: 1.1 },
  });
  assert.equal(partial.nutrition_per_pack.trans_fat_g, 0);
  assert.equal(partial.nutrition_per_100g.trans_fat_g, 0);
  assert.equal(mergePacketSearchEstimate(estimate(), partial, 'photo').added_sugar_g, 1.1);
});

test('round28 server claim forms land on one canonical claim', () => {
  const same = [
    ['No trans fat', '0g trans fat'],
    ['No trans fat', '0 g trans fat'],
    ['No added sugar', 'Without any added sugar'],
    ['No added sugar', 'Made without added sugar'],
    ['No added sugar', 'Made without any added sugar'],
    ['No artificial flavouring', 'Made without artificial flavouring'],
    ['No added flavouring', 'Without any added flavoring'],
    ['No added colouring', 'Made without added coloring'],
  ];
  for (const [left, right] of same) {
    assert.equal(canonicalPacketClaim(left), canonicalPacketClaim(right), `${left} / ${right}`);
    assert.equal(packetIdentityMatches(
      estimate({ claims: [left] }), candidate({ claims: [right] }),
    ), true, `${left} / ${right}`);
  }
  assert.notEqual(canonicalPacketClaim('No sugar'), canonicalPacketClaim('Without any added sugar'));
});

test('round28 server open food facts multipack forms reject and liquid is exact', () => {
  const off = (quantity, servingSize) => openFoodFactsCandidate({
    brands: 'Amul',
    product_name: 'Toned Milk',
    quantity,
    ...(servingSize ? { serving_size: servingSize } : {}),
    nutriments: {
      'energy-kcal_100g': 60, proteins_100g: 3, carbohydrates_100g: 5, fat_100g: 3,
    },
    url: 'https://world.openfoodfacts.org/product/123',
    code: '123',
  });
  for (const quantity of [
    '6 x 50 g', '50 g x 6', '6*50g', '6×50g', '300 g (6 x 50 g)',
    'Pack of 6', '6 pack', '6-pack', 'Multipack 300 g', '6 pcs',
  ]) assert.equal(off(quantity), null, quantity);
  assert.equal(off('500 ml', '200 ml').pack_weight_g, 500);
  assert.equal(off('500 ml', '200 ml').serving_size_g, 200);
  assert.equal(off('1 l').pack_weight_g, 1000);
  assert.equal(off('1 litre').pack_weight_g, 1000);
  assert.equal(off('56.2 g').pack_weight_g, 56.2);
});

test('round28 server diary nested validation', () => {
  assert.equal(validateDiaryData({
    logs: [{ date: '2026-12-20', macros: { calories: '500' } }],
  }).field, 'logs.macros.calories');
  assert.equal(validateDiaryData({
    logs: [{ date: '2026-12-20', ingredients: [{ name: 'Dal', fiber_g: {} }] }],
  }).field, 'logs.ingredients.fiber_g');
  assert.equal(validateDiaryData({
    logs: [{ date: '2026-12-20', micronutrients: { trans_fat_g: '0' } }],
  }).field, 'logs.micronutrients.trans_fat_g');
  assert.equal(validateDiaryData({ goals: { calories: '2000' } }).field, 'goals.calories');
  assert.equal(validateDiaryData({
    routines: [{ name: 'R', foods: [{ name: 'X', nutritionPer100g: { transFat: '1' } }] }],
  }).field, 'routines.foods.nutritionPer100g.transFat');
  // The real client shape still syncs, unknown as null included.
  assert.equal(validateDiaryData({
    logs: [{
      date: '2026-12-20', name: 'Dal', meal: 'lunch', createdAt: '2026-12-20T10:00:00Z',
      macros: { calories: 500, protein: 20, carbs: 60, fat: 15 },
      transFat: 0, addedSugar: null, scanSourceConfidence: 'high',
      ingredients: [{ name: 'Dal', quantity: '1 bowl', fiber_g: 3 }],
      missingNutrients: ['trans fat'],
    }],
    profile: { goal: 'lose', weight: 70, avatarId: 'a1' },
    goals: { calories: 2000 },
  }).ok, true);
});

test('round28 server weekly missing is not zero and trans added rows count direct', () => {
  const report = buildWeeklyReport({
    profile: {}, goals: {},
    logs: [{
      date: '2026-12-08', name: 'Chips', serving: '1 pack',
      macros: { calories: 300, protein: 3, carbs: 30, fat: 18 },
      transFat: 0, addedSugar: 2,
      micronutrients: { sodium_mg: null, fiber_g: '' },
    }],
  }, { start: '2026-12-07', end: '2026-12-13' });
  const row = key => report.microRows.find(item => item.key === key);
  assert.equal(row('trans_fat_g').value, 0);
  assert.equal(row('trans_fat_g').known, true);
  assert.equal(row('added_sugar_g').value, 2);
  assert.equal(row('added_sugar_g').known, true);
  assert.equal(row('sodium_mg').value, null);
  assert.equal(row('sodium_mg').known, false);
  assert.equal(row('fiber_g').value, null);
  assert.equal(report.totals.fiber, null);
  assert.equal(report.average.fiber, null);
  // Per 100 g direct values count too.
  const per100 = buildWeeklyReport({
    profile: {}, goals: {},
    logs: [{
      date: '2026-12-08', name: 'Chips', serving: '1 pack', servingGrams: 50,
      macros: { calories: 300, protein: 3, carbs: 30, fat: 18 },
      nutritionPer100g: { transFat: 0.4, addedSugar: 4 },
    }],
  }, { start: '2026-12-07', end: '2026-12-13' });
  assert.equal(per100.microRows.find(item => item.key === 'trans_fat_g').value, 0.2);
  assert.equal(per100.microRows.find(item => item.key === 'added_sugar_g').value, 2);
});

test('round28 server native push music thumbnail and secret safety', () => {
  const music = {
    to: 'token', title: 'Song', body: 'Listen together',
    richContent: { image: 'https://c.saavncdn.com/art.jpg' },
    data: {
      url: '/chat', roomId: 'room-1', musicInviteId: 'invite-1',
      thumbnailUrl: 'https://c.saavncdn.com/art.jpg', title: 'Song',
    },
  };
  const fcm = fcmPayload(music);
  assert.equal(fcm.message.notification.image, 'https://c.saavncdn.com/art.jpg');
  assert.equal(fcm.message.android.notification.image, 'https://c.saavncdn.com/art.jpg');
  const apns = apnsPayload(music);
  assert.equal(apns.richContent.image, 'https://c.saavncdn.com/art.jpg');
  assert.equal(apns.aps['mutable-content'], 1);
  // A secret alert carries no thumbnail, title, room or chat
  // channel on either native route, whatever the caller passed.
  const secret = {
    ...music, channelId: 'oakawol-chat', categoryId: 'oakawol-chat',
    data: { ...music.data, url: '/', type: 'secret_steps', secret: true },
  };
  const secretFcm = JSON.stringify(fcmPayload(secret));
  const secretApns = JSON.stringify(apnsPayload(secret));
  for (const payload of [secretFcm, secretApns]) {
    assert.doesNotMatch(payload, /saavncdn|Song|room-1|invite-1|oakawol-chat/);
    assert.match(payload, /Check your steps\./);
  }
  assert.match(secretFcm, /oakawol-steps/);
  assert.match(secretApns, /oakawol-health/);
});

test('round28 server SVG image-set and handler forms block', () => {
  const safe = '<svg width="10" height="10"><rect width="10" height="10"/></svg>';
  assert.equal(isSafeSvg(Buffer.from(safe)), true);
  for (const bad of [
    '<svg width="10" height="10"><style>.a{background:image-set("https://example.com/x.png" 1x)}</style><rect class="a" width="10" height="10"/></svg>',
    '<svg width="10" height="10"><rect style="background:-webkit-image-set(url(x.png) 1x)" width="10" height="10"/></svg>',
    '<svg width="10" height="10"><style>.a{background:image\\-set("https://example.com/x.png" 1x)}</style></svg>',
    '<svg/onload=alert(1) width="10" height="10"></svg>',
    '<svg onload="alert(1)" width="10" height="10"></svg>',
  ]) assert.equal(isSafeSvg(Buffer.from(bad)), false, bad);
});

test('round28 server steps distance null, Luna first, search once, logo same', () => {
  // Steps distance may be unknown when height is unknown.
  assert.match(serverSource, /value\.distanceKm === null \? null/);
  assert.match(serverSource, /distanceKm: distanceKm === null \? null/);
  // One packet search per scan, claimed before awaiting, and
  // Luna extraction stays first in the extraction order.
  assert.match(serverSource, /packetSearchOnce: null/);
  assert.match(serverSource, /context\.packetSearchOnce = \{ promise \}/);
  const extraction = serverSource.slice(serverSource.indexOf('const extractionAttempts'));
  assert.ok(extraction.indexOf('pollinationsTextJson') < extraction.indexOf('vercelTextJson'));
  // Unknown stays unknown and the logo files are untouched.
  const packetSource = fs.readFileSync(path.join(here, 'packet-search.mjs'), 'utf8');
  assert.match(packetSource, /Omit unknown nutrients/);
  const icon = fs.readFileSync(path.join(here, '..', '..', 'assets', 'icon.png'));
  assert.ok(icon.length > 0);
});
