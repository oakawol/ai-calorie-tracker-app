import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { apnsCollapseId, apnsDeliveredPayload, apnsPayload } from './push.mjs';
import { repairStaleMusicState } from './room-music.mjs';
import { mentionIds } from './server-round5.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pushSource = fs.readFileSync(path.join(here, 'push.mjs'), 'utf8');

test('round43 stale music walks elapsed time through the queue', () => {
  const landed = repairStaleMusicState(
    { currentQueueId: 'a', status: 'playing', positionMs: 0, updatedAt: 0, hostUserId: 'me', durationMs: 60000 },
    ['a', 'b', 'c'],
    150000,
    true,
    { a: 60000, b: 60000, c: 90000 },
  );
  assert.equal(landed.changed, true);
  assert.equal(landed.state.currentQueueId, 'c');
  assert.equal(landed.state.status, 'playing');
  assert.equal(landed.state.positionMs, 30000);
  assert.equal(landed.state.durationMs, 90000);
  assert.equal(landed.state.updatedAt, 150000);
});

test('round43 stale music goes idle when the queue played out', () => {
  const done = repairStaleMusicState(
    { currentQueueId: 'a', status: 'playing', positionMs: 10000, updatedAt: 0, hostUserId: 'me', durationMs: 60000 },
    ['a', 'b'],
    200000,
    false,
    { a: 60000, b: 60000 },
  );
  assert.equal(done.state.currentQueueId, null);
  assert.equal(done.state.status, 'idle');
  assert.equal(done.state.positionMs, 0);
  assert.equal(done.state.durationMs, 0);
});

test('round43 stale music unknown lengths stop safely', () => {
  const unknownNext = repairStaleMusicState(
    { currentQueueId: 'a', status: 'playing', positionMs: 0, updatedAt: 0, hostUserId: 'me', durationMs: 60000 },
    ['a', 'b', 'c'],
    70000,
    true,
    { a: 60000, b: 0, c: 60000 },
  );
  assert.equal(unknownNext.state.currentQueueId, 'b');
  assert.equal(unknownNext.state.status, 'playing');
  assert.equal(unknownNext.state.positionMs, 10000);
  assert.equal(unknownNext.state.durationMs, 0);

  const unknownCurrent = repairStaleMusicState(
    { currentQueueId: 'a', status: 'playing', positionMs: 0, updatedAt: 0, hostUserId: 'me', durationMs: 0 },
    ['a', 'b'],
    3 * 60 * 60 * 1000,
    false,
    { a: 0, b: 60000 },
  );
  assert.equal(unknownCurrent.state.currentQueueId, null);
  assert.equal(unknownCurrent.state.status, 'idle');
});

test('round43 mention unicode and punycode bare domains stay quiet', () => {
  const members = [
    { user_id: 'me', display_name: 'Me', nickname: null },
    { user_id: 'a', display_name: 'Aviral', nickname: null },
    { user_id: 'b', display_name: 'Sam', nickname: null },
  ];
  for (const text of [
    'see münchen.de/@Aviral',
    'see xn--mnchen-3ya.de/@Aviral',
    'see example.xn--p1ai/@everyone',
    'see пример.рф/@Sam',
    'see भारत.भारत/@Aviral',
    'see example.भारत/@everyone',
  ]) {
    assert.deepEqual(mentionIds(text, members, 'me'), [], text);
  }
  assert.deepEqual(mentionIds('भारत.भारत/@Sam hi @Aviral', members, 'me'), ['a']);
  assert.deepEqual(mentionIds('example.xn--p1ai/path hi @everyone', members, 'me'), ['a', 'b']);
});

test('round43 apns delivered wake collapses per room', () => {
  const wake = apnsDeliveredPayload({
    ackRoomId: 'room-1',
    ackMessageId: 'message-1',
    ackCreatedAt: 123456,
    ackSeq: 7,
    data: {},
  });
  assert.equal(apnsCollapseId(wake), 'chat-delivered-room-1');
  assert.equal(apnsCollapseId(apnsPayload({
    title: 'Room',
    body: 'Friend: Hello',
    data: { roomId: 'room-1', messageId: 'message-1', createdAt: 123456 },
  })), undefined);
  assert.equal(apnsCollapseId({ type: 'chat_delivered', roomId: 'bad room id' }), undefined);
  assert.match(pushSource, /'apns-collapse-id': collapseId/);
});
