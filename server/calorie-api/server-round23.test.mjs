import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { cleanPacketSearchCandidate, mergePacketSearchEstimate } from './packet-search.mjs';
import { buildWeeklyReport, makeReportPdf } from './report.mjs';
import { packetSearchHealth } from './server-round20.mjs';
import { signedJourneyPercent } from './server-round22.mjs';
import {
  estimateCapsForGrams, identityRescueKey, voicePacketSearchHealth,
} from './server-round23.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
const packetSource = fs.readFileSync(path.join(here, 'packet-search.mjs'), 'utf8');
const reportSource = fs.readFileSync(path.join(here, 'report.mjs'), 'utf8');
const sharedPacketSource = fs.readFileSync(
  path.join(here, '..', '..', 'shared', 'packetSearch.ts'), 'utf8',
);

const baseCandidate = {
  exact_match: true,
  brand: 'Test',
  product_name: 'Biscuit',
  pack_weight_g: 100,
  serving_size_g: 100,
  nutrition_per_100g: {
    calories_kcal: 450, protein_g: 5, carbs_g: 60, fat_g: 18,
    fiber_g: 3, sugar_g: 10, sodium_mg: 500, saturated_fat_g: 6,
  },
  source_name: 'Blinkit',
  source_url: 'https://blinkit.com/prn/test-biscuit/prid/1',
  confidence: 'high',
};

