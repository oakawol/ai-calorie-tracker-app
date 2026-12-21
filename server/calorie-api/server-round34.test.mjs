import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  applyMusicControl,
  parseSaavnSongId,
  repairMusicStateAfterRemoval,
  repairStaleMusicState,
} from './room-music.mjs';
import { mentionIds } from './server-round5.mjs';
import {
  cleanPacketSearchCandidate,
  mergeMixedPacketComponentEstimate,
  mergePacketSearchEstimate,
  openFoodFactsCandidate,
  packetCandidateWithSourceEvidence,
  packetIdentityMatches,
  packetManufacturerDomains,
  packetSearchPrompt,
  packetSearchQuery,
  pickOpenFoodFactsCandidate,
  rankPacketSearchItems,
} from './packet-search.mjs';
import { photoExactPackProof } from './server-round21.mjs';
import { identityRescueKey } from './server-round23.mjs';
import { voicePackAmountFromTranscript } from './server-round24.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');

const members = [
  { user_id: 'me', display_name: 'Me', nickname: null },
  { user_id: 'a', display_name: 'Aviral', nickname: null },
  { user_id: 'b', display_name: 'Sam', nickname: null },
  { user_id: 'c', display_name: 'Sam', nickname: null },
];

test('round34 music remove playing keeps next song duration', () => {
  const playing = {
    currentQueueId: 'b', status: 'playing', positionMs: 5000,
    updatedAt: 1000, hostUserId: 'me', durationMs: 180000,
  };
  const repaired = repairMusicStateAfterRemoval(
    playing, 'b', ['a', 'b', 'c'], 9000, { a: 100000, b: 180000, c: 210000 },
  );
  assert.equal(repaired.state.currentQueueId, 'c');
  assert.equal(repaired.state.status, 'playing');
  assert.equal(repaired.state.durationMs, 210000);
  const last = repairMusicStateAfterRemoval(playing, 'b', ['a', 'b'], 9000, { a: 100000 });
  assert.equal(last.state.currentQueueId, null);
  assert.equal(last.state.durationMs, 0);
  assert.match(serverSource, /repairMusicStateAfterRemoval\(state, musicQueueId, rows\.map\(row => row\.id\), now\(\), Object\.fromEntries\(rows\.map\(row => \[row\.id, row\.duration_ms \|\| 0\]\)\)\)/);
});

test('round34 stale advance and play first keep known duration', () => {
  const stale = repairStaleMusicState(
    { currentQueueId: 'a', status: 'playing', positionMs: 0, updatedAt: 0, hostUserId: 'me', durationMs: 60000 },
    ['a', 'b'], 70000, true, { a: 60000, b: 123000 },
  );
  assert.equal(stale.state.currentQueueId, 'b');
  assert.equal(stale.state.durationMs, 123000);
  const played = applyMusicControl(
    { currentQueueId: 'gone', status: 'idle', positionMs: 0, updatedAt: 0, hostUserId: 'me', durationMs: 999 },
    { type: 'play' }, 1000, ['a', 'b'], { a: 111000, b: 123000 },
  );
  assert.equal(played.state.currentQueueId, 'a');
  assert.equal(played.state.durationMs, 111000);
});

test('round34 music uppercase host exact', () => {
  assert.equal(parseSaavnSongId('HTTPS://WWW.JIOSAAVN.COM/song/name/AbCd1234'), 'AbCd1234');
  assert.equal(parseSaavnSongId('https://music.saavn.com/song/name/AbCd1234'), 'AbCd1234');
  assert.equal(parseSaavnSongId('https://eviljiosaavn.com/song/name/AbCd1234'), null);
  assert.equal(parseSaavnSongId('https://fake-saavn.com/song/name/AbCd1234'), null);
  assert.equal(parseSaavnSongId('https://jiosaavn.com.evil.example/song/name/AbCd1234'), null);
});

test('round34 mention URL server skip', () => {
  assert.deepEqual(mentionIds('see https://example.com/@Aviral', members, 'me'), []);
  assert.deepEqual(mentionIds('see https://example.com/@everyone', members, 'me'), []);
  assert.deepEqual(mentionIds('(https://example.com/@Aviral) hi', members, 'me'), []);
  assert.deepEqual(mentionIds('https://example.com/x @Aviral', members, 'me'), ['a']);
  assert.deepEqual(mentionIds('@Aviral https://example.com/@Sam', members, 'me'), ['a']);
  // Duplicate display name still pings nobody.
  assert.deepEqual(mentionIds('hi @Sam', members, 'me'), []);
});

