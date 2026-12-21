import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  cleanPacketSearchCandidate,
  normalizePacketText,
  openFoodFactsCandidate,
  packetCandidateWithSourceEvidence,
  packetIdentityMatches,
  packetTextIncludes,
  pickOpenFoodFactsCandidate,
} from './packet-search.mjs';
import {
  apnsDeliveredPayload,
  apnsPayload,
  fcmDeliveredPayload,
  fcmPayload,
  sendPushMessages,
} from './push.mjs';
import { identityRescueKey } from './server-round23.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');

const roomId = '11111111-2222-4333-8444-555555555555';
const normalMessage = {
  to: 'native-token-value',
  platform: 'android',
  tokenType: 'native',
  title: 'Room',
  body: 'Friend: Hello',
  ttl: 3600,
  badge: 2,
  channelId: 'oakawol-chat',
  categoryId: 'oakawol-chat',
  data: { url: '/chat', roomId, messageId: 'message-1', createdAt: 123456, seq: 42 },
};

test('round 25 normal push delivered ack carries exact seq everywhere', async () => {
  // Android visible data and the silent wake both carry seq.
  const fcm = fcmPayload(normalMessage);
  assert.equal(fcm.message.data.seq, '42');
  const wake = fcmDeliveredPayload(normalMessage);
  assert.equal(wake.message.notification, undefined);
  assert.equal(wake.message.data.seq, '42');
  assert.equal(wake.message.data.createdAt, '123456');
  // iOS visible alert carries seq in data and the silent wake
  // shape carries it too.
  const apns = apnsPayload({ ...normalMessage, platform: 'ios' });
  assert.equal(apns.seq, '42');
  assert.equal(apns.roomId, roomId);
  const apnsWake = apnsDeliveredPayload({ ...normalMessage, platform: 'ios' });
  assert.equal(apnsWake.seq, '42');
  assert.equal(apnsWake.aps.alert, undefined);
  // A caller that only sets ackSeq still lands seq in normal
  // visible data, and a bad seq never lands at all.
  const ackOnlySeq = fcmPayload({
    ...normalMessage,
    ackSeq: 43,
    data: { url: '/chat', roomId, messageId: 'message-2', createdAt: 123457 },
  });
  assert.equal(ackOnlySeq.message.data.seq, '43');
  const badSeq = fcmDeliveredPayload({ ...normalMessage, data: { ...normalMessage.data, seq: 0 } });
  assert.equal(badSeq.message.data.seq, undefined);
  // Expo normal alert keeps seq inside data for the background
  // ack task and never leaks ack fields at the top level.
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({ data: [{ status: 'ok', id: 'ticket-1' }] }) };
  };
  const result = await sendPushMessages([{
    ...normalMessage,
    to: 'ExponentPushToken[abc]',
    tokenType: 'expo',
    ackRoomId: roomId,
    ackMessageId: 'message-1',
    ackCreatedAt: 123456,
    ackSeq: 42,
  }], { config: { expo: true, fcm: null, apns: null }, fetchImpl });
  assert.equal(result.accepted, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0].data.seq, 42);
  assert.equal(sent[0][0].data.roomId, roomId);
  assert.equal(sent[0][0].ackSeq, undefined);
  assert.equal(sent[0][0].ackRoomId, undefined);
  assert.equal(sent[0][0]._contentAvailable, true);
  // Server wiring: room push and game push both send exact seq.
  assert.match(serverSource, /ackCreatedAt: message\.createdAt \|\| message\.created_at \|\| now\(\), ackSeq/);
  assert.match(serverSource, /createdAt: message\.createdAt \|\| message\.created_at \|\| now\(\), seq: ackSeq/);
  assert.match(serverSource, /SELECT rowid AS seq, created_at FROM room_messages WHERE id = \? AND room_id = \?/);
});