test('typed and voice packet search once per scan across all identities', () => {
  const enrich = serverSource.slice(
    serverSource.indexOf('async function enrichPacketEstimate'),
    serverSource.indexOf('async function geminiEstimate'),
  );
  // No voice exemption from the once per scan slot. Round31:
  // kind !== 'voice' in enrich is the printed label exclusion,
  // voice words never finish exact without that one search.
  assert.doesNotMatch(enrich, /photoScan/);
  assert.match(enrich, /const printedLabel = kind !== 'voice'/);
  assert.match(enrich, /if \(context\?\.packetSearchOnce\) \{/);
  assert.match(enrich, /context\.packetSearchOnce = \{ promise \}/);
  assert.match(enrich, /packet_search=once_per_scan_spent/);
  // The slot is claimed before awaiting the search.
  assert.ok(enrich.indexOf('context.packetSearchOnce = { promise }')
    < enrich.indexOf('searchResult = await promise'));
  // Voice fallback loop still keeps the best unknown and returns
  // exact at once, so a spent search never dresses unknown as exact.
  const voice = serverSource.slice(
    serverSource.indexOf('async function voiceTextEstimate'),
    serverSource.indexOf('async function cloudflareVisionEstimate'),
  );
  assert.match(voice, /keepBestUnknownEstimate\(bestUnknown, enriched\)/);
  assert.match(voice, /return \{ \.\.\.enriched, transcript \}/);
  // Luna first in the typed and voice attempt order.
  assert.ok(voice.indexOf("pollinationsTextEstimate(voiceParsePrompt(transcript, false), { kind: 'voice', userText: transcript })")
    < voice.indexOf("vercelTextEstimate(voiceParsePrompt(transcript, false), { kind: 'voice', userText: transcript })"));
});

test('packet optional unknown keeps core, copy guard and mirror align', () => {
  // Impossible optional values drop as unknown, core stands.
  const optional = cleanPacketSearchCandidate({
    ...baseCandidate,
    nutrition_per_100g: {
      ...baseCandidate.nutrition_per_100g,
      fiber_g: 35, sugar_g: 35, saturated_fat_g: 40,
    },
  });
  assert.ok(optional, 'core candidate survives impossible optional values');
  assert.equal(optional.nutrition_per_100g.calories_kcal, 450);
  assert.equal(optional.nutrition_per_100g.fiber_g, undefined, 'fiber plus sugar past carbs stays unknown');
  assert.equal(optional.nutrition_per_100g.sugar_g, undefined);
  assert.equal(optional.nutrition_per_100g.saturated_fat_g, undefined, 'saturated past fat stays unknown');
  assert.equal(optional.nutrition_per_100g.sodium_mg, 500);

  // Copy guard: per 100 g core copied into per pack where it
  // cannot fit this pack rejects the whole candidate.
  assert.equal(cleanPacketSearchCandidate({
    ...baseCandidate,
    pack_weight_g: 40,
    serving_size_g: 40,
    nutrition_per_pack: { calories_kcal: 450, protein_g: 5, carbs_g: 60, fat_g: 18 },
  }), null);

  // Shared client mirror carries the same guards.
  for (const source of [packetSource, sharedPacketSource]) {
    assert.match(source, /perPackCopiesPer100/);
    assert.match(source, /packWeight \* 9\.5 \+ 10/);
    assert.doesNotMatch(source, /Math\.min\(20000, packWeight/);
    assert.match(source, /packWeight \* 400/);
    assert.match(source, /sodium_mg > 40000/);
    assert.match(source, /[Ff]iber plus sugar past total carbs/);
  }
  assert.doesNotMatch(sharedPacketSource, /nutrition\.fiber_g > \(nutrition\.carbs_g \?\? 0\) \+ 0\.2\) return null/);
  assert.doesNotMatch(sharedPacketSource, /102000/);
  // Manufacturer domain mirror: exact brand label, not contains.
  assert.match(sharedPacketSource, /hostToken === brandToken/);
  assert.doesNotMatch(sharedPacketSource, /host\.replace\(\/\[\^a-z0-9\]\/g, ''\)\.includes\(brandToken\)/);
});

test('sodium converted cap aligns per 100 g and honest 5 kg pack passes', () => {
  // Per pack sodium that converts past 40000 mg per 100 g drops as
  // unknown. The exact core candidate still stands.
  const salty = cleanPacketSearchCandidate({
    ...baseCandidate,
    pack_weight_g: 50,
    serving_size_g: 50,
    nutrition_per_100g: { calories_kcal: 450, protein_g: 5, carbs_g: 60, fat_g: 18 },
    nutrition_per_pack: {
      calories_kcal: 225, protein_g: 2.5, carbs_g: 30, fat_g: 9, sodium_mg: 25000,
    },
  });
  assert.ok(salty);
  assert.equal(salty.nutrition_per_100g.sodium_mg, undefined);
  assert.equal(salty.nutrition_per_pack.sodium_mg, undefined);
  assert.equal(salty.nutrition_per_pack.calories_kcal, 225);

  // Round32: sodium at the cap beside 83 g macros cannot fit
  // in 100 g, so it drops as unknown. Sodium whose mass fits
  // beside the macros still passes.
  const atCap = cleanPacketSearchCandidate({
    ...baseCandidate,
    nutrition_per_100g: { ...baseCandidate.nutrition_per_100g, sodium_mg: 40000 },
  });
  assert.equal(atCap.nutrition_per_100g.sodium_mg, undefined);
  const fitsMass = cleanPacketSearchCandidate({
    ...baseCandidate,
    nutrition_per_100g: { ...baseCandidate.nutrition_per_100g, sodium_mg: 15000 },
  });
  assert.equal(fitsMass.nutrition_per_100g.sodium_mg, 15000);

  // Honest 5 kg pack: calories far past the old flat 20000 cap.
  const big = cleanPacketSearchCandidate({
    exact_match: true,
    brand: 'Test',
    product_name: 'Rice Family Pack',
    pack_weight_g: 5000,
    serving_size_g: 5000,
    nutrition_per_100g: {
      calories_kcal: 450, protein_g: 10, carbs_g: 80, fat_g: 5,
      fiber_g: 2, sugar_g: 1, sodium_mg: 100, saturated_fat_g: 1,
    },
    nutrition_per_pack: {
      calories_kcal: 22500, protein_g: 500, carbs_g: 4000, fat_g: 250,
      fiber_g: 100, sugar_g: 50, sodium_mg: 5000, saturated_fat_g: 50,
    },
    source_name: 'Blinkit',
    source_url: 'https://blinkit.com/prn/test-rice/prid/2',
    confidence: 'high',
  });
  assert.ok(big, '5 kg pack candidate is not rejected by a flat calorie cap');
  assert.equal(big.nutrition_per_pack.calories_kcal, 22500);
  const merged = mergePacketSearchEstimate({
    food_name: 'Test Rice Family Pack',
    brand: 'Test',
    serving_description: '1 pack',
    needs_pack_weight: true,
    estimated_calories: 450,
    protein_g: 10,
    carbs_g: 80,
    fat_g: 5,
    confidence: 'medium',
    source_badges: ['front', 'unknown'],
  }, big, 'photo');
  assert.equal(merged.estimated_calories, 22500);
  assert.equal(merged.pack_weight_grams, 5000);

  // Estimate caps scale with known weight and keep old caps without it.
  assert.equal(estimateCapsForGrams(0).calories, 20000);
  assert.equal(estimateCapsForGrams(5000).calories, 47510);
  assert.ok(estimateCapsForGrams(5000).macro >= 4000);
  assert.equal(estimateCapsForGrams(5000).sodiumMg, 2000000);
  assert.match(serverSource, /estimateCapsForGrams\(Math\.max\(/);
  assert.doesNotMatch(serverSource, /numberValue\('estimated_calories', 20000\)/);
});

test('identity rescue duplicate key includes price and pack weight', () => {
  const identity = {
    brand: 'Kurkure', food_name: 'Kurkure Jowar Puffs',
    product_variant: 'Chatpata Masala', price_inr: 20, pack_weight_grams: 56.2,
  };
  assert.equal(identityRescueKey(identity), identityRescueKey({ ...identity }));
  assert.notEqual(
    identityRescueKey(identity),
    identityRescueKey({ ...identity, price_inr: 10 }),
    'another printed price is another SKU, not a duplicate',
  );
  assert.notEqual(
    identityRescueKey(identity),
    identityRescueKey({ ...identity, pack_weight_grams: 28 }),
    'another printed pack weight is another SKU, not a duplicate',
  );
  assert.notEqual(
    identityRescueKey(identity),
    identityRescueKey({ ...identity, price_inr: undefined }),
    'missing price never matches a printed price',
  );
  // Rescue reads printed pack weight and keys duplicates with it.
  assert.match(serverSource, /pack_weight_grams is only a clearly printed net pack weight/);
  assert.match(serverSource, /identityRescueKey\(identity\)/);
});

test('health voice search names Exa Google and Open Food Facts truthfully', () => {
  const models = {
    pollinationsModel: 'openai/gpt-6-luna', aiGatewayModel: 'qwen',
    geminiModel: 'gemini-3.5-flash-lite',
  };
  // No keys at all: Open Food Facts still searches, so branded
  // search is configured and names Open Food Facts, not null.
  const none = voicePacketSearchHealth(packetSearchHealth({ ...models }).sources);
  assert.equal(none.voiceLoggingBrandedSearch, true);
  assert.equal(none.voiceLoggingSearchProvider, 'open_food_facts');
  assert.deepEqual(none.voiceLoggingSearchSources, ['open_food_facts']);
  assert.equal(none.exaSearchConfigured, false);
  assert.equal(none.googleProgrammableSearchConfigured, false);

  // Exa key with no extraction model cannot run Exa search.
  const exaNoExtract = voicePacketSearchHealth(
    packetSearchHealth({ ...models, exaKey: 'k' }).sources,
  );
  assert.equal(exaNoExtract.exaSearchConfigured, false);
  assert.equal(exaNoExtract.voiceLoggingSearchProvider, 'open_food_facts');

  // Luna plus Exa: order is the search order, Exa then Open
  // Food Facts only, old Google keys ignored.
  const all = voicePacketSearchHealth(packetSearchHealth({
    ...models, pollinationsKey: 'k', exaKey: 'k',
    googleSearchKey: 'k', googleSearchCx: 'cx',
  }).sources);
  assert.deepEqual(all.voiceLoggingSearchProviders, [
    'exa_search', 'open_food_facts',
  ]);
  assert.equal(all.voiceLoggingSearchProvider, 'exa_search');
  assert.equal(all.exaSearchConfigured, true);
  assert.equal(all.googleProgrammableSearchConfigured, false);

  // Google keys never count.
  const googleNoCx = voicePacketSearchHealth(packetSearchHealth({
    ...models, pollinationsKey: 'k', googleSearchKey: 'k',
  }).sources);
  assert.equal(googleNoCx.googleProgrammableSearchConfigured, false);
  assert.deepEqual(googleNoCx.voiceLoggingSearchSources, ['open_food_facts']);

  assert.match(serverSource, /\.\.\.voicePacketSearchHealth\(packetHealth\.sources\)/);
  assert.doesNotMatch(serverSource, /voiceLoggingBrandedSearch: Boolean\(EXA_API_KEY\)/);
});

test('PDF maintain journey known, tiny gap percent capped, weigh in no dash, logo same', () => {
  assert.equal(signedJourneyPercent(80, 80, 80), 100, 'maintain at goal is known');
  assert.equal(signedJourneyPercent(80, 75, 80), 0, 'maintain away is known, not Unknown');
  assert.equal(signedJourneyPercent(80, 79.9, 79.9), 100);
  // Tiny gap: a 0.1 kg journey with a 5 kg move caps sane.
  assert.equal(signedJourneyPercent(80, 75, 79.9), 200);
  assert.equal(signedJourneyPercent(80, 85, 79.9), -200);
  assert.equal(signedJourneyPercent(80, 65, 70), 150, 'normal overshoot still reads over 100');
  assert.equal(signedJourneyPercent(0, 75, 70), null, 'missing numbers stay unknown');

  const range = { start: '2026-12-07', end: '2026-12-13' };
  const maintain = buildWeeklyReport({
    profile: {
      displayName: 'Test', goal: 'maintain', weight: 80,
      startWeight: 80, targetWeight: 80,
    },
    goals: { calories: 2000, protein: 100 },
    logs: [],
    weights: [{ date: '2026-12-08', weight: 80 }],
  }, range);
  const pdfText = makeReportPdf(maintain).toString('latin1');
  assert.match(pdfText, /100% of the way/);
  assert.match(pdfText, /Only one weigh in is synced/);
  assert.doesNotMatch(pdfText, /weigh-in/);
  assert.doesNotMatch(reportSource, /weigh-in/);
  // Same app logo XObject on the report, no stand in logo.
  assert.match(pdfText, /\/Logo Do/);
  assert.match(reportSource, /APP_LOGO_PDF/);
});
