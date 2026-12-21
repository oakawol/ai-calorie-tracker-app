import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  R2VideoStorage,
  makeR2ImageKey,
  makeR2VideoKey,
  parseR2ListXml,
  presignR2Get,
  r2AlertLevel,
  r2CanStore,
  r2ConfigFromEnv,
  signR2Request,
  validR2ImageKey,
  validR2ObjectKey,
  validR2VideoKey,
} from './video-storage.mjs';
import {
  VideoEncodeQueue,
  buildVideoEncodeArgs,
  mp4HasFastStart,
  parseVideoProbe,
  videoCompressionPlan,
} from './video-compression.mjs';

const config = r2ConfigFromEnv({
  R2_ACCOUNT_ID: '123456789abcdef0123456789abcdef0',
  R2_BUCKET: 'oakawol-videos',
  R2_ACCESS_KEY_ID: 'test-access-key',
  R2_SECRET_ACCESS_KEY: 'test-secret-key',
});

test('R2 stays disabled safely until every server value exists', () => {
  const missing = r2ConfigFromEnv({});
  assert.equal(missing.configured, false);
  assert.deepEqual(missing.missing, [
    'R2_ACCOUNT_ID',
    'R2_BUCKET',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
    'R2_ENDPOINT',
  ]);
  assert.equal(config.configured, true);
  assert.equal(config.endpoint, 'https://123456789abcdef0123456789abcdef0.r2.cloudflarestorage.com');
  assert.equal(config.signedUrlTtlSeconds, 600);
});

test('R2 alerts and stop limit keep storage inside the free allowance', () => {
  assert.equal(r2AlertLevel(6_999_999_999), null);
  assert.equal(r2AlertLevel(7_000_000_000).label, '7 GB');
  assert.equal(r2AlertLevel(8_500_000_000).label, '8.5 GB');
  assert.equal(r2AlertLevel(9_500_000_000).label, '9.5 GB');
  assert.equal(r2CanStore(9_480_000_000, 0, 20_000_000), true);
  assert.equal(r2CanStore(9_480_000_000, 1, 20_000_000), false);
  assert.equal(r2CanStore(0, 0, 0), false);
});

test('R2 video keys are random and contain no user or room data', () => {
  const key = makeR2VideoKey(new Date('2026-12-16T12:00:00Z'), 'a'.repeat(32));
  assert.equal(key, 'videos/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.mp4');
  assert.equal(validR2VideoKey(key), true);
  assert.equal(validR2VideoKey('videos/2026/12/user-room.mp4'), false);
});

test('R2 image keys are random and contain no user or room data', () => {
  const key = makeR2ImageKey('original', 'png', new Date('2026-12-17T12:00:00Z'), 'b'.repeat(32));
  assert.equal(key, 'images/original/2026/12/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.png');
  assert.equal(validR2ImageKey(key), true);
  assert.equal(validR2ObjectKey(key), true);
  assert.equal(validR2ImageKey('images/original/2026/12/user-room.png'), false);
  assert.match(presignR2Get(config, key, 600, new Date('2026-12-17T12:00:00Z')).url, /images%2Foriginal|images\/original/);
});

