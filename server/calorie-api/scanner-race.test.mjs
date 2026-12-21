import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { startAttemptRace } from './scanner-race.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('race settlements arrive in completion order and loser aborts', async () => {
  const signals = {};
  const attempts = [{ provider: 'pollinations' }, { provider: 'gemini' }];
  const race = startAttemptRace(attempts, async (attempt, signal) => {
    signals[attempt.provider] = signal;
    if (attempt.provider === 'gemini') {
      await delay(5);
      return { food_name: 'Dal roti' };
    }
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 5000);
      signal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('aborted')); }, { once: true });
    });
    return { food_name: 'Slow' };
  });
  const first = await race.next();
  assert.equal(first.attempt.provider, 'gemini');
  assert.equal(first.estimate.food_name, 'Dal roti');
  const aborted = race.abortOthers(first.attempt);
  assert.deepEqual(aborted.map(item => item.provider), ['pollinations']);
  assert.equal(signals.pollinations.aborted, true);
  assert.equal(signals.gemini.aborted, false);
  assert.equal(race.pendingCount, 0);
});

test('race first failure does not end the race', async () => {
  const attempts = [{ provider: 'pollinations' }, { provider: 'gemini' }];
  const race = startAttemptRace(attempts, async attempt => {
    if (attempt.provider === 'pollinations') throw new Error('down');
    await delay(5);
    return { food_name: 'Thali' };
  });
  const first = await race.next();
  assert.equal(first.attempt.provider, 'pollinations');
  assert.ok(first.error);
  const second = await race.next();
  assert.equal(second.attempt.provider, 'gemini');
  assert.equal(second.estimate.food_name, 'Thali');
  assert.equal(await race.next(), null);
});

test('photo scan races Luna and Gemini with search once rules kept', () => {
  assert.match(serverSource, /lunaAttempt && geminiAttempt \? \[\[lunaAttempt, geminiAttempt\]\]/);
  assert.match(serverSource, /meal scan race winner provider=/);
  assert.match(serverSource, /raceSignal/);
  assert.match(serverSource, /Packet search still\s+\/\/ runs once per scan inside enrich, a home meal still never\s+\/\/ searches, and an unknown pack still returns unknown\./);
  // Identity fast lane races the same pair.
  const identity = serverSource.slice(
    serverSource.indexOf('async function photoIdentity'),
    serverSource.indexOf('async function packetIdentityRescue'),
  );
  assert.match(identity, /\[\[lunaAttempt, geminiAttempt\]\]/);
  assert.match(identity, /race\.abortOthers\(attempt\)/);
});

test('refinement keeps Luna pending after Gemini and timeout aborts only Luna', async () => {
  const signals = {};
  const attempts = [{ provider: 'pollinations' }, { provider: 'gemini' }];
  const race = startAttemptRace(attempts, async (attempt, signal) => {
    signals[attempt.provider] = signal;
    if (attempt.provider === 'gemini') {
      await delay(5);
      return { food_name: 'Dal roti', estimated_calories: 420 };
    }
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 5000);
      signal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('aborted')); }, { once: true });
    });
    return { food_name: 'Dal roti', estimated_calories: 667 };
  });
  const first = await race.next();
  assert.equal(first.attempt.provider, 'gemini');
  assert.deepEqual(race.pendingAttempts().map(item => item.provider), ['pollinations']);
  assert.equal(signals.pollinations.aborted, false);
  const secondPromise = race.next();
  assert.equal(race.abortAttempt(attempts[0]), true);
  assert.equal(signals.pollinations.aborted, true);
  const second = await secondPromise;
  assert.equal(second.attempt.provider, 'pollinations');
  assert.ok(second.error);
});

test('background refinement route and exact pack guard are wired', () => {
  assert.match(serverSource, /meal scan refinement started/);
  assert.match(serverSource, /meal scan refinement done provider=pollinations/);
  assert.match(serverSource, /\/scanner\/photo\/refinement/);
  assert.match(serverSource, /backgroundRefine: body\.backgroundRefine === true && kind === 'photo'/);
  assert.match(serverSource, /fastType === 'home_meal' \|\| fastType === 'mixed'/);
  assert.match(serverSource, /cleaned\.food_type !== fastType/);
  assert.match(serverSource, /record\.userId !== user\.id/);
});

test('a delayed reader gets already settled providers in completion order', async () => {
  const slow = Promise.withResolvers();
  const fast = Promise.withResolvers();
  const race = startAttemptRace([slow, fast], attempt => attempt.promise);
  await new Promise(resolve => setImmediate(resolve));
  fast.resolve('first');
  slow.resolve('second');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await race.next()).estimate, 'first');
  assert.equal((await race.next()).estimate, 'second');
  assert.equal(await race.next(), null);
});

test('refinement timeout releases a waiting reader even when the provider ignores abort', async () => {
  const provider = Promise.withResolvers();
  const race = startAttemptRace(['luna'], () => provider.promise);
  const waiting = race.next();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(race.abortAttempt('luna'), true);
  assert.equal(race.pendingCount, 0);
  const result = await Promise.race([waiting, new Promise(resolve => setImmediate(resolve, null))]);
  assert.equal(result?.attempt, 'luna');
  assert.match(result.error.message, /timeout/);
  provider.resolve('too late');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(await race.next(), null);
});

test('concurrent reads consume each attempt once and finish when exhausted', async () => {
  const race = startAttemptRace(['a', 'b'], attempt => attempt);
  const results = await Promise.all([race.next(), race.next(), race.next()]);
  assert.deepEqual(results.map(result => result?.estimate), ['a', 'b', undefined]);
});

test('abortAll releases outstanding readers without reporting losers as results', async () => {
  const race = startAttemptRace(['a', 'b'], () => new Promise(() => {}));
  const waiting = race.next();
  assert.deepEqual(race.abortAll(), ['a', 'b']);
  assert.equal(await Promise.race([waiting, new Promise(resolve => setImmediate(resolve, 'stuck'))]), null);
});
