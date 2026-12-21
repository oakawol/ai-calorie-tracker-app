import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  fallbackLinkPreview,
  loadingLinkPreview,
  mergeLinkPreviewForMessage,
  normalizeLinkOpenUrl,
  normalizeLinkUrl,
} from './link-preview.mjs';
import { fcmPayload } from './push.mjs';
import { applyMusicControl, parseSaavnSongId } from './room-music.mjs';
import { mentionIds } from './server-round5.mjs';
import {
  canonicalPacketClaim, cleanPacketSearchCandidate, isIdentityRescuePlaceholder,
  mergeMixedPacketComponentEstimate, mergePacketSearchEstimate,
  normalizePacketText, packetCandidateWithSourceEvidence,
  packetIdentityMatches, packetManufacturerDomains,
} from './packet-search.mjs';
import { photoExactPackProof } from './server-round21.mjs';
import {
  voicePackAmountFromTranscript, voicePackCountFromTranscript,
} from './server-round24.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');

test('round40 greek sigma mention fold matches client', () => {
  const members = [
    { user_id: 'nikos', display_name: 'Νίκος', nickname: null },
    { user_id: 'sender', display_name: 'Sender', nickname: null },
  ];
  assert.deepEqual(mentionIds('@ΝΊΚΟΣ hello', members, 'sender'), ['nikos']);
  assert.deepEqual(mentionIds('@Νίκος hello', members, 'sender'), ['nikos']);
});

test('round40 preview fragment stays per message', () => {
  const shared = 'https://example.com/guide#install';
  assert.equal(normalizeLinkUrl(shared), 'https://example.com/guide');
  assert.equal(normalizeLinkOpenUrl(shared), shared);
  assert.equal(loadingLinkPreview(shared).url, shared);
  assert.equal(fallbackLinkPreview(shared).url, shared);
  const merged = mergeLinkPreviewForMessage(
    { status: 'loading', url: shared, host: 'example.com' },
    {
      status: 'ready',
      url: 'https://example.com/guide',
      finalUrl: 'https://example.com/new-guide',
      host: 'example.com',
      title: 'Guide',
    },
  );
  assert.equal(merged.url, shared);
  assert.equal(merged.finalUrl, 'https://example.com/new-guide#install');
  const redirectFragment = mergeLinkPreviewForMessage(
    { status: 'loading', url: shared, host: 'example.com' },
    {
      status: 'ready',
      url: 'https://example.com/guide',
      finalUrl: 'https://example.com/new-guide#top',
      host: 'example.com',
      title: 'Guide',
    },
  );
  assert.equal(redirectFragment.finalUrl, 'https://example.com/new-guide#top');
  assert.match(serverSource, /mergeLinkPreviewForMessage\(current, preview\)/);
});

test('round40 music song parser exact shape and seek bounds', () => {
  assert.equal(
    parseSaavnSongId('https://www.jiosaavn.com/song/kesariya/5WXAlhc2'),
    '5WXAlhc2',
  );
  for (const dead of [
    'https://www.jiosaavn.com/song/5WXAlhc2',
    'https://www.jiosaavn.com/song/kesariya/extra/5WXAlhc2',
    'https://user:pass@www.jiosaavn.com/song/kesariya/5WXAlhc2',
    'https://www.jiosaavn.com:8443/song/kesariya/5WXAlhc2',
  ]) {
    assert.equal(parseSaavnSongId(dead), null, dead);
  }
  const playing = {
    currentQueueId: 'a',
    status: 'playing',
    positionMs: 1000,
    updatedAt: 1000,
    hostUserId: 'host',
    durationMs: 60000,
  };
  const seeked = applyMusicControl(
    playing,
    { type: 'seek', positionMs: 999999 },
    2000,
    ['a'],
  );
  assert.equal(seeked.state.positionMs, 60000);
  const paused = applyMusicControl(
    { ...playing, status: 'paused' },
    { type: 'seek', positionMs: 30000 },
    2000,
    ['a'],
  );
  assert.equal(paused.state.positionMs, 30000);
  assert.equal(applyMusicControl(
    { ...playing, status: 'idle' },
    { type: 'seek', positionMs: 30000 },
    2000,
    ['a'],
  ), null);
  const unknownDuration = applyMusicControl(
    { ...playing, durationMs: 0 },
    { type: 'seek', positionMs: 90000 },
    2000,
    ['a'],
  );
  assert.equal(unknownDuration.state.positionMs, 90000);
});

