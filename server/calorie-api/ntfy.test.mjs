import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createNtfyCredentials,
  decryptNtfyCredentials,
  deleteNtfyUser,
  encryptNtfyCredentials,
  ntfyChatClickUrl,
  ntfyConfigFromEnv,
  provisionNtfyUser,
  publishNtfyMessage,
  repairNtfyUser,
  verifyNtfyReadAccess,
} from './ntfy.mjs';

const env = {
  AUTH_SECRET: 'x'.repeat(40),
  NTFY_PUBLIC_BASE_URL: 'https://calorie.oakawol.online',
  NTFY_INTERNAL_BASE_URL: 'http://127.0.0.1:2586',
  NTFY_ADMIN_TOKEN: `tk_${'a'.repeat(29)}`,
  NTFY_PUBLISHER_TOKEN: `tk_${'b'.repeat(29)}`,
};

test('ntfy config requires private internal route and tokens', () => {
  assert.equal(ntfyConfigFromEnv(env).configured, true);
  assert.equal(ntfyConfigFromEnv({ ...env, NTFY_INTERNAL_BASE_URL: 'https://example.com' }).configured, false);
  assert.equal(ntfyConfigFromEnv({ ...env, NTFY_ADMIN_TOKEN: '' }).configured, false);
  assert.equal(ntfyConfigFromEnv({ ...env, NTFY_PUBLIC_BASE_URL: 'https://calorie.oakawol.online/ntfy' }).configured, false);
});

test('ntfy credentials are random shaped and encrypted at rest', () => {
  const credentials = createNtfyCredentials();
  assert.match(credentials.topic, /^oakawol-[A-Za-z0-9_-]{43}$/);
  assert.match(credentials.username, /^oakawol_[a-f0-9]{32}$/);
  assert.ok(credentials.password.length >= 43);
  const encrypted = encryptNtfyCredentials(credentials, env.AUTH_SECRET);
  assert.equal(encrypted.includes(credentials.topic), false);
  assert.equal(encrypted.includes(credentials.username), false);
  assert.equal(encrypted.includes(credentials.password), false);
  assert.deepEqual(decryptNtfyCredentials(encrypted, env.AUTH_SECRET), credentials);
  assert.equal(decryptNtfyCredentials(encrypted, 'wrong secret value that is long enough'), null);
});

test('ntfy provisioning grants read only exact topic and rolls back on failure', async () => {
  const config = ntfyConfigFromEnv(env);
  const credentials = createNtfyCredentials();
  const calls = [];
  const ok = await provisionNtfyUser(config, credentials, {
    fetchImpl: async (url, init) => {
      calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
      return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0) };
    },
  });
  assert.equal(ok, true);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].url, 'http://127.0.0.1:2586/v1/users');
  assert.equal(calls[1].body.permission, 'read-only');
  assert.equal(calls[1].body.topic, credentials.topic);
  assert.equal(calls[2].init.method, 'GET');
  assert.ok(calls[2].url.includes(`/${credentials.topic}/json?poll=1`));

  const rollbackCalls = [];
  const failed = await provisionNtfyUser(config, credentials, {
    fetchImpl: async (url, init) => {
      rollbackCalls.push({ url, method: init.method });
      return {
        ok: rollbackCalls.length !== 2,
        status: rollbackCalls.length === 2 ? 500 : 200,
        arrayBuffer: async () => new ArrayBuffer(0),
      };
    },
  });
  assert.equal(failed, false);
  assert.deepEqual(rollbackCalls.map(call => call.method), ['POST', 'PUT', 'DELETE']);
});

test('ntfy publish uses publisher token exact room click and mention priority', async () => {
  const config = ntfyConfigFromEnv(env);
  const credentials = createNtfyCredentials();
  const roomId = '11111111-2222-4333-8444-555555555555';
  let sent;
  const ok = await publishNtfyMessage(config, credentials.topic, {
    title: 'Room',
    body: 'Friend: Hello',
    click: ntfyChatClickUrl(roomId),
    mentioned: true,
  }, {
    fetchImpl: async (url, init) => {
      sent = { url, init, body: JSON.parse(init.body) };
      return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0) };
    },
  });
  assert.equal(ok, true);
  assert.equal(sent.url, 'http://127.0.0.1:2586/');
  assert.equal(sent.init.headers.Authorization, `Bearer ${env.NTFY_PUBLISHER_TOKEN}`);
  assert.equal(sent.body.topic, credentials.topic);
  assert.equal(sent.body.priority, 5);
  assert.equal(sent.body.click, `reshape:///chat?roomId=${roomId}`);
  assert.equal(sent.body.actions[0].url, sent.body.click);
  assert.equal(ntfyChatClickUrl('not a room'), 'reshape:///chat');
});

test('ntfy repair recreates missing read access with same credentials', async () => {
  const config = ntfyConfigFromEnv(env);
  const credentials = createNtfyCredentials();
  let polls = 0;
  const methods = [];
  const ok = await repairNtfyUser(config, credentials, {
    fetchImpl: async (url, init) => {
      methods.push(init.method || 'POST');
      if ((init.method || 'POST') === 'GET') {
        polls += 1;
        return { ok: polls > 1, status: polls > 1 ? 200 : 403, arrayBuffer: async () => new ArrayBuffer(0) };
      }
      return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0) };
    },
  });
  assert.equal(ok, true);
  assert.deepEqual(methods, ['GET', 'DELETE', 'POST', 'PUT', 'GET']);
  assert.equal(await verifyNtfyReadAccess(config, credentials, {
    fetchImpl: async () => ({ ok: false, status: 401, arrayBuffer: async () => new ArrayBuffer(0) }),
  }), false);
});

test('ntfy delete treats missing user as already removed', async () => {
  const config = ntfyConfigFromEnv(env);
  const credentials = createNtfyCredentials();
  assert.equal(await deleteNtfyUser(config, credentials.username, {
    fetchImpl: async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }),
  }), true);
});
