// Round 6 shared guards. Pure helpers stay here for direct unit tests.

export const VIDEO_UPLOAD_USER_MAX = 3;
export const VIDEO_UPLOAD_GLOBAL_MAX = 20;
export const VIDEO_UPLOAD_RESERVED_MAX_BYTES = 20 * 1024 * 1024 * 1024;
export const VIDEO_UPLOAD_DISK_HEADROOM_BYTES = 150 * 1024 * 1024;
export const LINK_PREVIEW_QUEUE_MAX = 200;
export const LINK_PREVIEW_STALE_MS = 2 * 60 * 1000;
export const ROOM_VOICE_NOTE_MAX_DURATION_MS = 5 * 60 * 1000;
export const VOICE_CLEAN_QUEUE_MAX = 12;
export const VOICE_CLEAN_MAX_WAIT_MS = 2 * 60 * 1000;
export const DOCUMENT_PREVIEW_CACHE_MAX = 64;
export const DOCUMENT_PREVIEW_CACHE_MAX_CHARS = 2 * 1024 * 1024;

export function videoUploadAdmission(input = {}) {
  const totalBytes = Math.max(0, Number(input.totalBytes) || 0);
  if ((Number(input.activeForUser) || 0) >= VIDEO_UPLOAD_USER_MAX) {
    return { status: 429, error: 'Three videos are already uploading. Let one finish first.' };
  }
  if ((Number(input.activeGlobal) || 0) >= VIDEO_UPLOAD_GLOBAL_MAX) {
    return {
      status: 503,
      error: 'Video uploads are busy right now. It will retry automatically.',
      code: 'video_admission_busy',
      retryAfter: '30',
    };
  }
  if ((Number(input.reservedBytes) || 0) + totalBytes > VIDEO_UPLOAD_RESERVED_MAX_BYTES) {
    return { status: 507, error: 'Video upload space is busy. It will retry automatically.' };
  }
  const availableBytes = Number(input.availableBytes);
  if (Number.isFinite(availableBytes)
    && availableBytes < totalBytes + VIDEO_UPLOAD_DISK_HEADROOM_BYTES) {
    return { status: 507, error: 'Server video space is low. It will retry automatically.' };
  }
  return null;
}

export function nextMusicHostId(memberIds, ownerId, excludedId = null) {
  const members = [...new Set((memberIds || []).filter(id => id && id !== excludedId))];
  if (ownerId && members.includes(ownerId)) return ownerId;
  return members[0] || null;
}

export function audioDurationLimitMs({ voiceNote, audioMaxMs } = {}) {
  return voiceNote ? ROOM_VOICE_NOTE_MAX_DURATION_MS : audioMaxMs;
}

export class BoundedSerialQueue {
  constructor({ maxWaiting = VOICE_CLEAN_QUEUE_MAX, maxWaitMs = VOICE_CLEAN_MAX_WAIT_MS, now = Date.now } = {}) {
    this.maxWaiting = Math.max(0, Math.floor(maxWaiting));
    this.maxWaitMs = Math.max(0, Number(maxWaitMs) || 0);
    this.now = now;
    this.active = false;
    this.waiting = [];
    this.droppedFull = 0;
    this.droppedOld = 0;
  }

  run(task) {
    if (this.active && this.waiting.length >= this.maxWaiting) {
      this.droppedFull += 1;
      return Promise.resolve(null);
    }
    return new Promise((resolve, reject) => {
      this.waiting.push({ task, resolve, reject, queuedAt: this.now() });
      this.pump();
    });
  }

  pump() {
    if (this.active) return;
    const entry = this.waiting.shift();
    if (!entry) return;
    if (this.now() - entry.queuedAt > this.maxWaitMs) {
      this.droppedOld += 1;
      entry.resolve(null);
      this.pump();
      return;
    }
    this.active = true;
    Promise.resolve()
      .then(entry.task)
      .then(entry.resolve, entry.reject)
      .finally(() => {
        this.active = false;
        this.pump();
      });
  }

  stats() {
    return {
      active: this.active ? 1 : 0,
      waiting: this.waiting.length,
      maxWaiting: this.maxWaiting,
      droppedFull: this.droppedFull,
      droppedOld: this.droppedOld,
    };
  }
}

export class BoundedCache {
  constructor({ maxEntries = DOCUMENT_PREVIEW_CACHE_MAX, maxWeight = DOCUMENT_PREVIEW_CACHE_MAX_CHARS, weightOf = () => 1 } = {}) {
    this.maxEntries = Math.max(1, Math.floor(maxEntries));
    this.maxWeight = Math.max(1, Number(maxWeight) || 1);
    this.weightOf = weightOf;
    this.entries = new Map();
    this.weight = 0;
  }

  get(key) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key, value) {
    const old = this.entries.get(key);
    if (old) {
      this.weight -= old.weight;
      this.entries.delete(key);
    }
    const weight = Math.max(1, Number(this.weightOf(value)) || 1);
    if (weight > this.maxWeight) return false;
    this.entries.set(key, { value, weight });
    this.weight += weight;
    while (this.entries.size > this.maxEntries || this.weight > this.maxWeight) {
      const firstKey = this.entries.keys().next().value;
      const first = this.entries.get(firstKey);
      this.entries.delete(firstKey);
      this.weight -= first.weight;
    }
    return true;
  }

  delete(key) {
    const entry = this.entries.get(key);
    if (!entry) return false;
    this.entries.delete(key);
    this.weight -= entry.weight;
    return true;
  }

  stats() {
    return { entries: this.entries.size, weight: this.weight, maxEntries: this.maxEntries };
  }
}
