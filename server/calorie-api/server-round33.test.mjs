import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  cleanPacketSearchCandidate,
  hasPrintedPacketComponent,
  ingredientSourceForFlow,
  mergeMixedPacketComponentEstimate,
  mergePacketSearchEstimate,
  normalizeGroupedNumbersInText,
  openFoodFactsCandidate,
  packetCandidateWithSourceEvidence,
  packetIdentityMatches,
  parseGroupedNumber,
  preserveMixedPacketEstimate,
  rankPacketSearchItems,
} from './packet-search.mjs';
import { userStatedGrams, voicePackAmountFromTranscript } from './server-round24.mjs';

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

test('round33 mixed printed label source photo only validation real flow', () => {
  // Validation keeps the printed mark in a photo only. Typed
  // and voice words claiming a printed label strip, and a
  // searched source claim strips in every flow.
  assert.equal(ingredientSourceForFlow('printed label', 'photo'), 'printed label');
  assert.equal(ingredientSourceForFlow('Printed back label', 'photo'), 'printed label');
  assert.equal(ingredientSourceForFlow('nutrition label', 'photo'), 'printed label');
  assert.equal(ingredientSourceForFlow('printed label', 'voice'), 'AI estimate');
  assert.equal(ingredientSourceForFlow('printed label', ''), 'AI estimate');
  assert.equal(ingredientSourceForFlow('web search', 'photo'), 'AI estimate');
  assert.equal(ingredientSourceForFlow('Open Food Facts', 'photo'), 'AI estimate');
  assert.equal(ingredientSourceForFlow('typical recipe estimate', 'voice'), 'typical recipe estimate');
  // Real flow wiring: validation passes the flow kind into
  // ingredient cleaning, photo options carry kind photo and
  // typed or voice parse carries kind voice.
  assert.match(serverSource, /ingredientSourceForFlow\(rawSource, options\.kind \|\| ''\)/);
  assert.match(serverSource, /kind: options\.kind \|\| '',/);
  assert.match(serverSource, /const options = \{ requireIngredients: kind === 'photo', stripIngredients: kind !== 'photo', kind \}/);
  assert.match(serverSource, /kind: 'voice',\s+userText: transcript/);
  // The kept mark proves the printed component in a photo.
  // Printed values win, search fills only missing fiber.
  const mixed = {
    food_type: 'mixed',
    food_name: 'Kurkure Jowar Puffs Chatpata Masala and dal',
    brand: 'Kurkure', product_variant: 'Chatpata Masala', price_inr: 20,
    claims: ['No palm oil'], pack_weight_grams: 56.2,
    estimated_calories: 446, protein_g: 12, carbs_g: 56, fat_g: 18,
    sugar_g: 4, confidence: 'high',
    ingredients: [
      { name: 'Kurkure Jowar Puffs Chatpata Masala', quantity: '1 pack',
        source: ingredientSourceForFlow('printed label', 'photo'),
        estimated_calories: 292, protein_g: 4, carbs_g: 33, fat_g: 16, sugar_g: 2 },
      { name: 'Dal', quantity: '1 bowl', source: 'typical recipe estimate',
        estimated_calories: 154, protein_g: 8, carbs_g: 23, fat_g: 2,
        fiber_g: 4, sugar_g: 2 },
    ],
  };
  assert.equal(hasPrintedPacketComponent(mixed, 'photo'), true);
  const merged = mergeMixedPacketComponentEstimate(mixed, candidate(), 'photo');
  assert.equal(merged.ingredients[0].estimated_calories, 292);
  assert.equal(merged.ingredients[0].fiber_g, 2.02);
  assert.ok(merged.source_badges.includes('back_label'));
  // The same words in voice prove nothing and stay unknown.
  const voiceMixed = {
    ...mixed,
    ingredients: mixed.ingredients.map((item, index) => index === 0
      ? { ...item, source: ingredientSourceForFlow('printed label', 'voice'), fiber_g: 2 }
      : item),
  };
  assert.equal(hasPrintedPacketComponent(voiceMixed, 'voice'), false);
  const preserved = preserveMixedPacketEstimate(
    { ...voiceMixed, needs_pack_weight: true }, 'voice',
  );
  assert.equal(preserved.needs_pack_weight, true);
  assert.equal(preserved.ingredients[0].fiber_g, undefined);
});

