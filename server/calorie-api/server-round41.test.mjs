import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  canonicalPacketClaim, cleanPacketSearchCandidate, mergePacketSearchEstimate,
  normalizePacketText, openFoodFactsCandidate, packetCandidateWithSourceEvidence,
  packetIdentityMatches, packetSearchPrompt, parsePacketNumericValue,
} from './packet-search.mjs';
import { applyMusicControl, musicDurationsAgree } from './room-music.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');

const candidate = (overrides = {}) => cleanPacketSearchCandidate({
  exact_match: true, brand: 'Kurkure', product_name: 'Masala Munch',
  variant: 'Masala Munch', price_inr: 20, claims: [],
  pack_weight_g: 56.2, serving_size_g: 28.1, candidate_weights_g: [56.2],
  nutrition_per_100g: {
    calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5,
    fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 800,
  },
  nutrition_per_pack: {
    calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    fiber_g: 2, sugar_g: 1.9, sodium_mg: 450,
  },
  source_url: 'https://www.blinkit.com/prn/x/prid/1', confidence: 'high',
  ...overrides,
});
const estimate = {
  brand: 'Kurkure', food_name: 'Kurkure Masala Munch',
  product_variant: 'Masala Munch', price_inr: 20, claims: [],
};
const item = (snippet, title = 'Kurkure Masala Munch MRP Rs 20') => ({
  title, snippet, link: 'https://www.blinkit.com/prn/x/prid/1',
});
const per100 = 'energy 519 kcal protein 6.7 g carbohydrate 59.3 g fat 28.5 g';
const proves = (snippet, title) => Boolean(
  packetCandidateWithSourceEvidence(candidate(), [item(snippet, title)], estimate),
);

test('round41 packet evidence other sections block and typical average keep', () => {
  for (const heading of [
    'Other product', 'Another product', 'Competitor product', 'Competitor',
    'Category average', 'Average category', 'Generic values',
    'Homemade values', 'Imported pack values', 'Sample pack values',
  ]) {
    assert.equal(proves(`Net weight 56.2 g. ${heading} nutrition per 100 g: ${per100}`), false, heading);
    assert.equal(proves(`Net weight 56.2 g. ${heading}: nutrition per 100 g ${per100}`), false, heading);
    assert.equal(proves(`${heading} values follow. Net weight 56.2 g. Nutrition per 100 g: ${per100}`), false, heading);
  }
  for (const heading of ['Typical values', 'Average values', 'Typical nutrition', 'Average nutrition']) {
    assert.equal(proves(`Net weight 56.2 g. ${heading} per 100 g: ${per100}`), true, heading);
  }
  assert.equal(proves(`Category: Snacks. Net weight 56.2 g. Nutrition per 100 g: ${per100}`), true);
  assert.equal(proves(`Also available in other flavours. Net weight 56.2 g. Nutrition per 100 g: ${per100}`), true);
  assert.equal(proves(
    'Other product nutrition per 100 g: energy 400 kcal protein 5 g carbohydrate 50 g fat 20 g. '
    + `This product net weight 56.2 g. Nutrition per 100 g: ${per100}`,
  ), true);
  assert.equal(proves(`Serve hot. Net weight 56.2 g. Nutrition per 100 g: ${per100}`), true);
  assert.equal(proves(
    `Net weight 56.2 g. Nutrition per 100 g: ${per100}`,
    'Homemade Style Kurkure Masala Munch MRP Rs 20',
  ), true);
  for (const title of [
    'Other product Kurkure Masala Munch MRP Rs 20',
    'Competitor Kurkure Masala Munch MRP Rs 20',
    'Sample Kurkure Masala Munch MRP Rs 20',
    'Imported Kurkure Masala Munch MRP Rs 20',
  ]) {
    assert.equal(proves(`Net weight 56.2 g. Nutrition per 100 g: ${per100}`, title), false, title);
  }
});