test('round40 android fcm badge zero stays explicit', () => {
  const visible = fcmPayload({
    to: 'token',
    title: 'Room',
    body: 'Hello',
    badge: 0,
    data: { roomId: 'room-1', messageId: 'msg-1' },
  });
  assert.equal(visible.message.android.notification.notification_count, 0);
  const noBadge = fcmPayload({
    to: 'token',
    title: 'Room',
    body: 'Hello',
    data: { roomId: 'room-1', messageId: 'msg-1' },
  });
  assert.equal(noBadge.message.android.notification.notification_count, undefined);
  const ackOnly = fcmPayload({
    to: 'token',
    title: 'Room',
    body: 'Hello',
    badge: 0,
    ackOnly: true,
    data: { roomId: 'room-1', messageId: 'msg-1' },
  });
  assert.equal(ackOnly.message.android.notification.notification_count, undefined);
});

const r40Candidate = (overrides = {}) => cleanPacketSearchCandidate({
  exact_match: true, brand: 'Kurkure', product_name: 'Masala Munch',
  variant: 'Masala Munch', price_inr: 20, claims: [],
  pack_weight_g: 56.2, serving_size_g: 28.1, candidate_weights_g: [56.2],
  nutrition_per_100g: { calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5, fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 800 },
  nutrition_per_pack: { calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16, fiber_g: 2, sugar_g: 1.9, sodium_mg: 450 },
  source_url: 'https://www.blinkit.com/prn/x/prid/1', confidence: 'high',
  ...overrides,
});
const r40Estimate = { brand: 'Kurkure', food_name: 'Kurkure Masala Munch', product_variant: 'Masala Munch', price_inr: 20, claims: [] };
const r40Item = (snippet, title = 'Kurkure Masala Munch MRP Rs 20') => ({
  title, snippet, link: 'https://www.blinkit.com/prn/x/prid/1',
});
const r40Per100 = 'energy 519 kcal protein 6.7 g carbohydrate 59.3 g fat 28.5 g';
const r40Proves = (snippet, title) => packetCandidateWithSourceEvidence(
  r40Candidate(), [r40Item(snippet, title)], r40Estimate,
);
const r40Mixed = quantity => ({
  food_type: 'mixed', brand: 'Kurkure', food_name: 'Kurkure Masala Munch with dal',
  product_variant: 'Masala Munch', price_inr: 20, claims: [],
  estimated_calories: 442, protein_g: 8.8, carbs_g: 53.3, fat_g: 16.5,
  confidence: 'medium',
  ingredients: [
    { name: 'Kurkure Masala Munch', quantity, source: 'AI estimate', estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16 },
    { name: 'Dal', quantity: '1 bowl', source: 'AI estimate', estimated_calories: 150, protein_g: 5, carbs_g: 20, fat_g: 0.5 },
  ],
});

test('round40 identity rescue placeholder is never printed proof', () => {
  const rescue = {
    ...r40Estimate, pack_weight_grams: 56.2, serving_description: '1 pack',
    estimated_calories: 1, protein_g: 0, carbs_g: 0, fat_g: 0,
    needs_pack_weight: true, identity_rescue_placeholder: true,
    confidence: 'medium', source_badges: ['front', 'unknown'],
  };
  assert.equal(isIdentityRescuePlaceholder(rescue), true);
  assert.equal(photoExactPackProof(rescue, 'packet'), null);
  assert.equal(photoExactPackProof({ ...rescue, needs_pack_weight: false }, 'packet'), null);
  for (const kind of ['packet', 'label', 'photo']) {
    const merged = mergePacketSearchEstimate(rescue, r40Candidate(), kind);
    assert.equal(merged.estimated_calories, 292, kind);
    assert.equal(merged.protein_g, 3.8, kind);
    assert.equal(merged.identity_rescue_placeholder, undefined, kind);
    assert.equal(merged.source_badges.includes('back_label'), false, kind);
    assert.equal(merged.source_badges.some(badge => ['web_search', 'google_search', 'open_food_facts'].includes(badge)), true, kind);
  }
  const shapeOnly = { ...rescue };
  delete shapeOnly.identity_rescue_placeholder;
  assert.equal(mergePacketSearchEstimate(shapeOnly, r40Candidate(), 'packet').estimated_calories, 292);
  assert.match(serverSource, /identity_rescue_placeholder: true/);
  assert.match(serverSource, /delete estimate\.identity_rescue_placeholder/);
});