test('round33 variant flavour contradiction chocolate vanilla generic variant', () => {
  const bar = (name, variant) => candidate({
    brand: 'Brand', product_name: name, variant, claims: [],
  });
  const barEstimate = (name, variant) => estimate({
    food_name: name, brand: 'Brand', product_variant: variant, claims: [],
  });
  // Generic variant fields never hide a flavour contradiction
  // in the names. Chocolate against Vanilla is another SKU.
  assert.equal(packetIdentityMatches(
    barEstimate('Brand Protein Bar Chocolate', 'Classic'),
    bar('Protein Bar Vanilla', 'Classic'),
  ), false);
  assert.equal(packetIdentityMatches(
    barEstimate('Brand Protein Bar Chocolate', undefined),
    bar('Protein Bar Vanilla', undefined),
  ), false);
  assert.equal(packetIdentityMatches(
    barEstimate('Brand Protein Bar Chocolate', 'Chocolate'),
    bar('Protein Bar Vanilla', 'Vanilla'),
  ), false);
  assert.equal(packetIdentityMatches(
    barEstimate('Brand Protein Bar Chocolate', 'Classic'),
    bar('Protein Bar Chocolate', 'Classic'),
  ), true);
  // Flavour synonyms are one flavour on either side.
  assert.equal(packetIdentityMatches(
    barEstimate('Brand Chips Pudina', 'Pudina'),
    bar('Chips Mint', 'Mint'),
  ), true);
  assert.equal(packetIdentityMatches(
    barEstimate('Brand Bar Choco', 'Choco'),
    bar('Bar Chocolate', 'Chocolate'),
  ), true);
  // A generic name can still be completed by a searched
  // variant, but a subset flavour never matches the full one.
  assert.equal(packetIdentityMatches(
    barEstimate('Brand Protein Bar', undefined),
    bar('Protein Bar Chocolate', 'Chocolate'),
  ), true);
  assert.equal(packetIdentityMatches(
    barEstimate('Brand Protein Bar Milk Chocolate', undefined),
    bar('Protein Bar Chocolate', 'Chocolate'),
  ), false);
});

test('round33 exact source URL grounded link only', () => {
  const grounded = [{ title: 'blinkit.com', uri: raw.source_url }];
  assert.equal(cleanPacketSearchCandidate(raw, grounded).source_url, raw.source_url);
  // A www prefix or trailing slash still names the same link,
  // and the provided link itself rides along.
  const www = cleanPacketSearchCandidate(
    { ...raw, source_url: 'https://www.blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634/' },
    grounded,
  );
  assert.equal(www.source_url, raw.source_url);
  // An invented product path on a real host is not grounded.
  assert.equal(cleanPacketSearchCandidate(
    { ...raw, source_url: 'https://blinkit.com/prn/invented-product/prid/999' },
    grounded,
  ), null);
  // A bare homepage resolves only with one same host result.
  const homepage = cleanPacketSearchCandidate(
    { ...raw, source_url: 'https://blinkit.com/' }, grounded,
  );
  assert.equal(homepage.source_url, raw.source_url);
  assert.equal(cleanPacketSearchCandidate(
    { ...raw, source_url: 'https://blinkit.com/' },
    [...grounded, { title: 'blinkit.com', uri: 'https://blinkit.com/prn/other/prid/1' }],
  ), null);
  // Title only grounding keeps the old host proof.
  assert.ok(cleanPacketSearchCandidate(raw, [{ title: 'blinkit.com' }]));
  assert.equal(cleanPacketSearchCandidate(raw, [{ title: 'zepto.com' }]), null);
});