test('round34 links tab caption rows reach the server library', () => {
  assert.match(serverSource, /kind IN \('image', 'video'\) AND \(lower\(text\) LIKE '%http:\/\/%' OR lower\(text\) LIKE '%https:\/\/%'\)/);
});

test('round34 secret exact text stays', () => {
  assert.match(serverSource, /const SECRET_NOTIFICATION_TEXT = 'Check your steps\.';/);
});

const packetSha = value => crypto.createHash('sha256').update(value).digest('hex');
const packetRaw = {
  exact_match: true, brand: 'Kurkure', product_name: 'Jowar Puffs',
  variant: 'Chatpata Masala', price_inr: 20, claims: ['No palm oil'],
  pack_weight_g: 56.2, serving_size_g: 20, candidate_weights_g: [56.2],
  nutrition_per_100g: {
    calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4,
    fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 645,
  },
  source_name: 'Blinkit',
  source_url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634',
  confidence: 'high',
};
const packetCandidate = (patch = {}) => cleanPacketSearchCandidate(
  { ...packetRaw, ...patch }, [{ title: 'blinkit.com' }],
);
const packetEstimate = (patch = {}) => ({
  food_type: 'packet', food_name: 'Kurkure Jowar Puffs Chatpata Masala',
  brand: 'Kurkure', product_variant: 'Chatpata Masala', price_inr: 20,
  claims: ['No palm oil'], needs_pack_weight: true, estimated_calories: 104,
  protein_g: 1, carbs_g: 12, fat_g: 6, confidence: 'medium', ...patch,
});
const packetNutrition = 'Nutrition per 100 g: Energy 519 kcal protein 6.7 g carbs 59.2 g fat 28.4 g';
const packetEvidenced = (title, snippet, value = packetRaw, est = packetEstimate()) =>
  packetCandidateWithSourceEvidence(value, [{ title, snippet, link: packetRaw.source_url }], est);
const packetTitle = 'Kurkure Jowar Puffs Chatpata Masala 56.2 g Rs 20';

test('round34 claims flavour source proven also available', () => {
  assert.equal(packetEvidenced(packetTitle, packetNutrition), null);
  assert.ok(packetEvidenced(packetTitle, `No palm oil. ${packetNutrition}`));
  assert.equal(packetEvidenced(packetTitle,
    `Tangy Tomato: No palm oil. Chatpata Masala ${packetNutrition}`), null);
  const stripped = packetEvidenced(packetTitle, `No palm oil. ${packetNutrition}`,
    { ...packetRaw, claims: ['No palm oil', 'High protein'] });
  assert.deepEqual(stripped.claims, ['No palm oil']);
  const split = packetCandidateWithSourceEvidence(packetRaw, [
    { title: packetTitle, snippet: 'No palm oil', link: packetRaw.source_url },
    {
      title: 'Kurkure Jowar Puffs Chatpata Masala nutrition',
      snippet: packetNutrition, link: 'https://goodbite.ai/kurkure',
    },
  ], packetEstimate());
  assert.ok(split);
  assert.ok(packetEvidenced(packetTitle,
    `No palm oil. Also available in Chatpata Masala and Tangy Tomato. ${packetNutrition}`));
  assert.ok(packetEvidenced(packetTitle,
    `No palm oil. Also available in Tangy Tomato 56.2 g Rs 20. ${packetNutrition}`));
  assert.ok(packetEvidenced(`${packetTitle} also available in Tangy Tomato`,
    `No palm oil. ${packetNutrition}`));
  assert.equal(packetEvidenced('Kurkure Jowar Puffs 56.2 g Rs 20',
    `Tangy Tomato Chatpata Masala comparison. No palm oil. ${packetNutrition}`), null);
});