test('round40 voice typed Hindi fractions exact or unknown', () => {
  const exact = [
    ['paune do pack khaya', 1.75], ['sawa do pack khaya', 2.25],
    ['teen chauthai pack khaya', 0.75], ['do tihai pack khaya', 2 / 3],
    ['ek chauthai pack khaya', 0.25], ['ek tihai pack khaya', 1 / 3],
    ['paune pack khaya', 0.75], ['sawa pack khaya', 1.25],
    ['pack ka teen chauthai khaya', 0.75], ['pack ka do tihai khaya', 2 / 3],
  ];
  for (const [text, count] of exact) {
    assert.equal(voicePackAmountFromTranscript(text, 56.2).count, count, text);
    assert.equal(voicePackCountFromTranscript(text), count, text);
  }
  assert.equal(voicePackAmountFromTranscript('paune do serving khaya', 56.2, 28.1).servingCount, 1.75);
  assert.equal(voicePackAmountFromTranscript('teen chauthai serving khaya', 56.2, 28.1).servingCount, 0.75);
  for (const text of ['paune gyarah pack khaya', 'sawa gyarah pack khaya', '25 pack khaye', '0 pack khaya']) {
    assert.equal(voicePackAmountFromTranscript(text, 56.2).ambiguous, true, text);
    assert.equal(voicePackCountFromTranscript(text), null, text);
  }
  assert.equal(mergeMixedPacketComponentEstimate(r40Mixed('paune do pack'), r40Candidate(), 'voice').ingredients[0].estimated_calories, 511);
  assert.equal(mergeMixedPacketComponentEstimate(r40Mixed('teen chauthai pack'), r40Candidate(), 'voice').ingredients[0].estimated_calories, 219);
  assert.equal(mergeMixedPacketComponentEstimate(r40Mixed('do tihai pack'), r40Candidate(), 'voice').ingredients[0].estimated_calories, 195);
  assert.equal(mergeMixedPacketComponentEstimate(r40Mixed('paune gyarah pack'), r40Candidate(), 'voice'), null);
});

test('round40 repeated eaten multiplicity and share bound', () => {
  assert.equal(voicePackAmountFromTranscript('ek pack khaya, ek pack khaya', 56.2).count, 2);
  assert.equal(voicePackAmountFromTranscript('aadha pack khaya aur aadha pack khaya', 56.2).count, 1);
  assert.equal(voicePackAmountFromTranscript('do pack khaye, do pack khaye', 56.2).count, 4);
  assert.equal(voicePackAmountFromTranscript('30 gram khaya, 30 gram khaya', 56.2).grams, 60);
  assert.equal(voicePackAmountFromTranscript('ek serving khaya, ek serving khaya', 56.2, 28.1).servingCount, 2);
  assert.equal(voicePackAmountFromTranscript('ek pack khaya, do pack khaye', 56.2).ambiguous, true);
  assert.equal(mergeMixedPacketComponentEstimate(r40Mixed('half pack and half pack'), r40Candidate(), 'voice').ingredients[0].estimated_calories, 292);
  assert.equal(mergeMixedPacketComponentEstimate(r40Mixed('1 pack and 1 pack'), r40Candidate(), 'voice').ingredients[0].estimated_calories, 584);
  for (const text of [
    'ek pack share karke khaya', 'aadha pack share kiya khaya',
    'pack ka 150 percent hissa khaya', 'mera hissa 150 percent tha',
    'my share was 3/2 of a pack', 'mera hissa khaya',
  ]) {
    assert.equal(voicePackAmountFromTranscript(text, 56.2).ambiguous, true, text);
    assert.equal(voicePackCountFromTranscript(text), null, text);
  }
  assert.equal(voicePackAmountFromTranscript('mera hissa aadha pack tha khaya', 56.2).count, 0.5);
  assert.equal(voicePackAmountFromTranscript('ek pack share kiya, aadha pack khaya', 56.2).count, 0.5);
  assert.equal(mergeMixedPacketComponentEstimate(r40Mixed('1 pack shared'), r40Candidate(), 'voice'), null);
  assert.equal(mergeMixedPacketComponentEstimate(r40Mixed('my share half pack'), r40Candidate(), 'voice').ingredients[0].estimated_calories, 146);
  assert.equal(mergeMixedPacketComponentEstimate(r40Mixed('pack ka 150 percent hissa'), r40Candidate(), 'voice'), null);
});

