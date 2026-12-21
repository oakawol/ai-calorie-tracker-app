import { AppState, InteractionManager } from 'react-native';

/**
 * Run visible-app nonessential work after a paint and settled touches.
 * The timeout is a starvation guard, not a mandatory delay. A backgrounded
 * app waits for foreground, and every scheduled resource is cancellable.
 */
export function scheduleAfterUiIdle(run: () => void, maxWaitMs = 4000): () => void {
  let done = false;
  let frame: number | null = null;
  let task: ReturnType<typeof InteractionManager.runAfterInteractions> | null = null;
  let fallback: ReturnType<typeof setTimeout> | null = null;
  let subscription: ReturnType<typeof AppState.addEventListener> | null = null;
  const clear = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    task?.cancel();
    task = null;
    if (fallback !== null) clearTimeout(fallback);
    fallback = null;
    subscription?.remove();
    subscription = null;
  };
  const backgrounded = () => AppState.currentState === 'background' || AppState.currentState === 'inactive';
  const fire = () => {
    if (done) return;
    clear();
    if (backgrounded()) {
      subscription = AppState.addEventListener('change', state => { if (state === 'active') start(); });
      return;
    }
    done = true;
    run();
  };
  const start = () => {
    if (done) return;
    clear();
    if (backgrounded()) {
      subscription = AppState.addEventListener('change', state => { if (state === 'active') start(); });
      return;
    }
    frame = requestAnimationFrame(() => {
      frame = null;
      task = InteractionManager.runAfterInteractions(() => { task = null; fire(); });
    });
    fallback = setTimeout(fire, maxWaitMs);
  };
  start();
  return () => { done = true; clear(); };
}

type IdleJob = { run: () => Promise<void>; cancelled: boolean; cancelSchedule?: () => void };
const idleQueue: IdleJob[] = [];
let runningJob: IdleJob | null = null;
function drainIdleQueue(): void {
  if (runningJob) return;
  while (idleQueue.length) {
    const job = idleQueue.shift()!;
    if (job.cancelled) continue;
    runningJob = job;
    job.cancelSchedule = scheduleAfterUiIdle(() => {
      job.cancelSchedule = undefined;
      void Promise.resolve().then(() => job.cancelled ? undefined : job.run()).catch(() => undefined).finally(() => {
        if (runningJob === job) runningJob = null;
        drainIdleQueue();
      });
    });
    return;
  }
}
/** Sequential idle imports: never evaluate all deferred module graphs at once. */
export function enqueueIdleWork(run: () => Promise<void>): () => void {
  const job: IdleJob = { run, cancelled: false };
  idleQueue.push(job);
  drainIdleQueue();
  return () => {
    job.cancelled = true;
    if (runningJob === job && job.cancelSchedule) {
      job.cancelSchedule();
      job.cancelSchedule = undefined;
      runningJob = null;
      drainIdleQueue();
    }
  };
}