test('round34 brand joined spaced identity maker domains Thums Up subset safe', () => {
  const thums = packetCandidate({
    brand: 'Thums Up', product_name: 'Cola', variant: undefined,
    claims: [], price_inr: undefined, pack_weight_g: 250,
    candidate_weights_g: [250], serving_size_g: undefined,
    nutrition_per_100g: { calories_kcal: 42, protein_g: 0, carbs_g: 10.5, fat_g: 0 },
  });
  assert.equal(packetIdentityMatches(
    packetEstimate({
      food_name: 'ThumsUp Cola', brand: 'ThumsUp',
      product_variant: undefined, price_inr: undefined, claims: [],
    }), thums,
  ), true);
  assert.equal(packetIdentityMatches(
    packetEstimate({
      food_name: 'CocaCola Zero', brand: 'CocaCola',
      product_variant: undefined, price_inr: undefined, claims: [],
    }),
    packetCandidate({
      brand: 'Coca Cola', product_name: 'Zero', variant: undefined,
      claims: [], price_inr: undefined,
    }),
  ), true);
  assert.deepEqual(packetManufacturerDomains('Thums Up'), ['coca-cola.com']);
  assert.deepEqual(packetManufacturerDomains('ThumsUp'), ['coca-cola.com']);
  assert.deepEqual(packetManufacturerDomains('CocaCola'), ['coca-cola.com']);
  assert.ok(!packetManufacturerDomains('Thums').includes('coca-cola.com'));
  assert.ok(!packetManufacturerDomains('Tangy').includes('mondelezinternational.com'));
  assert.equal(cleanPacketSearchCandidate(
    { ...packetRaw, brand: 'ThumsUp', source_url: 'https://thumsup.com/cola' },
    [{ title: 'thumsup.com' }],
  ), null);
  assert.ok(cleanPacketSearchCandidate(
    { ...packetRaw, brand: 'ThumsUp', source_url: 'https://www.coca-cola.com/thums-up' },
    [{ title: 'coca-cola.com' }],
  ));
  assert.equal(packetIdentityMatches(
    packetEstimate({ food_name: 'Tata Sampann Dal', brand: undefined, claims: [] }),
    packetCandidate({
      brand: 'Tata', product_name: 'Sampann Dal', variant: undefined,
      claims: [], price_inr: undefined,
    }),
  ), false);
  assert.equal(packetIdentityMatches(
    packetEstimate({ food_name: 'Thums Up Cola', brand: undefined, claims: [] }),
    packetCandidate({
      brand: 'Thums', product_name: 'Up Cola', variant: undefined,
      claims: [], price_inr: undefined,
    }),
  ), false);
});

test('round34 multipack combo promo export title price was now', () => {
  for (const suffix of [
    'Combo Pack', 'Export Pack', 'Promo Pack 20% Extra',
    'Pack of 6', 'Twin Pack', 'Buy 1 Get 1 Free',
  ]) {
    assert.equal(packetEvidenced(`${packetTitle} ${suffix}`,
      `No palm oil. 56.2 g Rs 20. ${packetNutrition}`), null, suffix);
  }
  assert.ok(packetEvidenced(packetTitle, `No palm oil. ${packetNutrition}`));
  const ranked = rankPacketSearchItems([
    { title: `${packetTitle} Combo Pack`, snippet: 'No palm oil', link: 'https://blinkit.com/combo' },
    { title: packetTitle, snippet: 'No palm oil', link: packetRaw.source_url },
  ], packetEstimate());
  assert.equal(ranked[0].link, packetRaw.source_url);
  assert.equal(packetEvidenced('Kurkure Jowar Puffs Chatpata Masala 56.2 g',
    `No palm oil. Price was Rs 20 now Rs 25. ${packetNutrition}`), null);
  assert.equal(packetEvidenced('Kurkure Jowar Puffs Chatpata Masala 56.2 g',
    `No palm oil. MRP Rs 25, now Rs 20. ${packetNutrition}`), null);
  assert.ok(packetEvidenced('Kurkure Jowar Puffs Chatpata Masala 56.2 g',
    `No palm oil. MRP Rs 25, now Rs 20. ${packetNutrition}`,
    { ...packetRaw, price_inr: 25 }, packetEstimate({ price_inr: 25 })));
});

