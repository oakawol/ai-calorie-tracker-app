// Fast visually lossless chat video compression helpers. The server keeps
// the source resolution and frame rate. Keep best quality is the default
// when a hard 100 MB cap would need a bitrate below the quality floor.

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
    return bottom > 0 ? top / bottom : 0;
  }
  return number(text);
}

export function parseVideoProbe(probe) {
  const streams = Array.isArray(probe?.streams) ? probe.streams : [];
  const video = streams.find(stream => stream.codec_type === 'video') || null;
  const audio = streams.find(stream => stream.codec_type === 'audio') || null;
  const durationSeconds = number(probe?.format?.duration) || number(video?.duration) || number(audio?.duration);
  return {
    durationMs: durationSeconds > 0 ? Math.round(durationSeconds * 1000) : 0,
    formatName: String(probe?.format?.format_name || ''),
    videoCodec: String(video?.codec_name || ''),
    width: Math.max(0, Math.round(number(video?.width))),
    height: Math.max(0, Math.round(number(video?.height))),
    fps: frameRate(video?.avg_frame_rate || video?.r_frame_rate),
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
  const fps = Math.max(1, Math.min(240, number(probe.fps) || 30));
  // About 0.055 bits per pixel per frame is the visually lossless floor
  // for this H264 faster preset. A long detailed video can stay above
  // 100 MB in Keep best quality mode instead of becoming visibly soft.
  const qualityFloorKbps = width && height
    ? Math.max(800, Math.ceil(width * height * fps * 0.055 / 1000))
    : 2500;
  const keepBestQuality = quality !== 'compact';
  const qualityFloorApplied = Boolean(keepBestQuality && cappedVideoKbps < qualityFloorKbps && retryScale >= 1);
  const videoKbps = qualityFloorApplied ? qualityFloorKbps : cappedVideoKbps;
  const scaledTo720 = false;
  const isMp4 = mimeType === 'video/mp4' || String(probe.formatName || '').split(',').includes('mp4');
  const isH264 = probe.videoCodec === 'h264';
  const needsEncode = Boolean(
    filterChain
    || lens
    || sourceBytes > maxBytes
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
    quality: keepBestQuality ? 'best' : 'compact',
    qualityFloorKbps,
    qualityFloorApplied,
    cappedVideoKbps,
    preset: 'faster',
    crf: retryScale < 0.85 ? 21 : retryScale < 1 ? 20 : 18,
    keyframeInterval: Math.max(24, Math.min(480, Math.round((number(probe.fps) || 30) * 2))),
  };
}

export function videoScaleFilter() {
  return "scale=w='trunc(iw/2)*2':h='trunc(ih/2)*2'";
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
    this.maxJobs = Math.max(1, Math.floor(maxJobs) || 2);
    this.batchWindowMs = Math.max(0, Math.floor(batchWindowMs) || 0);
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