test('round 25 secret push strips seq from visible and keeps it on the silent wake', async () => {
  const secret = {
    ...normalMessage,
    title: 'Private room',
    body: 'Friend: private text',
    categoryId: 'oakawol-health',
    channelId: 'oakawol-steps',
    ackRoomId: roomId,
    ackMessageId: 'message-1',
    ackCreatedAt: 123456,
    ackSeq: 42,
    data: {
      url: '/chat', type: 'secret_steps', secret: true,
      roomId, messageId: 'message-1', createdAt: 123456, seq: 42,
    },
  };
  const fcm = fcmPayload(secret);
  assert.equal(fcm.message.notification.title, 'Check your steps.');
  assert.deepEqual(fcm.message.data, {
    channelId: 'oakawol-steps',
    categoryId: 'oakawol-health',
    url: '/',
    type: 'secret_steps',
    secret: 'true',
  });
  const apns = apnsPayload({ ...secret, platform: 'ios' });
  assert.equal(apns.seq, undefined);
  assert.equal(apns.roomId, undefined);
  assert.equal(apns.createdAt, undefined);
  // The separate silent wakes still carry exact seq so the
  // double tick lands on that one message.
  assert.equal(fcmDeliveredPayload(secret).message.data.seq, '42');
  assert.equal(apnsDeliveredPayload({ ...secret, platform: 'ios' }).seq, '42');
  // Expo secret alert is stripped the same way.
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({ data: [{ status: 'ok', id: 'ticket-2' }] }) };
  };
  await sendPushMessages([{ ...secret, to: 'ExponentPushToken[abc]', tokenType: 'expo' }],
    { config: { expo: true, fcm: null, apns: null }, fetchImpl });
  assert.deepEqual(sent[0][0].data, { url: '/', type: 'secret_steps', secret: true });
  assert.equal(sent[0][0].title, 'Check your steps.');
  assert.equal(sent[0][0].ackSeq, undefined);
  assert.equal(JSON.stringify(sent[0][0]).includes('42'), false);
});

const offProduct = {
  code: '12345678',
  brands: "Haldiram's",
  product_name: 'Aloo Bhujia Classic',
  quantity: '42 g',
  labels_tags: ['en:no-palm-oil', 'en:made-in-india', 'en:some-unknown-label'],
  nutriments: {
    'energy-kcal_100g': 500,
    proteins_100g: 10,
    carbohydrates_100g: 50,
    fat_100g: 30,
    sodium_100g: 0.4,
  },
};

test('round 25 open food facts controlled labels prove claims and unknown stays unknown', () => {
  const candidate = openFoodFactsCandidate(offProduct);
  assert.ok(candidate);
  // Only the controlled label becomes a claim. Origin and
  // unknown labels never invent one.
  assert.deepEqual(candidate.claims, ['No palm oil']);
  assert.equal(candidate.variant, undefined);
  const estimate = {
    brand: 'Haldiram',
    food_name: "Haldiram's Aloo Bhujia",
    product_variant: 'Classic',
    claims: ['Made with No Palm Oil'],
    price_inr: 10,
  };
  // Variant phrase stands in the product name and claim
  // comes from the controlled label and possessive brand
  // folds. A known price beside an unknown candidate price
  // still needs printed size proof.
  assert.equal(packetIdentityMatches(estimate, candidate), false);
  assert.equal(packetIdentityMatches(
    { ...estimate, pack_weight_grams: 42 }, candidate,
  ), true);
  // A printed claim no controlled label proves is not exact.
  assert.equal(packetIdentityMatches(
    { ...estimate, claims: ['No preservatives'] }, candidate,
  ), false);
  // A known variant the name does not carry is not exact, and
  // a variant inside a longer word is not the variant.
  assert.equal(packetIdentityMatches(
    { ...estimate, product_variant: 'Spicy' }, candidate,
  ), false);
  const classical = openFoodFactsCandidate({ ...offProduct, product_name: 'Aloo Bhujia Classical' });
  assert.equal(packetIdentityMatches(estimate, classical), false);
  // The human labels string counts only as a whole controlled
  // phrase, never as free text.
  const labelled = openFoodFactsCandidate({
    ...offProduct,
    labels_tags: [],
    labels: 'No palm oil, Made in India, Tastes great',
  });
  assert.deepEqual(labelled.claims, ['No palm oil']);
  const freeText = openFoodFactsCandidate({
    ...offProduct,
    labels_tags: [],
    labels: 'Not no palm oil style snack',
  });
  assert.deepEqual(freeText.claims, []);
  // Server asks Open Food Facts for the label fields.
  assert.match(serverSource, /countries_tags,labels_tags,labels/);
});

