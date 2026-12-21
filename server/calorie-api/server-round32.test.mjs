import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  canonicalPacketClaim,
  cleanPacketSearchCandidate,
  hasPrintedPacketComponent,
  mergeMixedPacketComponentEstimate,
  mergePacketSearchEstimate,
  openFoodFactsCandidate,
  packetCandidateWithSourceEvidence,
  packetIdentityMatches,
  packetManufacturerDomains,
  preserveMixedPacketEstimate,
} from './packet-search.mjs';
import { voicePackAmountFromTranscript } from './server-round24.mjs';
import { applyChatGameAction, createChatGame } from './chat-games.mjs';
import { extractFirstLinkUrl, trimLinkUrlTail } from './link-preview.mjs';
import { mentionIds } from './server-round5.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const raw = {
  exact_match: true, brand: 'Kurkure', product_name: 'Jowar Puffs',
  variant: 'Chatpata Masala', price_inr: 20, claims: ['No palm oil'],
  pack_weight_g: 56.2, serving_size_g: 20, candidate_weights_g: [56.2],
  nutrition_per_100g: {
    calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4,
    fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 645, saturated_fat_g: 6.3,
    trans_fat_g: 0, added_sugar_g: 1,
  },
  source_name: 'Blinkit',
  source_url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634',
  confidence: 'high',
};
const candidate = (patch = {}) => cleanPacketSearchCandidate(
  { ...raw, ...patch }, [{ title: 'blinkit.com' }],
);
const estimate = (patch = {}) => ({
  food_type: 'packet', food_name: 'Kurkure Jowar Puffs Chatpata Masala',
  brand: 'Kurkure', product_variant: 'Chatpata Masala', price_inr: 20,
  claims: ['No palm oil'], needs_pack_weight: true, estimated_calories: 104,
  protein_g: 1, carbs_g: 12, fat_g: 6, confidence: 'medium', ...patch,
});
const identityItem = {
  title: 'Kurkure Jowar Puffs Chatpata Masala 56.2 g Rs 20',
  snippet: 'No palm oil',
  link: raw.source_url,
};
const per100Nutrition = 'Energy 519 kcal protein 6.7 g carbs 59.2 g fat 28.4 g';

test('round32 server per pack nutrition tied to pack weight across sources', () => {
  const perPack = {
    ...raw, serving_size_g: 56.2, nutrition_per_100g: {},
    nutrition_per_pack: {
      calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16, trans_fat_g: 0,
    },
  };
  const nutrition = 'Energy 292 kcal protein 3.8 g carbs 33.3 g fat 16 g trans fat 0 g';
  // Identity proves 56.2 g in one source. Per pack values from
  // a 200 g listing or a weightless listing are not this pack.
  assert.equal(packetCandidateWithSourceEvidence(perPack, [
    identityItem,
    { title: 'Kurkure Jowar Puffs Chatpata Masala 200 g',
      snippet: `No palm oil. Nutrition per pack: ${nutrition}`,
      link: 'https://blinkit.com/other' },
  ], estimate()), null);
  assert.equal(packetCandidateWithSourceEvidence(perPack, [
    identityItem,
    { title: 'Kurkure Jowar Puffs Chatpata Masala',
      snippet: `No palm oil. Nutrition per pack: ${nutrition}`,
      link: 'https://blinkit.com/other' },
  ], estimate()), null);
  const tied = packetCandidateWithSourceEvidence(perPack, [
    identityItem,
    { title: 'Kurkure Jowar Puffs Chatpata Masala 56.2 g',
      snippet: `No palm oil. Nutrition per pack: ${nutrition}`,
      link: 'https://blinkit.com/other' },
  ], estimate());
  assert.ok(tied);
  assert.equal(tied.nutrition_per_pack.calories_kcal, 292);
  assert.equal(tied.nutrition_per_pack.trans_fat_g, 0);
  // Proven per pack core derives per 100 g core, so the
  // candidate stands in clean with no invented serving size.
  const cleaned = cleanPacketSearchCandidate(tied, [{ title: 'blinkit.com' }]);
  assert.ok(cleaned);
  assert.equal(cleaned.nutrition_per_pack.calories_kcal, 292);
  assert.equal(cleaned.serving_size_g, undefined);
  // Unproven exact per pack core never rides beside proven
  // per 100 g core.
  const mixedBasis = packetCandidateWithSourceEvidence({
    ...raw,
    nutrition_per_pack: { calories_kcal: 999, protein_g: 9, carbs_g: 9, fat_g: 9 },
  }, [{
    ...identityItem,
    snippet: `No palm oil. Nutrition per 100 g: ${per100Nutrition}`,
  }], estimate());
  assert.ok(mixedBasis);
  assert.equal(mixedBasis.nutrition_per_pack.calories_kcal, undefined);
});

