// Parallel scanner race. Every attempt starts at once with its
// own abort signal. Settlements come back in completion order,
// so the caller can take the first valid result and abort the
// loser instead of paying its full wait. A failed or invalid
// first result never ends the race early: the caller simply
// asks for the next settlement.
export function startAttemptRace(attempts, runWithSignal) {
  const startedAt = Date.now();
  const entries = attempts.map(attempt => {
    const controller = new AbortController();
    const promise = Promise.resolve()
      .then(() => runWithSignal(attempt, controller.signal))
      .then(
        estimate => ({ attempt, estimate, error: null, ms: Date.now() - startedAt }),
        error => ({ attempt, estimate: null, error, ms: Date.now() - startedAt }),
      );
    return { attempt, controller, promise, done: false };
  });
  return {
    get pendingCount() {
      return entries.filter(entry => !entry.done).length;
    },
    pendingAttempts() {
      return entries.filter(entry => !entry.done).map(entry => entry.attempt);
    },
    abortAttempt(attempt) {
      const entry = entries.find(item => item.attempt === attempt && !item.done);
      if (!entry) return false;
      entry.done = true;
      entry.controller.abort(new Error('scanner refinement timeout'));
      return true;
    },
    async next() {
      const pending = entries.filter(entry => !entry.done);
      if (!pending.length) return null;
      const settlement = await Promise.race(pending.map(entry => entry.promise));
      const entry = entries.find(item => item.attempt === settlement.attempt);
      if (entry) entry.done = true;
      return settlement;
    },
    // Abort every attempt still running except the winner.
    // Returns the aborted attempts so the caller can log them.
    abortOthers(winnerAttempt) {
      const aborted = [];
      for (const entry of entries) {
        if (entry.done || entry.attempt === winnerAttempt) continue;
        entry.done = true;
        entry.controller.abort(new Error('scanner race loser'));
        aborted.push(entry.attempt);
      }
      return aborted;
    },
    abortAll() {
      return this.abortOthers(null);
    },
  };
}