test('round34 amount voice mixed multiple counts percent pack ka aadha grams', () => {
  for (const text of [
    '50% pack khaya', 'pack ka 50 percent khaya',
    'pack ka aadha khaya', 'pachas percent pack khaya',
    'aadha pack aur 50% pack khaya',
  ]) {
    assert.equal(voicePackAmountFromTranscript(text, 56.2).count, 0.5, text);
  }
  assert.equal(voicePackAmountFromTranscript('150% pack khaya', 56.2).count, 1.5);
  assert.equal(voicePackAmountFromTranscript('pack ka aadha 28 gram khaya', 56.2).count, 0.5);
  assert.equal(voicePackAmountFromTranscript('do pack liye ek pack khaya', 56.2).count, 1);
  for (const text of [
    'ek pack do pack khaya', 'ek pack aur aadha pack khaya',
    'ek pack, aadha pack khaya', '0% pack khaya',
  ]) {
    assert.equal(voicePackAmountFromTranscript(text, 56.2).ambiguous, true, text);
  }
  const mixed = quantity => mergeMixedPacketComponentEstimate({
    food_type: 'mixed', food_name: 'Kurkure and dal', brand: 'Kurkure',
    product_variant: 'Chatpata Masala', price_inr: 20, claims: ['No palm oil'],
    estimated_calories: 446, protein_g: 12, carbs_g: 56, fat_g: 18,
    confidence: 'high',
    ingredients: [
      {
        name: 'Kurkure Jowar Puffs Chatpata Masala', quantity,
        source: 'AI estimate', estimated_calories: 292,
        protein_g: 4, carbs_g: 33, fat_g: 16,
      },
      {
        name: 'Dal', quantity: '1 bowl', source: 'typical recipe estimate',
        estimated_calories: 154, protein_g: 8, carbs_g: 23, fat_g: 2,
        fiber_g: 4, sugar_g: 2,
      },
    ],
  }, packetCandidate(), 'photo');
  for (const quantity of ['pack ka aadha', '50% pack', 'pack ka 50%', '1 pack, half eaten']) {
    assert.equal(mixed(quantity).ingredients[0].estimated_calories, 146, quantity);
  }
  assert.equal(mixed('pack ka aadha, 28.1 g').ingredients[0].estimated_calories, 146);
  assert.equal(mixed('1 pack and 2 packs'), null);
  assert.equal(mixed('half pack and half pack').ingredients[0].estimated_calories, 292);
});

test('round34 approx bound colon onwards', () => {
  assert.equal(packetEvidenced('Kurkure Jowar Puffs Chatpata Masala',
    `No palm oil. Approx: 56.2 g Rs 20. ${packetNutrition}`), null);
  assert.equal(packetEvidenced('Kurkure Jowar Puffs Chatpata Masala 56.2 g',
    `No palm oil. Price Rs 20 onwards. ${packetNutrition}`), null);
  assert.equal(packetEvidenced('Kurkure Jowar Puffs Chatpata Masala 56.2 g',
    `No palm oil. Starting at Rs 20. ${packetNutrition}`), null);
  assert.equal(packetEvidenced(packetTitle,
    'No palm oil. Nutrition per 100 g: Energy at least 519 kcal protein 6.7 g carbs 59.2 g fat 28.4 g'), null);
  assert.equal(packetEvidenced(packetTitle,
    `No palm oil. Approx: ${packetNutrition}`), null);
  assert.equal(packetEvidenced(packetTitle,
    'No palm oil. Nutrition per 100 g: Energy up to 519 kcal protein 6.7 g carbs 59.2 g fat 28.4 g'), null);
  assert.ok(packetEvidenced(packetTitle, `No palm oil. ${packetNutrition}`));
});