test('round 25 open food facts known claims and variants conflict, unknown does not', () => {
  const base = {
    brand: 'Acme',
    product_name: 'Roasted Makhana',
    pack_weight_g: 56,
    nutrition_per_100g: { calories_kcal: 500, protein_g: 10, carbs_g: 60, fat_g: 20 },
  };
  const noPalm = { ...base, claims: ['No palm oil'] };
  const sugarFree = { ...base, claims: ['Sugar free'] };
  const unknown = { ...base, claims: [] };
  // Two different known claim sets are two SKUs.
  assert.equal(pickOpenFoodFactsCandidate([noPalm, sugarFree]).conflict, true);
  // Unknown beside known is incomplete only. Known wins.
  const picked = pickOpenFoodFactsCandidate([unknown, noPalm]);
  assert.equal(picked.conflict, false);
  assert.equal(picked.candidate, noPalm);
  // A subset claim set is an incomplete duplicate, superset wins.
  const superset = { ...base, claims: ['No palm oil', 'Baked not fried'] };
  assert.equal(pickOpenFoodFactsCandidate([noPalm, superset]).candidate, superset);
  // Different known variants conflict.
  assert.equal(pickOpenFoodFactsCandidate([
    { ...base, variant: 'Peri Peri' },
    { ...base, variant: 'Cheese' },
  ]).conflict, true);
});

test('round 25 claim negation and word boundary never prove a claim', () => {
  const estimate = {
    brand: 'Acme',
    food_name: 'Acme Chips',
    claims: ['Sugar free'],
    price_inr: 10,
  };
  const candidate = {
    brand: 'Acme',
    product_name: 'Chips',
    claims: [],
    price_inr: 10,
    pack_weight_g: 50,
  };
  // Negated text is the opposite claim.
  assert.equal(packetIdentityMatches(estimate,
    { ...candidate, product_name: 'Not Sugar Free Chips' }), false);
  assert.equal(packetIdentityMatches(estimate,
    { ...candidate, claims: ['Not sugar free'] }), false);
  // A longer word containing the phrase is not the claim.
  assert.equal(packetIdentityMatches(estimate,
    { ...candidate, product_name: 'Sugar Freely Chips' }), false);
  // The exact phrase on word boundaries still proves it.
  assert.equal(packetIdentityMatches(estimate,
    { ...candidate, product_name: 'Sugar Free Chips' }), true);
  // No added sugar never proves an added sugar claim, and a
  // claim with its own negation still matches exactly.
  assert.equal(packetIdentityMatches(
    { ...estimate, claims: ['Added sugar'] },
    { ...candidate, claims: ['No added sugar'] },
  ), false);
  assert.equal(packetIdentityMatches(
    { ...estimate, claims: ['Baked not fried'] },
    { ...candidate, claims: ['Baked Not Fried!'] },
  ), true);
  // Source evidence text follows the same rule.
  const evidenced = packetCandidateWithSourceEvidence({
    brand: 'Acme',
    product_name: 'Chips',
    price_inr: 10,
    pack_weight_g: 50,
    claims: [],
    nutrition_per_100g: { calories_kcal: 500, protein_g: 10, carbs_g: 60, fat_g: 20 },
    source_url: 'https://blinkit.com/prn/example',
  }, [{
    title: 'Acme Chips 50 g Rs 10',
    link: 'https://blinkit.com/prn/example',
    snippet: 'Not sugar free. Nutrition 500 10 60 20 per 100g.',
  }], estimate);
  assert.equal(evidenced, null);
  assert.equal(packetTextIncludes('Aloo Bhujia Classic', 'Classic'), true);
  assert.equal(packetTextIncludes('Aloo Bhujia Classical', 'Classic'), false);
});

