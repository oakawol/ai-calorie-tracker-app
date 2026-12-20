import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { FfmpegSemaphore, FfmpegBusyError } from './upload-limits.mjs';
import {
  containsInlinePhoto,
  decodeScannerMediaBytes,
  validateDiaryData,
} from './server-guards.mjs';
import { buildWeeklyReport, weeklyReportPdf } from './report.mjs';
import { runWeeklyReports } from './send-weekly-reports.mjs';

const tick = () => new Promise(resolve => setImmediate(resolve));

test('ffmpeg semaphore caps waiters with a typed busy error', async () => {
  const sem = new FfmpegSemaphore({ maxActive: 1, maxWaiters: 2, waitTimeoutMs: 1000 });
  const release = await sem.acquire();
  const w1 = sem.acquire();
  const w2 = sem.acquire();
  await assert.rejects(sem.acquire(), error => {
    assert.ok(error instanceof FfmpegBusyError);
    assert.equal(error.status, 503);
    assert.equal(error.code, 'ffmpeg_busy');
    return true;
  });
  assert.equal(sem.stats().active, 1); assert.equal(sem.stats().waiting, 2);
  release();
  const release1 = await w1;
  assert.equal(sem.stats().active, 1); assert.equal(sem.stats().waiting, 1);
  release1();
  const release2 = await w2;
  release2();
  release2(); // idempotent
  assert.equal(sem.stats().active, 0); assert.equal(sem.stats().waiting, 0);
});

test('ffmpeg semaphore waiter deadline rejects and frees the queue', async () => {
  const sem = new FfmpegSemaphore({ maxActive: 1, maxWaiters: 4, waitTimeoutMs: 30 });
  const release = await sem.acquire();
  await assert.rejects(sem.acquire(), error => error.code === 'ffmpeg_busy');
  assert.equal(sem.stats().active, 1); assert.equal(sem.stats().waiting, 0);
  release();
  const again = await sem.acquire();
  again();
});

test('diary validation accepts legacy partial data and rejects bad shapes', () => {
  assert.equal(validateDiaryData({}).ok, true);
  assert.equal(validateDiaryData({
    goals: { calories: 2000 },
    profile: { name: 'A' },
    logs: [{ date: '2026-12-20', foods: [{ name: 'Dal', macros: { protein: 10 } }] }],
    completedDays: ['2026-12-20'],
    routines: [{ name: 'Gym', doneDates: ['2026-12-19'] }],
    futureSection: { anything: true },
  }).ok, true);
  assert.equal(validateDiaryData(null).ok, false);
  assert.equal(validateDiaryData([]).ok, false);
  assert.equal(validateDiaryData({ logs: {} }).field, 'logs');
  assert.equal(validateDiaryData({ logs: ['nope'] }).field, 'logs');
  assert.equal(validateDiaryData({ logs: [{ date: 20261220 }] }).field, 'logs.date');
  assert.equal(validateDiaryData({ logs: [{ date: '2026-02-30' }] }).field, 'logs.date');
  assert.equal(validateDiaryData({ goals: [] }).field, 'goals');
  assert.equal(validateDiaryData({ completedDays: ['20-12-2026'] }).field, 'completedDays');
  assert.equal(validateDiaryData({ weights: [{ date: '2026-12-20', weightKg: 70 }, 'x'] }).field, 'weights');
  assert.equal(validateDiaryData({ appSettings: { homeNutrients: [1, 2] } }).field, 'appSettings.homeNutrients');
});

test('inline photo scan handles a huge diary without stack overflow', () => {
  const foods = Array.from({ length: 200000 }, (_, i) => ({ name: `food ${i}` }));
  assert.equal(containsInlinePhoto({ logs: [{ foods }] }), false);
  foods.push({ photo: 'data:image/jpeg;base64,AAAA' });
  assert.equal(containsInlinePhoto({ logs: [{ foods }] }), true);
  assert.equal(containsInlinePhoto(null), false);
  assert.equal(containsInlinePhoto('data:image/png;base64,AAAA'), true);
});

