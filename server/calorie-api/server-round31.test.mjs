import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { extractFirstLinkUrl, trimLinkUrlTail } from './link-preview.mjs';
import {
  canonicalPacketClaim,
  cleanPacketSearchCandidate,
  isMixedPacketEstimate,
  mergeMixedPacketComponentEstimate,
  mergePacketSearchEstimate,
  packetCandidateWithSourceEvidence,
  packetIdentityMatches,
  packetManufacturerDomains,
  preserveMixedPacketEstimate,
} from './packet-search.mjs';
import { buildWeeklyReport } from './report.mjs';
import { applyMusicControl } from './room-music.mjs';
import { mentionIds } from './server-round5.mjs';
import { photoExactPackProof } from './server-round21.mjs';
import { provenEstimateGrams, voicePackAmountFromTranscript } from './server-round24.mjs';

test('round31 late ended on paused or idle music is a no op', () => {
  const queue = ['a', 'b', 'c'];
  const paused = {
    currentQueueId: 'a', status: 'paused', positionMs: 5000,
    updatedAt: 1000, hostUserId: 'host', durationMs: 60000,
  };
  let result = applyMusicControl(paused, { type: 'ended', queueId: 'a' }, 9000, queue);
  assert.equal(result.changed, false);
  assert.equal(result.state.currentQueueId, 'a');
  assert.equal(result.state.status, 'paused');
  assert.equal(result.state.positionMs, 5000);

  const idle = { ...paused, status: 'idle', positionMs: 0 };
  result = applyMusicControl(idle, { type: 'ended', queueId: 'a' }, 9000, queue);
  assert.equal(result.changed, false);
  assert.equal(result.state.currentQueueId, 'a');
  assert.equal(result.state.status, 'idle');

  // Late ended after the queue finished must not restart it.
  const finished = { ...idle, currentQueueId: null };
  result = applyMusicControl(finished, { type: 'ended', queueId: null }, 9000, queue);
  assert.equal(result.changed, false);
  assert.equal(result.state.currentQueueId, null);
  assert.equal(result.state.status, 'idle');
  result = applyMusicControl(finished, { type: 'ended', queueId: 'c' }, 9000, queue);
  assert.equal(result.changed, false);
  assert.equal(result.state.currentQueueId, null);

  // Ended while playing still advances, and a stale queue id does not.
  const playing = { ...paused, status: 'playing' };
  result = applyMusicControl(playing, { type: 'ended', queueId: 'b' }, 9000, queue);
  assert.equal(result.changed, false);
  assert.equal(result.state.currentQueueId, 'a');
  result = applyMusicControl(playing, { type: 'ended', queueId: 'a' }, 9000, queue);
  assert.equal(result.changed, true);
  assert.equal(result.state.currentQueueId, 'b');
  assert.equal(result.state.status, 'playing');
});

test('round31 manual next is separate and advances from paused or idle', () => {
  const queue = ['a', 'b', 'c'];
  const base = {
    currentQueueId: 'a', positionMs: 5000, updatedAt: 1000,
    hostUserId: 'host', durationMs: 60000,
  };
  let result = applyMusicControl({ ...base, status: 'paused' }, { type: 'next' }, 9000, queue);
  assert.equal(result.changed, true);
  assert.equal(result.state.currentQueueId, 'b');
  assert.equal(result.state.status, 'playing');
  result = applyMusicControl({ ...base, status: 'idle' }, { type: 'next' }, 9000, queue);
  assert.equal(result.changed, true);
  assert.equal(result.state.currentQueueId, 'b');
  assert.equal(result.state.status, 'playing');
});

test('round31 server link trimmer keeps balanced brackets only', () => {
  assert.equal(
    extractFirstLinkUrl('dekho (https://en.wikipedia.org/wiki/Indore_(city)). end'),
    'https://en.wikipedia.org/wiki/Indore_(city)',
  );
  assert.equal(
    extractFirstLinkUrl('dekho https://example.com/a_(b) end'),
    'https://example.com/a_(b)',
  );
  assert.equal(extractFirstLinkUrl('dekho (https://example.com/a). end'), 'https://example.com/a');
  assert.equal(extractFirstLinkUrl('dekho https://example.com/a). end'), 'https://example.com/a');
  assert.equal(trimLinkUrlTail('https://example.com/a[1]]'), 'https://example.com/a[1]');
  assert.equal(trimLinkUrlTail('https://example.com/a[1].'), 'https://example.com/a[1]');
  assert.equal(trimLinkUrlTail('https://example.com/a}'), 'https://example.com/a');
  assert.equal(trimLinkUrlTail('https://example.com/a{x}'), 'https://example.com/a{x}');
});