test('round34 search query claims weight label serving extraction', () => {
  const full = packetEstimate({
    pack_weight_grams: 56.2, printed_per_serve_calories: 104,
    label_serving_grams: 20,
  });
  assert.equal(packetSearchQuery(full),
    'Kurkure Jowar Puffs Chatpata Masala No palm oil 56.2 g Rs 20 104 kcal per 20 g serve');
  const prompt = packetSearchPrompt(full);
  assert.match(prompt, /"claims":\["No palm oil"\]/);
  assert.match(prompt, /"printed_pack_weight_g":56\.2/);
  assert.match(prompt, /"printed_per_serve_calories":104/);
  assert.match(prompt, /"label_serving_grams":20/);
  assert.match(serverSource, /const identity = packetSearchQuery\(estimate\);/);
  assert.match(serverSource, /const query = packetSearchQuery\(\{/);
  assert.match(serverSource, /brands_tags/);
  assert.match(serverSource, /label_serving_grams is only a clearly printed serving size/);
  assert.notEqual(
    identityRescueKey({ brand: 'Kurkure', food_name: 'Kurkure', printed_per_serve_calories: 104, label_serving_grams: 20 }),
    identityRescueKey({ brand: 'Kurkure', food_name: 'Kurkure', printed_per_serve_calories: 104, label_serving_grams: 28 }),
  );
});

test('round34 low identity rescue true zero OFF brand prefix serving conflict source name host alcohol truezero candy flavour', () => {
  assert.match(serverSource, /A searched true zero drink is exact at zero calories/);
  assert.doesNotMatch(serverSource, /enriched\.estimated_calories > 1/);
  const off = patch => openFoodFactsCandidate({
    code: '12345678', product_name: 'Kurkure Jowar Puffs Chatpata Masala',
    quantity: '56.2 g',
    nutriments: {
      'energy-kcal_100g': 519, proteins_100g: 6.7,
      carbohydrates_100g: 59.2, fat_100g: 28.4,
    },
    url: 'https://world.openfoodfacts.org/product/12345678',
    ...patch,
  });
  assert.equal(off({ brands: 'en:Kurkure, en:PepsiCo' }).brand, 'Kurkure');
  assert.equal(off({ brands: ['hi:kurkure'] }).brand, 'kurkure');
  assert.equal(off({ brands: '', brands_tags: ['en:kurkure'] }).brand, 'kurkure');
  assert.equal(pickOpenFoodFactsCandidate(
    [packetCandidate(), packetCandidate({ serving_size_g: 28 })],
  ).conflict, true);
  assert.equal(pickOpenFoodFactsCandidate(
    [packetCandidate(), packetCandidate({ brand: 'PepsiCo' })],
  ).conflict, true);
  assert.equal(pickOpenFoodFactsCandidate(
    [packetCandidate(), packetCandidate()],
  ).conflict, false);
  assert.equal(packetCandidate({ source_name: 'Zepto' }).source_name, 'Blinkit');
  assert.equal(packetCandidate({ source_name: undefined }).source_name, 'Blinkit');
  assert.equal(packetEvidenced(packetTitle, `No palm oil. ${packetNutrition}`,
    { ...packetRaw, source_name: 'Zepto' }).source_name, 'Blinkit');
  const zeroPack = {
    brand: 'Brand', variant: undefined, claims: [], price_inr: undefined,
    pack_weight_g: 10, candidate_weights_g: [10], serving_size_g: 10,
    nutrition_per_100g: { calories_kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
    nutrition_per_pack: { calories_kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
  };
  assert.equal(packetCandidate({ ...zeroPack, product_name: 'Sugar Free Cola Candy' }), null);
  assert.ok(packetCandidate({ ...zeroPack, product_name: 'Sugar Free Cola Drink' }));
  assert.equal(photoExactPackProof({
    food_type: 'packet', food_name: 'Coke Zero Candy', pack_weight_grams: 10,
    estimated_calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0,
    fiber_g: 0, sugar_g: 0, sodium_mg: 0, saturated_fat_g: 0,
    trans_fat_g: 0, added_sugar_g: 0, confidence: 'high',
  }, 'photo'), null);
  const alcoholGap = {
    brand: 'Brand', variant: undefined, claims: [],
    nutrition_per_100g: { calories_kcal: 500, protein_g: 0, carbs_g: 10, fat_g: 0 },
  };
  assert.equal(packetCandidate({ ...alcoholGap, product_name: 'Beer Flavoured Candy' }), null);
  assert.equal(packetCandidate({ ...alcoholGap, product_name: 'Non Alcoholic Beer' }), null);
  assert.ok(packetCandidate({ ...alcoholGap, product_name: 'Beer' }));
});

test('round34 Luna first Exa then OFF search once unknown printed wins logo same', () => {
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
  const printed = packetEstimate({
    food_type: 'back_label', needs_pack_weight: undefined,
    pack_weight_grams: 56.2, serving_grams: 56.2,
    serving_description: '1 pack (56.2 g)', estimated_calories: 292,
    protein_g: 3.8, carbs_g: 33.3, fat_g: 16, fiber_g: 2, sugar_g: 1.9,
    confidence: 'high',
  });
  const merged = mergePacketSearchEstimate(printed, packetCandidate(), 'photo');
  assert.equal(merged.estimated_calories, 292);
  assert.equal(merged.fiber_g, 2);
  assert.equal(merged.sodium_mg, 362);
  const icon = fs.readFileSync(path.join(here, '..', '..', 'assets', 'icon.png'));
  assert.equal(packetSha(icon),
    '6dcbdcf3aa511bf8ff6b74451a5ce48fcca8e8f5b1d1438a6866a72f78fbd3c0');
});

// The voice meal helpers live inside server.mjs, which starts a
// server on import. Slice the real functions out of the source
// and run them with the real foodAliasSpans, so these tests
// exercise the shipped code and not a copy.
async function voiceMealHelpers() {
  const { foodAliasSpans } = await import('./server-round24.mjs');
  const slice = (from, to) => {
    const start = serverSource.indexOf(from);
    const end = serverSource.indexOf(to, start);
    assert.ok(start >= 0 && end > start, from + ' .. ' + to);
    return serverSource.slice(start, end);
  };
  const code = [
    slice('const BAD_VOICE_WORDS', 'function cleanTranscript'),
    slice('const FOOD_ALIASES', '// True zero drinks only'),
    slice('function isTrueZeroDrink', 'class ScannerError'),
    slice('const round1 =', 'function macroCaloriesPlausible'),
    slice('function ingredientTotals', 'function normalizeEstimateIngredients'),
    slice('function formatQuantity', 'function assertFiberSugarKnownOrHonestlyUnknown'),
    'return { quantitiesForFood, ambiguousQuantityFoods, referenceVoiceMeal, voiceEstimateMismatch };',
  ].join('\n');
  return new Function('foodAliasSpans', code)(foodAliasSpans);
}

test('round34 server voice paneer 100 gram banana 2 correct home meal total grams', async () => {
  const { quantitiesForFood, referenceVoiceMeal } = await voiceMealHelpers();
  // Banana has its own 2, so the 100 gram belongs to the paneer.
  assert.deepEqual(quantitiesForFood('paneer 100 gram banana 2', 'paneer'),
    [{ value: 100, unit: 'g' }]);
  assert.deepEqual(quantitiesForFood('paneer 100 gram banana 2', 'banana'),
    [{ value: 2, unit: 'count' }]);
  const meal = referenceVoiceMeal('paneer 100 gram banana 2');
  assert.equal(meal.food_type, 'home_meal');
  assert.equal(meal.serving_description, '100 g paneer and 2 medium banana');
  // 100 g paneer plus 2 medium bananas at 118 g each.
  assert.equal(meal.serving_grams, 336);
  assert.deepEqual(meal.ingredients.map(item => item.quantity), ['100 g', '2 medium']);
  assert.equal(meal.sugar_g, undefined);
  assert.deepEqual(meal.unknown_nutrients, ['sugar']);

  const clear = referenceVoiceMeal('100gm paneer and 3 banana');
  assert.equal(clear.food_type, 'home_meal');
  assert.equal(clear.serving_description, '100 g paneer and 3 medium banana');
  assert.equal(clear.serving_grams, 454);
  assert.equal(clear.estimated_calories, 580);
  // No connector is fine when the first food already has its
  // own quantity, and a comma separates the two foods.
  assert.equal(referenceVoiceMeal('100g paneer 3 banana').serving_grams, 454);
  assert.equal(referenceVoiceMeal('3 banana 100g paneer').serving_grams, 454);
  assert.equal(referenceVoiceMeal('paneer 100g, banana 3').serving_grams, 454);
});

test('round34 server voice ambiguous quantity between foods stays null for the model', async () => {
  const { ambiguousQuantityFoods, referenceVoiceMeal, voiceEstimateMismatch } =
    await voiceMealHelpers();
  assert.deepEqual([...ambiguousQuantityFoods('paneer 100g banana')].sort(),
    ['banana', 'paneer']);
  assert.equal(ambiguousQuantityFoods('paneer 100 gram banana 2').size, 0);
  assert.equal(ambiguousQuantityFoods('paneer 100g and 3 banana').size, 0);
  assert.equal(ambiguousQuantityFoods('100g paneer 3 banana').size, 0);
  // The exact path must not guess which food the grams belong to.
  assert.equal(referenceVoiceMeal('paneer 100g banana'), null);
  assert.equal(referenceVoiceMeal('banana 3 paneer'), null);

  // The model may read it either way. A correct reading of
  // 100 g paneer and one banana must not be rejected for
  // forcing the grams onto the banana.
  const estimate = {
    food_name: 'Paneer and Banana',
    serving_description: '100 g paneer and 1 medium banana',
    estimated_calories: 370, protein_g: 19.6, carbs_g: 28.1, fat_g: 21.2,
    confidence: 'medium',
    ingredients: [
      { name: 'Paneer', quantity: '100 g', source: 'estimate', estimated_calories: 265, protein_g: 18.3, carbs_g: 1.2, fat_g: 20.8 },
      { name: 'Banana', quantity: '1 medium', source: 'USDA', estimated_calories: 105, protein_g: 1.3, carbs_g: 26.9, fat_g: 0.4 },
    ],
  };
  assert.equal(voiceEstimateMismatch('paneer 100g banana', estimate), false);
  // A clear quantity is still enforced exactly.
  assert.equal(voiceEstimateMismatch('100g paneer and 3 banana', estimate), true);
});

test('round34 server voice mass unit wins size, paneer size no grams null, banana size grams', async () => {
  const { quantitiesForFood, referenceVoiceMeal, voiceEstimateMismatch } =
    await voiceMealHelpers();
  // A size word never turns grams into a count.
  assert.deepEqual(quantitiesForFood('100 gram small paneer', 'paneer'),
    [{ value: 100, unit: 'g' }]);
  assert.equal(
    referenceVoiceMeal('100 gram small paneer and 2 small banana').serving_grams,
    100 + 2 * 101,
  );
  // The paneer size must not leak onto a plain banana.
  const plain = referenceVoiceMeal('100 gram small paneer and 2 banana');
  assert.equal(plain.serving_description, '100 g paneer and 2 medium banana');
  assert.equal(plain.serving_grams, 336);
  // Banana size scales grams and nutrition.
  const large = referenceVoiceMeal('3 large banana');
  assert.equal(large.food_type, 'home_meal');
  assert.equal(large.serving_grams, 3 * 136);
  assert.equal(large.ingredients[0].quantity, '3 large');
  assert.equal(large.ingredients[0].source, '408 g peeled · USDA');
  assert.ok(large.estimated_calories > referenceVoiceMeal('3 banana').estimated_calories);
  assert.equal(referenceVoiceMeal('2 small banana').serving_grams, 2 * 101);
  // A paneer size with no grams is not proof of 100 g.
  assert.equal(referenceVoiceMeal('small paneer and 3 banana'), null);
  assert.equal(referenceVoiceMeal('small paneer'), null);
  assert.equal(referenceVoiceMeal('100 g paneer').estimated_calories, 265);

  // A model answer keeps the stated banana size, and a paneer
  // size never forces the banana to that size.
  const mediumBanana = {
    food_name: 'Paneer and Banana',
    serving_description: '100 g paneer and 2 medium banana',
    estimated_calories: 475, protein_g: 20.9, carbs_g: 55, fat_g: 21.6,
    confidence: 'medium',
    ingredients: [
      { name: 'Paneer', quantity: '100 g', source: 'estimate', estimated_calories: 265, protein_g: 18.3, carbs_g: 1.2, fat_g: 20.8 },
      { name: 'Banana', quantity: '2 medium', source: 'USDA', estimated_calories: 210, protein_g: 2.6, carbs_g: 53.8, fat_g: 0.8 },
    ],
  };
  assert.equal(
    voiceEstimateMismatch('100 gram small paneer and 2 banana', mediumBanana), false);
  assert.equal(
    voiceEstimateMismatch('100 gram paneer and 2 small banana', mediumBanana), true);
});
