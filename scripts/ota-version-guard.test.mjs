import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVersion, compareVersions, assertLiveOtaVersion } from './ota-version-guard.mjs';
const options = { baseUrl: 'https://example.test/updates', runtimeVersion: '1.0.0', channel: 'production', otaVersion: '1.6.171' };
const manifest = (version = '1.6.170', patch = {}) => ({ runtimeVersion: '1.0.0', metadata: { appVersion: version, channel: 'production' }, ...patch });
const json = value => new Response(JSON.stringify(value), { status: 200 });

test('version comparison rejects missing, malformed and unsafe integers', () => {
  for (const value of [null, '', '1.6', '1.6.9007199254740993', 'v1.6.1']) assert.equal(parseVersion(value), null);
  assert.equal(compareVersions('1.6.171', '1.6.170'), 1);
  assert.throws(() => compareVersions('1.6.171', 'bogus'));
});
test('check both platforms with exact routing headers; allow explicit no-update', async () => {
  const calls = [];
  await assertLiveOtaVersion({ ...options, fetchImpl: async (_, init) => {
    calls.push(init.headers);
    return calls.length === 1 ? new Response(null, { status: 204 }) : json(manifest());
  }});
  assert.deepEqual(calls.map(x => x['Expo-Platform']), ['ios','android']);
  assert.ok(calls.every(x => x['Expo-Runtime-Version'] === '1.0.0' && x['Expo-Channel-Name'] === 'production'));
});
test('malformed live manifest, same or higher version, wrong runtime and wrong channel all block upload', async () => {
  for (const body of [{}, null, manifest('1.6.171'), manifest('1.6.172'), manifest('1.6.170',{ runtimeVersion: '2.0.0' }), manifest('1.6.170',{ metadata: { appVersion: '1.6.170', channel: 'preview' } })]) {
    await assert.rejects(assertLiveOtaVersion({ ...options, fetchImpl: async () => json(body) }), /Refusing upload/);
  }
});
test('body deadline retains abort until JSON finishes', async () => {
  await assert.rejects(assertLiveOtaVersion({ ...options, timeoutMs: 8, fetchImpl: async (_, init) => ({
    status: 200, ok: true, json: () => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })),
  }) }), /aborted/);
});
