import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { containsInlinePhoto } from './server-guards.mjs';
import { cleanPacketSearchCandidate, mergePacketSearchEstimate } from './packet-search.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');

test('round46 inline photo check keeps spaced forms', () => {
  assert.equal(containsInlinePhoto({ note: 'hello world' }), false);
  assert.equal(containsInlinePhoto({ note: ' data: image/png; base64 , abc' }), true);
  assert.equal(containsInlinePhoto({ note: 'data:image/png;base64,abc' }), true);
});

test('round46 failed otp refund and voice raw params are wired', () => {
  assert.match(serverSource, /refundRateBuckets\(\[`otp-ip:/);
  assert.match(serverSource, /voiceNote/);
  assert.match(serverSource, /waveform_json/);
  assert.match(serverSource, /queueFinishRoomAudio\(row, sourcePath, waveform, \{ voiceNote \}\)/);
});

test('round46 photo deadline returns honest unknown', () => {
  assert.match(serverSource, /if \(exactLowEstimate\) return exactLowEstimate;\s+if \(unknownEstimate && notFoodVotes === 0\) return unknownEstimate;/);
});

test('round46 merge marks missing fiber and rejects unproven printed core', () => {
  const candidate = cleanPacketSearchCandidate({
    exact_match: true,
    brand: 'Kurkure',
    product_name: 'Masala Munch',
    variant: 'Masala Munch',
    price_inr: 20,
    claims: [],
    pack_weight_g: 56.2,
    serving_size_g: 28.1,
    nutrition_per_100g: { calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5, sugar_g: 3.4 },
    nutrition_per_pack: { calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16, sugar_g: 1.9 },
    source_name: 'Blinkit',
    source_url: 'https://blinkit.com/prn/x/prid/1',
    confidence: 'high',
  }, [{ title: 'blinkit.com' }]);
  const estimate = {
    food_type: 'packet',
    food_name: 'Kurkure Masala Munch',
    brand: 'Kurkure',
    product_variant: 'Masala Munch',
    price_inr: 20,
    serving_description: '1 pack',
    needs_pack_weight: true,
    estimated_calories: 104,
    protein_g: 1,
    carbs_g: 12,
    fat_g: 6,
    confidence: 'medium',
  };
  assert.deepEqual(mergePacketSearchEstimate(estimate, candidate, 'voice').unknown_nutrients, ['fiber']);
  const contradictory = mergePacketSearchEstimate({
    ...estimate,
    food_type: 'back_label',
    estimated_calories: 100,
    protein_g: 3.8,
    carbs_g: 33.3,
    fat_g: 16,
    source_badges: ['back_label'],
  }, candidate, 'photo');
  assert.equal(contradictory.needs_pack_weight, true);
  assert.equal(contradictory.source_badges.includes('web_search'), false);
});
