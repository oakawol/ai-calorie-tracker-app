/** Bounded render work: at most one deferred section per animation frame.
 * Cancellations do not leave a scheduled frame alive with an empty queue. */
export function createTabRevealQueue(
  requestFrame: (callback: () => void) => number,
  cancelFrame: (handle: number) => void,
) {
  const jobs = new Set<() => void>();
  let frame: number | null = null;
  const schedule = () => {
    if (frame !== null || !jobs.size) return;
    frame = requestFrame(() => {
      frame = null;
      const next = jobs.values().next().value;
      if (next) {
        jobs.delete(next);
        try { next(); } finally { schedule(); }
      }
    });
  };
  return function enqueue(reveal: () => void) {
    // Give each component its own cancellable queue entry.
    const job = () => reveal();
    jobs.add(job);
    schedule();
    return () => {
      jobs.delete(job);
      if (frame !== null && !jobs.size) {
        cancelFrame(frame);
        frame = null;
      }
    };
  };
}
