export class TransportInterrupted extends Error {
  constructor(readonly reason: 'timeout' | 'cancelled', message: string = reason) { super(message); }
}

// Some native fetch implementations do not settle when AbortController
// fires, particularly after receiving headers. Race an independent stop
// promise against token lookup, fetch and body processing, and never
// dispatch or consume a late response after cancellation.
export async function boundedTransport<T>(
  run: (signal: AbortSignal | undefined, check: () => void) => Promise<T>,
  timeoutMs?: number,
  caller?: AbortSignal | null,
): Promise<T> {
  if (timeoutMs === undefined && !caller) return run(undefined, () => undefined);
  return runUntilInterrupted(run, timeoutMs, caller);
}

// Cover prerequisite storage, dispatch and body reads with one deadline.
export async function runUntilInterrupted<T>(
  run: (signal: AbortSignal, check: () => void) => Promise<T>,
  timeoutMs: number | undefined,
  caller?: AbortSignal | null,
  failureMessage?: string,
): Promise<T> {
  if (caller?.aborted) throw new TransportInterrupted('cancelled', failureMessage);
  const controller = new AbortController();
  let stopped: TransportInterrupted | undefined;
  let rejectStop!: (error: TransportInterrupted) => void;
  const stopPromise = new Promise<never>((_, reject) => { rejectStop = reject; });
  const stop = (reason: 'timeout' | 'cancelled') => {
    if (stopped) return;
    stopped = new TransportInterrupted(reason, failureMessage);
    rejectStop(stopped);
    try { controller.abort(); } catch { /* the caller is already settled */ }
  };
  const check = () => { if (stopped) throw stopped; };
  const abortFromCaller = () => stop('cancelled');
  const timer = timeoutMs === undefined ? undefined : setTimeout(() => stop('timeout'), timeoutMs);
  caller?.addEventListener('abort', abortFromCaller, { once: true });
  try {
    if (caller?.aborted) abortFromCaller();
    return await Promise.race([stopPromise, (async () => {
      check();
      const result = await run(controller.signal, check);
      check();
      return result;
    })()]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    caller?.removeEventListener('abort', abortFromCaller);
  }
}
