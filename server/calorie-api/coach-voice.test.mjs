import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { buildGeminiLiveSetup, buildGeminiTranscribeLiveSetup, geminiLiveErrorCode, isEchoTranscript, isStrongInterruptLevel, mergeVoiceTranscript, normalizeGeminiLiveEvent, nextAssistantPlaybackWindow, normalizeVoiceCaption, pcm16Level, resamplePcm16, shouldLocalBargeIn, subtractEchoReference } from './coach-voice.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const TOKEN = 'voice-test-token';

function encodeFrame(payload, mask = false) {
  const data = Buffer.from(JSON.stringify(payload));
  const maskBytes = mask ? crypto.randomBytes(4) : null;
  let header;
  if (data.length < 126) {
    header = Buffer.alloc(2);
    header[1] = (mask ? 0x80 : 0) | data.length;
  } else if (data.length < 65536) {
    header = Buffer.alloc(4);
    header[1] = (mask ? 0x80 : 0) | 126;
    header.writeUInt16BE(data.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = (mask ? 0x80 : 0) | 127;
    header.writeBigUInt64BE(BigInt(data.length), 2);
  }
  header[0] = 0x81;
  if (!mask) return Buffer.concat([header, data]);
  const masked = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 1) masked[i] = data[i] ^ maskBytes[i % 4];
  return Buffer.concat([header, maskBytes, masked]);
}

function frameReader(onMessage) {
  let buffer = Buffer.alloc(0);
  return chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      if (buffer.length < 2) return;
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let length = buffer[1] & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (buffer.length < 10) return;
        length = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLength = masked ? 4 : 0;
      if (buffer.length < offset + maskLength + length) return;
      const mask = masked ? buffer.subarray(offset, offset + 4) : null;
      const payload = Buffer.from(buffer.subarray(offset + maskLength, offset + maskLength + length));
      buffer = buffer.subarray(offset + maskLength + length);
      if (mask) for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
      if (opcode === 0x1) onMessage(JSON.parse(payload.toString()));
    }
  };
}

function upgrade(socket, key) {
  const accept = crypto.createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n'));
}