test('round41 packet flavour tokens exact on server', () => {
  const acme = (productName, variant) => candidate({
    brand: 'Acme', product_name: productName, variant, price_inr: undefined,
  });
  const acmeEstimate = (foodName, variant) => ({
    brand: 'Acme', food_name: foodName, product_variant: variant, claims: [],
  });
  for (const flavour of [
    'Paneer Tikka', 'Aloo Bhujia', 'Barbeque', 'Barbecue', 'Vinegar',
    'Butter', 'Ghee', 'Korean', 'Mexican', 'Hakka', 'Punjabi',
    'Tadka', 'Biryani', 'Fiery', 'Hot',
  ]) {
    assert.equal(packetIdentityMatches(
      acmeEstimate('Acme Chips', 'Classic'), acme(`Chips ${flavour}`, 'Classic'),
    ), false, flavour);
    assert.equal(packetIdentityMatches(
      acmeEstimate(`Acme Chips ${flavour}`, flavour), acme(`Chips ${flavour}`, flavour),
    ), true, flavour);
  }
  assert.equal(packetIdentityMatches(
    acmeEstimate('Acme Chips Barbeque', 'Barbeque'), acme('Chips Barbecue', 'Barbecue'),
  ), true);
  assert.equal(packetIdentityMatches(
    acmeEstimate('Acme Chips Hot', 'Hot'), acme('Chips Fiery', 'Fiery'),
  ), false);
});

test('round41 packet plural identity folds ies and oes', () => {
  const pairs = [
    ['Strawberries', 'Strawberry'], ['Tomatoes', 'Tomato'],
    ['Mangoes', 'Mango'], ['Candies', 'Candy'],
    ['Cookies', 'Cookie'], ['Brownies', 'Brownie'],
    ['Potatoes', 'Potato'], ['Blueberries', 'Blueberry'],
  ];
  for (const [plural, singular] of pairs) {
    assert.equal(normalizePacketText(plural), normalizePacketText(singular), plural);
    assert.equal(packetIdentityMatches(
      { brand: 'Acme', food_name: `Acme ${plural} Bar`, product_variant: plural, claims: [] },
      candidate({
        brand: 'Acme', product_name: `${singular} Bar`, variant: singular, price_inr: undefined,
      }),
    ), true, plural);
  }
});

test('round41 packet claims organic natural whole wheat and fat', () => {
  const pairs = [
    ['100 percent organic', 'Organic'], ['100% organic', 'Organic'],
    ['100 percent natural', 'Natural'], ['All natural', 'Natural'],
    ['100 percent whole wheat', 'Whole wheat'], ['Wholewheat', 'Whole wheat'],
    ['Whole wheat flour', 'Whole wheat'], ['Fat free', 'No fat'],
    ['Zero fat', 'No fat'], ['0g fat', 'No fat'], ['Fat 0 g', 'No fat'],
    ['Saturated fat free', 'No saturated fat'],
  ];
  for (const [left, right] of pairs) {
    assert.equal(canonicalPacketClaim(left), canonicalPacketClaim(right), left);
    assert.equal(packetIdentityMatches(
      { ...estimate, claims: [left] }, candidate({ claims: [right] }),
    ), true, left);
  }
  assert.notEqual(canonicalPacketClaim('Low fat'), canonicalPacketClaim('No fat'));
  assert.notEqual(canonicalPacketClaim('No saturated fat'), canonicalPacketClaim('No fat'));
  assert.notEqual(canonicalPacketClaim('Natural flavour'), canonicalPacketClaim('Natural'));
  assert.notEqual(canonicalPacketClaim('Whole wheat'), canonicalPacketClaim('Whole grain'));
});

