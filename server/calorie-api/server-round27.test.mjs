import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { APP_LOGO_PDF } from './app-logo.mjs';
import { EMAIL_LOGO_URL, loginCodeEmailHtml, weeklyReportEmailHtml } from './email-template.mjs';
import {
  canonicalPacketClaim,
  cleanPacketSearchCandidate,
  mergePacketSearchEstimate,
  openFoodFactsCandidate,
  packetCandidateWithSourceEvidence,
  packetIdentityMatches,
} from './packet-search.mjs';
import { identityRescueKey } from './server-round23.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');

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

test('round27 server front merge known pack weight mismatch never merges', () => {
  // A known front weight is identity. Another weight pack is
  // another SKU in photo and voice flows alike.
  for (const kind of ['photo', 'voice', 'packet', 'label']) {
    assert.equal(mergePacketSearchEstimate(
      estimate({ pack_weight_grams: 50, needs_pack_weight: false }),
      candidate(), kind,
    ), null, kind);
    assert.equal(mergePacketSearchEstimate(
      estimate({ pack_weight_grams: 50 }),
      candidate(), kind,
    ), null, kind);
  }
  // A rounded front weight beside the precise searched weight
  // of the same SKU still merges, and an unknown weight merges.
  assert.ok(mergePacketSearchEstimate(
    estimate({ pack_weight_grams: 56, needs_pack_weight: false }),
    candidate(), 'photo',
  ));
  assert.ok(mergePacketSearchEstimate(estimate(), candidate(), 'photo'));
});

test('round27 server equivalent claims land on one canonical claim', () => {
  const same = [
    ['No palm oil', 'Palm oil free'],
    ['No palm oil', 'Free from palm oil'],
    ['No palm oil', 'Without palm oil'],
    ['No palm oil', 'Made with no palm oil'],
    ['No added sugar', 'Added sugar free'],
    ['No added sugar', 'Without added sugar'],
    ['No added sugar', 'Zero added sugar'],
    ['No added sugar', 'No sugar added'],
    ['Sugar free', 'No sugar'],
    ['Gluten free', 'No gluten'],
    ['No trans fat', 'Trans fat free'],
    ['No trans fat', '0% trans fat'],
    ['No preservatives', 'Preservative free'],
    ['No artificial flavours', 'Artificial flavor free'],
    ['Whole grain', 'Wholegrain'],
    ['High protein', 'High in protein'],
    ['High fiber', 'High fibre'],
    ['Baked not fried', 'Baked instead of fried'],
  ];
  for (const [left, right] of same) {
    assert.equal(canonicalPacketClaim(left), canonicalPacketClaim(right), `${left} / ${right}`);
    assert.equal(packetIdentityMatches(
      estimate({ claims: [left] }), candidate({ claims: [right] }),
    ), true, `${left} / ${right}`);
  }
  // No sugar is stronger than no added sugar. Neither proves
  // the other, and a negated claim never proves its opposite.
  assert.notEqual(canonicalPacketClaim('No sugar'), canonicalPacketClaim('No added sugar'));
  assert.equal(packetIdentityMatches(
    estimate({ claims: ['No sugar'] }), candidate({ claims: ['No added sugar'] }),
  ), false);
  assert.equal(packetIdentityMatches(
    estimate({ claims: ['No added sugar'] }), candidate({ claims: ['No sugar'] }),
  ), false);
  assert.equal(packetIdentityMatches(
    estimate({ claims: ['Sugar free'] }), candidate({ claims: ['Not sugar free'] }),
  ), false);
  // Equivalent claims are one rescue identity, so Luna search
  // is not spent a second time on a reworded claim.
  const identity = {
    brand: 'Kurkure', food_name: 'Kurkure Jowar Puffs Chatpata Masala',
    product_variant: 'Chatpata Masala', price_inr: 20, claims: ['No palm oil'],
  };
  assert.equal(
    identityRescueKey(identity),
    identityRescueKey({ ...identity, claims: ['Palm oil free'] }),
  );
});

test('round27 server trans fat and added sugar fill from search', () => {
  const found = candidate();
  assert.equal(found.nutrition_per_100g.trans_fat_g, 0.4);
  assert.equal(found.nutrition_per_100g.added_sugar_g, 2);
  const merged = mergePacketSearchEstimate(estimate(), found, 'photo');
  assert.equal(merged.trans_fat_g, 0.2);
  assert.equal(merged.added_sugar_g, 1.1);
  // Printed values win and search only fills the missing pair.
  const printed = mergePacketSearchEstimate({
    ...estimate({ needs_pack_weight: false }),
    pack_weight_grams: 56.2,
    serving_grams: 56.2,
    serving_description: '1 pack (56.2 g)',
    estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    fiber_g: 2, sugar_g: 1.9, sodium_mg: 362, saturated_fat_g: 3.5,
    source_badges: ['front', 'back_label'],
  }, found, 'packet');
  assert.equal(printed.trans_fat_g, 0.2);
  assert.equal(printed.added_sugar_g, 1.1);
  assert.equal(printed.estimated_calories, 292);
  // Impossible optional values stay unknown and never reject
  // the exact core candidate.
  const impossible = candidate({
    nutrition_per_100g: {
      ...candidateInput.nutrition_per_100g, trans_fat_g: 40, added_sugar_g: 20,
    },
  });
  assert.ok(impossible);
  assert.equal(impossible.nutrition_per_100g.trans_fat_g, undefined);
  assert.equal(impossible.nutrition_per_100g.added_sugar_g, undefined);
  // Unknown stays unknown, never a fake zero.
  const unknown = candidate({
    nutrition_per_100g: {
      calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4, sugar_g: 3.4,
    },
  });
  const mergedUnknown = mergePacketSearchEstimate(estimate(), unknown, 'photo');
  assert.equal(mergedUnknown.trans_fat_g, undefined);
  assert.equal(mergedUnknown.added_sugar_g, undefined);
});

