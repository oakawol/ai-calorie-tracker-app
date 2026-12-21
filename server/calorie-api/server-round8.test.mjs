import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  INVITE_CODE_ALPHABET, KeyedLock, MemoryRateLimiter, StatementCache,
  backupPathExcluded, foodSpriteEvictions, makeInviteCode, nicknameProblem,
} from './server-round8.mjs';
import { applyChatGameAction, createChatGame, reopenChatGameForNewMember } from './chat-games.mjs';

const serverSource = fs.readFileSync(new URL('./server.mjs', import.meta.url), 'utf8');
const backupSource = fs.readFileSync(new URL('./backup.mjs', import.meta.url), 'utf8');

test('invite codes are long and use a safe alphabet', () => {
  for (let index = 0; index < 50; index += 1) {
    const code = makeInviteCode();
    assert.equal(code.length, 12);
    assert.ok([...code].every(char => INVITE_CODE_ALPHABET.includes(char)));
    assert.doesNotMatch(code, /[ILO01]/);
  }
  assert.match(serverSource, /room-join-failed-global/);
  assert.match(serverSource, /rateLimitExceeded\('room-join-failed-global'/);
});

test('keyed lock serializes one key and allows other keys', async () => {
  const lock = new KeyedLock();
  const order = [];
  const first = lock.run('a', async () => {
    await new Promise(resolve => setTimeout(resolve, 20));
    order.push('first');
  });
  const second = lock.run('a', async () => { order.push('second'); });
  const other = lock.run('b', async () => { order.push('other'); });
  await Promise.all([first, second, other]);
  assert.ok(order.indexOf('other') < order.indexOf('first'));
  assert.ok(order.indexOf('first') < order.indexOf('second'));
  assert.equal(lock.tails.size, 0);
});

test('statement cache is capped and skips pragma', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE sample (id INTEGER)');
  const cache = new StatementCache(db, 16);
  const one = cache.prepare('SELECT 1 AS value');
  assert.equal(cache.prepare('SELECT 1 AS value'), one);
  for (let index = 0; index < 40; index += 1) cache.prepare(`SELECT ${index} AS value_${index}`);
  assert.ok(cache.entries.size <= 16);
  const pragma = cache.prepare('PRAGMA table_info(sample)');
  assert.notEqual(cache.prepare('PRAGMA table_info(sample)'), pragma);
  cache.close();
});

test('memory rate limiter stays bounded and keeps hot buckets', () => {
  let at = 1000;
  const limiter = new MemoryRateLimiter(100, () => at);
  assert.equal(limiter.allow('hot', 2, 60000), true);
  assert.equal(limiter.allow('hot', 2, 60000), true);
  for (let index = 0; index < 300; index += 1) limiter.allow(`cold-${index}`, 5, 60000);
  assert.ok(limiter.buckets.size <= 100);
  assert.equal(limiter.allow('hot', 2, 60000), false);
  at += 60001;
  assert.equal(limiter.allow('hot', 2, 60000), true);
});

test('nickname duplicate and reserved names are blocked', () => {
  const members = [
    { user_id: 'a', nickname: 'Sam' },
    { user_id: 'b', nickname: '' },
  ];
  assert.equal(nicknameProblem(' everyone ', members, 'b'), 'reserved');
  assert.equal(nicknameProblem('sam', members, 'b'), 'duplicate');
  assert.equal(nicknameProblem('Sam', members, 'a'), null);
  assert.equal(nicknameProblem('', members, 'b'), null);
});

test('backup excludes upload parts temp and lens files', () => {
  assert.equal(backupPathExcluded('/data/chat-media/video-uploads'), true);
  assert.equal(backupPathExcluded('/data/chat-media/video-uploads/id/0001.part'), true);
  assert.equal(backupPathExcluded('/data/chat-media/lens-123e4567-e89b-12d3-a456-426614174000.png'), true);
  assert.equal(backupPathExcluded('/data/chat-media/photo.jpg.tmp-1-abcd'), true);
  assert.equal(backupPathExcluded('/data/chat-media/photo.jpg'), false);
  assert.match(backupSource, /freeBytes < neededBytes/);
  assert.match(backupSource, /finally \{[\s\S]*runRetention/);
});

test('food sprite eviction respects count and bytes', () => {
  const rows = [
    { key: 'a', bytes: 100, created_at: 1 },
    { key: 'b', bytes: 100, created_at: 2 },
    { key: 'c', bytes: 100, created_at: 3 },
  ];
  assert.deepEqual(foodSpriteEvictions(rows, 2, 1000, 'c').map(row => row.key), ['a']);
  assert.deepEqual(foodSpriteEvictions(rows, 10, 150, 'c').map(row => row.key), ['a', 'b']);
  assert.deepEqual(foodSpriteEvictions(rows, 10, 1000, 'c'), []);
});

test('declined game invite reopens for a new member only', () => {
  const invite = createChatGame({ gameType: 'dice', hostId: 'host', hostName: 'Host', at: 1000 });
  const declined = applyChatGameAction(invite, {
    userId: 'guest', userName: 'Guest', action: { type: 'decline', expectedVersion: 1 }, at: 2000, memberIds: ['host', 'guest'],
  });
  assert.equal(declined.status, 'declined');
  const reopened = reopenChatGameForNewMember(declined, 'new', ['host', 'guest', 'new'], 3000);
  assert.equal(reopened.status, 'invited');
  assert.equal(reopened.version, declined.version + 1);
  assert.equal(reopenChatGameForNewMember(declined, 'guest', ['host', 'guest'], 3000), null);
  assert.equal(reopenChatGameForNewMember(declined, 'new', ['host', 'new'], declined.expiresAt + 1), null);
  const cancelled = applyChatGameAction(invite, {
    userId: 'host', userName: 'Host', action: { type: 'cancel', expectedVersion: 1 }, at: 2000, memberIds: ['host', 'guest'],
  });
  assert.equal(reopenChatGameForNewMember(cancelled, 'new', ['host', 'new'], 3000), null);
});

test('round eight server wiring stays present', () => {
  assert.match(serverSource, /level: 3/);
  assert.match(serverSource, /profilePhotoLock\.run/);
  assert.match(serverSource, /r2KeyLock\.runMany\(forwardKeys/);
  assert.match(serverSource, /mediaFinishStillValid/);
  assert.match(serverSource, /finishResult\.changes/);
  assert.match(serverSource, /sweepLensStash/);
  assert.match(serverSource, /sweepRestartLensFiles/);
  assert.match(serverSource, /state = 'processing' AND updated_at <=/);
  assert.match(serverSource, /FOOD_SPRITE_ACTIVE_MAX/);
  assert.match(serverSource, /foodSpriteEvictions/);
  assert.match(serverSource, /refundTranscriptOnce/);
  assert.match(serverSource, /duplicateNow/);
  assert.match(serverSource, /albumStatesForRoom/);
  assert.match(serverSource, /avatarMapForMembers/);
  assert.match(serverSource, /new StatementCache/);
  assert.match(serverSource, /new MemoryRateLimiter/);
  assert.doesNotMatch(serverSource, /padEnd\(6, '7'\)/);
});
