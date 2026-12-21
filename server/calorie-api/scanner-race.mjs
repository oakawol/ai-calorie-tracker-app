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
      if (pending.delete(entry)) readers.shift()(entry.result);
    }
    if (!pending.size) {
      for (const resolve of readers.splice(0)) resolve(null);
    }
  }

  function settle(entry, estimate, error) {
    if (!pending.has(entry)) return;
    entry.result = { attempt: entry.attempt, estimate, error, ms: Date.now() - startedAt };
    ready.push(entry);
    drain();
  }

  for (const attempt of attempts) {
    const controller = new AbortController();
    const entry = { attempt, controller };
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

  return {
    get pendingCount() {
      return pending.size;
    },
    pendingAttempts() {
      return Array.from(pending, entry => entry.attempt);
    },
    abortAttempt(attempt) {
      const entry = Array.from(pending).find(item => item.attempt === attempt);
      if (!entry) return false;
      const error = new Error('scanner refinement timeout');
      // A provider may ignore abort. Deliver the timeout to an existing
      // reader ourselves and discard any later provider settlement.
      if (readers.length) settle(entry, null, error);
      else pending.delete(entry);
      entry.controller.abort(error);
      return true;
    },
    next() {
      return new Promise(resolve => {
        readers.push(resolve);
        drain();
      });
    },
    abortOthers(winnerAttempt) {
      const aborted = [];
      for (const entry of pending) {
        if (entry.attempt === winnerAttempt) continue;
        pending.delete(entry);
        entry.controller.abort(new Error('scanner race loser'));
        aborted.push(entry.attempt);
      }
      drain();
      return aborted;
    },
    abortAll() {
      return this.abortOthers(null);
    },
  };
}
