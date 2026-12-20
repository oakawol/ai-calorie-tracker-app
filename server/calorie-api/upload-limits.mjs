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
