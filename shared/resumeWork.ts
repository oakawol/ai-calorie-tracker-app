/** Preserve every actual return from inactive/background (including native
 * permission prompts), but duplicate active notifications must not fan out. */
export function createActivationTracker(initial: string | null | undefined) {
  let previous = initial;
  let epoch = 0;
  return {
    observe(state: string): boolean {
      const returned = state === 'active' && previous !== 'active';
      previous = state;
      if (returned) epoch += 1;
      return returned;
    },
    epoch: () => epoch,
  };
}

/** Equivalent work within one activation may join an in-flight run, but
 * a newer activation or a settled (including failed) job always gets
 * a new run. Ownership belongs to the enclosing account effect. */
export function createActivationFlight<T>(run: () => Promise<T>) {
  let pending: { epoch: number; promise: Promise<T> } | null = null;
  return (epoch: number): Promise<T> => {
    if (pending?.epoch === epoch) return pending.promise;
    let promise: Promise<T>;
    try { promise = run(); } catch (error) { promise = Promise.reject(error); }
    const entry = { epoch, promise };
    pending = entry;
    const clear = () => { if (pending === entry) pending = null; };
    void promise.then(clear, clear);
    return promise;
  };
}