test('round40 source evidence negated stale similar prepared basis block', () => {
  assert.ok(r40Proves(`Net weight 56.2 g. Nutrition per 100 g: ${r40Per100}`));
  for (const snippet of [
    `Net weight 56.2 g. Old recipe nutrition per 100 g: ${r40Per100}`,
    `Net weight 56.2 g. Similar product nutrition per 100 g: ${r40Per100}`,
    `Net weight 56.2 g. Stale nutrition per 100 g: ${r40Per100}`,
    `Net weight 56.2 g. Nutrition per 100 g as prepared: ${r40Per100}`,
    `Net weight 56.2 g. Nutrition per 100 g dry weight: ${r40Per100}`,
    `Net weight 56.2 g. Nutrition per 100 g drained: ${r40Per100}`,
    `Not net weight 56.2 g. Nutrition per 100 g: ${r40Per100}`,
    `Old net weight 56.2 g. Nutrition per 100 g: ${r40Per100}`,
    'Net weight 56.2 g. Nutrition per 100 g: not energy 519 kcal protein 6.7 g carbohydrate 59.3 g fat 28.5 g',
    'Net weight 56.2 g. Nutrition per 100 g: energy is not 519 kcal protein 6.7 g carbohydrate 59.3 g fat 28.5 g',
    `Old recipe values follow. Net weight 56.2 g. Nutrition per 100 g: ${r40Per100}`,
  ]) assert.equal(r40Proves(snippet), null, snippet);
  assert.equal(r40Proves(`Net weight 56.2 g. Nutrition per 100 g: ${r40Per100}`, 'Similar product Kurkure Masala Munch MRP Rs 20'), null);
  for (const price of ['Not MRP Rs 20', 'MRP is not Rs 20', 'Stale price Rs 20', 'Old price Rs 20']) {
    assert.equal(r40Proves(`Net weight 56.2 g. ${price}. Nutrition per 100 g: ${r40Per100}`, 'Kurkure Masala Munch'), null, price);
  }
  assert.ok(r40Proves(
    'Old recipe nutrition per 100 g: energy 400 kcal protein 5 g carbohydrate 50 g fat 20 g. '
    + `New recipe net weight 56.2 g. Nutrition per 100 g: ${r40Per100}`,
  ));
});

test('round40 source evidence energy kilojoules and salt conversions guard', () => {
  assert.ok(r40Proves('Net weight 56.2 g. Nutrition per 100 g: energy 2172 kJ protein 6.7 g carbohydrate 59.3 g fat 28.5 g'));
  assert.equal(r40Proves('Net weight 56.2 g. Nutrition per 100 g: not energy 2172 kJ protein 6.7 g carbohydrate 59.3 g fat 28.5 g'), null);
  assert.equal(r40Proves('Net weight 56.2 g. Old recipe nutrition per 100 g: energy 2172 kJ protein 6.7 g carbohydrate 59.3 g fat 28.5 g'), null);
  const saltClean = r40Proves(`Net weight 56.2 g. Nutrition per 100 g: ${r40Per100} salt 2 g`);
  assert.ok(saltClean.nutrition_per_100g.sodium_mg > 700);
  const saltNegated = r40Proves(`Net weight 56.2 g. Nutrition per 100 g: ${r40Per100} not salt 2 g`);
  assert.equal(saltNegated.nutrition_per_100g.sodium_mg, undefined);
  const saltStale = r40Proves(`Net weight 56.2 g. Nutrition per 100 g: ${r40Per100} stale salt 2 g`);
  assert.equal(saltStale.nutrition_per_100g.sodium_mg, undefined);
});

