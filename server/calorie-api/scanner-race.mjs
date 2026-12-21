// Parallel scanner race. Every attempt starts at once with its
// own abort signal. Settlements come back in completion order,
// so the caller can take the first valid result and abort the
// loser instead of paying its full wait. A failed or invalid
// first result never ends the race early: the caller simply
// asks for the next settlement.
export function startAttemptRace(attempts, runWithSignal) {
  const startedAt = Date.now();
  const pending = new Set();
  const ready = [];
  const readers = [];

  // Record completion when the provider settles, even if the caller
  // is still validating an earlier result. Keep unread results pending.
  function drain() {
    while (readers.length && ready.length) {
      const entry = ready.shift();
      if (pending.delete(entry)) {
        const result = entry.result;
        entry.result = undefined;
        readers.shift()(result);
      }
    }
    if (!pending.size) {
      for (const resolve of readers.splice(0)) resolve(null);
    }
  }

  function settle(entry, estimate, error) {
    if (!pending.has(entry) || entry.settled) return;
    entry.settled = true;
    entry.result = { attempt: entry.attempt, estimate, error, ms: Date.now() - startedAt };
    ready.push(entry);
    drain();
  }

  for (const attempt of attempts) {
    const controller = new AbortController();
    const entry = { attempt, controller, settled: false };
    pending.add(entry);
    Promise.resolve()
      .then(() => {
        controller.signal.throwIfAborted();
        return runWithSignal(attempt, controller.signal);
      })
      .then(
        estimate => settle(entry, estimate, null),
        error => settle(entry, null, error),
      );
  }

  // Remove unread settled values at cancellation time, not on the next
  // reader. A cancelled race may never be read again.
  function discard(entry) {
    pending.delete(entry);
    entry.settled = true;
    entry.result = undefined;
    const index = ready.indexOf(entry);
    if (index >= 0) ready.splice(index, 1);
  }
  function abortOthers(winnerAttempt, keepWinner = true) {
    const aborted = [];
    for (const entry of pending) {
      if (keepWinner && entry.attempt === winnerAttempt) continue;
      discard(entry);
      entry.controller.abort(new Error('scanner race loser'));
      aborted.push(entry.attempt);
    }
    drain();
    return aborted;
  }
  return {
    get pendingCount() { return pending.size; },
    pendingAttempts() { return Array.from(pending, entry => entry.attempt); },
    abortAttempt(attempt) {
      const entry = Array.from(pending).find(item => item.attempt === attempt);
      if (!entry) return false;
      const error = new Error('scanner refinement timeout');
      discard(entry);
      entry.controller.abort(error);
      // A caller already waiting needs the timeout even if the provider
      // ignores abort. A later provider settlement cannot revive this entry.
      if (readers.length) readers.shift()({ attempt: entry.attempt, estimate: null, error, ms: Date.now() - startedAt });
      drain();
      return true;
    },
    next() {
      if (!pending.size) return Promise.resolve(null);
      return new Promise(resolve => {
        readers.push(resolve);
        drain();
      });
    },
    abortOthers,
    abortAll() { return abortOthers(null, false); },
  };
}
