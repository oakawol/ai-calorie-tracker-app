import assert from 'node:assert/strict';
import test from 'node:test';
import { videoCompressionPlan, videoScaleFilter, parseVideoProbe, VIDEO_STORED_TARGET_BYTES } from './video-compression.mjs';
import { FfmpegSemaphore, UploadSemaphore } from './upload-limits.mjs';
import { stripImageMetadataBuffer } from './image-metadata.mjs';

const small = { sourceBytes: 2 * 1024 * 1024, durationMs: 10000, mimeType: 'video/mp4', fastStart: true };
const h264 = { formatName: 'mp4', videoCodec: 'h264', hasAudio: false, width: 1280, height: 720, fps: 30 };

test('compatible MP4 cannot bypass intended preview size and frame rate caps', () => {
  assert.equal(videoCompressionPlan({ ...small, probe: h264 }).action, 'keep');
  assert.equal(videoCompressionPlan({ ...small, probe: { ...h264, width: 3840, height: 2160 } }).action, 'encode');
  assert.equal(videoCompressionPlan({ ...small, probe: { ...h264, fps: 60 } }).action, 'encode');
});
test('portrait 720p fits without quality loss and low fps is not upsampled during required encode', () => {
  const portrait = videoCompressionPlan({ ...small, probe: { ...h264, width: 720, height: 1280, fps: 15 } });
  assert.equal(portrait.scaledTo720, false);
  const low = videoCompressionPlan({ ...small, probe: { ...h264, videoCodec: 'hevc', fps: 15 } });
  assert.equal(low.action, 'encode');
  assert.doesNotMatch(videoScaleFilter(low), /fps=30/);
});
test('malformed probe metadata falls back to finite valid duration and frame rate', () => {
  const probe = parseVideoProbe({
    format: { duration: '-10' },
    streams: [{ codec_type: 'video', avg_frame_rate: '0/0', r_frame_rate: '15/1', duration: '12.5', width: 720, height: 1280 }],
  });
  assert.equal(probe.durationMs, 12500);
  assert.equal(probe.fps, 15);
  assert.equal(parseVideoProbe({ streams: [{ codec_type: 'video', avg_frame_rate: 'Infinity/1' }] }).fps, 0);
});
test('long production video fits the planned bitrate budget including audio', () => {
  const plan = videoCompressionPlan({ sourceBytes: 500*1024*1024, durationMs: 600000, probe: { ...h264, videoCodec: 'hevc', hasAudio: true, audioCodec: 'aac', audioBitrate: 192000 } });
  assert.ok(plan.videoKbps + plan.audioKbps <= plan.totalKbps);
  assert.ok(plan.targetBytes < VIDEO_STORED_TARGET_BYTES);
});
test('cancel immediately after FFmpeg slot acquisition does not start child work', async () => {
  const sem = new FfmpegSemaphore({ maxActive: 1 });
  let started = 0;
  const controller = new AbortController();
  const job = sem.run(() => { started++; }, { signal: controller.signal });
  controller.abort();
  await assert.rejects(job, error => error.code === 'ffmpeg_busy');
  assert.equal(started, 0);
  assert.equal(sem.stats().active, 0);
});
test('nonfinite media concurrency options cannot remove resource caps', () => {
  const ff = new FfmpegSemaphore({ maxActive: Infinity, maxWaiters: Infinity, waitTimeoutMs: Infinity });
  const up = new UploadSemaphore({ maxGlobal: Infinity, maxPerUser: Infinity });
  assert.ok(Number.isFinite(ff.maxActive) && Number.isFinite(ff.maxWaiters) && Number.isFinite(ff.waitTimeoutMs));
  assert.ok(Number.isFinite(up.maxGlobal) && Number.isFinite(up.maxPerUser));
});
test('JPEG metadata stripper cannot claim a truncated scan with no EOI is safe', () => {
  // SOI, small scan, comment segment, but no End Of Image marker.
  const truncated = Buffer.from([0xff,0xd8,0xff,0xda,0,2,0x11,0xff,0xfe,0,2]);
  assert.equal(stripImageMetadataBuffer(truncated, 'image/jpeg'), null);
});

test('cancel after queued FFmpeg handoff releases the transferred slot', async () => {
  const sem = new FfmpegSemaphore({ maxActive: 1 });
  const release = await sem.acquire();
  const controller = new AbortController();
  let started = false;
  const next = sem.run(() => { started = true; }, { signal: controller.signal });
  release();
  controller.abort();
  await assert.rejects(next, error => error.code === 'ffmpeg_busy');
  assert.equal(started, false);
  assert.equal(sem.stats().active, 0);
  assert.equal(sem.stats().waiting, 0);
});

test('complete JPEG scan still strips comments and keeps image bytes', () => {
  const complete = Buffer.from([0xff,0xd8,0xff,0xda,0,2,0x11,0xff,0xfe,0,2,0xff,0xd9]);
  const result = stripImageMetadataBuffer(complete, 'image/jpeg');
  assert.ok(result);
  assert.deepEqual(result.buffer, Buffer.from([0xff,0xd8,0xff,0xda,0,2,0x11,0xff,0xd9]));
});
