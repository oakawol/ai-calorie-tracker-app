import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  CHAT_CONVERSATION_LIST_MAX, ChunkBuffer, ROOM_ALBUM_MAX,
  appendCappedText, backupRetentionDeletes, clampBackupRetentionDays, diaryEtag,
} from './server-round10.mjs';

const serverSource = fs.readFileSync(new URL('./server.mjs', import.meta.url), 'utf8');
const backupSource = fs.readFileSync(new URL('./backup.mjs', import.meta.url), 'utf8');
const pushSource = fs.readFileSync(new URL('./push.mjs', import.meta.url), 'utf8');

test('chunk buffer reads frames split at every boundary', () => {
  const frame = Buffer.concat([Buffer.from([0x81, 0xfe, 0x01, 0x00, 1, 2, 3, 4]), Buffer.alloc(256, 7), Buffer.from('next')]);
  for (let split = 1; split < 20; split += 1) {
    const buffer = new ChunkBuffer();
    buffer.push(frame.subarray(0, split));
    buffer.push(frame.subarray(split, 100));
    buffer.push(frame.subarray(100));
    assert.equal(buffer.length, frame.length);
    assert.deepEqual(buffer.head(14), frame.subarray(0, 14));
    const consumed = buffer.consume(8 + 256);
    assert.deepEqual(consumed, frame.subarray(0, 264));
    assert.equal(buffer.length, 4);
    assert.equal(buffer.consume(4).toString(), 'next');
    assert.equal(buffer.length, 0);
  }
});

test('chunk buffer keeps many small chunks without losing order', () => {
  const buffer = new ChunkBuffer();
  for (let index = 0; index < 1000; index += 1) buffer.push(Buffer.from([index % 251]));
  assert.equal(buffer.length, 1000);
  const all = buffer.consume(1000);
  assert.equal(all.length, 1000);
  assert.equal(all[999], 999 % 251);
  assert.equal(buffer.length, 0);
  assert.match(serverSource, /new ChunkBuffer\(\)/);
  assert.doesNotMatch(serverSource, /buffer = Buffer\.concat\(\[buffer, chunk\]\)/);
});

test('backup retention always keeps the newest archives', () => {
  const entries = [
    { name: 'calorie-api-20261201T000000Z.tar.gz', mtimeMs: 1000 },
    { name: 'calorie-api-20261201T000000Z.tar.gz.sha256', mtimeMs: 1000 },
    { name: 'calorie-api-20261202T000000Z.tar.gz', mtimeMs: 2000 },
    { name: 'calorie-api-20261202T000000Z.tar.gz.sha256', mtimeMs: 2000 },
    { name: 'calorie-api-20261203T000000Z.tar.gz', mtimeMs: 3000 },
    { name: 'calorie-api-20261204T000000Z.tar.gz', mtimeMs: 4000 },
    { name: 'calorie-api-20261205T000000Z.tar.gz', mtimeMs: 5000 },
    { name: 'other.tar.gz', mtimeMs: 1000 },
  ];
  assert.deepEqual(backupRetentionDeletes(entries, 10000, 3), [
    'calorie-api-20261201T000000Z.tar.gz',
    'calorie-api-20261201T000000Z.tar.gz.sha256',
    'calorie-api-20261202T000000Z.tar.gz',
    'calorie-api-20261202T000000Z.tar.gz.sha256',
  ]);
  assert.deepEqual(backupRetentionDeletes(entries, 1500, 0), [
    'calorie-api-20261201T000000Z.tar.gz',
    'calorie-api-20261201T000000Z.tar.gz.sha256',
  ]);
  assert.equal(clampBackupRetentionDays('bad'), 14);
  assert.equal(clampBackupRetentionDays(0), 1);
  assert.equal(clampBackupRetentionDays(-5), 1);
  assert.equal(clampBackupRetentionDays(9999), 365);
  assert.match(backupSource, /backupRetentionDeletes\(entries, cutoff\)/);
});

test('apns response text is capped', () => {
  assert.equal(appendCappedText('abc', 'defgh', 5), 'abcde');
  assert.equal(appendCappedText('abcde', 'fgh', 5), 'abcde');
  assert.match(pushSource, /appendCappedText\(responseBody, chunk\)/);
});

test('diary etag needs no content hash', () => {
  assert.equal(diaryEtag(123, 456), '"diary-123-456"');
  assert.equal(diaryEtag(0, 456), '"diary-empty"');
  assert.match(serverSource, /diaryVersionEtag\(meta\?\.updated_at\)/);
  assert.doesNotMatch(serverSource, /json_length/);
  assert.doesNotMatch(serverSource, /sha\(row\.json\)/);
});

test('round ten bounds and wiring stay present', () => {
  assert.equal(CHAT_CONVERSATION_LIST_MAX, 200);
  assert.equal(ROOM_ALBUM_MAX, 30);
  assert.match(serverSource, /LIMIT \?\) c/);
  assert.match(serverSource, /chat-conversation-create/);
  assert.match(serverSource, /room-profile/);
  assert.match(serverSource, /room-music-reset/);
  assert.match(serverSource, /room-music-host/);
  assert.match(serverSource, /membersByRoom/);
  assert.match(serverSource, /link_preview_json LIKE '%"status":"loading"%'/);
  assert.match(serverSource, /DELETE FROM otp_guesses WHERE email = \?/);
  assert.match(serverSource, /DELETE FROM expo_push_receipts WHERE token IN/);
  assert.match(serverSource, /response\.json\(\)\.catch/);
  assert.doesNotMatch(serverSource, /const data = await readProviderJson\(response/);
});
