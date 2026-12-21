import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { photoExactPackProof } from './server-round21.mjs';
import {
  canonicalPacketClaim,
  cleanPacketSearchCandidate,
  mergeMixedPacketComponentEstimate,
  openFoodFactsCandidate,
  packetCandidateWithSourceEvidence,
  packetIdentityMatches,
  pickOpenFoodFactsCandidate,
} from './packet-search.mjs';
import { validateDiaryData } from './server-guards.mjs';
import { buildWeeklyReport, reportLines } from './report.mjs';
import { apnsPayload, fcmPayload } from './push.mjs';
import { isSafeSvg } from './room-media-formats.mjs';
import { physicalCapsForKnownGrams } from './server-round23.mjs';
import {
  voicePackAmountFromTranscript,
  voicePackCountFromTranscript,
} from './server-round24.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');

test('round29 server scanner true zero drinks', () => {
  assert.match(serverSource, /function isTrueZeroDrink\(value\)/);
  assert.match(serverSource, /true zero drink such as water, black coffee/);
  assert.match(serverSource, /printed true zero drink such as a diet or zero sugar drink/);
  const printedZero = {
    food_name: 'Coke Zero', food_type: 'back_label', pack_weight_grams: 330,
    estimated_calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0,
    fiber_g: 0, sugar_g: 0, sodium_mg: 40, saturated_fat_g: 0,
    trans_fat_g: 0, added_sugar_g: 0, confidence: 'high',
  };
  assert.equal(photoExactPackProof(printedZero, 'label'), 'printed');
  assert.equal(photoExactPackProof({ ...printedZero, food_name: 'Dal' }, 'label'), null);
});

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

test('round29 server numeric variant tokens are identity', () => {
  const numeric = (variant, patch = {}) => estimate({
    food_name: `Acme Chips ${variant}`,
    brand: 'Acme',
    product_variant: variant,
    price_inr: 10,
    claims: [],
    ...patch,
  });
  const numericCandidate = variant => candidate({
    brand: 'Acme', product_name: 'Chips', variant, price_inr: 10, claims: [],
  });
  assert.equal(packetIdentityMatches(numeric('Masala 7'), numericCandidate('Masala 8')), false);
  assert.equal(packetIdentityMatches(numeric('Masala 7'), numericCandidate('Masala 7')), true);
  assert.equal(packetIdentityMatches(numeric('7up'), numericCandidate('7 Up')), true);
  assert.equal(packetIdentityMatches(numeric('7up'), numericCandidate('8 Up')), false);
  assert.equal(packetIdentityMatches(numeric('Vitamin D'), numericCandidate('Vitamin C')), false);
  assert.equal(packetIdentityMatches(
    estimate({
      food_name: 'Coke 7', brand: 'Coke', product_variant: undefined,
      price_inr: undefined, claims: [],
    }),
    candidate({
      brand: 'Coke', product_name: 'Coke 8', variant: undefined,
      price_inr: undefined, claims: [],
    }),
  ), false);
});

test('round29 server core weight price evidence is labeled', () => {
  const raw = { ...candidateInput };
  const item = (title, snippet) => ({ title, snippet, link: candidateInput.source_url });
  assert.equal(packetCandidateWithSourceEvidence(raw, [item(
    'Kurkure Jowar Puffs Chatpata Masala',
    'No palm oil. 519 people, 6.7 stars, 59.2 reviews, 28.4 offers, 56.2 percent liked, 20 rupees off',
  )], estimate()), null);
  const labeled = packetCandidateWithSourceEvidence(raw, [item(
    'Kurkure Jowar Puffs Chatpata Masala 56.2 g Rs 20',
    'No palm oil. Energy 519 kcal protein 6.7 g carbs 59.2 g fat 28.4 g fiber 3.6 g sugar 3.4 g sodium 645 mg saturated fat 6.3 g trans fat 0.4 g added sugar 2 g',
  )], estimate());
  assert.ok(labeled);
  assert.equal(labeled.nutrition_per_100g.calories_kcal, 519);
  assert.equal(packetCandidateWithSourceEvidence(raw, [item(
    'Kurkure Jowar Puffs Chatpata Masala Rs 20',
    'No palm oil. Serving size 56.2 g. Energy 519 kcal protein 6.7 carbs 59.2 fat 28.4',
  )], estimate()), null);
  assert.equal(packetCandidateWithSourceEvidence(raw, [item(
    'Kurkure Jowar Puffs Chatpata Masala 56.2 g',
    'No palm oil. Save Rs 20 today. Energy 519 kcal protein 6.7 carbs 59.2 fat 28.4',
  )], estimate()), null);
  const fatCoincidence = {
    ...candidateInput,
    nutrition_per_100g: { ...candidateInput.nutrition_per_100g, fat_g: 6.3 },
  };
  assert.equal(packetCandidateWithSourceEvidence(fatCoincidence, [item(
    'Kurkure Jowar Puffs Chatpata Masala 56.2 g Rs 20',
    'No palm oil. Energy 519 kcal protein 6.7 carbs 59.2 saturated fat 6.3',
  )], estimate()), null);
});