test('round40 logo ampersand spelling and Protein plus variant', () => {
  assert.equal(normalizePacketText('Ben & Jerry'), normalizePacketText('Ben and Jerry'));
  assert.equal(normalizePacketText('Protein+'), 'protein plus');
  assert.notEqual(normalizePacketText('Protein+'), normalizePacketText('Protein'));
  assert.equal(canonicalPacketClaim('Protein+'), 'protein plus');
  assert.equal(packetIdentityMatches(
    { brand: 'Ben and Jerry', food_name: 'Ben and Jerry Chunky Monkey', product_variant: 'Chunky Monkey', claims: [] },
    r40Candidate({ brand: "Ben & Jerry's", product_name: 'Chunky Monkey', variant: 'Chunky Monkey', price_inr: undefined }),
  ), true);
  assert.equal(packetIdentityMatches(
    { brand: 'Ben Jerry', food_name: 'Ben Jerry Chunky Monkey', product_variant: 'Chunky Monkey', claims: [] },
    r40Candidate({ brand: "Ben & Jerry's", product_name: 'Chunky Monkey', variant: 'Chunky Monkey', price_inr: undefined }),
  ), true);
  assert.equal(packetIdentityMatches(
    { brand: 'A and W', food_name: 'A and W Root Beer', product_variant: 'Root Beer', claims: [] },
    r40Candidate({ brand: 'A&W', product_name: 'Root Beer', variant: 'Root Beer', price_inr: undefined }),
  ), true);
  assert.deepEqual(packetManufacturerDomains('A&W'), ['aw.com']);
  assert.deepEqual(packetManufacturerDomains('A and W'), ['aw.com']);
  assert.deepEqual(packetManufacturerDomains('Ben and Jerry'), ['benjerry.com']);
  assert.equal(packetIdentityMatches(
    { brand: 'Yoga Bar', food_name: 'Yoga Bar Protein', product_variant: 'Protein', claims: [] },
    r40Candidate({ brand: 'Yoga Bar', product_name: 'Protein+', variant: 'Protein+', price_inr: undefined }),
  ), false);
  assert.equal(packetIdentityMatches(
    { brand: 'Yoga Bar', food_name: 'Yoga Bar Protein Plus', product_variant: 'Protein Plus', claims: [] },
    r40Candidate({ brand: 'Yoga Bar', product_name: 'Protein+', variant: 'Protein+', price_inr: undefined }),
  ), true);
});

test('round40 negative cache needs both Exa and Open Food Facts clean', () => {
  assert.equal((serverSource.match(/await exaPacketSearch\(/g) || []).length, 1);
  const exaAt = serverSource.indexOf('await exaPacketSearch(searchEstimate, kind)');
  const offAt = serverSource.indexOf('await openFoodFactsPacketSearch(searchEstimate)');
  assert.ok(exaAt > 0 && offAt > exaAt);
  assert.doesNotMatch(serverSource, /if \(EXA_API_KEY\) \{\s+throwIfScannerDeadline\(\);\s+const found = await exaPacketSearch/);
  assert.match(serverSource, /A missing Exa key/);
  assert.match(serverSource, /else if \(!providerError\) cachePacketCandidate\(searchEstimate, null, 'none'\)/);
});

test('round40 printed wins and unknown stays unknown', () => {
  const printed = {
    food_type: 'back_label', brand: 'Kurkure', food_name: 'Kurkure Masala Munch',
    product_variant: 'Masala Munch', price_inr: 20, claims: [],
    pack_weight_grams: 56.2, label_serving_grams: 28.1, serving_grams: 56.2,
    estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    confidence: 'high', source_badges: ['back_label'],
  };
  const merged = mergePacketSearchEstimate(printed, r40Candidate(), 'photo');
  assert.equal(merged.estimated_calories, 292);
  assert.equal(merged.fiber_g, 2);
  assert.equal(voicePackAmountFromTranscript('Kurkure khaya', 56.2).count, 1);
});
