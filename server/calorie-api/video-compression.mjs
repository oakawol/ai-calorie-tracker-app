// Fast chat video preview helpers. The preview is the playable
// copy only: at most 720p, at most 30 fps, veryfast preset. The
// original file is kept untouched beside it, so preview speed
// never costs original quality.

export const VIDEO_TARGET_RATIO = 0.97;
export const VIDEO_SOURCE_MAX_BYTES = 500 * 1024 * 1024;
export const VIDEO_STORED_TARGET_BYTES = 100 * 1024 * 1024;
export const VIDEO_UPLOAD_PART_BYTES = 8 * 1024 * 1024;

function number(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function frameRate(value) {
  const text = String(value || '');
  if (text.includes('/')) {
    const [top, bottom] = text.split('/').map(Number);
    const rate = bottom > 0 ? top / bottom : 0;
    return Number.isFinite(rate) && rate > 0 ? rate : 0;
  }
  return Math.max(0, number(text));
}

export function parseVideoProbe(probe) {
  const streams = Array.isArray(probe?.streams) ? probe.streams : [];
  const video = streams.find(stream => stream?.codec_type === 'video') || null;
  const audio = streams.find(stream => stream?.codec_type === 'audio') || null;
  const durationSeconds = [probe?.format?.duration, video?.duration, audio?.duration]
    .map(number).find(value => value > 0 && value <= Number.MAX_SAFE_INTEGER / 1000) || 0;
  return {
    durationMs: durationSeconds > 0 ? Math.round(durationSeconds * 1000) : 0,
    formatName: String(probe?.format?.format_name || ''),
    videoCodec: String(video?.codec_name || ''),
    width: Math.max(0, Math.round(number(video?.width))),
    height: Math.max(0, Math.round(number(video?.height))),
    fps: frameRate(video?.avg_frame_rate) || frameRate(video?.r_frame_rate),
    audioCodec: String(audio?.codec_name || ''),
    audioBitrate: Math.max(0, Math.round(number(audio?.bit_rate))),
    hasAudio: Boolean(audio),
  };
}

export function mp4HasFastStart(buffer) {
  if (!buffer || buffer.length < 8) return false;
  let offset = 0;
  let moovAt = -1;
  let mdatAt = -1;
  while (offset + 8 <= buffer.length) {
    let size = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    let headerSize = 8;
    if (size === 1) {
      if (offset + 16 > buffer.length) break;
      const large = buffer.readBigUInt64BE(offset + 8);
      if (large > BigInt(Number.MAX_SAFE_INTEGER)) break;
      size = Number(large);
      headerSize = 16;
    } else if (size === 0) {
      size = buffer.length - offset;
    }
    if (size < headerSize) break;
    if (type === 'moov' && moovAt < 0) moovAt = offset;
    if (type === 'mdat' && mdatAt < 0) mdatAt = offset;
    if (moovAt >= 0 && mdatAt >= 0) return moovAt < mdatAt;
    offset += size;
  }
  return moovAt >= 0 && mdatAt < 0;
}

export function videoCompressionPlan({
  sourceBytes,
  durationMs,
  mimeType,
  probe = {},
  filterChain = null,
  lens = null,
  maxBytes = VIDEO_STORED_TARGET_BYTES,
  fastStart = true,
  retryScale = 1,
  quality = 'best',
} = {}) {
  const seconds = Math.max(1, number(durationMs) / 1000);
  const targetBytes = Math.floor(maxBytes * VIDEO_TARGET_RATIO);
  const totalKbps = Math.floor(targetBytes * 8 / seconds / 1000);
  const sourceAudioKbps = Math.ceil(number(probe.audioBitrate) / 1000);
  const audioCopy = Boolean(probe.hasAudio && probe.audioCodec === 'aac' && sourceAudioKbps > 0 && sourceAudioKbps <= 192);
  const audioKbps = !probe.hasAudio ? 0 : audioCopy ? sourceAudioKbps : 160;
  const cappedVideoKbps = Math.max(300, Math.floor((totalKbps - audioKbps) * retryScale));
  const width = Math.max(0, number(probe.width));
  const height = Math.max(0, number(probe.height));
  const limitFps = number(probe.fps) > 30;
  // Preview bitrate cap: 720p30 needs far less than the old
  // full resolution quality floor. A short video no longer gets
  // a 100 MB budget spread over a few seconds.
  const qualityFloorKbps = 2500;
  const keepBestQuality = quality !== 'compact';
  const qualityFloorApplied = false;
  const videoKbps = Math.min(cappedVideoKbps, 6000);
  const scaledTo720 = Math.max(width, height) > 1280 || Math.min(width, height) > 720;
  const isMp4 = mimeType === 'video/mp4' || String(probe.formatName || '').split(',').includes('mp4');
  const isH264 = probe.videoCodec === 'h264';
  const needsEncode = Boolean(
    filterChain
    || lens
    || sourceBytes > maxBytes
    || scaledTo720
    || limitFps
    || !isMp4
    || !isH264
    || retryScale < 1,
  );
  return {
    action: needsEncode ? 'encode' : fastStart ? 'keep' : 'remux',
    targetBytes,
    totalKbps,
    videoKbps,
    audioKbps,
    audioCopy,
    hasAudio: Boolean(probe.hasAudio),
    scaledTo720,
    limitFps,
    quality: keepBestQuality ? 'best' : 'compact',
    qualityFloorKbps,
    qualityFloorApplied,
    cappedVideoKbps,
    preset: 'veryfast',
    crf: retryScale < 0.85 ? 25 : retryScale < 1 ? 24 : 23,
    keyframeInterval: 60,
  };
}

export function videoScaleFilter(plan = {}) {
  // Keep portrait and landscape in their respective 720p envelopes.
  // Do not inflate a low-FPS input with duplicate frames.
  const scale = "scale=w='min(iw,if(gte(iw,ih),1280,720))':h='min(ih,if(gte(iw,ih),720,1280))':force_original_aspect_ratio=decrease:force_divisible_by=2";
  return plan.limitFps ? `fps=30,${scale}` : scale;
}

export function buildVideoEncodeArgs({
  inputArgs,
  filterArgs,
  plan,
  threads = 2,
  outputPath,
  videoMap = '0:v:0',
}) {
  const audioArgs = !plan.hasAudio
    ? ['-an']
    : plan.audioCopy
      ? ['-c:a', 'copy']
      : ['-c:a', 'aac', '-b:a', `${plan.audioKbps}k`];
  return [
    ...inputArgs,
    ...filterArgs,
    '-map', videoMap,
    ...(plan.hasAudio ? ['-map', '0:a:0?'] : []),
    '-sn', '-dn',
    '-c:v', 'libx264',
    '-preset', plan.preset,
    '-crf', String(plan.crf),
    '-maxrate', `${plan.videoKbps}k`,
    '-bufsize', `${plan.videoKbps * 2}k`,
    '-profile:v', 'high',
    '-pix_fmt', 'yuv420p',
    '-fpsmax', '30',
    '-g', String(plan.keyframeInterval),
    '-keyint_min', String(plan.keyframeInterval),
    '-sc_threshold', '0',
    '-threads', String(Math.max(1, Math.min(8, Math.floor(threads) || 2))),
    ...audioArgs,
    '-map_metadata', '-1',
    '-movflags', '+faststart',
    outputPath,
  ];
}

export function buildVideoRemuxArgs({ sourcePath, outputPath }) {
  return [
    '-y', '-i', sourcePath,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-c', 'copy',
    '-map_metadata', '-1',
    '-movflags', '+faststart',
    outputPath,
  ];
}

// Two encode jobs can run together. A lone job gets four threads. When a
// second job is already waiting each job gets two threads so the four core
// server is used without one video starving the next.
export class VideoEncodeQueue {
  constructor({ maxJobs = 2, batchWindowMs = 250 } = {}) {
    this.maxJobs = Number.isFinite(maxJobs) ? Math.max(1, Math.floor(maxJobs) || 2) : 2;
    this.batchWindowMs = Number.isFinite(batchWindowMs) ? Math.max(0, Math.floor(batchWindowMs)) : 250;
    this.active = 0;
    this.queue = [];
    this.timer = null;
  }

  run(task) {
    return new Promise((resolve, reject) => {
      this.queue.push({ task, resolve, reject });
      this.schedule();
    });
  }

  schedule() {
    if (this.timer || this.active >= this.maxJobs || !this.queue.length) return;
    if (this.active === 0 && this.batchWindowMs > 0) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.pump();
      }, this.batchWindowMs);
      this.timer.unref?.();
      return;
    }
    this.pump();
  }

  pump() {
    while (this.active < this.maxJobs && this.queue.length) {
      const next = this.queue.shift();
      const threads = this.active === 0 && this.queue.length === 0 ? 4 : 2;
      this.active += 1;
      Promise.resolve()
        .then(() => next.task(threads))
        .then(next.resolve, next.reject)
        .finally(() => {
          this.active -= 1;
          this.schedule();
        });
    }
  }

  stats() {
    return { active: this.active, queued: this.queue.length, maxJobs: this.maxJobs };
  }
}