test('round29 server voice typed grams fraction pack scaling', () => {
  const grams = voicePackAmountFromTranscript('maine 30 gram Kurkure khaya', 56.2);
  assert.equal(grams.grams, 30);
  assert.ok(Math.abs(grams.scale - 30 / 56.2) < 0.0001);
  assert.equal(voicePackAmountFromTranscript('ate 112.4g of Kurkure', 56.2).scale, 2);
  assert.equal(voicePackCountFromTranscript('1/2 pack khaya'), 0.5);
  assert.equal(voicePackAmountFromTranscript('1/2 pack khaya', 56.2).scale, 0.5);
  assert.equal(voicePackAmountFromTranscript('half a pack khaya', 56.2).scale, 0.5);
  assert.equal(voicePackAmountFromTranscript('quarter pack khaya', 56.2).scale, 0.25);
  assert.equal(voicePackAmountFromTranscript('one and a half packs khaye', 56.2).scale, 1.5);
  assert.equal(
    voicePackAmountFromTranscript('56.2 gram pack ka aadha khaya', 56.2).scale, 0.5,
  );
  assert.equal(voicePackAmountFromTranscript('do pack khaye', 56.2).scale, 2);
  assert.equal(voicePackAmountFromTranscript('Kurkure khaya', 56.2).scale, 1);
  assert.match(serverSource, /const amount = voicePackAmountFromTranscript\(transcript, enriched\.pack_weight_grams, enriched\.label_serving_grams\);/);
  assert.match(serverSource, /scaled\[field\] \* amount\.scale/);
  const mixed = mergeMixedPacketComponentEstimate({
    food_type: 'mixed',
    food_name: 'Kurkure Jowar Puffs Chatpata Masala and dal',
    brand: 'Kurkure',
    product_variant: 'Chatpata Masala',
    price_inr: 20,
    claims: ['No palm oil'],
    needs_pack_weight: true,
    estimated_calories: 300,
    protein_g: 10,
    carbs_g: 40,
    fat_g: 10,
    confidence: 'medium',
    ingredients: [
      {
        name: 'Kurkure Jowar Puffs Chatpata Masala', quantity: '1/2 pack',
        estimated_calories: 146, protein_g: 2, carbs_g: 17, fat_g: 8,
      },
      {
        name: 'Dal', quantity: '1 bowl', estimated_calories: 154,
        protein_g: 8, carbs_g: 23, fat_g: 2, fiber_g: 4, sugar_g: 2,
      },
    ],
  }, candidate(), 'voice');
  assert.ok(mixed);
  assert.equal(mixed.ingredients[0].estimated_calories, 146);
  assert.equal(mixed.ingredients[1].estimated_calories, 154);
});

test('round29 server open food facts promo quantity rejects', () => {
  const off = quantity => openFoodFactsCandidate({
    brands: 'Acme',
    product_name: 'Chips',
    quantity,
    nutriments: {
      'energy-kcal_100g': 500, proteins_100g: 5, carbohydrates_100g: 50, fat_100g: 25,
    },
    url: 'https://world.openfoodfacts.org/product/123',
    code: '123',
  });
  for (const quantity of [
    '50 g + 10 g extra', '50+10 g', '50 g (20% extra)', '20% extra 50 g',
    'Buy 1 Get 1 Free 50 g', '50 g extra free', '50 g bonus pack',
  ]) assert.equal(off(quantity), null, quantity);
  assert.equal(off('50 g').pack_weight_g, 50);
});