test('round32 server serving size basis proven only by printed serving grams', () => {
  const unproven = packetCandidateWithSourceEvidence(raw, [{
    ...identityItem,
    snippet: `No palm oil. Nutrition per 100 g: ${per100Nutrition}`,
  }], estimate());
  assert.ok(unproven);
  assert.equal(unproven.serving_size_g, undefined);
  const proven = packetCandidateWithSourceEvidence(raw, [{
    ...identityItem,
    snippet: `No palm oil. Serving size = 20 g. Nutrition per 100 g: ${per100Nutrition}`,
  }], estimate());
  assert.ok(proven);
  assert.equal(proven.serving_size_g, 20);
  const contradicted = packetCandidateWithSourceEvidence(raw, [{
    ...identityItem,
    snippet: `No palm oil. Serving size 30 g. Nutrition per 100 g: ${per100Nutrition}`,
  }], estimate());
  assert.ok(contradicted);
  assert.equal(contradicted.serving_size_g, undefined);
  // Per serving values with a printed serving that is not the
  // pack never become per pack values.
  assert.equal(packetCandidateWithSourceEvidence({
    ...raw, serving_size_g: 56.2, nutrition_per_100g: {},
    nutrition_per_pack: { calories_kcal: 104, protein_g: 1.3, carbs_g: 11.8, fat_g: 5.7 },
  }, [{
    ...identityItem,
    snippet: 'No palm oil. Serving size 20 g. Nutrition per serving: Energy 104 kcal protein 1.3 g carbs 11.8 g fat 5.7 g',
  }], estimate()), null);
});

const mixedPrinted = (patch = {}) => ({
  food_type: 'mixed',
  food_name: 'Kurkure Jowar Puffs Chatpata Masala and dal',
  brand: 'Kurkure', product_variant: 'Chatpata Masala', price_inr: 20,
  claims: ['No palm oil'], pack_weight_grams: 56.2,
  estimated_calories: 446, protein_g: 12, carbs_g: 56, fat_g: 18,
  fiber_g: 6, sugar_g: 4, confidence: 'high',
  ingredients: [
    { name: 'Kurkure Jowar Puffs Chatpata Masala', quantity: '1 pack',
      source: 'printed label', estimated_calories: 292, protein_g: 4,
      carbs_g: 33, fat_g: 16, fiber_g: 2, sugar_g: 2 },
    { name: 'Dal', quantity: '1 bowl', source: 'typical recipe estimate',
      estimated_calories: 154, protein_g: 8, carbs_g: 23, fat_g: 2,
      fiber_g: 4, sugar_g: 2 },
  ],
  ...patch,
});