test('round41 packet Hindi weight price serving and units', () => {
  assert.equal(proves(
    `शुद्ध वजन 56.2 ग्राम. कीमत 20 रुपये. Nutrition per 100 g: ${per100}`,
    'Kurkure Masala Munch',
  ), true);
  assert.equal(proves(
    `शुद्ध वजन 56.2 मिलीलीटर. मूल्य ₹20. Nutrition per 100 g: ${per100}`,
    'Kurkure Masala Munch',
  ), true);
  assert.equal(proves(
    'Net weight 56.2 g. प्रति सर्विंग ऊर्जा 146 किलो कैलोरी प्रोटीन 1.9 ग्राम '
    + 'कार्बोहाइड्रेट 16.7 ग्राम वसा 8 ग्राम. सर्विंग आकार 28.1 ग्राम',
  ), true);
  assert.equal(proves(
    'Net weight 56.2 g. पोषण प्रति 100 मिलीलीटर: ऊर्जा 519 किलो कैलोरी '
    + 'प्रोटीन 6.7 ग्राम कार्बोहाइड्रेट 59.3 ग्राम वसा 28.5 ग्राम',
  ), true);
  assert.equal(parsePacketNumericValue('56.2 ग्राम', 5000, 'gram'), 56.2);
  assert.equal(parsePacketNumericValue('250 मिलीलीटर', 5000, 'gram'), 250);
  assert.equal(parsePacketNumericValue('20 रुपये', 100000, 'rupee'), 20);
  assert.equal(parsePacketNumericValue('रु 20', 100000, 'rupee'), 20);
  assert.ok(Number.isNaN(parsePacketNumericValue('लगभग 56.2 ग्राम', 5000, 'gram')));
  const off = openFoodFactsCandidate({
    code: '12345678', product_name: 'Masala Munch', brands: 'Kurkure',
    quantity: 'शुद्ध वजन 56.2 ग्राम', serving_size: 'सर्विंग 28.1 ग्राम',
    labels_tags: ['en:natural', 'en:whole-wheat', 'en:fat-free'],
    nutriments: {
      'energy-kcal_100g': 519, proteins_100g: 6.7,
      carbohydrates_100g: 59.3, fat_100g: 28.5,
    },
  });
  assert.equal(off.pack_weight_g, 56.2);
  assert.equal(off.serving_size_g, 28.1);
  assert.deepEqual(off.claims, ['Natural', 'Whole wheat', 'Fat free']);
});

test('round41 packet printed wins unknown stays and Luna prompt guards', () => {
  const printed = {
    food_type: 'back_label', brand: 'Kurkure', food_name: 'Kurkure Masala Munch',
    product_variant: 'Masala Munch', price_inr: 20, claims: [],
    pack_weight_grams: 56.2, label_serving_grams: 28.1, serving_grams: 56.2,
    estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    confidence: 'high', source_badges: ['back_label'],
  };
  const merged = mergePacketSearchEstimate(printed, candidate(), 'photo');
  assert.equal(merged.estimated_calories, 292);
  assert.equal(merged.fiber_g, 2);
  const unknown = mergePacketSearchEstimate(printed, candidate({
    nutrition_per_100g: {
      calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5,
    },
    nutrition_per_pack: {
      calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    },
  }), 'photo');
  assert.equal(unknown.fiber_g, undefined);
  const prompt = packetSearchPrompt(estimate, 'photo');
  assert.match(prompt, /other product, competitor, category average, generic, homemade, imported or sample/);
  assert.match(prompt, /Typical values or average values printed for this exact product/);
  assert.match(prompt, /Hindi weight, price and serving labels/);
});


test('round41 music play at exact end restarts and pause clamps to duration', () => {
  const queue = ['a', 'b'];
  const pausedAtEnd = {
    currentQueueId: 'a',
    status: 'paused',
    positionMs: 60000,
    updatedAt: 1000,
    hostUserId: 'host',
    durationMs: 60000,
  };
  const restarted = applyMusicControl(pausedAtEnd, { type: 'play' }, 2000, queue);
  assert.equal(restarted.state.status, 'playing');
  assert.equal(restarted.state.positionMs, 0);
  assert.equal(restarted.state.currentQueueId, 'a');

  const pausedBeforeEnd = applyMusicControl(
    { ...pausedAtEnd, positionMs: 59999 },
    { type: 'play' },
    2000,
    queue,
  );
  assert.equal(pausedBeforeEnd.state.positionMs, 59999);

  const playingPastEnd = {
    currentQueueId: 'a',
    status: 'playing',
    positionMs: 59000,
    updatedAt: 1000,
    hostUserId: 'host',
    durationMs: 60000,
  };
  const paused = applyMusicControl(playingPastEnd, { type: 'pause' }, 11000, queue);
  assert.equal(paused.state.status, 'paused');
  assert.equal(paused.state.positionMs, 60000);

  const replayed = applyMusicControl(paused.state, { type: 'play' }, 12000, queue);
  assert.equal(replayed.state.status, 'playing');
  assert.equal(replayed.state.positionMs, 0);

  const unknownDuration = applyMusicControl(
    { ...playingPastEnd, durationMs: 0 },
    { type: 'pause' },
    11000,
    queue,
  );
  assert.equal(unknownDuration.state.positionMs, 69000);
});