test('round27 server ambiguous candidate weights need exactly one', () => {
  for (const weights of [[50, 56.2], [56, 56.2], [56.2, 56.2], [], [56], ['x'], '56.2']) {
    assert.equal(
      cleanPacketSearchCandidate({ ...candidateInput, candidate_weights_g: weights }),
      null, JSON.stringify(weights),
    );
  }
  assert.ok(candidate({ candidate_weights_g: [56.2] }));
});

test('round27 server open food facts trans added and claim dedupe', () => {
  const off = openFoodFactsCandidate({
    brands: 'Kurkure',
    product_name: 'Jowar Puffs Chatpata Masala',
    quantity: '56.2 g',
    labels_tags: ['en:no-palm-oil', 'en:palm-oil-free'],
    nutriments: {
      'energy-kcal_100g': 519, proteins_100g: 6.7, carbohydrates_100g: 59.2,
      fat_100g: 28.4, sugars_100g: 3.4, sodium_100g: 0.645,
      'saturated-fat_100g': 6.3, 'trans-fat_100g': 0.4, 'added-sugars_100g': 2,
    },
    url: 'https://world.openfoodfacts.org/product/123',
    code: '123',
  });
  assert.deepEqual(off.claims, ['No palm oil']);
  assert.equal(off.nutrition_per_100g.trans_fat_g, 0.4);
  assert.equal(off.nutrition_per_100g.added_sugar_g, 2);
});

test('round27 server source evidence prunes unsupported trans and added', () => {
  const raw = {
    ...candidateInput,
    nutrition_per_100g: { ...candidateInput.nutrition_per_100g, trans_fat_g: 0.7, added_sugar_g: 2.9 },
  };
  const item = {
    title: 'Kurkure Jowar Puffs Chatpata Masala 56.2 g Rs 20',
    snippet: 'No palm oil. Energy 519 kcal protein 6.7 carbs 59.2 fat 28.4 sugar 3.4',
    link: candidateInput.source_url,
  };
  const evidenced = packetCandidateWithSourceEvidence(raw, [item], estimate());
  assert.ok(evidenced);
  assert.equal(evidenced.nutrition_per_100g.trans_fat_g, undefined);
  assert.equal(evidenced.nutrition_per_100g.added_sugar_g, undefined);
});

test('round27 server Luna packet search once and unknown stays unknown', () => {
  // One search slot per scan, claimed before awaiting, and
  // Luna extraction is first in the extraction order.
  assert.match(serverSource, /packetSearchOnce: null/);
  assert.match(serverSource, /context\.packetSearchOnce = \{ promise \}/);
  const extraction = serverSource.slice(serverSource.indexOf('const extractionAttempts'));
  assert.ok(extraction.indexOf('pollinationsTextJson') < extraction.indexOf('vercelTextJson'));
  const packetSource = fs.readFileSync(path.join(here, 'packet-search.mjs'), 'utf8');
  assert.match(packetSource, /Omit unknown nutrients/);
});

test('round27 email logo hash pin with no logo change', () => {
  const icon = fs.readFileSync(path.join(here, '..', '..', 'assets', 'icon.png'));
  assert.equal(sha(icon), '6dcbdcf3aa511bf8ff6b74451a5ce48fcca8e8f5b1d1438a6866a72f78fbd3c0');
  assert.equal(APP_LOGO_PDF.source, 'assets/icon.png');
  assert.equal(APP_LOGO_PDF.sourceSha256, '6dcbdcf3aa511bf8ff6b74451a5ce48fcca8e8f5b1d1438a6866a72f78fbd3c0');
  assert.equal(APP_LOGO_PDF.derivativePngSha256, '800696800057f49eed25b23a644ebeaffd6c2781e9177387fba6590f57d73500');
  assert.equal(APP_LOGO_PDF.idatSha256, '4f15245bfe4bf8638700f2d8266e179b356372fca3b2a7f87e324f7a8f26c66c');
  assert.equal(sha(Buffer.from(APP_LOGO_PDF.idatBase64, 'base64')), APP_LOGO_PDF.idatSha256);
  assert.equal(APP_LOGO_PDF.width, 256);
  assert.equal(APP_LOGO_PDF.height, 256);
  assert.equal(EMAIL_LOGO_URL, 'https://oakawol.online/email-logo.png');
  assert.ok(loginCodeEmailHtml('123456').includes(`src="${EMAIL_LOGO_URL}"`));
  assert.ok(weeklyReportEmailHtml({
    name: 'Aviral',
    range: { start: '2026-12-14', end: '2026-12-20' },
    report: { meals: 35, loggedDays: 7, average: { calories: 2710, protein: 157 } },
    unsubscribe: 'https://oakawol.online/calorie-api/reports/unsubscribe?u=1&t=abc',
  }).includes(`src="${EMAIL_LOGO_URL}"`));
});