test('round32 server mixed printed label proof real flow', () => {
  // Real mixed photo flow: ingredient source printed label, no
  // back_label badge on the whole meal.
  assert.equal(hasPrintedPacketComponent(mixedPrinted(), 'photo'), true);
  assert.equal(hasPrintedPacketComponent(mixedPrinted(), 'voice'), false);
  const merged = mergeMixedPacketComponentEstimate(mixedPrinted(), candidate(), 'photo');
  assert.ok(merged);
  assert.equal(merged.ingredients[0].estimated_calories, 292);
  assert.equal(merged.ingredients[0].protein_g, 4);
  assert.equal(merged.ingredients[0].source, 'printed label');
  assert.ok(merged.source_badges.includes('back_label'));
  assert.equal(merged.source_badges.includes('google_search'), false);
  assert.equal(merged.source_url, undefined);
  // Missing printed fiber fills from search, printed core wins,
  // even with needs_pack_weight still flagged.
  const missing = mixedPrinted({ needs_pack_weight: true });
  delete missing.ingredients[0].fiber_g;
  const filled = mergeMixedPacketComponentEstimate(missing, candidate(), 'photo');
  assert.ok(filled);
  assert.equal(filled.ingredients[0].estimated_calories, 292);
  assert.equal(filled.ingredients[0].fiber_g, 2.02);
  assert.ok(filled.source_badges.includes('back_label'));
  assert.ok(filled.source_badges.includes('google_search'));
  // Failed search keeps printed known values and clears the
  // needs flag when the printed component is complete.
  const preserved = preserveMixedPacketEstimate(
    mixedPrinted({ needs_pack_weight: true }), 'photo',
  );
  assert.equal(preserved.needs_pack_weight, undefined);
  assert.equal(preserved.ingredients[0].fiber_g, 2);
  assert.equal(preserved.ingredients[0].sugar_g, 2);
  assert.ok(preserved.source_badges.includes('back_label'));
  // Voice words claiming a printed label never prove it.
  const voicePreserved = preserveMixedPacketEstimate(
    mixedPrinted({ needs_pack_weight: true }), 'voice',
  );
  assert.equal(voicePreserved.needs_pack_weight, true);
  assert.equal(voicePreserved.ingredients[0].fiber_g, undefined);
  assert.match(serverSource, /hasPrintedPacketComponent\(estimate, kind\)/);
  assert.match(serverSource, /mixed_printed_label search=no/);
});

test('round32 server back label search failure keeps printed known', () => {
  // Search fills only missing optional values beside printed
  // core, on the printed basis.
  const printed = estimate({
    food_type: 'back_label', needs_pack_weight: undefined,
    pack_weight_grams: 56.2, serving_grams: 56.2,
    serving_description: '1 pack (56.2 g)', estimated_calories: 292,
    protein_g: 3.8, carbs_g: 33.3, fat_g: 16, fiber_g: 2, sugar_g: 1.9,
    confidence: 'high',
  });
  const merged = mergePacketSearchEstimate(printed, candidate(), 'photo');
  assert.equal(merged.estimated_calories, 292);
  assert.equal(merged.fiber_g, 2);
  assert.equal(merged.sodium_mg, 362);
  assert.ok(merged.source_badges.includes('back_label'));
  // Failure path in the real flow: gate keeps printed known
  // with or without a badge, enrich never strips printed
  // optional values before search, and clean keeps them.
  assert.match(serverSource, /const printedBackLabel = kind === 'photo'/);
  assert.match(serverSource, /Printed back label known values survive a failed search/);
  assert.match(serverSource, /!mixed && !printedBackLabel/);
  assert.match(serverSource, /if \(estimate\.pack_weight_grams > 0\) delete kept\.needs_pack_weight/);
});

test('round32 server voice amount identity nutrient grams aadha', () => {
  for (const text of [
    'aadha pack khaya protein 2 gram tha',
    'aadha pack khaya 20 gram protein wala',
    'protein 20 gram wala aadha pack khaya',
    'aadha 56 gram pack khaya',
    '56 gram pack ka aadha khaya',
    '56 gram ke pack ka aadha khaya',
    'half of a 56 g pack khaya',
    'aadha pack khaya calories 292 kcal protein 3.8 gram fat 16 gram',
  ]) {
    const amount = voicePackAmountFromTranscript(text, 56.2);
    assert.equal(amount.count, 0.5, text);
    assert.equal(amount.scale, 0.5, text);
    assert.equal(amount.grams, 28.1, text);
  }
  assert.equal(voicePackAmountFromTranscript('do 56 gram pack khaye', 56.2).count, 2);
  assert.equal(
    voicePackAmountFromTranscript('two and a half 56 gram packs khaye', 56.2).count, 2.5,
  );
  // Stated eaten grams still scale when they name no nutrient.
  const eaten = voicePackAmountFromTranscript('30 gram kurkure khaya', 56.2);
  assert.equal(eaten.grams, 30);
  // Mixed quantity nutrient grams are not amount eaten either.
  const mixed = mergeMixedPacketComponentEstimate({
    ...mixedPrinted(),
    ingredients: [
      { name: 'Kurkure Jowar Puffs Chatpata Masala',
        quantity: 'aadha pack protein 2 g',
        estimated_calories: 146, protein_g: 2, carbs_g: 17, fat_g: 8 },
      mixedPrinted().ingredients[1],
    ],
  }, candidate(), 'voice');
  assert.ok(mixed);
  assert.equal(mixed.ingredients[0].estimated_calories, 146);
});