test('round31 server email mention rule the client now matches', () => {
  const members = [
    { user_id: 'sender', display_name: 'Sender', nickname: null },
    { user_id: 'aviral', display_name: 'Aviral', nickname: null },
  ];
  assert.deepEqual(mentionIds('mail dost@Aviral.com and x@everyone', members, 'sender'), []);
  assert.deepEqual(mentionIds('a.@Aviral _@Aviral 9@Aviral', members, 'sender'), []);
  assert.deepEqual(mentionIds('hi @Aviral and (@everyone)', members, 'sender'), ['aviral']);
});

// Round31 server packet findings.
const r31Here = path.dirname(fileURLToPath(import.meta.url));
const r31ServerSource = fs.readFileSync(path.join(r31Here, 'server.mjs'), 'utf8');
const r31Sha = value => crypto.createHash('sha256').update(value).digest('hex');
const r31Raw = {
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
const r31Candidate = (patch = {}) => cleanPacketSearchCandidate(
  { ...r31Raw, ...patch }, [{ title: 'blinkit.com' }],
);
const r31Estimate = (patch = {}) => ({
  food_type: 'packet', food_name: 'Kurkure Jowar Puffs Chatpata Masala',
  brand: 'Kurkure', product_variant: 'Chatpata Masala', price_inr: 20,
  claims: ['No palm oil'], needs_pack_weight: true, estimated_calories: 104,
  protein_g: 1, carbs_g: 12, fat_g: 6, confidence: 'medium', ...patch,
});

test('round31 server voice typed back label never bypasses search proof', () => {
  const claimed = r31Estimate({
    food_type: 'back_label', needs_pack_weight: undefined,
    pack_weight_grams: 56.2, serving_grams: 56.2,
    estimated_calories: 999, protein_g: 9, carbs_g: 9, fat_g: 9,
    fiber_g: 9, sugar_g: 9, sodium_mg: 9, saturated_fat_g: 9,
    trans_fat_g: 9, added_sugar_g: 9, source_badges: ['back_label'],
  });
  const merged = mergePacketSearchEstimate(claimed, r31Candidate(), 'voice');
  assert.equal(merged.estimated_calories, 292);
  assert.equal(merged.fiber_g, 2);
  assert.equal(merged.food_type, 'packet');
  assert.deepEqual(merged.source_badges, ['google_search']);
  assert.equal(photoExactPackProof(claimed, 'voice'), null);
  assert.equal(photoExactPackProof(claimed, 'photo'), 'printed');
  assert.equal(provenEstimateGrams(
    { food_type: 'back_label', pack_weight_grams: 5000 },
    { kind: 'voice', userText: 'kurkure khaya' },
  ), 0);
  assert.equal(provenEstimateGrams(
    { food_type: 'back_label', pack_weight_grams: 5000 }, {},
  ), 0);
  assert.equal(provenEstimateGrams(
    { food_type: 'back_label', pack_weight_grams: 56.2 }, { kind: 'photo' },
  ), 56.2);
  const mixed = r31Estimate({
    food_type: 'back_label', needs_pack_weight: undefined,
    pack_weight_grams: 56.2, source_badges: ['back_label'],
    ingredients: [
      { name: 'Kurkure Jowar Puffs Chatpata Masala', quantity: '1 pack',
        estimated_calories: 292, protein_g: 4, carbs_g: 33, fat_g: 16,
        fiber_g: 2, sugar_g: 2 },
      { name: 'Dal', quantity: '1 bowl', estimated_calories: 154,
        protein_g: 8, carbs_g: 23, fat_g: 2, fiber_g: 4, sugar_g: 2 },
    ],
  });
  assert.equal(isMixedPacketEstimate(mixed, 'voice'), true);
  const preserved = preserveMixedPacketEstimate(mixed, 'voice');
  assert.equal(preserved.needs_pack_weight, true);
  assert.deepEqual(preserved.source_badges, ['unknown']);
  assert.equal(preserved.ingredients[0].fiber_g, undefined);
  assert.match(r31ServerSource, /const printedLabel = kind !== 'voice'/);
  assert.match(r31ServerSource, /badge === 'back_label' && kind !== 'voice'/);
  assert.match(r31ServerSource, /kind: 'voice', userText: transcript/);
});

test('round31 server wrong variant with missing variant fields', () => {
  const wrong = r31Candidate({ product_name: 'Jowar Puffs Tangy Tomato', variant: undefined });
  assert.equal(packetIdentityMatches(
    r31Estimate({ product_variant: undefined }), wrong,
  ), false);
  const subset = r31Candidate({ product_name: 'Jowar Puffs Masala', variant: undefined });
  assert.equal(packetIdentityMatches(
    r31Estimate({ product_variant: undefined }), subset,
  ), false);
  assert.equal(packetIdentityMatches(
    r31Estimate({ food_name: 'Kurkure Jowar Puffs', product_variant: undefined }), wrong,
  ), true);
  const same = r31Candidate({
    product_name: 'Jowar Puffs Chatpata Masala', variant: undefined,
  });
  assert.equal(packetIdentityMatches(
    r31Estimate({ product_variant: undefined }), same,
  ), true);
  assert.equal(packetCandidateWithSourceEvidence(wrong, [{
    title: 'Kurkure Jowar Puffs Tangy Tomato 56.2 g Rs 20',
    snippet: 'No palm oil. Energy 519 kcal protein 6.7 g carbs 59.2 g fat 28.4 g',
    link: r31Raw.source_url,
  }], r31Estimate({ product_variant: undefined })), null);
});

test('round31 server per pack serving evidence tied to serving grams', () => {
  const perPack = {
    ...r31Raw, serving_size_g: 56.2, nutrition_per_100g: {},
    nutrition_per_pack: {
      calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    },
  };
  const title = 'Kurkure Jowar Puffs Chatpata Masala 56.2 g Rs 20';
  const nutrition = 'Energy 292 kcal protein 3.8 g carbs 33.3 g fat 16 g';
  const evidence = snippet => packetCandidateWithSourceEvidence(
    perPack, [{ title, snippet, link: r31Raw.source_url }], r31Estimate(),
  );
  assert.equal(evidence(`No palm oil. Nutrition per serving: ${nutrition}`), null);
  assert.equal(evidence(
    `No palm oil. Serving size 20 g. Nutrition per serving: ${nutrition}`,
  ), null);
  assert.ok(evidence(
    `No palm oil. Serving size 56.2 g. Nutrition per serving: ${nutrition}`,
  ));
  assert.ok(evidence(`No palm oil. Nutrition per 56.2 g serving: ${nutrition}`));
  assert.ok(evidence(`No palm oil. Nutrition per serving (56.2 g): ${nutrition}`));
  assert.ok(evidence(`No palm oil. Nutrition per pack: ${nutrition}`));
  assert.ok(packetCandidateWithSourceEvidence(perPack, [
    { title, snippet: 'No palm oil. Serving size: 56.2 grams', link: r31Raw.source_url },
    { title, snippet: `No palm oil. Nutrition per serving: ${nutrition}`,
      link: 'https://blinkit.com/other' },
  ], r31Estimate()));
  const per100 = { ...r31Raw, serving_size_g: 100 };
  const per100Nutrition = 'Energy 519 kcal protein 6.7 g carbs 59.2 g fat 28.4 g';
  assert.equal(packetCandidateWithSourceEvidence(per100, [{
    title, snippet: `No palm oil. Nutrition per serving: ${per100Nutrition}`,
    link: r31Raw.source_url,
  }], r31Estimate()), null);
  assert.ok(packetCandidateWithSourceEvidence(per100, [{
    title,
    snippet: `No palm oil. Serving size 100 g. Nutrition per serving: ${per100Nutrition}`,
    link: r31Raw.source_url,
  }], r31Estimate()));
  const contradicted = packetCandidateWithSourceEvidence(r31Raw, [{
    title,
    snippet: `No palm oil. Serving size 30 g. Nutrition per 100 g: ${per100Nutrition}`,
    link: r31Raw.source_url,
  }], r31Estimate());
  assert.ok(contradicted);
  assert.equal(contradicted.serving_size_g, undefined);
});

test('round31 server label 100 g serving merge basis', () => {
  const printed100 = r31Estimate({
    food_type: 'back_label', needs_pack_weight: undefined,
    pack_weight_grams: 56.2, serving_grams: 100,
    serving_description: '100 g', estimated_calories: 519,
    protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4, confidence: 'high',
  });
  const label = mergePacketSearchEstimate(printed100, r31Candidate(), 'label');
  assert.equal(label.serving_grams, 100);
  assert.equal(label.serving_description, '100 g');
  assert.equal(label.estimated_calories, 519);
  assert.equal(label.fiber_g, 3.6);
  assert.equal(label.sodium_mg, 644);
  assert.equal(label.label_serving_grams, 20);
  const packet = mergePacketSearchEstimate(printed100, r31Candidate(), 'packet');
  assert.equal(packet.serving_grams, 56.2);
  assert.equal(packet.estimated_calories, 292);
  assert.equal(packet.fiber_g, 2);
  const perServe = mergePacketSearchEstimate(r31Estimate({
    food_type: 'back_label', needs_pack_weight: undefined,
    pack_weight_grams: 56.2, serving_grams: 20,
    serving_description: '20 g', estimated_calories: 104,
    protein_g: 1.3, carbs_g: 11.8, fat_g: 5.7, confidence: 'high',
  }), r31Candidate(), 'label');
  assert.equal(perServe.serving_grams, 20);
  assert.equal(perServe.fiber_g, 0.7);
});

test('round31 server two and a half packs', () => {
  for (const text of [
    'two and a half packs khaye', 'two and half packs', '2 and a half packs',
    'do and half packs', '2 1/2 packs', '2½ packs', '2.5 packs', 'dhai pack',
    'three and a half packs',
  ]) {
    const amount = voicePackAmountFromTranscript(text, 56.2);
    assert.equal(amount.count, text.startsWith('three') ? 3.5 : 2.5, text);
    assert.equal(amount.scale, amount.count, text);
  }
  assert.equal(voicePackAmountFromTranscript('half pack khaya', 56.2).count, 0.5);
  assert.equal(voicePackAmountFromTranscript('one and a half packs', 56.2).count, 1.5);
  const mixed = quantity => mergeMixedPacketComponentEstimate(r31Estimate({
    food_type: 'mixed', food_name: 'Kurkure Jowar Puffs Chatpata Masala and dal',
    ingredients: [
      { name: 'Kurkure Jowar Puffs Chatpata Masala', quantity,
        estimated_calories: 146, protein_g: 2, carbs_g: 17, fat_g: 8 },
      { name: 'Dal', quantity: '1 bowl', estimated_calories: 154,
        protein_g: 8, carbs_g: 23, fat_g: 2, fiber_g: 4, sugar_g: 2 },
    ],
  }), r31Candidate(), 'voice');
  for (const quantity of [
    'two and a half packs', '2 and half packs', '2 1/2 packs', '2½ packs',
  ]) {
    const merged = mixed(quantity);
    assert.ok(merged, quantity);
    assert.equal(merged.ingredients[0].quantity, '2.5 packs (140.5 g)', quantity);
    assert.equal(merged.ingredients[0].estimated_calories, 729, quantity);
  }
});

test('round31 server claim false positives low sugar alcohol no longer', () => {
  const matches = (wanted, offered) => packetIdentityMatches(
    r31Estimate({ claims: [wanted] }), r31Candidate({ claims: [offered] }),
  );
  assert.equal(matches('Low sugar', 'Low sugar alcohol'), false);
  assert.equal(matches('No sugar', 'No sugar alcohol'), false);
  assert.equal(matches('Sugar free', 'No longer sugar free'), false);
  assert.equal(matches('No palm oil', 'No longer no palm oil'), false);
  assert.equal(matches('Gluten free', 'Formerly gluten free'), false);
  assert.equal(matches('Low sugar', 'Low sugar'), true);
  assert.equal(matches('Sugar free', 'Sugar free'), true);
  assert.equal(canonicalPacketClaim('Sugar alcohol free'), 'no sugar alcohol');
  assert.equal(matches('No sugar alcohol', 'Sugar alcohol free'), true);
  assert.equal(matches('Alcohol free', 'No alcohol'), true);
  assert.equal(matches('Low alcohol', 'Alcohol free'), false);
});

test('round31 server weekly composite coffee curry coverage', () => {
  const range = { start: '2026-12-07', end: '2026-12-13' };
  const report = log => buildWeeklyReport({
    profile: {}, goals: {},
    logs: [{ date: '2026-12-08', macros: { calories: 300, protein: 5, carbs: 50, fat: 5 }, ...log }],
  }, range);
  for (const log of [
    { name: 'Milk coffee', serving: '1 cup milk coffee' },
    { name: 'Banana curry', serving: '100 g banana curry' },
    { name: 'Milk curry', serving: '1 bowl milk curry' },
    { name: 'Milk tea', serving: '1 cup milk tea' },
  ]) {
    const weekly = report(log);
    assert.equal(weekly.totals.fiber, null, log.name);
    assert.equal(weekly.totals.fiberCoveragePct, 0, log.name);
  }
  for (const log of [
    { name: 'Coffee and banana', serving: '1 cup coffee and 2 bananas' },
    { name: 'Curry and milk', serving: '1 bowl curry and 1 glass milk' },
  ]) {
    const weekly = report(log);
    assert.equal(weekly.totals.fiberPartial, true, log.name);
    assert.ok(weekly.totals.fiberCoveragePct < 100, log.name);
  }
  const both = report({ name: 'Banana and milk', serving: '2 bananas and 1 glass milk' });
  assert.equal(both.totals.fiber, 5.2);
  assert.equal(both.totals.fiberCoveragePct, 100);
});

test('round31 server manufacturer Exa domains preference', () => {
  assert.ok(packetManufacturerDomains('Kurkure').includes('pepsico.in'));
  assert.ok(packetManufacturerDomains('Maggi').includes('nestle.in'));
  assert.ok(packetManufacturerDomains('Haldiram').includes('haldirams.com'));
  assert.ok(packetManufacturerDomains('Paper Boat').includes('paperboat.com'));
  assert.ok(packetManufacturerDomains('Paper Boat').includes('paper-boat.com'));
  assert.deepEqual(packetManufacturerDomains('Fresh'), []);
  assert.deepEqual(packetManufacturerDomains('Royal'), []);
  assert.ok(cleanPacketSearchCandidate(
    { ...r31Raw, source_name: 'PepsiCo', source_url: 'https://www.pepsico.in/kurkure' },
    [{ title: 'pepsico.in' }],
  ));
  // Round32: a guessed domain for a known brand is not trusted.
  assert.equal(cleanPacketSearchCandidate(
    { ...r31Raw, source_name: 'Kurkure', source_url: 'https://kurkure.com/product' },
    [{ title: 'kurkure.com' }],
  ), null);
  assert.equal(cleanPacketSearchCandidate(
    { ...r31Raw, source_name: 'Fake', source_url: 'https://pepsico.example.com/kurkure' },
    [{ title: 'pepsico.example.com' }],
  ), null);
  assert.equal(cleanPacketSearchCandidate(
    { ...r31Raw, source_name: 'Fake', source_url: 'https://fakekurkure.com/product' },
    [{ title: 'fakekurkure.com' }],
  ), null);
  assert.equal(cleanPacketSearchCandidate(
    { ...r31Raw, brand: 'Fresh', source_name: 'Fresh', source_url: 'https://fresh.com/x' },
    [{ title: 'fresh.com' }],
  ), null);
  assert.match(r31ServerSource, /packetManufacturerDomains\(estimate\.brand\)/);
  assert.match(r31ServerSource, /includeDomains: \[\.\.\.new Set\(\[/);
  // Round33: ranking lives in packet-search with identity,
  // claims, weight and per serve scoring, manufacturer first.
  assert.match(r31ServerSource, /rankPacketSearchItems/);
  assert.match(
    fs.readFileSync(path.join(r31Here, 'packet-search.mjs'), 'utf8'),
    /score \+= 25/,
  );
});

test('round31 server Luna first Exa then OFF search once unknown unknown logo same', () => {
  assert.match(r31ServerSource, /packetSearchOnce: null/);
  assert.match(r31ServerSource, /context\.packetSearchOnce = \{ promise \}/);
  const exaAt = r31ServerSource.indexOf('await exaPacketSearch(searchEstimate, kind)');
  const offAt = r31ServerSource.indexOf('await openFoodFactsPacketSearch(searchEstimate)');
  assert.ok(exaAt > 0 && offAt > exaAt);
  const extraction = r31ServerSource.slice(r31ServerSource.indexOf('const extractionAttempts'));
  assert.ok(extraction.indexOf('pollinationsTextJson') < extraction.indexOf('vercelTextJson'));
  assert.match(
    fs.readFileSync(path.join(r31Here, 'packet-search.mjs'), 'utf8'),
    /Omit unknown nutrients/,
  );
  const icon = fs.readFileSync(path.join(r31Here, '..', '..', 'assets', 'icon.png'));
  assert.equal(r31Sha(icon),
    '6dcbdcf3aa511bf8ff6b74451a5ce48fcca8e8f5b1d1438a6866a72f78fbd3c0');
});
