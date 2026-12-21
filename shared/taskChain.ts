// One serialized lane for work that must land in call order.
// Each job starts only after the previous job settles, a failed
// job never blocks the lane, and enqueueing happens at call
// time so a later call can never overtake an earlier one while
// it waits on an await.
export interface TaskChain {
  enqueue<T>(job: () => Promise<T>): Promise<T>;
}

export function createTaskChain(): TaskChain {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    enqueue<T>(job: () => Promise<T>): Promise<T> {
      const run = tail.then(job, job);
      tail = run.then(() => undefined, () => undefined);
      return run;
    },
  };
}
