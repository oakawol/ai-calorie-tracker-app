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
  let generation = 0;
  const stopWindow = () => {
    generation++;
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    task?.cancel();
    task = null;
    if (fallback !== null) clearTimeout(fallback);
    fallback = null;
  };
  const clear = () => {
    stopWindow();
    subscription?.remove();
    subscription = null;
  };
  const backgrounded = () => AppState.currentState === 'background' || AppState.currentState === 'inactive';
  const start = () => {
    if (done || backgrounded() || fallback !== null) return;
    const token = generation;
    const fire = () => {
      if (done || generation !== token) return;
      if (backgrounded()) { stopWindow(); return; }
      done = true;
      clear();
      run();
    };
    frame = requestAnimationFrame(() => {
      if (done || generation !== token) return;
      frame = null;
      task = InteractionManager.runAfterInteractions(fire);
    });
    fallback = setTimeout(fire, maxWaitMs);
  };
  subscription = AppState.addEventListener('change', state => {
    if (state === 'active') start();
    else if (state === 'inactive' || state === 'background') stopWindow();
  });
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
    if (job.cancelled) return;
    job.cancelled = true;
    // A suspended app can hold the head job indefinitely. Release other
    // cancelled route closures immediately instead of waiting for that job.
    const queuedIndex = idleQueue.indexOf(job);
    if (queuedIndex !== -1) idleQueue.splice(queuedIndex, 1);
    if (runningJob === job && job.cancelSchedule) {
      job.cancelSchedule();
      job.cancelSchedule = undefined;
      runningJob = null;
      drainIdleQueue();
    }
  };
}