test('round33 OFF foreign country reject quantity grouped decimal', () => {
  const off = patch => openFoodFactsCandidate({
    code: '12345678', product_name: 'Kurkure Jowar Puffs Chatpata Masala',
    brands: 'Kurkure', quantity: '56.2 g',
    nutriments: {
      'energy-kcal_100g': 519, proteins_100g: 6.7,
      carbohydrates_100g: 59.2, fat_100g: 28.4,
    },
    url: 'https://world.openfoodfacts.org/product/12345678',
    ...patch,
  });
  // Countries present with no India is another market SKU.
  assert.equal(off({ countries_tags: ['en:united-states'] }), null);
  assert.equal(off({ countries_tags: ['en:france', 'en:belgium'] }), null);
  assert.equal(off({ countries: 'United States' }), null);
  assert.ok(off({ countries_tags: ['en:india'] }));
  assert.ok(off({ countries_tags: ['en:united-states', 'en:india'] }));
  assert.ok(off({ countries: 'India' }));
  assert.ok(off({}));
  assert.ok(off({ countries_tags: [] }));
  // Grouped and decimal comma quantities read exactly.
  assert.equal(off({ quantity: '1,000 g' }).pack_weight_g, 1000);
  assert.equal(off({ quantity: '56,2 g' }).pack_weight_g, 56.2);
  assert.equal(off({ quantity: '2,500 g' }).pack_weight_g, 2500);
  assert.equal(off({ quantity: undefined, product_quantity: '1,000', product_quantity_unit: 'g' }).pack_weight_g, 1000);
  assert.equal(off({ quantity: '56,2 g', serving_size: '20,5 g' }).serving_size_g, 20.5);
  assert.equal(off({ quantity: '1.000,5 g' }).pack_weight_g, 1000.5);
});

test('round33 evidence nutrition section other flavour weight price block', () => {
  const chocolate = {
    ...raw, brand: 'Brand', product_name: 'Protein Bar', variant: 'Chocolate',
    claims: [], price_inr: 50, pack_weight_g: 60, serving_size_g: 60,
    candidate_weights_g: [60],
    nutrition_per_100g: { calories_kcal: 400, protein_g: 20, carbs_g: 40, fat_g: 16 },
  };
  const chocolateEstimate = estimate({
    food_name: 'Brand Protein Bar Chocolate', brand: 'Brand',
    product_variant: 'Chocolate', claims: [], price_inr: 50,
  });
  const nutrition = 'Energy 400 kcal protein 20 g carbs 40 g fat 16 g';
  // Nutrition only in a Vanilla section proves no Chocolate.
  assert.equal(packetCandidateWithSourceEvidence(chocolate, [{
    title: 'Brand Protein Bar Chocolate 60 g Rs 50',
    snippet: `Vanilla nutrition per 100 g: ${nutrition}`,
    link: 'https://blinkit.com/chocolate',
  }], chocolateEstimate), null);
  // The wanted section after another flavour section proves.
  const wanted = packetCandidateWithSourceEvidence(chocolate, [{
    title: 'Brand Protein Bar Chocolate 60 g Rs 50',
    snippet: `Vanilla nutrition per 100 g: Energy 999 kcal protein 1 g carbs 1 g fat 1 g. Chocolate nutrition per 100 g: ${nutrition}`,
    link: 'https://blinkit.com/chocolate',
  }], chocolateEstimate);
  assert.ok(wanted);
  assert.equal(wanted.nutrition_per_100g.calories_kcal, 400);
  // Weight and price only in a Vanilla section prove neither.
  assert.equal(packetCandidateWithSourceEvidence(chocolate, [{
    title: 'Brand Protein Bar Chocolate',
    snippet: `Vanilla: 60 g Rs 50. Chocolate nutrition per 100 g: ${nutrition}`,
    link: 'https://blinkit.com/chocolate',
  }], chocolateEstimate), null);
  // An ingredient mention of another flavour never blocks the
  // wanted nutrition section after it.
  const ingredientMention = packetCandidateWithSourceEvidence(chocolate, [{
    title: 'Brand Protein Bar Chocolate 60 g Rs 50',
    snippet: `Ingredients: milk, cocoa, vanilla extract. Nutrition per 100 g: ${nutrition}`,
    link: 'https://blinkit.com/chocolate',
  }], chocolateEstimate);
  assert.ok(ingredientMention);
  // Also available in another flavour drops alone.
  const alsoAvailable = packetCandidateWithSourceEvidence(chocolate, [{
    title: 'Brand Protein Bar Chocolate 60 g Rs 50',
    snippet: `Also available in Vanilla. Nutrition per 100 g: ${nutrition}`,
    link: 'https://blinkit.com/chocolate',
  }], chocolateEstimate);
  assert.ok(alsoAvailable);
});