test('round 25 possessive brand equivalence holds every way the logo is read', () => {
  for (const form of ["Haldiram's", 'Haldiram’s', 'Haldirams', 'Haldiram', 'Haldiram s']) {
    assert.equal(normalizePacketText(form), 'haldiram', form);
  }
  assert.equal(normalizePacketText("Lay's"), normalizePacketText('Lays'));
  assert.equal(normalizePacketText("Lay's"), normalizePacketText('Lay'));
  const estimate = {
    brand: "Haldiram's",
    food_name: "Haldiram's Aloo Bhujia",
    product_variant: 'Classic',
    claims: ['No palm oil'],
    price_inr: 10,
  };
  for (const brand of ['Haldirams', 'Haldiram', "Haldiram's"]) {
    assert.equal(packetIdentityMatches(estimate, {
      brand,
      product_name: 'Aloo Bhujia',
      variant: 'Classic',
      claims: ['No Palm-Oil!'],
      price_inr: 10,
      pack_weight_g: 42,
    }), true, brand);
  }
  // A different brand that merely contains the name still fails.
  assert.equal(packetIdentityMatches(estimate, {
    brand: 'Fakehaldiram',
    product_name: 'Aloo Bhujia',
    variant: 'Classic',
    claims: ['No palm oil'],
    price_inr: 10,
    pack_weight_g: 42,
  }), false);
  // Rescue dedupe folds the possessive the same way.
  assert.equal(
    identityRescueKey(estimate),
    identityRescueKey({ ...estimate, brand: 'Haldiram', food_name: 'Haldiram Aloo Bhujia' }),
  );
  // The manufacturer domain carries the possessive form.
  const manufacturer = cleanPacketSearchCandidate({
    exact_match: true,
    brand: "Haldiram's",
    product_name: 'Aloo Bhujia',
    variant: 'Classic',
    price_inr: 10,
    pack_weight_g: 42,
    nutrition_per_100g: { calories_kcal: 500, protein_g: 10, carbs_g: 50, fat_g: 30 },
    source_name: 'Haldirams',
    source_url: 'https://www.haldirams.com/aloo-bhujia',
    confidence: 'high',
  });
  assert.ok(manufacturer);
  const fake = cleanPacketSearchCandidate({
    exact_match: true,
    brand: "Haldiram's",
    product_name: 'Aloo Bhujia',
    variant: 'Classic',
    price_inr: 10,
    pack_weight_g: 42,
    nutrition_per_100g: { calories_kcal: 500, protein_g: 10, carbs_g: 50, fat_g: 30 },
    source_name: 'Fake',
    source_url: 'https://fakehaldirams.com/aloo-bhujia',
    confidence: 'high',
  });
  assert.equal(fake, null);
});

test('round 25 logo brand luna first search once exa then off only stays', () => {
  // Brand is the maker logo printed on the pack.
  assert.match(serverSource, /The brand is the maker logo or maker name printed on the pack/);
  // Luna extraction stays first in the packet search chain.
  const extraction = serverSource.slice(serverSource.indexOf('const extractionAttempts'));
  assert.ok(extraction.indexOf("provider: 'pollinations'")
    < extraction.indexOf("provider: 'vercel'"));
  assert.ok(extraction.indexOf("provider: 'pollinations'")
    < extraction.indexOf("provider: 'gemini'"));
  // One packet search per scan.
  assert.match(serverSource, /Packet search once per scan/);
  assert.match(serverSource, /context\.packetSearchOnce = \{ promise \}/);
  // Settled order: Exa first, then Open Food Facts only. No
  // Google Programmable route runs, even with old keys set.
  assert.doesNotMatch(serverSource, /googleProgrammablePacketSearch|GOOGLE_SEARCH_API_KEY|google_programmable/);
  assert.match(serverSource, /Exa first, then Open Food/);
});