test('round29 server known pack physical caps scanner fiber sugar added', () => {
  const caps = physicalCapsForKnownGrams(50);
  assert.equal(caps.calories, 485);
  assert.equal(caps.macroTotal, 51);
  assert.equal(caps.optional, 51);
  assert.equal(caps.sodiumMg, 20000);
  assert.equal(physicalCapsForKnownGrams(0), null);
  assert.equal(physicalCapsForKnownGrams(undefined), null);
  assert.match(serverSource, /const physical = physicalCapsForKnownGrams\(knownGrams\);/);
  assert.match(serverSource, /protein \+ carbs \+ fat > physical\.macroTotal/);
  assert.match(serverSource, /const fiberSugarImpossible = fiberRaw !== null && sugarRaw !== null/);
  assert.match(serverSource, /added_sugar_g: Math\.min\(sugarKnown \? sugarRaw : value\.carbs_g, physicalOptional\)/);
  assert.match(serverSource, /fiber \+ sugar > carbs \+ 0\.2\) \{ fiber = undefined; sugar = undefined; \}/);
});

test('round29 server claims flavour preservative combined split optional basis', () => {
  const same = [
    ['No artificial flavours or preservatives', 'No preservative + No artificial flavour'],
    ['Without added flavouring or colouring', 'No added coloring + No added flavoring'],
    ['Flavour and colour free', 'No color + No flavor'],
    ['No sugar or salt added', 'No added salt + No added sugar'],
    ['0g trans fat per serving', 'No trans fat'],
    ['No added sugar per pack', 'No added sugar'],
    ['High protein per 100 g', 'High protein'],
    ['No flavour', 'Flavour free'],
    ['No preservatives', 'Preservative free'],
  ];
  for (const [left, right] of same) {
    assert.equal(canonicalPacketClaim(left), canonicalPacketClaim(right), `${left} / ${right}`);
  }
  assert.equal(packetIdentityMatches(
    estimate({ claims: ['No artificial flavours or preservatives'] }),
    candidate({ claims: ['No artificial flavour', 'No preservatives'] }),
  ), true);
  assert.equal(packetIdentityMatches(
    estimate({ claims: ['No artificial flavour', 'No preservatives'] }),
    candidate({ claims: ['No artificial flavours or preservatives'] }),
  ), true);
  assert.equal(packetIdentityMatches(
    estimate({ claims: ['No artificial flavours or preservatives'] }),
    candidate({ claims: ['No artificial flavour'] }),
  ), false);
});

test('round29 server open food facts pick optional completeness merge nonconflict', () => {
  const base = {
    exact_match: true,
    brand: 'Acme',
    product_name: 'Chips',
    claims: [],
    pack_weight_g: 50,
    nutrition_per_100g: {
      calories_kcal: 500, protein_g: 5, carbs_g: 50, fat_g: 25,
    },
    source_name: 'Open Food Facts',
    source_url: 'https://world.openfoodfacts.org/product/123',
    source_kind: 'open_food_facts',
    confidence: 'medium',
  };
  const withFiber = {
    ...base,
    nutrition_per_100g: {
      ...base.nutrition_per_100g, fiber_g: 3, sodium_mg: 400,
    },
  };
  const withSugar = {
    ...base,
    variant: 'Masala',
    serving_size_g: 25,
    claims: ['No palm oil'],
    nutrition_per_100g: {
      ...base.nutrition_per_100g, sugar_g: 2, trans_fat_g: 0, added_sugar_g: 1,
    },
  };
  const picked = pickOpenFoodFactsCandidate([withFiber, withSugar]);
  assert.equal(picked.conflict, false);
  assert.equal(picked.candidate.nutrition_per_100g.fiber_g, 3);
  assert.equal(picked.candidate.nutrition_per_100g.sodium_mg, 400);
  assert.equal(picked.candidate.nutrition_per_100g.sugar_g, 2);
  assert.equal(picked.candidate.nutrition_per_100g.trans_fat_g, 0);
  assert.equal(picked.candidate.nutrition_per_100g.added_sugar_g, 1);
  assert.deepEqual(picked.candidate.claims, ['No palm oil']);
  assert.equal(picked.candidate.variant, 'Masala');
  assert.equal(picked.candidate.serving_size_g, 25);
  const conflict = pickOpenFoodFactsCandidate([
    withFiber,
    { ...base, nutrition_per_100g: { ...base.nutrition_per_100g, fiber_g: 20 } },
  ]);
  assert.equal(conflict.conflict, true);
  const impossible = pickOpenFoodFactsCandidate([
    { ...base, nutrition_per_100g: { ...base.nutrition_per_100g, fiber_g: 40 } },
    { ...base, nutrition_per_100g: { ...base.nutrition_per_100g, sugar_g: 40 } },
  ]);
  assert.equal(impossible.candidate.nutrition_per_100g.fiber_g, undefined);
  assert.equal(impossible.candidate.nutrition_per_100g.sugar_g, undefined);
});

