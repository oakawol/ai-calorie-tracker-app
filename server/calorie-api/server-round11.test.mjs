import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  PreAuthGate, diaryPayloadText, groupMusicReactions, pinInsertAllowed,
  r2ReferenceNeedles, validPacketSearchItems,
} from './server-round11.mjs';

const serverSource = fs.readFileSync(new URL('./server.mjs', import.meta.url), 'utf8');
const fcmSource = fs.readFileSync(new URL('./fcm-upload.mjs', import.meta.url), 'utf8');
const weeklySource = fs.readFileSync(new URL('./send-weekly-reports.mjs', import.meta.url), 'utf8');
const musicSource = fs.readFileSync(new URL('./room-music.mjs', import.meta.url), 'utf8');
const weatherSource = fs.readFileSync(new URL('./weather.mjs', import.meta.url), 'utf8');

test('pre auth gate bounds global and per ip sockets', () => {
  const gate = new PreAuthGate(3, 2);
  const first = gate.tryAcquire('203.0.113.1');
  const second = gate.tryAcquire('203.0.113.1');
  assert.equal(typeof first, 'function');
  assert.equal(typeof second, 'function');
  assert.equal(gate.tryAcquire('203.0.113.1'), null);
  const third = gate.tryAcquire('203.0.113.2');
  assert.equal(typeof third, 'function');
  assert.equal(gate.tryAcquire('203.0.113.3'), null);
  first();
  first();
  const fourth = gate.tryAcquire('203.0.113.1');
  assert.equal(typeof fourth, 'function');
  second();
  third();
  fourth();
  assert.equal(gate.total, 0);
  assert.equal(gate.byIp.size, 0);
});

test('packet search items keep only usable source links', () => {
  const items = validPacketSearchItems([
    { link: 'https://example.com/pack', title: 'Pack' },
    { link: 'not a url', title: 'Bad' },
    { link: 'ftp://example.com/pack', title: 'Bad scheme' },
    { link: '', title: 'Empty' },
    { title: 'Missing' },
    null,
  ]);
  assert.deepEqual(items, [{ link: 'https://example.com/pack', title: 'Pack' }]);
  assert.deepEqual(validPacketSearchItems(null), []);
});

test('diary payload embeds stored json without changing it', () => {
  assert.equal(
    diaryPayloadText('{"meals":[1,2]}', 1234),
    '{"data":{"meals":[1,2]},"updatedAt":1234}',
  );
  assert.equal(diaryPayloadText(null, null), '{"data":null,"updatedAt":null}');
  assert.equal(diaryPayloadText('', undefined), '{"data":null,"updatedAt":null}');
});

test('pin insert stops new pins at the room limit', () => {
  assert.equal(pinInsertAllowed(199, false), true);
  assert.equal(pinInsertAllowed(200, false), false);
  assert.equal(pinInsertAllowed(250, false), false);
  assert.equal(pinInsertAllowed(250, true), true);
});

test('music reactions group by queue item in input order', () => {
  const grouped = groupMusicReactions([
    { queue_id: 'a', user_id: 'u1', emoji: '🔥' },
    { queue_id: 'b', user_id: 'u2', emoji: '❤️' },
    { queue_id: 'a', user_id: 'u3', emoji: '👍' },
  ]);
  assert.deepEqual(grouped.get('a'), [
    { userId: 'u1', emoji: '🔥' },
    { userId: 'u3', emoji: '👍' },
  ]);
  assert.deepEqual(grouped.get('b'), [{ userId: 'u2', emoji: '❤️' }]);
  assert.equal(groupMusicReactions(null).size, 0);
});

test('r2 reference needles use unique file names', () => {
  assert.deepEqual(
    r2ReferenceNeedles([
      'chat-images/room/original-abc.jpg',
      'chat-images/room/preview-abc.jpg',
      'chat-images/other/original-abc.jpg',
      '',
      null,
    ]),
    ['original-abc.jpg', 'preview-abc.jpg'],
  );
});

test('coach voice sockets are bounded before auth', () => {
  assert.match(serverSource, /coachVoicePreAuthGate\.tryAcquire\(ip\)/);
  assert.match(serverSource, /event\.token\.length > 512/);
});

test('packet extraction drops bad links before source mapping', () => {
  assert.match(serverSource, /const items = validPacketSearchItems\(rawItems\)/);
  assert.doesNotMatch(serverSource, /retailerItems/);
});

test('fcm env write is atomic', () => {
  assert.match(fcmSource, /fs\.writeFileSync\(tempEnv, env, \{ mode: 0o600 \}\)/);
  assert.match(fcmSource, /fs\.renameSync\(tempEnv, envFile\)/);
  assert.doesNotMatch(fcmSource, /fs\.writeFileSync\(envFile, env/);
});

test('link preview image replaces the old file only after success', () => {
  assert.match(serverSource, /args\.push\(tempPath\)/);
  assert.match(serverSource, /fs\.renameSync\(tempPath, targetPath\)/);
  assert.doesNotMatch(serverSource, /fs\.unlinkSync\(targetPath\)/);
});

test('diary get uses the stored json text', () => {
  assert.match(serverSource, /diaryPayloadText\(row\?\.json, row\?\.updated_at\)/);
  assert.doesNotMatch(serverSource, /data: row \? JSON\.parse\(row\.json\)/);
});

test('manifest and health caches avoid repeated heavy work', () => {
  assert.match(serverSource, /cached\.mtimeMs === stat\.mtimeMs && cached\.size === stat\.size/);
  assert.match(serverSource, /healthCache && now\(\) - healthCache\.at < 10000/);
  assert.doesNotMatch(serverSource, /healthCacheKey/);
});

test('music payload batches reaction reads', () => {
  assert.match(serverSource, /queue_id IN \(\$\{queueRows\.map/);
  assert.doesNotMatch(serverSource, /room_music_reactions WHERE room_id = \? AND queue_id = \? ORDER BY/);
});

test('r2 reference check prefilters image rows', () => {
  assert.match(serverSource, /r2ReferenceNeedles\(\[\.\.\.wanted\]\)/);
  assert.match(serverSource, /media_r2_image_json LIKE \?/);
});

test('room pin limit and read receipt change are wired', () => {
  assert.match(serverSource, /pinInsertAllowed\(pinCount, alreadyPinned\)/);
  assert.match(serverSource, /room_pin_limit/);
  assert.match(serverSource, /if \(readChanged\) \{\s+broadcastToRoom\(roomId, \{ type: 'read'/);
});

test('weekly report list does not preload every diary', () => {
  assert.match(weeklySource, /const users = db\.prepare\(`SELECT users\.id, users\.email, report_prefs\.last_sent_week,/);
  assert.equal((weeklySource.match(/diary\.json/g) || []).length, 1);
});

test('provider error bodies are cancelled', () => {
  // Thirteen since the Google Programmable route was removed:
  // Exa then Open Food Facts only, one fewer provider body.
  assert.ok((serverSource.match(/cancelProviderBody\(response\)/g) || []).length >= 13);
  assert.match(musicSource, /cancelProviderBody\(response\)/);
  assert.match(weatherSource, /cancelProviderBody\(response\)/);
});

test('room writes recheck session membership and fresh message state', () => {
  assert.match(serverSource, /freshPinRow/);
  assert.match(serverSource, /freshReactRow/);
  assert.match(serverSource, /freshEditRow/);
  assert.match(serverSource, /addMusicSong\(room, member,[^)]*user\)/);
});