async function startVoiceTestServer(t, upstreamPort, seedUsage = null, extraEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coach-voice-limit-test-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL); CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL); CREATE TABLE coach_voice_usage (day TEXT NOT NULL, user_id TEXT NOT NULL, sessions INTEGER NOT NULL DEFAULT 0, seconds INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, user_id));');
  db.prepare('INSERT INTO users VALUES (?, ?, ?)').run('voice-user', 'voice@example.com', Date.now());
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)').run(
    crypto.createHash('sha256').update(TOKEN).digest('hex'), 'voice-user', Date.now() + 86400000, Date.now(),
  );
  if (seedUsage) {
    db.prepare('INSERT INTO coach_voice_usage VALUES (?, ?, ?, ?)').run(seedUsage.day, 'voice-user', seedUsage.sessions, seedUsage.seconds);
  }
  db.close();
  const port = 24000 + Math.floor(Math.random() * 10000);
  const child = spawn(process.execPath, [path.join(here, 'server.mjs')], {
    cwd: dir,
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: dbPath,
      PHOTO_DIR: path.join(dir, 'photos'),
      CHAT_MEDIA_DIR: path.join(dir, 'chat-media'),
      FOOD_SPRITE_DIR: path.join(dir, 'sprites'),
      UPDATES_DIR: path.join(dir, 'updates'),
      AUTH_SECRET: 'test-secret-that-is-long-enough-for-voice',
      GEMINI_API_KEY: 'synthetic-test-key',
      GEMINI_LIVE_WS_URL: `ws://127.0.0.1:${upstreamPort}/live`,
      COHERE_API_KEY: '',
      CLOUDFLARE_API_TOKEN: '',
      CLOUDFLARE_ACCOUNT_ID: '',
      RESEND_API_KEY: '',
      SMTP_HOST: '',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise(resolve => {
        const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} resolve(); }, 1500);
        child.once('exit', () => { clearTimeout(timer); resolve(); });
        try { child.kill('SIGTERM'); } catch { clearTimeout(timer); resolve(); }
      });
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i += 1) {
    try {
      const health = await (await fetch(`${base}/health`)).json();
      if (health.ok) return { base, port, health, dbPath };
    } catch { /* starting */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('voice test server did not start');
}

function connectVoiceClient(port, onEvent, auth = {}) {
  const events = [];
  const client = http.request({
    host: '127.0.0.1', port, path: '/chat/voice/socket',
    headers: {
      Connection: 'Upgrade', Upgrade: 'websocket',
      'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
      'Sec-WebSocket-Version': '13',
    },
  });
  client.on('error', () => {});
  client.on('upgrade', (res, socket) => {
    socket.on('error', () => {});
    socket.on('data', frameReader(message => {
      events.push(message);
      onEvent?.(message, socket, events);
    }));
    socket.write(encodeFrame({
      type: 'auth', token: TOKEN,
      context: 'Today calories 1200 of 1800.',
      voiceName: 'Aoede', language: 'auto',
      ...auth,
    }, true));
  });
  client.end();
  return events;
}

test('voice helpers build setup normalize events and resample audio', () => {
  const setup = buildGeminiLiveSetup({ systemInstruction: 'Real context', voiceName: 'Kore', language: 'hindi' });
  assert.equal(setup.setup.model, 'models/gemini-4-live');
  assert.deepEqual(setup.setup.generationConfig.responseModalities, ['AUDIO']);
  assert.equal(setup.setup.generationConfig.speechConfig.languageCode, 'hi-IN');
  assert.deepEqual(setup.setup.inputAudioTranscription, {});
  const events = normalizeGeminiLiveEvent({
    serverContent: {
      inputTranscription: { text: 'protein kitna bacha', finished: true },
      outputTranscription: { text: '28 g protein bacha hai.' },
      modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm', data: 'AAAA' } }] },
      turnComplete: true,
    },
  });
  assert.deepEqual(events.map(event => event.type), ['caption', 'caption', 'audio', 'turn_complete']);
  const transcribeSetup = buildGeminiTranscribeLiveSetup();
  assert.equal(transcribeSetup.setup.model, 'models/gemini-transcribe-live-1');
  assert.deepEqual(transcribeSetup.setup.generationConfig.responseModalities, ['TEXT']);
  assert.deepEqual(transcribeSetup.setup.inputAudioTranscription.languageCodes, ['hi-IN', 'en-IN']);
  assert.equal(transcribeSetup.setup.inputAudioTranscription.mode, 'VERBATIM');
  assert.equal(transcribeSetup.setup.inputAudioTranscription.customVocabulary.includes('paneer'), true);
  const transcribeEvents = normalizeGeminiLiveEvent({
    serverContent: {
      interimInputTranscription: { text: '100gm paneer and', languageCode: 'en-IN' },
      inputTranscription: { text: '100gm paneer and 3 banana', finished: true, languageCode: 'en-IN', startOffset: '0s', endOffset: '2s' },
    },
  });
  assert.deepEqual(transcribeEvents.map(event => event.type), ['interim_transcript', 'caption']);
  assert.equal(transcribeEvents[1].languageCode, 'en-IN');
  assert.equal(geminiLiveErrorCode({ status: 429 }), 'quota');
  assert.equal(geminiLiveErrorCode({ error: { status: 'RESOURCE_EXHAUSTED' } }), 'quota');
  assert.equal(geminiLiveErrorCode({ message: 'Quota exceeded' }), 'quota');
  assert.equal(geminiLiveErrorCode({ status: 500, message: 'Internal error' }), 'upstream');
  assert.deepEqual(normalizeGeminiLiveEvent({ error: { code: 429, status: 'RESOURCE_EXHAUSTED' } }), [
    { type: 'error', code: 'quota' },
  ]);
  const pcm24 = Buffer.alloc(4800);
  for (let i = 0; i < 2400; i += 1) pcm24.writeInt16LE(i % 1000, i * 2);
  assert.equal(resamplePcm16(pcm24, 24000, 16000).length, 3200);
  assert.equal(normalizeVoiceCaption('32grams towards yourremaining goal.To reach'), '32 grams towards your remaining goal. To reach');
  assert.equal(isEchoTranscript('To reach your', 'To reach your 105 gram goal'), true);
  assert.equal(isEchoTranscript('Wait stop', 'To reach your 105 gram goal'), false);
  assert.equal(isEchoTranscript('protein', 'Your protein goal is 105 gram'), true);
  assert.equal(isEchoTranscript('protein kitna hai', 'Your protein goal is 105 gram hai'), false);
  assert.equal(isEchoTranscript('ruk ja bhai', 'Your protein goal is 105 gram'), false);
  const firstWindow = nextAssistantPlaybackWindow(1000, 0, 2000);
  const secondWindow = nextAssistantPlaybackWindow(1100, firstWindow.endMs, 2000);
  assert.equal(secondWindow.startMs, 3000);
  assert.equal(secondWindow.speakingUntilMs, 5700);
  const makePcm = samples => {
    const buffer = Buffer.alloc(samples.length * 2);
    samples.forEach((sample, index) => buffer.writeInt16LE(
      Math.round(Math.max(-1, Math.min(1, sample)) * 32767), index * 2));
    return buffer;
  };
  const referenceSamples = Array.from({ length: 4800 }, (_, index) =>
    0.32 * Math.sin(index / 9) + 0.14 * Math.sin(index / 3.7));
  const roomEcho = makePcm(referenceSamples.slice(1600, 3200).map((value, index) =>
    value * 0.5
    + (referenceSamples[1600 + index - 80] ?? 0) * 0.2
    + (referenceSamples[1600 + index - 320] ?? 0) * 0.1));
  const roomResult = subtractEchoReference(roomEcho, makePcm(referenceSamples));
  assert.equal(roomResult.echoRemoved, true);
  assert.equal(shouldLocalBargeIn(roomResult, pcm16Level(roomEcho)), false);
  const userPlusEcho = makePcm(referenceSamples.slice(1600, 3200).map((value, index) =>
    value * 0.45 + 0.16 * Math.sin(index / 5.3) + 0.07 * Math.sin(index / 2.1)));
  const userResult = subtractEchoReference(userPlusEcho, makePcm(referenceSamples));
  assert.equal(shouldLocalBargeIn(userResult, pcm16Level(userPlusEcho)), true);
  assert.equal(mergeVoiceTranscript('One complete message', 'complete message'), 'One complete message');
  const loud = Buffer.alloc(3200);
  for (let i = 0; i < 1600; i += 1) loud.writeInt16LE(i % 2 ? -18000 : 18000, i * 2);
  assert.equal(isStrongInterruptLevel(pcm16Level(Buffer.alloc(3200))), false);
  assert.equal(isStrongInterruptLevel(pcm16Level(loud)), true);
});

test('voice socket proxies synthetic audio and saves transcript history', async t => {
  const upstreamMessages = [];
  const upstream = http.createServer();
  upstream.on('upgrade', (req, socket) => {
    socket.on('error', () => {});
    upgrade(socket, req.headers['sec-websocket-key']);
    socket.on('data', frameReader(message => {
      upstreamMessages.push(message);
      if (message.setup) {
        socket.write(encodeFrame({ setupComplete: {} }));
      }
      if (message.realtimeInput?.audio) {
        const pcm24 = Buffer.alloc(4800);
        for (let i = 0; i < 2400; i += 1) pcm24.writeInt16LE(1200, i * 2);
        socket.write(encodeFrame({
          serverContent: {
            inputTranscription: { text: 'protein kitna bacha hai', finished: true },
            outputTranscription: { text: "You've had 32grams today towards yourremaining 105 gram goal." },
            modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm', data: pcm24.toString('base64') } }] },
          },
        }));
        socket.write(encodeFrame({
          serverContent: {
            inputTranscription: { text: 'To reach your', finished: true },
            outputTranscription: { text: 'To reach your target add paneer.' },
            turnComplete: true,
          },
        }));
      }
    }));
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamPort = upstream.address().port;

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coach-voice-test-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL); CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);');
  db.prepare('INSERT INTO users VALUES (?, ?, ?)').run('voice-user', 'voice@example.com', Date.now());
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)').run(
    crypto.createHash('sha256').update(TOKEN).digest('hex'), 'voice-user', Date.now() + 86400000, Date.now(),
  );
  db.close();
  const port = 24000 + Math.floor(Math.random() * 10000);
  const child = spawn(process.execPath, [path.join(here, 'server.mjs')], {
    cwd: dir,
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: dbPath,
      PHOTO_DIR: path.join(dir, 'photos'),
      CHAT_MEDIA_DIR: path.join(dir, 'chat-media'),
      FOOD_SPRITE_DIR: path.join(dir, 'sprites'),
      UPDATES_DIR: path.join(dir, 'updates'),
      AUTH_SECRET: 'test-secret-that-is-long-enough-for-voice',
      GEMINI_API_KEY: 'synthetic-test-key',
      GEMINI_LIVE_WS_URL: `ws://127.0.0.1:${upstreamPort}/live`,
      COHERE_API_KEY: '',
      CLOUDFLARE_API_TOKEN: '',
      CLOUDFLARE_ACCOUNT_ID: '',
      RESEND_API_KEY: '',
      SMTP_HOST: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise(resolve => {
        const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} resolve(); }, 1500);
        child.once('exit', () => { clearTimeout(timer); resolve(); });
        try { child.kill('SIGTERM'); } catch { clearTimeout(timer); resolve(); }
      });
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i += 1) {
    try {
      const health = await (await fetch(`${base}/health`)).json();
      if (health.ok) {
        assert.equal(health.coachVoiceConfigured, true);
        assert.equal(health.coachVoiceModel, 'gemini-4-live');
        assert.equal(health.voiceLoggingConfigured, true);
        assert.equal(health.voiceLoggingLiveModel, 'gemini-transcribe-live-1');
        assert.equal(health.voiceLoggingFallbackModel, 'gemini-transcribe-1');
        break;
      }
    } catch { /* starting */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  const events = [];
  let resolveEnded;
  const ended = new Promise(resolve => { resolveEnded = resolve; });
  const client = http.request({
    host: '127.0.0.1', port, path: '/chat/voice/socket',
    headers: {
      Connection: 'Upgrade', Upgrade: 'websocket',
      'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
      'Sec-WebSocket-Version': '13',
    },
  });
  client.on('upgrade', (res, socket) => {
    socket.on('error', () => {});
    socket.on('data', frameReader(message => {
      events.push(message);
      if (message.type === 'ready') {
        const pcm16 = Buffer.alloc(3200, 3);
        socket.write(encodeFrame({ type: 'audio', data: pcm16.toString('base64') }, true));
      }
      if (message.type === 'turn_complete') {
        socket.write(encodeFrame({ type: 'end' }, true));
      }
      if (message.type === 'ended') resolveEnded(message);
    }));
    socket.write(encodeFrame({
      type: 'auth', token: TOKEN,
      context: 'Today calories 1200 of 1800. Protein 82 of 110 g.',
      voiceName: 'Aoede', language: 'auto',
    }, true));
  });
  client.end();
  const endEvent = await Promise.race([
    ended,
    new Promise((_, reject) => setTimeout(() => reject(new Error('voice test timed out')), 8000)),
  ]);
  assert.equal(endEvent.conversationId.length > 10, true);
  assert.equal(events.some(event => event.type === 'ready'), true);
  assert.equal(events.some(event => event.type === 'caption' && event.role === 'assistant'), true);
  const audio = events.find(event => event.type === 'audio');
  assert.equal(Buffer.from(audio.data, 'base64').length, 3200);
  assert.equal(upstreamMessages[0].setup.model, 'models/gemini-4-live');
  assert.match(upstreamMessages[0].setup.systemInstruction.parts[0].text, /Protein 82 of 110/);
  assert.equal(JSON.stringify(events).includes('synthetic-test-key'), false);
  const history = await (await fetch(`${base}/chat/conversations/${endEvent.conversationId}`, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  })).json();
  assert.deepEqual(history.messages.map(message => message.content), [
    'protein kitna bacha hai',
    "You've had 32 grams today towards your remaining 105 gram goal. To reach your target add paneer.",
  ]);
  assert.equal(events.some(event => event.type === 'caption' && event.role === 'user' && event.text === 'To reach your'), false);
});