test('round29 server diary ranges', () => {
  assert.equal(validateDiaryData({
    logs: [{ date: '2026-12-20', macros: { calories: -5 } }],
  }).field, 'logs.macros.calories');
  assert.equal(validateDiaryData({
    logs: [{ date: '2026-12-20', macros: { calories: 999999 } }],
  }).field, 'logs.macros.calories');
  assert.equal(validateDiaryData({ profile: { age: 999 } }).field, 'profile.age');
  assert.equal(validateDiaryData({ profile: { weight: -70 } }).field, 'profile.weight');
  assert.equal(validateDiaryData({ goals: { calories: 99999 } }).field, 'goals.calories');
  assert.equal(validateDiaryData({
    logs: [{ date: '2026-12-20', nutritionPer100g: { protein: 150 } }],
  }).field, 'logs.nutritionPer100g.protein');
  assert.equal(validateDiaryData({
    logs: [{ date: '9999-12-20', macros: { calories: 500 } }],
  }).field, 'logs.date');
  assert.equal(validateDiaryData({
    logs: [{ date: '2026-12-20', completeness: 2 }],
  }).field, 'logs.completeness');
  assert.equal(validateDiaryData({
    logs: [{
      date: '2026-12-20', name: 'Dal', meal: 'lunch',
      macros: { calories: 500, protein: 20, carbs: 60, fat: 15 },
      transFat: 0, addedSugar: null, completeness: 0.8,
      nutritionPer100g: { calories: 150, protein: 9, carbs: 20, fat: 5 },
    }],
    profile: { age: 30, weight: 70, height: 175, activity: 1.375 },
    goals: { calories: 2000, protein: 120 },
    coachCheckins: [{
      date: '2026-12-20', weekStart: '2026-12-14', adjustment: -50,
      goals: { calories: 1950 },
    }],
  }).ok, true);
});

test('round29 server weekly partial fiber plural bananas coverage', () => {
  const range = { start: '2026-12-07', end: '2026-12-13' };
  const bananaLog = serving => ({
    date: '2026-12-08', name: 'Banana', serving,
    macros: { calories: 210, protein: 2, carbs: 54, fat: 1 },
  });
  const bananas = buildWeeklyReport(
    { profile: {}, goals: {}, logs: [bananaLog('2 bananas')] }, range,
  );
  assert.equal(bananas.totals.fiber, 5.2);
  assert.equal(bananas.totals.fiberCoveragePct, 100);
  assert.equal(bananas.totals.fiberPartial, false);
  const half = buildWeeklyReport(
    { profile: {}, goals: {}, logs: [bananaLog('1/2 banana')] }, range,
  );
  assert.equal(half.totals.fiber, 1.3);
  const partial = buildWeeklyReport({
    profile: {}, goals: {},
    logs: [
      bananaLog('2 bananas'),
      {
        date: '2026-12-08', name: 'Chips', serving: '1 pack',
        macros: { calories: 300, protein: 3, carbs: 30, fat: 18 },
      },
    ],
  }, range);
  assert.equal(partial.totals.fiber, 5.2);
  assert.equal(partial.totals.fiberCoveragePct, 50);
  assert.equal(partial.totals.fiberPartial, true);
  const fiberRow = partial.microRows.find(row => row.key === 'fiber_g');
  assert.equal(fiberRow.partial, true);
  assert.match(reportLines(partial).join('\n'), /at least .* partial 50 percent coverage/);
  const manyLogs = [
    ...Array.from({ length: 199 }, () => ({
      date: '2026-12-08', name: 'Dal', serving: '1 bowl', fiber: 3,
      macros: { calories: 200, protein: 10, carbs: 30, fat: 5 },
    })),
    {
      date: '2026-12-08', name: 'Chips', serving: '1 pack',
      macros: { calories: 300, protein: 3, carbs: 30, fat: 18 },
    },
  ];
  const almostFull = buildWeeklyReport(
    { profile: {}, goals: {}, logs: manyLogs }, range,
  );
  assert.equal(almostFull.totals.fiberCoveragePct, 99.5);
  assert.equal(almostFull.totals.fiberPartial, true);
});

