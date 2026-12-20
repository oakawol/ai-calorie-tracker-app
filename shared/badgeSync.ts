// Coalesced badge sync and room lookup for the notification bridge.
//
// A burst of socket events must not become a burst of network calls.
// The first badge sync runs at once. Events that land while it runs,
// or inside the short cooldown after it, collapse into one trailing
// sync 450ms after the last event in the burst, capped so a steady
// stream still syncs. Twenty messages in a burst are one or two
// light unread summary calls, never twenty full room lists.
//
// The banner room lookup shares one in flight fetch and reuses its
// result for half a second, so the first banner is immediate and the
// rest of the burst reuses the same room list for mute and secret
// state. The trailing badge sync then lands the exact final count.
// Invalidate detaches the in flight fetch at once. A room turning
// secret during a slow list fetch must never let that stale list
// banner the real title and text, so waiters on the detached fetch
// read a fresh list instead of the pre toggle snapshot.

export const BADGE_SYNC_TRAILING_MS = 450;
export const BADGE_SYNC_MAX_WAIT_MS = 2000;
export const ROOM_LOOKUP_REUSE_MS = 500;

export interface CoalescedSync {
  /** Run now if idle, otherwise fold into the trailing run. */
  request: () => void;
  /** Never run now. Fold into one trailing run after the burst. */
  requestTrailing: () => void;
  dispose: () => void;
}

export function createCoalescedSync(
  run: () => Promise<void>,
  delayMs = BADGE_SYNC_TRAILING_MS,
  maxWaitMs = BADGE_SYNC_MAX_WAIT_MS,
): CoalescedSync {
  let running = false;
  let queued = false;
  let queuedSince = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastFinishedAt = 0;
  let disposed = false;

  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const start = () => {
    if (disposed || running) return;
    clearTimer();
    queued = false;
    queuedSince = 0;
    running = true;
    let result: Promise<void>;
    try {
      result = run();
    } catch {
      result = Promise.resolve();
    }
    void result.catch(() => undefined).then(() => {
      running = false;
      lastFinishedAt = Date.now();
      if (!disposed && queued) schedule(delayMs);
    });
  };

  const schedule = (waitMs: number) => {
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      if (queued) start();
    }, Math.max(0, waitMs));
  };

  const markQueued = () => {
    const now = Date.now();
    if (!queued) {
      queued = true;
      queuedSince = now;
    }
    if (timer) {
      // Debounce the trailing run to the end of the burst, but never
      // push it past the max wait from the first queued event.
      const remainingCap = maxWaitMs - (now - queuedSince);
      schedule(Math.min(delayMs, Math.max(0, remainingCap)));
    }
  };

  return {
    request() {
      if (disposed) return;
      if (running || timer) {
        markQueued();
        return;
      }
      const sinceFinish = lastFinishedAt ? Date.now() - lastFinishedAt : delayMs;
      if (sinceFinish < delayMs) {
        markQueued();
        schedule(delayMs - sinceFinish);
        return;
      }
      start();
    },
    requestTrailing() {
      if (disposed) return;
      markQueued();
      if (!running && !timer) schedule(delayMs);
    },
    dispose() {
      disposed = true;
      queued = false;
      clearTimer();
    },
  };
}

export interface CoalescedLookup<T> {
  lookup: () => Promise<T>;
  invalidate: () => void;
  dispose: () => void;
}

export function createCoalescedLookup<T>(
  fetchValue: () => Promise<T>,
  reuseMs = ROOM_LOOKUP_REUSE_MS,
): CoalescedLookup<T> {
  let inFlight: Promise<T> | null = null;
  let cached: { value: T; at: number } | null = null;
  let generation = 0;
  let disposed = false;

  const lookup = (): Promise<T> => {
    if (disposed) return Promise.reject(new Error('lookup disposed'));
    if (cached && Date.now() - cached.at < reuseMs) {
      return Promise.resolve(cached.value);
    }
    if (inFlight) return inFlight;
    const startedGeneration = generation;
    let fetched: Promise<T>;
    try {
      fetched = fetchValue();
    } catch (error) {
      fetched = Promise.reject(error);
    }
    const job = fetched.then(
      value => {
        // Invalidated while this fetch ran: room state changed
        // under it, for example a room turning secret. The stale
        // snapshot is dropped and every waiter reads fresh state,
        // joining the fetch a later lookup already started when
        // there is one. Only a current generation result is cached.
        if (!disposed && generation !== startedGeneration) return lookup();
        if (!disposed) cached = { value, at: Date.now() };
        return value;
      },
      error => {
        if (!disposed && generation !== startedGeneration) return lookup();
        throw error;
      },
    );
    inFlight = job;
    const clear = () => {
      if (inFlight === job) inFlight = null;
    };
    void job.then(clear, clear);
    return job;
  };

  return {
    lookup,
    invalidate() {
      generation += 1;
      cached = null;
      // Detach, do not just mark stale. The next lookup starts a
      // fresh fetch instead of joining the pre toggle one, and the
      // detached waiters above refetch rather than banner stale
      // mute or secret state.
      inFlight = null;
    },
    dispose() {
      disposed = true;
      generation += 1;
      cached = null;
      inFlight = null;
    },
  };
}