test('round33 server grouped numbers shared parser', () => {
  assert.equal(parseGroupedNumber('1,250', 40000), 1250);
  assert.equal(parseGroupedNumber('1,00,000', 1000000), 100000);
  assert.equal(parseGroupedNumber('1,000,000', 10000000), 1000000);
  assert.equal(parseGroupedNumber('56,2', 5000), 56.2);
  assert.equal(parseGroupedNumber('56,25', 5000), 56.25);
  assert.equal(parseGroupedNumber('1.250,5', 5000), 1250.5);
  assert.equal(parseGroupedNumber('1,250.5', 5000), 1250.5);
  assert.equal(parseGroupedNumber('0,125', 5000), 0.125);
  // Ambiguous single comma three digits: the cap decides.
  assert.equal(parseGroupedNumber('1,250', 100), 1.25);
  assert.equal(parseGroupedNumber('56,200', 5000), 56.2);
  assert.ok(Number.isNaN(parseGroupedNumber('12,34,5678', 10000000)));
  assert.ok(Number.isNaN(parseGroupedNumber('1,,000', 10000000)));
  assert.ok(Number.isNaN(parseGroupedNumber('20 g', 5000)));
  assert.equal(normalizeGroupedNumbersInText('sodium 1,250 mg protein 6,7 g'),
    'sodium 1250 mg protein 6.7 g');
  assert.equal(normalizeGroupedNumbersInText('pack of 6, 56.2 g'), 'pack of 6, 56.2 g');
  // Candidate numeric strings use the shared parser.
  const grouped = candidate({
    price_inr: '1,250',
    nutrition_per_100g: { ...raw.nutrition_per_100g, sodium_mg: '1,250', protein_g: '6,7' },
  });
  assert.equal(grouped.price_inr, 1250);
  assert.equal(grouped.nutrition_per_100g.sodium_mg, 1250);
  assert.equal(grouped.nutrition_per_100g.protein_g, 6.7);
  // Evidence text grouped numbers prove beside their label.
  const evidenced = packetCandidateWithSourceEvidence({
    ...raw,
    nutrition_per_100g: { ...raw.nutrition_per_100g, sodium_mg: 1250 },
  }, [{
    ...identityItem,
    snippet: `No palm oil. Nutrition per 100 g: Energy 519 kcal protein 6,7 g carbs 59,2 g fat 28,4 g sodium 1,250 mg`,
  }], estimate());
  assert.ok(evidenced);
  assert.equal(evidenced.nutrition_per_100g.sodium_mg, 1250);
  assert.deepEqual(userStatedGrams('1,000 gram khaya aur 56,2 gram liya'), [1000, 56.2]);
  // Server validation, ingredients and identity rescue all
  // parse through the one shared parser.
  assert.ok((serverSource.match(/parsePacketNumericValue\(/g) || []).length >= 3);
  assert.match(serverSource, /normalizeGroupedNumbersInText\(quantity\)/);
});

test('round33 printed per serve calories gate cache', () => {
  // Printed 104 kcal per 20 g serve matches 519 per 100 g.
  assert.equal(packetIdentityMatches(
    estimate({ printed_per_serve_calories: 104, label_serving_grams: 20 }),
    candidate(),
  ), true);
  assert.equal(packetIdentityMatches(
    estimate({ printed_per_serve_calories: 200, label_serving_grams: 20 }),
    candidate(),
  ), false);
  // Candidate serving smaller than the pack pins the serve.
  assert.equal(packetIdentityMatches(
    estimate({ printed_per_serve_calories: 104 }), candidate(),
  ), true);
  assert.equal(packetIdentityMatches(
    estimate({ printed_per_serve_calories: 292 }), candidate(),
  ), false);
  // No known serving: the printed serve cannot pass the pack.
  const wholeServing = candidate({ serving_size_g: 56.2 });
  assert.equal(packetIdentityMatches(
    estimate({ printed_per_serve_calories: 104 }), wholeServing,
  ), true);
  assert.equal(packetIdentityMatches(
    estimate({ printed_per_serve_calories: 400 }), wholeServing,
  ), false);
  // Merge refuses a candidate failing the printed serve gate.
  assert.equal(mergePacketSearchEstimate(
    estimate({ printed_per_serve_calories: 200, label_serving_grams: 20 }),
    candidate(), 'photo',
  ), null);
  // Cache identity carries printed serve and label serving,
  // so a cached candidate never answers another printed serve.
  assert.match(serverSource, /printed_per_serve_calories === undefined \|\| estimate\.printed_per_serve_calories === null \? '' : String\(Math\.round\(estimate\.printed_per_serve_calories\)\)/);
  assert.match(serverSource, /estimate\.label_serving_grams \? String\(Math\.round\(estimate\.label_serving_grams \* 10\) \/ 10\)/);
  assert.match(serverSource, /exact-pack-v9/);
});

test('round33 voice eaten pack count prefer ambiguous no exact', () => {
  // Eaten count wins over bought and remaining counts.
  assert.equal(voicePackAmountFromTranscript('do pack liye, ek pack khaya', 56.2).count, 1);
  assert.equal(voicePackAmountFromTranscript('ek pack khaya, do pack bache hai', 56.2).count, 1);
  assert.equal(voicePackAmountFromTranscript('do pack liye aur ek pack khaya', 56.2).count, 1);
  assert.equal(voicePackAmountFromTranscript('ek pack liya aur khaya', 56.2).count, 1);
  assert.equal(voicePackAmountFromTranscript('do pack khaye', 56.2).count, 2);
  assert.equal(voicePackAmountFromTranscript('30 gram khaya, do pack liye', 56.2).grams, 30);
  // Ambiguous amounts never scale exact nutrition.
  for (const text of [
    'ek pack khaya, do pack khaye',
    '30 gram khaya, 50 gram khaya',
    '30-40 gram khaya',
    'ek ya do pack khaye',
    'lagbhag aadha pack khaya',
    'do pack liye',
    'ek pack ya do pack',
  ]) {
    assert.equal(voicePackAmountFromTranscript(text, 56.2).ambiguous, true, text);
  }
  // Server gates an ambiguous amount to unknown, no exact.
  assert.match(serverSource, /if \(amount\.ambiguous\) \{/);
  assert.match(serverSource, /source_badges: \['unknown'\]/);
});

test('round33 Exa identity claims weight per serve ranking', () => {
  const exact = {
    title: 'Kurkure Jowar Puffs Chatpata Masala 56.2 g Rs 20',
    snippet: 'No palm oil. Energy 104 kcal per serve. Nutrition protein carbs fat sodium',
    link: raw.source_url,
  };
  const generic = {
    title: 'Kurkure snacks nutrition',
    snippet: 'Nutrition protein carbohydrate carbs sodium calories saturated trans fat added sugar fiber sugar energy',
    link: 'https://blinkit.com/generic',
  };
  const otherFlavour = {
    title: 'Kurkure Jowar Puffs Tangy Tomato 56.2 g Rs 20',
    snippet: 'No palm oil. Energy 104 kcal per serve. Nutrition protein carbs fat sodium',
    link: 'https://blinkit.com/tomato',
  };
  const ranked = rankPacketSearchItems(
    [generic, otherFlavour, exact],
    estimate({ pack_weight_grams: 56.2, printed_per_serve_calories: 104 }),
  );
  assert.equal(ranked[0], exact);
  assert.equal(ranked.at(-1), otherFlavour);
  // Manufacturer page ranks above a retailer for same identity.
  const manufacturer = { ...exact, link: 'https://www.pepsico.in/kurkure' };
  assert.equal(rankPacketSearchItems([exact, manufacturer], estimate())[0], manufacturer);
  // Open Food Facts ranks last for the same identity.
  const off = { ...exact, link: 'https://world.openfoodfacts.org/product/12345678' };
  assert.equal(rankPacketSearchItems([off, exact], estimate())[0], exact);
});

test('round33 OFF negative cache second endpoint error safe', () => {
  // Any endpoint error means the search did not finish, so
  // rows from the other endpoint never write a negative cache.
  assert.match(serverSource, /return \{ candidate: null, providerError \};/);
  assert.doesNotMatch(serverSource, /providerError && !sawRows/);
  assert.match(serverSource, /else if \(!providerError\) cachePacketCandidate\(searchEstimate, null, 'none'\)/);
});

test('round33 Luna first Exa then OFF search once unknown printed wins logo same', () => {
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
  // Printed back label wins over search, search fills missing.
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
  const icon = fs.readFileSync(path.join(here, '..', '..', 'assets', 'icon.png'));
  assert.equal(sha(icon),
    '6dcbdcf3aa511bf8ff6b74451a5ce48fcca8e8f5b1d1438a6866a72f78fbd3c0');
});