test('round41 cached ready link serves send and edit without loading', () => {
  assert.match(serverSource, /function cachedReadyLinkPreview\(openUrl, urlHash\)/);
  assert.match(serverSource, /const cachedReady = cachedReadyLinkPreview\(openUrl, urlHash\);/);
  assert.match(serverSource, /preview: cachedReady\.preview,/);
  assert.match(serverSource, /queueLinkPreview\(linkPreviewState\.preview\.url, linkPreviewState\.rebuildReady\)/);
  const initial = serverSource.slice(
    serverSource.indexOf('function initialLinkPreview('),
    serverSource.indexOf('function publicLinkPreview('),
  );
  assert.ok(initial.indexOf('cachedReadyLinkPreview') < initial.indexOf('loadingLinkPreview'));
});

test('round41 old ready link asset expiry rebuilds or clears image flags', () => {
  assert.match(serverSource, /function applyLinkPreview\(urlHash, preview, rebuildReady = false\)/);
  assert.match(serverSource, /nextPreview = \{ \.\.\.current, hasImage: false, hasFavicon: false \};/);
  assert.match(serverSource, /queueLinkPreview\(preview\.url, true\);/);
  assert.match(serverSource, /linkPreviewCacheAssetsReady\(cached, preview\)/);
  assert.match(serverSource, /now\(\) - fetchedAt < LINK_PREVIEW_READY_TTL_MS/);
  const asset = serverSource.slice(
    serverSource.indexOf('async function linkPreviewAsset('),
    serverSource.indexOf('const ROOM_REACTIONS'),
  );
  assert.match(asset, /preview\.status === 'ready'/);
  assert.match(asset, /queueLinkPreview\(preview\.url, true\)/);
});

test('round41 music duration correction needs agreement or trust', () => {
  const playing = {
    currentQueueId: 'a',
    status: 'playing',
    positionMs: 10000,
    updatedAt: 1000,
    hostUserId: 'host',
    durationMs: 60000,
  };
  const guestAlone = applyMusicControl(
    playing,
    { type: 'duration', queueId: 'a', durationMs: 180000, durationAgreementCount: 1 },
    11000,
    ['a'],
  );
  assert.equal(guestAlone.changed, false);
  assert.equal(guestAlone.state.durationMs, 60000);
  const guestAgreed = applyMusicControl(
    playing,
    { type: 'duration', queueId: 'a', durationMs: 180000, durationAgreementCount: 2 },
    11000,
    ['a'],
  );
  assert.equal(guestAgreed.changed, true);
  assert.equal(guestAgreed.state.durationMs, 180000);
  const controller = applyMusicControl(
    playing,
    { type: 'duration', queueId: 'a', durationMs: 180000, durationTrusted: true },
    11000,
    ['a'],
  );
  assert.equal(controller.changed, true);
  assert.equal(controller.state.durationMs, 180000);
});

test('round41 music duration correction sanity band', () => {
  const playing = {
    currentQueueId: 'a',
    status: 'playing',
    positionMs: 10000,
    updatedAt: 1000,
    hostUserId: 'host',
    durationMs: 180000,
  };
  const rounding = applyMusicControl(
    playing,
    { type: 'duration', queueId: 'a', durationMs: 181000, durationTrusted: true },
    11000,
    ['a'],
  );
  assert.equal(rounding.changed, false);
  const wild = applyMusicControl(
    playing,
    { type: 'duration', queueId: 'a', durationMs: 10000, durationTrusted: true },
    11000,
    ['a'],
  );
  assert.equal(wild.changed, false);
  assert.equal(wild.state.durationMs, 180000);
  const shorter = applyMusicControl(
    { ...playing, durationMs: 300000 },
    { type: 'duration', queueId: 'a', durationMs: 60000, durationTrusted: true },
    200000,
    ['a'],
  );
  assert.equal(shorter.changed, true);
  assert.equal(shorter.state.positionMs, 60000);
  assert.equal(musicDurationsAgree(180000, 181500), true);
  assert.equal(musicDurationsAgree(180000, 190000), false);
  assert.match(serverSource, /musicDurationAgreementCount\(musicRoomId, body\.queueId, user\.id/);
  assert.match(serverSource, /type === 'duration' && \(hostOffline \|\| state\.durationMs > 0\)/);
});