test('transcribe live socket streams interim and final food words', async t => {
  const upstreamMessages = [];
  const upstream = http.createServer();
  upstream.on('upgrade', (req, socket) => {
    socket.on('error', () => {});
    upgrade(socket, req.headers['sec-websocket-key']);
    socket.on('data', frameReader(message => {
      upstreamMessages.push(message);
      if (message.setup) socket.write(encodeFrame({ setupComplete: {} }));
      if (message.realtimeInput?.audio) {
        socket.write(encodeFrame({
          serverContent: {
            interimInputTranscription: { text: '100gm paneer and', languageCode: 'en-IN' },
          },
        }));
      }
      if (message.realtimeInput?.audioStreamEnd) {
        socket.write(encodeFrame({
          serverContent: {
            inputTranscription: {
              text: '100gm paneer and 3 banana', finished: true,
              languageCode: 'en-IN', startOffset: '0s', endOffset: '2s',
            },
          },
        }));
      }
    }));
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamPort = upstream.address().port;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'transcribe-live-test-'));
  const dbPath = path.join(dir, 'calorie.db');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL); CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);');
  db.prepare('INSERT INTO users VALUES (?, ?, ?)').run('voice-user', 'voice@example.com', Date.now());
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)').run(
    crypto.createHash('sha256').update(TOKEN).digest('hex'), 'voice-user', Date.now() + 86400000, Date.now(),
  );
  db.close();
  const port = 24000 + Math.floor(Math.random() * 10000);
  const child = spawn(process.execPath, [path.join(here, 'server.mjs')], {
    cwd: dir,
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: dbPath,
      PHOTO_DIR: path.join(dir, 'photos'),
      CHAT_MEDIA_DIR: path.join(dir, 'chat-media'),
      FOOD_SPRITE_DIR: path.join(dir, 'sprites'),
      UPDATES_DIR: path.join(dir, 'updates'),
      AUTH_SECRET: 'test-secret-that-is-long-enough-for-voice',
      GEMINI_API_KEY: 'synthetic-test-key',
      GEMINI_LIVE_WS_URL: `ws://127.0.0.1:${upstreamPort}/live`,
      COHERE_API_KEY: '',
      CLOUDFLARE_API_TOKEN: '',
      CLOUDFLARE_ACCOUNT_ID: '',
      RESEND_API_KEY: '',
      SMTP_HOST: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise(resolve => {
        const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} resolve(); }, 1500);
        child.once('exit', () => { clearTimeout(timer); resolve(); });
        try { child.kill('SIGTERM'); } catch { clearTimeout(timer); resolve(); }
      });
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i += 1) {
    try {
      const health = await (await fetch(`${base}/health`)).json();
      if (health.ok) break;
    } catch { /* starting */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const events = [];
  let resolveEnded;
  const ended = new Promise(resolve => { resolveEnded = resolve; });
  const client = http.request({
    host: '127.0.0.1', port, path: '/scanner/voice/live/socket',
    headers: {
      Connection: 'Upgrade', Upgrade: 'websocket',
      'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
      'Sec-WebSocket-Version': '13',
    },
  });
  client.on('upgrade', (res, socket) => {
    socket.on('error', () => {});
    socket.on('data', frameReader(message => {
      events.push(message);
      if (message.type === 'ready') {
        socket.write(encodeFrame({ type: 'audio', data: Buffer.alloc(3200, 3).toString('base64') }, true));
      }
      if (message.type === 'interim') {
        socket.write(encodeFrame({ type: 'audio_end' }, true));
      }
      if (message.type === 'ended') resolveEnded(message);
    }));
    socket.write(encodeFrame({ type: 'auth', token: TOKEN }, true));
  });
  client.end();
  const endEvent = await Promise.race([
    ended,
    new Promise((_, reject) => setTimeout(() => reject(new Error('transcribe live test timed out')), 8000)),
  ]);
  assert.equal(endEvent.transcript, '100gm paneer and 3 banana');
  assert.equal(events.some(event => event.type === 'interim' && event.text === '100gm paneer and'), true);
  assert.equal(events.some(event => event.type === 'final' && event.text === '100gm paneer and 3 banana'), true);
  assert.equal(upstreamMessages[0].setup.model, 'models/gemini-transcribe-live-1');
  assert.deepEqual(upstreamMessages[0].setup.generationConfig.responseModalities, ['TEXT']);
  assert.equal(JSON.stringify(events).includes('synthetic-test-key'), false);
});