test('SigV4 request signing is deterministic and does not expose the secret', () => {
  const signed = signR2Request(config, {
    method: 'PUT',
    key: 'videos/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.mp4',
    headers: {
      'content-length': '123',
      'content-type': 'video/mp4',
      'x-amz-meta-sha256': 'b'.repeat(64),
    },
    payloadHash: 'UNSIGNED-PAYLOAD',
    date: new Date('2026-12-16T12:00:00Z'),
  });
  assert.match(signed.url, /^https:\/\/123456789abcdef0123456789abcdef0\.r2\.cloudflarestorage\.com\/oakawol-videos\/videos\/2026\/12\//);
  assert.match(signed.headers.authorization, /^AWS4-HMAC-SHA256 Credential=test-access-key\/20261216\/auto\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date;x-amz-meta-sha256, Signature=[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(signed).includes('test-secret-key'), false);
});

test('presigned GET lasts ten minutes and signs only the host', () => {
  const signed = presignR2Get(
    config,
    'videos/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.mp4',
    600,
    new Date('2026-12-16T12:00:00Z'),
  );
  const url = new URL(signed.url);
  assert.equal(url.searchParams.get('X-Amz-Expires'), '600');
  assert.equal(url.searchParams.get('X-Amz-SignedHeaders'), 'host');
  assert.match(url.searchParams.get('X-Amz-Signature'), /^[a-f0-9]{64}$/);
  assert.equal(signed.expiresAt, Date.parse('2026-12-16T12:10:00Z'));
  assert.equal(signed.url.includes('test-secret-key'), false);
});

test('R2 list XML parses keys sizes dates and continuation', () => {
  const parsed = parseR2ListXml(`
    <ListBucketResult>
      <IsTruncated>true</IsTruncated>
      <NextContinuationToken>next&amp;token</NextContinuationToken>
      <Contents>
        <Key>videos/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.mp4</Key>
        <Size>12345</Size>
        <LastModified>2026-12-16T12:00:00.000Z</LastModified>
        <ETag>&quot;abc&quot;</ETag>
      </Contents>
    </ListBucketResult>`);
  assert.equal(parsed.truncated, true);
  assert.equal(parsed.nextContinuationToken, 'next&token');
  assert.deepEqual(parsed.objects, [{
    key: 'videos/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.mp4',
    bytes: 12345,
    lastModified: Date.parse('2026-12-16T12:00:00Z'),
    etag: 'abc',
  }]);
});

test('R2 put head and delete use signed S3 requests', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oakawol-r2-'));
  const file = path.join(dir, 'video.mp4');
  fs.writeFileSync(file, Buffer.alloc(1234, 7));
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (init.body && typeof init.body[Symbol.asyncIterator] === 'function') {
      for await (const chunk of init.body) void chunk;
    }
    if (init.method === 'HEAD') {
      return new Response(null, {
        status: 200,
        headers: {
          'content-length': '1234',
          'content-type': 'video/mp4',
          'x-amz-meta-sha256': 'c'.repeat(64),
          etag: '"etag-one"',
        },
      });
    }
    return new Response(init.method === 'DELETE' ? null : '', { status: init.method === 'DELETE' ? 204 : 200, headers: { etag: '"etag-one"' } });
  };
  const storage = new R2VideoStorage(config, fetchImpl, { retryDelayMs: 0 });
  const key = 'videos/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.mp4';
  const put = await storage.putFile(key, file, { bytes: 1234, sha256: 'c'.repeat(64) });
  const head = await storage.head(key);
  const deleted = await storage.delete(key);
  assert.equal(put.bytes, 1234);
  assert.equal(head.bytes, 1234);
  assert.equal(head.sha256, 'c'.repeat(64));
  assert.equal(deleted, true);
  assert.deepEqual(calls.map(call => call.init.method), ['PUT', 'HEAD', 'DELETE']);
  assert.ok(calls.every(call => String(call.init.headers.authorization).startsWith('AWS4-HMAC-SHA256 ')));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('R2 getFile downloads and verifies bytes and sha256', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oakawol-r2-get-'));
  const file = path.join(dir, 'original.jpg');
  const bytes = Buffer.from('sharp-original-bytes');
  const sha256 = (await import('node:crypto')).createHash('sha256').update(bytes).digest('hex');
  const storage = new R2VideoStorage(config, async () => new Response(bytes, { status: 200 }), { retryDelayMs: 0 });
  const key = 'images/original/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg';
  const got = await storage.getFile(key, file, { bytes: bytes.length, sha256 });
  assert.equal(got.bytes, bytes.length);
  assert.ok(fs.readFileSync(file).equals(bytes));
  await assert.rejects(() => storage.getFile(key, file, { bytes: bytes.length, sha256: 'b'.repeat(64) }));
  assert.equal(fs.existsSync(file), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('probe parsing finds codecs dimensions frame rate and audio bitrate', () => {
  const probe = parseVideoProbe({
    format: { duration: '12.5', format_name: 'mov,mp4,m4a,3gp,3g2,mj2' },
    streams: [
      { codec_type: 'video', codec_name: 'hevc', width: 1920, height: 1080, avg_frame_rate: '30000/1001' },
      { codec_type: 'audio', codec_name: 'aac', bit_rate: '160000' },
    ],
  });
  assert.equal(probe.durationMs, 12500);
  assert.equal(probe.videoCodec, 'hevc');
  assert.equal(probe.audioCodec, 'aac');
  assert.equal(probe.audioBitrate, 160000);
  assert.ok(probe.fps > 29 && probe.fps < 30);
});

test('compression plan skips small H264 MP4 and encodes large or HEVC video fast', () => {
  const probe = {
    formatName: 'mov,mp4',
    videoCodec: 'h264',
    audioCodec: 'aac',
    audioBitrate: 160000,
    hasAudio: true,
    fps: 30,
  };
  const keep = videoCompressionPlan({
    sourceBytes: 10 * 1024 * 1024,
    durationMs: 60000,
    mimeType: 'video/mp4',
    probe,
    fastStart: true,
  });
  assert.equal(keep.action, 'keep');
  assert.equal(keep.audioCopy, true);
  const remux = videoCompressionPlan({
    sourceBytes: 10 * 1024 * 1024,
    durationMs: 60000,
    mimeType: 'video/mp4',
    probe,
    fastStart: false,
  });
  assert.equal(remux.action, 'remux');
  const encode = videoCompressionPlan({
    sourceBytes: 80 * 1024 * 1024,
    durationMs: 60000,
    mimeType: 'video/quicktime',
    probe: { ...probe, videoCodec: 'hevc' },
  });
  assert.equal(encode.action, 'encode');
  assert.equal(encode.preset, 'veryfast');
  assert.equal(encode.crf, 23);
  assert.equal(encode.audioCopy, true);
  assert.equal(encode.keyframeInterval, 60);
  const args = buildVideoEncodeArgs({
    inputArgs: ['-y', '-i', 'source.mov'],
    filterArgs: ['-vf', 'scale=1920:1080'],
    plan: encode,
    threads: 2,
    outputPath: 'final.mp4',
  });
  assert.ok(args.includes('veryfast'));
  assert.ok(args.includes('23'));
  assert.ok(args.includes('copy'));
  assert.ok(args.includes('+faststart'));
  assert.equal(args[args.indexOf('-threads') + 1], '2');
  const longBest = videoCompressionPlan({
    sourceBytes: 500 * 1024 * 1024,
    durationMs: 10 * 60 * 1000,
    mimeType: 'video/quicktime',
    probe: { ...probe, videoCodec: 'hevc', width: 1920, height: 1080 },
    quality: 'best',
  });
  assert.equal(longBest.qualityFloorApplied, false);
  assert.ok(longBest.videoKbps <= 6000);
  assert.equal(longBest.scaledTo720, true);
  const longCompact = videoCompressionPlan({
    sourceBytes: 500 * 1024 * 1024,
    durationMs: 10 * 60 * 1000,
    mimeType: 'video/quicktime',
    probe: { ...probe, videoCodec: 'hevc', width: 1920, height: 1080 },
    quality: 'compact',
  });
  assert.equal(longCompact.qualityFloorApplied, false);
});

test('MP4 fast start detection reads top level boxes', () => {
  const box = (type, payloadBytes = 0) => {
    const buffer = Buffer.alloc(8 + payloadBytes);
    buffer.writeUInt32BE(buffer.length, 0);
    buffer.write(type, 4, 'ascii');
    return buffer;
  };
  assert.equal(mp4HasFastStart(Buffer.concat([box('ftyp', 8), box('moov', 8), box('mdat', 8)])), true);
  assert.equal(mp4HasFastStart(Buffer.concat([box('ftyp', 8), box('mdat', 8), box('moov', 8)])), false);
});

test('encode queue runs two jobs and gives a lone job four threads', async () => {
  const loneQueue = new VideoEncodeQueue({ maxJobs: 2, batchWindowMs: 1 });
  assert.equal(await loneQueue.run(async threads => threads), 4);
  const pairQueue = new VideoEncodeQueue({ maxJobs: 2, batchWindowMs: 5 });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const first = pairQueue.run(async threads => { await gate; return threads; });
  const second = pairQueue.run(async threads => { await gate; return threads; });
  const third = pairQueue.run(async threads => threads);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(pairQueue.stats(), { active: 2, queued: 1, maxJobs: 2 });
  release();
  assert.deepEqual(await Promise.all([first, second, third]), [2, 2, 2]);
});
