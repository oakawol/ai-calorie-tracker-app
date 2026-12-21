// Concurrent upload semaphore. At most 3 uploads per user and 12 in
// total may be in flight across the streaming image, document and
// audio routes plus base64 message media. Excess uploads are refused
// with 429 instead of queueing, so a phone retrying an album cannot
// pin unbounded request bodies, temp files and preview jobs.

export const UPLOAD_MAX_PER_USER = 3;
export const UPLOAD_MAX_GLOBAL = 12;

export class UploadSemaphore {
  constructor({ maxPerUser = UPLOAD_MAX_PER_USER, maxGlobal = UPLOAD_MAX_GLOBAL } = {}) {
    this.maxPerUser = Number.isFinite(maxPerUser) ? Math.max(0, Math.floor(maxPerUser)) : UPLOAD_MAX_PER_USER;
    this.maxGlobal = Number.isFinite(maxGlobal) ? Math.max(0, Math.floor(maxGlobal)) : UPLOAD_MAX_GLOBAL;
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
    this.maxActive = Number.isFinite(maxActive) ? Math.max(1, Math.floor(maxActive) || FFMPEG_MAX_ACTIVE) : FFMPEG_MAX_ACTIVE;
    this.maxWaiters = Number.isFinite(maxWaiters) ? Math.max(0, Math.floor(maxWaiters)) : FFMPEG_MAX_WAITERS;
    this.waitTimeoutMs = Number.isFinite(waitTimeoutMs) ? Math.max(1, Math.floor(waitTimeoutMs) || FFMPEG_WAIT_TIMEOUT_MS) : FFMPEG_WAIT_TIMEOUT_MS;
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
        next.settle();
        next.resolve(this.makeRelease());
      } else {
        this.active = Math.max(0, this.active - 1);
      }
    };
  }

  // A caller with its own deadline passes its abort signal and the
  // time it can still afford to wait. The wait then ends at that
  // deadline instead of the full queue timeout, the waiter leaves
  // the queue at once, and the rejection is the same typed busy
  // error a queue timeout gives, so callers refund and retry the
  // same way. A dead waiter never receives a slot later.
  acquire(options = {}) {
    const signal = options.signal || null;
    if (signal?.aborted) return Promise.reject(new FfmpegBusyError());
    if (this.active < this.maxActive && this.waiters.length === 0) {
      this.active += 1;
      return Promise.resolve(this.makeRelease());
    }
    if (this.waiters.length >= this.maxWaiters) {
      return Promise.reject(new FfmpegBusyError());
    }
    const requestedWaitMs = Number(options.waitTimeoutMs);
    const waitMs = Number.isFinite(requestedWaitMs) && requestedWaitMs > 0
      ? Math.min(this.waitTimeoutMs, requestedWaitMs)
      : this.waitTimeoutMs;
    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject, timer: null, settle: null };
      const leaveQueue = () => {
        const index = this.waiters.indexOf(waiter);
        if (index >= 0) this.waiters.splice(index, 1);
      };
      const onAbort = () => {
        leaveQueue();
        waiter.settle();
        reject(new FfmpegBusyError());
      };
      waiter.settle = () => {
        clearTimeout(waiter.timer);
        signal?.removeEventListener?.('abort', onAbort);
      };
      waiter.timer = setTimeout(() => {
        leaveQueue();
        waiter.settle();
        reject(new FfmpegBusyError());
      }, waitMs);
      signal?.addEventListener?.('abort', onAbort, { once: true });
      this.waiters.push(waiter);
      // The signal may have fired between the check above and the
      // listener landing. Never queue a waiter that is already gone.
      if (signal?.aborted) onAbort();
    });
  }

  async run(task, options = {}) {
    const release = await this.acquire(options);
    try {
      if (options.signal?.aborted) throw new FfmpegBusyError();
      return await task();
    } finally {
      release();
    }
  }
}