test('voice socket falls back to Gemini 3.8 Live when primary quota fails', async t => {
  const upstreamModels = [];
  const upstream = http.createServer();
  upstream.on('upgrade', (req, socket) => {
    socket.on('error', () => {});
    upgrade(socket, req.headers['sec-websocket-key']);
    socket.on('data', frameReader(message => {
      if (!message.setup) return;
      upstreamModels.push(message.setup.model);
      if (message.setup.model === 'models/gemini-4-live') {
        socket.write(encodeFrame({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' } }));
      } else {
        socket.write(encodeFrame({ setupComplete: {} }));
      }
    }));
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const { port, health } = await startVoiceTestServer(t, upstream.address().port);
  assert.equal(health.coachVoiceModel, 'gemini-4-live');
  assert.equal(health.coachVoiceFallbackModel, 'gemini-3.8-live');
  assert.equal(health.coachVoiceDailyLimit, false);
  assert.equal(health.coachVoiceHourlyLimit, false);
  assert.equal(health.coachVoiceMaxSeconds, 0);
  const ready = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('fallback voice test timed out')), 8000);
    connectVoiceClient(port, (message, socket, events) => {
      if (message.type === 'ready') {
        clearTimeout(timer);
        resolve({ message, events });
        socket.write(encodeFrame({ type: 'end' }, true));
      }
      if (message.type === 'error') {
        clearTimeout(timer);
        reject(new Error(message.message || 'voice fallback failed'));
      }
    });
  });
  assert.deepEqual(upstreamModels, ['models/gemini-4-live', 'models/gemini-3.8-live']);
  assert.equal(ready.message.model, 'gemini-3.8-live');
  assert.equal(ready.events.some(event => event.type === 'state' && event.state === 'thinking'), true);
});

test('voice has no app daily limit after heavy recorded usage', async t => {
  const upstream = http.createServer();
  upstream.on('upgrade', (req, socket) => {
    socket.on('error', () => {});
    upgrade(socket, req.headers['sec-websocket-key']);
    socket.on('data', frameReader(message => {
      if (message.setup) socket.write(encodeFrame({ setupComplete: {} }));
    }));
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const day = `${values.year}-${values.month}-${values.day}`;
  const { port } = await startVoiceTestServer(t, upstream.address().port, { day, sessions: 999, seconds: 999999 });
  const readyEvents = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no daily limit voice test timed out')), 8000);
    const ready = [];
    const sockets = [];
    const onMessage = (message, socket) => {
      if (message.type === 'ready') {
        ready.push(message);
        sockets.push(socket);
        if (ready.length === 2) {
          clearTimeout(timer);
          resolve(ready);
          for (const readySocket of sockets) readySocket.write(encodeFrame({ type: 'end' }, true));
        }
      }
      if (message.type === 'error') {
        clearTimeout(timer);
        reject(new Error(message.message || 'voice user block still active'));
      }
    };
    connectVoiceClient(port, onMessage);
    connectVoiceClient(port, onMessage);
  });
  assert.equal(readyEvents.length, 2);
  assert.equal(readyEvents.every(event => event.model === 'gemini-4-live'), true);
  assert.equal(readyEvents.every(event => event.maxSeconds === 0), true);
});

test('voice context gets coach memories cached Indore weather and topic title preserves rename', async t => {
  const setups = [];
  const upstream = http.createServer((req, res) => {
    if (req.url !== '/weather') { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      current: { time: '2026-12-17T10:00', temperature_2m: 31, relative_humidity_2m: 40, apparent_temperature: 33, is_day: 1, weather_code: 0, wind_speed_10m: 10, visibility: 10000 },
      hourly: {
        time: ['2026-12-17T10:00', '2026-12-17T11:00'], temperature_2m: [31, 32],
        weather_code: [0, 0], precipitation_probability: [10, 10], is_day: [1, 1], visibility: [10000, 10000],
      },
      daily: {
        weather_code: [0], temperature_2m_max: [35], temperature_2m_min: [24],
        sunrise: ['2026-12-17T07:00'], sunset: ['2026-12-17T17:45'], precipitation_probability_max: [10],
      },
    }));
  });
  upstream.on('upgrade', (req, socket) => {
    socket.on('error', () => {});
    upgrade(socket, req.headers['sec-websocket-key']);
    socket.on('data', frameReader(message => {
      if (message.setup) {
        setups.push(message.setup);
        socket.write(encodeFrame({ setupComplete: {} }));
      }
    }));
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const upstreamPort = upstream.address().port;
  const { base, port, health } = await startVoiceTestServer(t, upstreamPort, null, {
    INDORE_WEATHER_URL: `http://127.0.0.1:${upstreamPort}/weather`,
  });
  assert.equal(health.coachMemoryConfigured, true);
  assert.equal(health.coachContextVersion, 1);
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  const memory = await fetch(`${base}/chat/memory`, {
    method: 'POST', headers, body: JSON.stringify({ content: 'I am vegetarian' }),
  });
  assert.equal(memory.status, 201);

  const runVoiceTurn = (auth, text) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('voice memory context test timed out')), 8000);
    connectVoiceClient(port, (message, socket) => {
      if (message.type === 'ready') {
        socket.write(encodeFrame({ type: 'text', text }, true));
        setTimeout(() => socket.write(encodeFrame({ type: 'end' }, true)), 100);
      }
      if (message.type === 'ended') {
        clearTimeout(timer);
        resolve(message);
      }
      if (message.type === 'error') {
        clearTimeout(timer);
        reject(new Error(message.message || 'voice memory context failed'));
      }
    }, auth);
  });

  const fullContext = `Today protein 28 g of 110 g. ${'x'.repeat(7000)} ENDMARKER`.slice(0, 6990) + ' ENDMARKER';
  assert.equal(fullContext.length, 7000);
  const first = await runVoiceTurn({ context: fullContext }, 'Protein kitna bacha hai voice me');
  assert.equal(first.conversation.title, 'Protein kitna bacha hai voice me');
  assert.equal(setups[0].model, 'models/gemini-4-live');
  const instruction = setups[0].systemInstruction.parts[0].text;
  assert.match(instruction, /ENDMARKER/);
  assert.match(instruction, /Coach memories saved for this account/);
  assert.match(instruction, /I am vegetarian/);
  assert.match(instruction, /Indore weather now: Clear, 31°C/);
  assert.match(instruction, /never fake a confirmation/);

  const renamed = await (await fetch(`${base}/chat/conversations`, { method: 'POST', headers, body: '{}' })).json();
  await fetch(`${base}/chat/conversations/${renamed.conversation.id}`, {
    method: 'PUT', headers, body: JSON.stringify({ title: 'Voice renamed chat' }),
  });
  const second = await runVoiceTurn(
    { context: 'Today protein 28 g of 110 g.', conversationId: renamed.conversation.id },
    'Dinner me kya khaun',
  );
  assert.equal(second.conversation.title, 'Voice renamed chat');
});
