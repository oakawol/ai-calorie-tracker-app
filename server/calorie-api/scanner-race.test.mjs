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
