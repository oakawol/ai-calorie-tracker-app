/**
 * Coalescing diary persist queue.
 *
 * Rapid edits each used to write the whole diary snapshot in turn, even
 * when a newer snapshot was already queued behind the older one. A job
 * that has not started writing yet is superseded in place by a newer job
 * for the same key: only the newest payload is written, every waiter
 * settles with that write, and the payload factory runs only for the
 * snapshot that actually lands, so superseded snapshots are never even
 * stringified.
 *
 * Safety rules the callers rely on:
 * - Jobs for different keys keep their enqueue order, so a diary write
 *   and its merge ancestor write cannot swap places.
 * - A job may carry ready promises (the dirty flag write). Writing waits
 *   for every waiter's ready promise, so dirty still lands before the
 *   cache it protects, including for a superseding snapshot.
 * - A write already in flight is never superseded. The newer snapshot
 *   queues behind it and lands last.
 * - A failed write rejects every coalesced waiter and the queue moves
 *   on to the next key instead of wedging.
 */
interface PersistJob {
  key: string;
  run: () => Promise<void>;
  ready: Promise<unknown>[];
  waiters: { resolve: () => void; reject: (error: unknown) => void }[];
  writing: boolean;
}

export class CoalescingPersistQueue {
  private jobs: PersistJob[] = [];
  private pendingByKey = new Map<string, PersistJob>();
  private draining = false;
  private drainScheduled = false;

  constructor(private readonly write: (key: string, payload: string) => Promise<void>) {}

  enqueue(key: string, payload: () => string, ready?: Promise<unknown>): Promise<void> {
    return this.enqueueTask(key, () => this.write(key, payload()), ready);
  }

  enqueueTask(key: string, run: () => Promise<void>, ready?: Promise<unknown>): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const existing = this.pendingByKey.get(key);
      if (existing && !existing.writing) {
        // Supersede in place: newest snapshot wins, position and every
        // earlier waiter (and their dirty writes) are preserved.
        existing.run = run;
        if (ready) existing.ready.push(ready);
        existing.waiters.push({ resolve, reject });
        return;
      }
      const job: PersistJob = {
        key,
        run,
        ready: ready ? [ready] : [],
        waiters: [{ resolve, reject }],
        writing: false,
      };
      this.jobs.push(job);
      this.pendingByKey.set(key, job);
      // Defer the first write by a microtask so edits landing in the
      // same tick supersede this snapshot before it ever writes.
      if (!this.draining && !this.drainScheduled) {
        this.drainScheduled = true;
        queueMicrotask(() => {
          this.drainScheduled = false;
          void this.drain();
        });
      }
    });
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      for (;;) {
        const job = this.jobs[0];
        if (!job) return;
        // Dirty before cache, for the original and any superseding edit.
        // A ready failure must not lose the diary write itself: the
        // caller already treats the dirty write as best effort and the
        // in-memory diary stays dirty for the next sync.
        let waitedReady = 0;
        while (waitedReady < job.ready.length) {
          const batch = job.ready.slice(waitedReady);
          waitedReady = job.ready.length;
          await Promise.allSettled(batch);
        }
        // A newer snapshot may have superseded this job while its dirty
        // writes settled. It is still the head job with the newest run.
        job.writing = true;
        if (this.pendingByKey.get(job.key) === job) this.pendingByKey.delete(job.key);
        try {
          await job.run();
          for (const waiter of job.waiters) waiter.resolve();
        } catch (error) {
          for (const waiter of job.waiters) waiter.reject(error);
        } finally {
          this.jobs.shift();
        }
      }
    } finally {
      this.draining = false;
    }
  }
}

// A failed native storage read is not evidence that the diary is clean.
// Retry transient bridge errors once, then let the caller retain the local
// diary and retry sync instead of adopting a cloud copy over unsaved edits.
export async function readDiaryDirtyFlag(read: () => Promise<string | null>): Promise<boolean> {
  try { return Boolean(await read()); }
  catch { return Boolean(await read()); }
}