test('round29 server SVG relative image function blocks', () => {
  const wrap = inner => `<svg width="10" height="10">${inner}<rect width="10" height="10"/></svg>`;
  for (const bad of [
    wrap('<style>.a{background:image("x.png")}</style>'),
    wrap("<style>.a{background:image('x.png')}</style>"),
    wrap('<style>.a{background:image(x.png)}</style>'),
    wrap('<style>.a{background:image(url(x.png))}</style>'),
    wrap('<rect style="background:image(&quot;/x.png&quot;)" width="10" height="10"/>'),
    wrap('<style>.a{background:\\69 mage("https://example.com/x.png")}</style>'),
  ]) assert.equal(isSafeSvg(Buffer.from(bad)), false, bad);
  for (const safe of [
    wrap(''),
    wrap('<style>.a{background:image("#leaf")}</style>'),
    wrap('<style>.a{background:image("data:image/png;base64,iVBORw0KGgo=")}</style>'),
    '<svg width="10" height="10"><image href="data:image/png;base64,iVBORw0KGgo="/></svg>',
  ]) assert.equal(isSafeSvg(Buffer.from(safe)), true, safe);
});

test('round29 server push reserved keys strip', () => {
  const message = {
    to: 'token', title: 'Song', body: 'Listen together',
    channelId: 'oakawol-chat', categoryId: 'oakawol-chat',
    richContent: { image: 'https://c.saavncdn.com/art.jpg' },
    data: {
      url: '/chat', roomId: 'room-1',
      aps: { alert: { title: 'Evil' } },
      richContent: { image: 'https://evil.example/x.png' },
      channelId: 'evil-channel', categoryId: 'evil-category',
      _contentAvailable: true,
    },
  };
  const fcm = fcmPayload(message);
  assert.equal(fcm.message.data.channelId, 'oakawol-chat');
  assert.equal(fcm.message.data.categoryId, 'oakawol-chat');
  assert.equal(fcm.message.data.aps, undefined);
  assert.equal(fcm.message.data.richContent, undefined);
  assert.equal(fcm.message.data._contentAvailable, undefined);
  const apns = apnsPayload(message);
  assert.equal(apns.aps.alert.title, 'Song');
  assert.equal(apns.richContent.image, 'https://c.saavncdn.com/art.jpg');
  assert.equal(apns.channelId, undefined);
  assert.equal(apns.categoryId, undefined);
  const secret = {
    ...message,
    data: {
      url: '/', type: 'secret_steps', secret: true,
      channelId: 'oakawol-chat', categoryId: 'oakawol-chat',
      aps: { alert: { title: 'Evil' } },
    },
  };
  const secretFcm = fcmPayload(secret);
  assert.equal(secretFcm.message.data.channelId, 'oakawol-steps');
  assert.equal(secretFcm.message.data.categoryId, 'oakawol-health');
  assert.equal(apnsPayload(secret).aps.alert.title, 'Check your steps.');
  assert.doesNotMatch(JSON.stringify(apnsPayload(secret)), /Evil|oakawol-chat/);
});

test('round29 server Luna first search once unknown unknown logo same', () => {
  assert.match(serverSource, /packetSearchOnce: null/);
  assert.match(serverSource, /context\.packetSearchOnce = \{ promise \}/);
  const extraction = serverSource.slice(serverSource.indexOf('const extractionAttempts'));
  assert.ok(extraction.indexOf('pollinationsTextJson') < extraction.indexOf('vercelTextJson'));
  const packetSource = fs.readFileSync(path.join(here, 'packet-search.mjs'), 'utf8');
  assert.match(packetSource, /Omit unknown nutrients/);
  const icon = fs.readFileSync(path.join(here, '..', '..', 'assets', 'icon.png'));
  assert.equal(
    crypto.createHash('sha256').update(icon).digest('hex'),
    '6dcbdcf3aa511bf8ff6b74451a5ce48fcca8e8f5b1d1438a6866a72f78fbd3c0',
  );
});
