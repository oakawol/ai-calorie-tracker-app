/** A past cache entry stays warm only inside its window. A device clock
 * correction must not extend a brief native-reading or permission cache. */
export function healthCacheFresh(at: number, ttl: number): boolean {
  const age = Date.now() - at;
  return age >= 0 && age < ttl;
}

/** Cache successful native initialization, share concurrent probes, and
 * retry temporarily unavailable providers only after a short cooldown. */
export function retryableHealthLoader<T>(initialize: () => Promise<T | null>, retryMs = 30_000): () => Promise<T | null> {
  let pending: Promise<T | null> | undefined;
  let available: T | null = null;
  let lastFailure: number | undefined;
  return () => {
    if (available) return Promise.resolve(available);
    if (pending) return pending;
    if (lastFailure !== undefined && healthCacheFresh(lastFailure, retryMs)) return Promise.resolve(null);
    const job = Promise.resolve().then(initialize).catch(() => null).then(result => {
      if (result) available = result;
      else lastFailure = Date.now();
      return result;
    });
    pending = job;
    void job.then(() => { if (pending === job) pending = undefined; });
    return job;
  };
}

/** Permission sheets may resolve in either order. Only the most recent
 * explicit action may persist its result. Native prompts never occupy
 * the write queue, so disconnect can complete while an old sheet is open. */
export function createHealthIntentQueue() {
  const latest = new Map<string, symbol>();
  let queue: Promise<unknown> = Promise.resolve();
  return {
    begin(key: string) {
      const token = Symbol();
      latest.set(key, token);
      const current = () => latest.get(key) === token;
      return {
        current,
        async commit(work: (current: () => boolean) => Promise<void>) {
          const job = queue.catch(() => undefined).then(async () => {
            if (current()) await work(current);
          });
          queue = job;
          await job;
        },
        finish() { if (current()) latest.delete(key); },
      };
    },
    cancel(key: string) { latest.delete(key); },
  };
}

/**
 * Native health reads and writes stay serial, with at most one trailing
 * sync. Unlike an automatic foreground refresh, an explicit "Sync now"
 * tap must wait for its actual queued force-sync (and see its failure).
 * A later session replaces queued work, never runs another owner's job.
 */
export function createHealthSyncQueue() {
  type Waiter = { resolve(): void; reject(error: unknown): void };
  type Job = {
    turn: number;
    manual: boolean;
    current(): boolean;
    run(manual: boolean): Promise<void>;
    waiters: Waiter[];
  };
  let running = false;
  let queued: Job | null = null;
  const staleSession = () => new Error('Your account changed. Please try again.');
  const launch = (job: Job) => {
    running = true;
    void (async () => {
      try {
        if (!job.current()) throw staleSession();
        await job.run(job.manual);
        if (!job.current()) throw staleSession();
        for (const waiter of job.waiters) waiter.resolve();
      } catch (error) {
        for (const waiter of job.waiters) waiter.reject(error);
      } finally {
        running = false;
        const next = queued;
        queued = null;
        if (next) launch(next);
      }
    })();
  };

  return (turn: number, manual: boolean, current: Job['current'], run: Job['run']): Promise<void> => {
    const alreadyRunning = running;
    // Preserve automatic refresh's nonblocking behavior while another sync
    // runs. Manual callers share completion of the latest queued force-sync.
    const waiters: Waiter[] = [];
    const completion = manual || !alreadyRunning
      ? new Promise<void>((resolve, reject) => { waiters.push({
          resolve,
          reject: manual ? reject : () => resolve(),
        }); })
      : Promise.resolve();
    if (!alreadyRunning) {
      launch({ turn, manual, current, run, waiters });
    } else if (queued?.turn === turn) {
      queued.manual ||= manual;
      queued.current = current;
      queued.run = run;
      queued.waiters.push(...waiters);
    } else {
      for (const waiter of queued?.waiters ?? []) waiter.reject(staleSession());
      queued = { turn, manual, current, run, waiters };
    }
    return completion;
  };
}
