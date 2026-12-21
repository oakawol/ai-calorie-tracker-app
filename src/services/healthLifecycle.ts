/** Cache successful native initialization, share concurrent probes, and
 * retry temporarily unavailable providers only after a short cooldown. */
export function retryableHealthLoader<T>(initialize: () => Promise<T | null>, retryMs = 30_000): () => Promise<T | null> {
  let pending: Promise<T | null> | undefined;
  let available: T | null = null;
  let retryAt = 0;
  return () => {
    if (available) return Promise.resolve(available);
    if (pending) return pending;
    if (Date.now() < retryAt) return Promise.resolve(null);
    const job = Promise.resolve().then(initialize).catch(() => null).then(result => {
      if (result) available = result;
      else retryAt = Date.now() + retryMs;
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