test('scanner media sniff trusts bytes, not the declared type', () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 3)]);
  const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(300, 4)]);
  const fake = Buffer.alloc(300, 7);
  assert.equal(decodeScannerMediaBytes(jpeg.toString('base64'), 'photo', { maxBytes: 10000 }).mimeType, 'image/jpeg');
  assert.equal(decodeScannerMediaBytes(png.toString('base64'), 'photo', { maxBytes: 10000 }).mimeType, 'image/png');
  assert.equal(
    decodeScannerMediaBytes(wav.toString('base64'), 'recording', { maxBytes: 10000, kind: 'audio' }).mimeType,
    'audio/wav',
  );
  assert.throws(
    () => decodeScannerMediaBytes(fake.toString('base64'), 'photo', { maxBytes: 10000 }),
    error => error.status === 400 && error.code === 'scanner_bad_media',
  );
  assert.throws(
    () => decodeScannerMediaBytes(jpeg.toString('base64'), 'recording', { maxBytes: 10000, kind: 'audio' }),
    error => error.code === 'scanner_bad_media',
  );
  assert.throws(
    () => decodeScannerMediaBytes(jpeg.toString('base64'), 'photo', { maxBytes: 100 }),
    error => error.status === 413,
  );
});

test('weekly report guards survive malformed diary data', () => {
  const report = buildWeeklyReport({
    profile: 'nope',
    goals: { calories: 'bad', protein: -5 },
    logs: [
      null,
      'junk',
      { date: 'not-a-date', macros: { calories: 500 } },
      { date: '2026-12-20', macros: 'bad', foods: [null, { name: 42 }] },
      { date: '2026-12-20', macros: { calories: 600, protein: -10 }, foods: [{ name: 'Dal' }] },
    ],
    weights: [{ date: '2026-12-20', weightKg: '70.5' }, { date: 'bad', weightKg: 999 }],
    waterLogs: [{ date: '2026-12-20', amountMl: -100 }, { date: '2026-12-20', amountMl: 500 }],
    completedDays: ['2026-12-20', 'garbage'],
  }, { start: '2026-12-14', end: '2026-12-20' });
  assert.equal(report.totals.calories, 600);
  assert.equal(report.totals.protein, 0);
  assert.equal(report.totals.waterMl, 500);
  const { pdf } = weeklyReportPdf({ logs: 'broken' }, { start: 'bad', end: 'bad' });
  assert.ok(Buffer.isBuffer(pdf) && pdf.length > 100);
});

test('weekly sender isolates one bad user from the rest', async () => {
  const sent = [];
  const marked = [];
  const users = [
    { id: 'bad-json', email: 'bad@example.com', json: '{not json', last_sent_week: null },
    { id: 'provider-fails', email: 'fail@example.com', json: JSON.stringify({ logs: [] }), last_sent_week: null },
    { id: 'good', email: 'good@example.com', json: JSON.stringify({ logs: [] }), last_sent_week: null },
    { id: 'already', email: 'done@example.com', json: JSON.stringify({ logs: [] }), last_sent_week: '2026-12-14' },
  ];
  const fetchImpl = async (url, options) => {
    const body = JSON.parse(options.body);
    const to = body.to?.[0] || body.to;
    if (String(to).includes('fail@')) throw new Error('provider down');
    sent.push(to);
    return { ok: true, status: 200, json: async () => ({ id: 'msg-1' }) };
  };
  const count = await runWeeklyReports({
    users,
    range: { key: '2026-12-14', start: '2026-12-14', end: '2026-12-20' },
    secret: 'test-secret',
    from: 'Oakawol <reports@example.com>',
    apiKey: 'test-key',
    fetchImpl,
    markSent: (userId, week) => { marked.push([userId, week]); },
    log: { log() {}, error() {} },
  });
  assert.equal(count, 1);
  assert.deepEqual(marked, [['good', '2026-12-14']]);
  assert.equal(sent.length, 1);
  await tick();
});

test('otp deletes and email timeouts stay scoped in server source', () => {
  const source = fs.readFileSync(new URL('./server.mjs', import.meta.url), 'utf8')
    + fs.readFileSync(new URL('./server-round6.mjs', import.meta.url), 'utf8');
  // Every OTP delete after a request or verify names the matching hash.
  const otpDeletes = source.match(/DELETE FROM otp WHERE [^']+/g) || [];
  assert.ok(otpDeletes.length >= 3);
  const bare = otpDeletes.filter(statement => !statement.includes('code_hash'));
  // Only account deletion removes every code for the email.
  assert.deepEqual(bare, ['DELETE FROM otp WHERE email = ?', 'DELETE FROM otp WHERE expires_at < ?']);
  assert.match(source, /AbortSignal\.timeout\(15000\)/);
  assert.match(source, /connectionTimeout: 10000/);
  assert.match(source, /socketTimeout: 15000/);
  // Gemini install consume is locked against a second POST.
  assert.match(source, /geminiInstallInFlight/);
  // Video admission cap and health rate limit are wired.
  assert.match(source, /video_admission_busy/);
  assert.match(source, /health_rate_limited/);
});
