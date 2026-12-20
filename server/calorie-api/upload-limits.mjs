// Concurrent upload semaphore. At most 3 uploads per user and 12 in
// total may be in flight across the streaming image, document and
// audio routes plus base64 message media. Excess uploads are refused
// with 429 instead of queueing, so a phone retrying an album cannot
// pin unbounded request bodies, temp files and preview jobs.

export const UPLOAD_MAX_PER_USER = 3;
export const UPLOAD_MAX_GLOBAL = 12;

export class UploadSemaphore {
  constructor({ maxPerUser = UPLOAD_MAX_PER_USER, maxGlobal = UPLOAD_MAX_GLOBAL } = {}) {
    this.maxPerUser = maxPerUser;
    this.maxGlobal = maxGlobal;
    this.activeGlobal = 0;
    this.activeByUser = new Map();
  }

  activeFor(userId) {
    return this.activeByUser.get(userId) || 0;
  }

  // Returns an idempotent release function, or null when either cap
  // is already reached.
  tryAcquire(userId) {
    if (this.activeGlobal >= this.maxGlobal) return null;
    if (this.activeFor(userId) >= this.maxPerUser) return null;
    this.activeGlobal += 1;
    this.activeByUser.set(userId, this.activeFor(userId) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.activeGlobal = Math.max(0, this.activeGlobal - 1);
      const remaining = this.activeFor(userId) - 1;
      if (remaining > 0) this.activeByUser.set(userId, remaining);
      else this.activeByUser.delete(userId);
    };
  }
}

// FFmpeg work is CPU bound on a small server. At most 3 jobs run at
// once, at most 32 more may wait, and a waiter gives up after 120
// seconds with a typed 503 instead of queueing forever behind long
// video encodes. Every ffmpeg path, including the buffered waveform
// path, must go through this semaphore.
export const FFMPEG_MAX_ACTIVE = 3;
export const FFMPEG_MAX_WAITERS = 32;
export const FFMPEG_WAIT_TIMEOUT_MS = 120000;

export class FfmpegBusyError extends Error {
  constructor(message = 'Media processing is busy. Please try again shortly.') {
    super(message);
    this.name = 'FfmpegBusyError';
    this.status = 503;
    this.code = 'ffmpeg_busy';
  }
}

export class FfmpegSemaphore {
  constructor({
    maxActive = FFMPEG_MAX_ACTIVE,
    maxWaiters = FFMPEG_MAX_WAITERS,
    waitTimeoutMs = FFMPEG_WAIT_TIMEOUT_MS,
  } = {}) {
    this.maxActive = Math.max(1, Math.floor(maxActive) || FFMPEG_MAX_ACTIVE);
    this.maxWaiters = Math.max(0, Math.floor(maxWaiters) || 0);
    this.waitTimeoutMs = Math.max(1, Math.floor(waitTimeoutMs) || FFMPEG_WAIT_TIMEOUT_MS);
    this.active = 0;
    this.waiters = [];
  }

  stats() {
    return { active: this.active, waiting: this.waiters.length, maxActive: this.maxActive, maxWaiters: this.maxWaiters };
  }

  makeRelease() {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.waiters.shift();
      if (next) {
        // Hand the slot straight to the next waiter. Active stays the
        // same, so a new arrival can never steal a freed slot.
        clearTimeout(next.timer);
        next.resolve(this.makeRelease());
      } else {
        this.active = Math.max(0, this.active - 1);
      }
    };
  }

  acquire() {
    if (this.active < this.maxActive && this.waiters.length === 0) {
      this.active += 1;
      return Promise.resolve(this.makeRelease());
    }
    if (this.waiters.length >= this.maxWaiters) {
      return Promise.reject(new FfmpegBusyError());
    }
    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        const index = this.waiters.indexOf(waiter);
        if (index >= 0) this.waiters.splice(index, 1);
        reject(new FfmpegBusyError());
      }, this.waitTimeoutMs);
      this.waiters.push(waiter);
    });
  }

  async run(task) {
    const release = await this.acquire();
    try {
      return await task();
    } finally {
      release();
    }
  }
}