test('round32 server exact zero per pack keeps known zero', () => {
  const allZeroOptional = candidate({
    serving_size_g: 56.2, nutrition_per_100g: {},
    nutrition_per_pack: {
      calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
      fiber_g: 0, sugar_g: 0, sodium_mg: 0, saturated_fat_g: 0,
      trans_fat_g: 0, added_sugar_g: 0,
    },
  });
  assert.ok(allZeroOptional);
  assert.equal(allZeroOptional.nutrition_per_pack.trans_fat_g, 0);
  assert.equal(allZeroOptional.nutrition_per_pack.sodium_mg, 0);
  assert.equal(allZeroOptional.nutrition_per_100g.fiber_g, 0);
  // A placeholder zero block still never erases known nonzero
  // per 100 g optional values.
  const placeholder = candidate({
    serving_size_g: 56.2,
    nutrition_per_pack: {
      calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
      fiber_g: 0, sugar_g: 0, sodium_mg: 0, saturated_fat_g: 0,
    },
  });
  assert.ok(placeholder);
  assert.equal(placeholder.nutrition_per_pack.fiber_g, undefined);
  assert.equal(placeholder.nutrition_per_100g.fiber_g, 3.6);
  // Exact zero proven only in a per pack section stays known
  // beside per 100 g core.
  const evidenced = packetCandidateWithSourceEvidence({
    ...raw,
    nutrition_per_100g: { ...raw.nutrition_per_100g, trans_fat_g: 0.1 },
    nutrition_per_pack: { trans_fat_g: 0 },
  }, [{
    ...identityItem,
    snippet: `No palm oil. Nutrition per 100 g: ${per100Nutrition}. Nutrition per pack: trans fat 0 g`,
  }], estimate());
  assert.ok(evidenced);
  assert.equal(evidenced.nutrition_per_pack.trans_fat_g, 0);
  // True zero drink exact per pack zeros stay exact. A plain
  // all zero core placeholder still rejects.
  const zeroDrink = candidate({
    brand: 'Coke', product_name: 'Zero Sugar', variant: 'Zero',
    claims: ['Zero sugar'], pack_weight_g: 250, serving_size_g: 250,
    candidate_weights_g: [250],
    nutrition_per_100g: { calories_kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, sugar_g: 0 },
    nutrition_per_pack: { calories_kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, sugar_g: 0 },
  });
  assert.ok(zeroDrink);
  assert.equal(zeroDrink.nutrition_per_pack.calories_kcal, 0);
  assert.equal(candidate({
    nutrition_per_100g: { calories_kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
    nutrition_per_pack: { calories_kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
  }), null);
});

test('round32 server salt sodium conversion evidence grams', () => {
  const withSnippet = snippet => packetCandidateWithSourceEvidence(raw, [{
    ...identityItem,
    snippet: `No palm oil. Nutrition per 100 g: ${per100Nutrition} ${snippet}`,
  }], estimate());
  assert.equal(withSnippet('salt 1.61 g').nutrition_per_100g.sodium_mg, 645);
  assert.equal(withSnippet('1.61 g salt').nutrition_per_100g.sodium_mg, 645);
  assert.equal(withSnippet('salt 1610 mg').nutrition_per_100g.sodium_mg, 645);
  assert.equal(withSnippet('sodium 0.645 g').nutrition_per_100g.sodium_mg, 645);
  assert.equal(withSnippet('0.645 g sodium').nutrition_per_100g.sodium_mg, 645);
  // No added salt with no number proves no sodium value.
  assert.equal(withSnippet('no added salt').nutrition_per_100g.sodium_mg, undefined);
  assert.equal(withSnippet('salt 3 g').nutrition_per_100g.sodium_mg, undefined);
});

test('round32 server manufacturer guessed domains known brand suppress trust', () => {
  assert.deepEqual(packetManufacturerDomains('Kurkure'), ['pepsico.in', 'pepsico.com']);
  assert.deepEqual(packetManufacturerDomains('Maggi'), ['nestle.in', 'nestle.com']);
  assert.deepEqual(packetManufacturerDomains('Haldiram'), ['haldirams.com']);
  assert.equal(cleanPacketSearchCandidate(
    { ...raw, source_name: 'Kurkure', source_url: 'https://kurkure.com/product' },
    [{ title: 'kurkure.com' }],
  ), null);
  assert.equal(cleanPacketSearchCandidate(
    { ...raw, brand: 'Amul', product_name: 'Taaza Toned Milk',
      source_name: 'Amul', source_url: 'https://amul.co.in/products/milk' },
    [{ title: 'amul.co.in' }],
  ), null);
  assert.ok(cleanPacketSearchCandidate(
    { ...raw, source_name: 'PepsiCo', source_url: 'https://www.pepsico.in/kurkure' },
    [{ title: 'pepsico.in' }],
  ));
  // Unknown brand keeps the brand label domain route.
  assert.ok(packetManufacturerDomains('Paper Boat').includes('paperboat.com'));
  assert.ok(cleanPacketSearchCandidate(
    { ...raw, brand: 'Paper Boat', product_name: 'Aam Panna',
      source_name: 'Paper Boat', source_url: 'https://paperboat.com/aam-panna' },
    [{ title: 'paperboat.com' }],
  ));
});

test('round32 server drained weight unit price reject', () => {
  const drained = packetCandidateWithSourceEvidence({
    ...raw, pack_weight_g: 240, candidate_weights_g: [240],
  }, [{
    title: 'Kurkure Jowar Puffs Chatpata Masala drained weight 240 g net weight 400 g Rs 20',
    snippet: `No palm oil. Nutrition per 100 g: ${per100Nutrition}`,
    link: raw.source_url,
  }], estimate());
  assert.equal(drained, null);
  const net = packetCandidateWithSourceEvidence({
    ...raw, pack_weight_g: 400, candidate_weights_g: [400],
  }, [{
    title: 'Kurkure Jowar Puffs Chatpata Masala drained weight 240 g net weight 400 g Rs 20',
    snippet: `No palm oil. Nutrition per 100 g: ${per100Nutrition}`,
    link: raw.source_url,
  }], estimate());
  assert.ok(net);
  for (const snippet of [
    'Unit price Rs 20 per 100 g',
    'Rs 20/100 g',
    'Rs 20 per kg',
  ]) {
    assert.equal(packetCandidateWithSourceEvidence(raw, [{
      title: 'Kurkure Jowar Puffs Chatpata Masala 56.2 g',
      snippet: `No palm oil. ${snippet}. Nutrition per 100 g: ${per100Nutrition}`,
      link: raw.source_url,
    }], estimate()), null, snippet);
  }
  // A separate printed MRP beside a unit price still proves.
  assert.ok(packetCandidateWithSourceEvidence(raw, [{
    title: 'Kurkure Jowar Puffs Chatpata Masala 56.2 g MRP Rs 20',
    snippet: `No palm oil. Unit price Rs 35.59 per 100 g. Nutrition per 100 g: ${per100Nutrition}`,
    link: raw.source_url,
  }], estimate()));
  const off = patch => openFoodFactsCandidate({
    code: '12345678', product_name: 'Kurkure Jowar Puffs Chatpata Masala',
    brands: 'Kurkure',
    nutriments: {
      'energy-kcal_100g': 519, proteins_100g: 6.7,
      carbohydrates_100g: 59.2, fat_100g: 28.4,
    },
    url: 'https://world.openfoodfacts.org/product/12345678',
    ...patch,
  });
  assert.equal(off({ quantity: '240 g drained weight, 400 g net' }).pack_weight_g, 400);
  assert.equal(off({ quantity: '400 g (240 g drained)' }).pack_weight_g, 400);
  assert.equal(off({ quantity: '240 g drained weight' }), null);
  assert.equal(off({ quantity: '56.2 g', serving_size: '240 g drained' }).serving_size_g, undefined);
});

test('round32 server claims slash ampersand trans 0g brand subset', () => {
  assert.equal(
    canonicalPacketClaim('No artificial flavours/colours'),
    canonicalPacketClaim('No artificial flavours and no artificial colours'),
  );
  assert.equal(
    canonicalPacketClaim('No palm oil & preservatives'),
    canonicalPacketClaim('No palm oil, no preservatives'),
  );
  assert.equal(
    canonicalPacketClaim('Sugar & gluten free'),
    canonicalPacketClaim('Sugar free and gluten free'),
  );
  assert.equal(
    canonicalPacketClaim('No added sugar/salt'),
    canonicalPacketClaim('No added sugar and no added salt'),
  );
  assert.equal(
    canonicalPacketClaim('No flavours & colours added'),
    canonicalPacketClaim('No added flavour and no added colour'),
  );
  assert.equal(canonicalPacketClaim('Trans fat 0g'), canonicalPacketClaim('No trans fat'));
  assert.equal(canonicalPacketClaim('0g trans fat'), canonicalPacketClaim('Trans fat free'));
  assert.equal(canonicalPacketClaim('Added sugar: 0 g'), canonicalPacketClaim('No added sugar'));
  const matches = (wanted, offered) => packetIdentityMatches(
    estimate({ claims: [wanted] }), candidate({ claims: [offered] }),
  );
  assert.equal(matches('No artificial flavours/colours', 'No artificial colours'), false);
  assert.equal(matches(
    'No artificial flavours/colours',
    'No artificial flavours and no artificial colours',
  ), true);
  // Brand subset is another brand line, either direction.
  assert.equal(packetIdentityMatches(
    estimate({ brand: 'Tata Sampann', food_name: 'Tata Sampann Dal',
      product_variant: undefined, claims: [] }),
    candidate({ brand: 'Tata', product_name: 'Dal', variant: undefined, claims: [] }),
  ), false);
  assert.equal(packetIdentityMatches(
    estimate({ brand: 'Tata', food_name: 'Tata Dal',
      product_variant: undefined, claims: [] }),
    candidate({ brand: 'Tata Sampann', product_name: 'Dal', variant: undefined, claims: [] }),
  ), false);
  assert.equal(packetIdentityMatches(
    estimate({ brand: "Haldiram's", food_name: "Haldiram's Bhujia",
      product_variant: undefined, claims: [] }),
    candidate({ brand: 'Haldiram', product_name: 'Bhujia', variant: undefined, claims: [] }),
  ), true);
});

test('round32 server impossible nutrition Atwater sodium mass', () => {
  assert.equal(candidate({
    nutrition_per_100g: { calories_kcal: 900, protein_g: 0, carbs_g: 0, fat_g: 0 },
  }), null);
  assert.equal(candidate({
    nutrition_per_100g: { calories_kcal: 500, protein_g: 1, carbs_g: 1, fat_g: 1 },
  }), null);
  assert.equal(candidate({
    nutrition_per_100g: { calories_kcal: 10, protein_g: 0, carbs_g: 0, fat_g: 90 },
  }), null);
  // High fiber honest calories stand: fiber inside carbs
  // carries about half the energy of other carbs.
  assert.ok(candidate({
    nutrition_per_100g: {
      calories_kcal: 160, protein_g: 5, carbs_g: 55, fat_g: 2,
      fiber_g: 50, sugar_g: 2,
    },
  }));
  // Sodium mass that cannot fit beside the macros stays
  // unknown, exact core stands.
  const salty = candidate({
    nutrition_per_100g: { ...raw.nutrition_per_100g, sodium_mg: 30000 },
  });
  assert.ok(salty);
  assert.equal(salty.nutrition_per_100g.sodium_mg, undefined);
  assert.equal(salty.nutrition_per_100g.calories_kcal, 519);
});

test('round32 server OFF fake source url never rides along', () => {
  const off = patch => openFoodFactsCandidate({
    code: '12345678', product_name: 'Kurkure Jowar Puffs Chatpata Masala',
    brands: 'Kurkure', quantity: '56.2 g',
    nutriments: {
      'energy-kcal_100g': 519, proteins_100g: 6.7,
      carbohydrates_100g: 59.2, fat_100g: 28.4,
    },
    ...patch,
  });
  const fake = off({ url: 'https://blinkit.com/fake-product' });
  assert.ok(fake);
  assert.equal(fake.source_url, 'https://world.openfoodfacts.org/product/12345678');
  assert.equal(fake.source_kind, 'open_food_facts');
  const mismatched = off({ url: 'https://world.openfoodfacts.org/product/87654321/other' });
  assert.equal(mismatched.source_url, 'https://world.openfoodfacts.org/product/12345678');
  const real = off({ url: 'https://in.openfoodfacts.org/product/12345678/kurkure' });
  assert.equal(real.source_url, 'https://in.openfoodfacts.org/product/12345678/kurkure');
  assert.equal(off({ code: undefined, url: 'https://blinkit.com/fake' }), null);
  assert.equal(off({ code: undefined, url: undefined }), null);
  assert.equal(off({ code: 'undefined', url: 'https://world.openfoodfacts.org/product/undefined' }), null);
});

test('round32 server Luna first Exa then OFF search once unknown unknown logo same', () => {
  assert.match(serverSource, /packetSearchOnce: null/);
  assert.match(serverSource, /context\.packetSearchOnce = \{ promise \}/);
  const exaAt = serverSource.indexOf('await exaPacketSearch(searchEstimate, kind)');
  const offAt = serverSource.indexOf('await openFoodFactsPacketSearch(searchEstimate)');
  assert.ok(exaAt > 0 && offAt > exaAt);
  const extraction = serverSource.slice(serverSource.indexOf('const extractionAttempts'));
  assert.ok(extraction.indexOf('pollinationsTextJson') < extraction.indexOf('vercelTextJson'));
  assert.match(
    fs.readFileSync(path.join(here, 'packet-search.mjs'), 'utf8'),
    /Omit unknown nutrients/,
  );
  const icon = fs.readFileSync(path.join(here, '..', '..', 'assets', 'icon.png'));
  assert.equal(sha(icon),
    '6dcbdcf3aa511bf8ff6b74451a5ce48fcca8e8f5b1d1438a6866a72f78fbd3c0');
});


// Round32 chat findings.

test('round32 chat game invalid crafted moves strict types prototype', () => {
  const host = 'host-user';
  const guest = 'guest-user';
  let clock = 1_800_000_000_000;
  const start = gameType => {
    clock += 1000;
    let game = createChatGame({ gameType, hostId: host, hostName: 'Host', at: clock });
    game = applyChatGameAction(game, {
      userId: guest, userName: 'Guest', at: clock + 1,
      memberIds: [host, guest],
      action: { type: 'accept', expectedVersion: game.version },
    });
    return game;
  };
  const move = (game, userId, action) => applyChatGameAction(game, {
    userId, userName: 'Player', at: clock + 2,
    memberIds: [host, guest],
    action: { type: 'move', expectedVersion: game.version, ...action },
  });

  // Coerced board positions never move.
  const ttt = start('tic-tac-toe');
  for (const cell of ['4', true, null, [4], [], { valueOf: () => 4 }, 4.5, ' 4 ']) {
    assert.throws(() => move(ttt, host, { cell }), /Choose a square/);
  }
  assert.equal(move(ttt, host, { cell: 4 }).board.cells[4], 'host');

  const c4 = start('connect-four');
  for (const column of ['3', false, null, [3]]) {
    assert.throws(() => move(c4, host, { column }), /Choose a column/);
  }
  const guess = start('number-guess');
  for (const value of ['50', true, null, [50]]) {
    assert.throws(() => move(guess, host, { value }), /whole number/);
  }
  const memory = start('memory-match');
  for (const card of ['1', true, null, [1]]) {
    assert.throws(() => move(memory, host, { card }), /Choose a card/);
  }

  // Inherited object names are not rock paper scissors choices.
  const rps = start('rock-paper-scissors');
  for (const choice of ['__proto__', 'constructor', 'toString', 'hasOwnProperty',
    ['rock'], { toString: () => 'rock' }, null, 1]) {
    assert.throws(() => move(rps, host, { choice }), /Choose rock/);
  }
  const locked = move(rps, host, { choice: 'rock' });
  assert.equal(locked.board.choices.host, 'rock');

  // Action type and version carry exact types too.
  for (const action of [
    { type: ['move'], cell: 0, expectedVersion: ttt.version },
    { type: 'move', cell: 0, expectedVersion: String(ttt.version) },
    { type: 'move', cell: 0, expectedVersion: [ttt.version] },
    { type: 'move', cell: 0, expectedVersion: true },
    { type: '__proto__', expectedVersion: ttt.version },
    { type: 'constructor', expectedVersion: ttt.version },
  ]) {
    assert.throws(() => applyChatGameAction(ttt, {
      userId: host, userName: 'Host', at: clock + 3,
      memberIds: [host, guest], action,
    }));
  }
});

test('round32 chat mention unicode index punctuation names server parity', () => {
  const members = [
    { user_id: 'sender', display_name: 'Sender', nickname: null },
    { user_id: 'irem', display_name: 'İrem', nickname: null },
    { user_id: 'mary', display_name: 'Mary', nickname: null },
    { user_id: 'maryjane', display_name: 'Mary-Jane', nickname: null },
    { user_id: 'obrien', display_name: "O'Brien", nickname: null },
    { user_id: 'dr', display_name: 'Dr. Aviral', nickname: null },
    { user_id: 'aviral', display_name: 'Aviral', nickname: null },
    { user_id: 'kiran', display_name: 'किरण', nickname: null },
  ];
  assert.deepEqual(mentionIds('İyi @İrem geldi', members, 'sender'), ['irem']);
  assert.deepEqual(mentionIds('@Mary-Jane hi', members, 'sender'), ['maryjane']);
  assert.deepEqual(mentionIds('@Mary-JaneX hi', members, 'sender'), []);
  assert.deepEqual(mentionIds("@O'Brien hi", members, 'sender'), ['obrien']);
  assert.deepEqual(mentionIds('@Dr. Aviral hi', members, 'sender'), ['dr']);
  assert.deepEqual(mentionIds("@Aviral's phone", members, 'sender'), ['aviral']);
  assert.deepEqual(mentionIds('@Aviral-ji hi', members, 'sender'), []);
  assert.deepEqual(mentionIds('@किरण hi', members, 'sender'), ['kiran']);
  assert.deepEqual(mentionIds('mail dost@Mary-Jane.com', members, 'sender'), []);
});

test('round32 chat room links balanced trimmer server parity', () => {
  const cases = [
    ['https://en.wikipedia.org/wiki/Indore_(city)', 'https://en.wikipedia.org/wiki/Indore_(city)'],
    ['(https://en.wikipedia.org/wiki/Indore_(city)).', 'https://en.wikipedia.org/wiki/Indore_(city)'],
    ['[https://example.com/a[1]]', 'https://example.com/a[1]'],
    ['https://example.com/a{x}', 'https://example.com/a{x}'],
    ['**https://example.com/a**', 'https://example.com/a'],
    ['https://example.com/a।', 'https://example.com/a'],
    ['https://example.com/a…', 'https://example.com/a'],
    ['https://example.com/a(', 'https://example.com/a'],
    ['https://example.com/a)', 'https://example.com/a'],
  ];
  for (const [input, expected] of cases) {
    // The server extract URL normalizes braces to percent form.
    assert.equal(
      extractFirstLinkUrl(`dekho ${input} end`),
      expected.replace('{', '%7B').replace('}', '%7D'),
    );
    const raw = input.match(/https?:\/\/[^\s<>"']+/i)[0];
    assert.equal(trimLinkUrlTail(raw), expected);
  }
});
