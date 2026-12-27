export interface SleepInterval { start: number; end: number }

function clean(intervals: SleepInterval[]): SleepInterval[] {
  return intervals
    .filter(item => Number.isFinite(item.start) && Number.isFinite(item.end) && item.end > item.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Total minutes covered by intervals, overlaps counted once. */
export function sleepUnionMinutes(intervals: SleepInterval[]): number | null {
  const sorted = clean(intervals);
  if (!sorted.length) return null;
  let totalMs = 0;
  let cursorStart = sorted[0]!.start;
  let cursorEnd = sorted[0]!.end;
  for (const item of sorted.slice(1)) {
    if (item.start <= cursorEnd) {
      cursorEnd = Math.max(cursorEnd, item.end);
    } else {
      totalMs += cursorEnd - cursorStart;
      cursorStart = item.start;
      cursorEnd = item.end;
    }
  }
  totalMs += cursorEnd - cursorStart;
  const minutes = Math.round(totalMs / 60000);
  return minutes > 0 ? minutes : null;
}

/**
 * Merge staged sleep with unstaged sleep.
 * Staged intervals win where they overlap a generic summary, so awake
 * gaps inside that summary are not counted. Generic sleep outside any
 * staged session, such as a nap from another app, still counts.
 * Android passes per record intervals here already staged or whole.
 * iOS passes staged asleep samples and generic asleep samples.
 */
export function mergedSleepMinutes(
  staged: SleepInterval[],
  unstaged: SleepInterval[],
): number | null {
  const stagedClean = clean(staged);
  if (!stagedClean.length) return sleepUnionMinutes(unstaged);
  // Keep only the parts of generic intervals outside staged sessions.
  // A generic summary that overlaps staged sleep describes the same
  // session, so its awake gaps must not count either. The whole
  // staged session envelope is removed from that generic interval.
  // A separate unstaged nap does not overlap and still counts.
  // Index disjoint staged coverage. With nested samples from multiple
  // sources, the immediately preceding stage need not be the furthest
  // ending one. Merging overlapping stages makes both boundaries ordered.
  const runs: SleepInterval[] = [];
  for (const stage of stagedClean) {
    const tail = runs[runs.length - 1];
    if (tail && stage.start <= tail.end) tail.end = Math.max(tail.end, stage.end);
    else runs.push({ start: stage.start, end: stage.end });
  }
  const extra: SleepInterval[] = [];
  let first = 0;
  for (const item of clean(unstaged)) {
    while (first < runs.length && runs[first]!.end <= item.start) first += 1;
    const head = runs[first];
    if (!head || head.start >= item.end) {
      extra.push(item);
      continue;
    }
    // Gaps inside an overlapping generic summary are awake, exactly as
    // before. Keep only its parts before the first and after the last
    // staged overlap. Generic end times need not increase (nested spans).
    let lo = first;
    let hi = runs.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (runs[mid]!.start < item.end) lo = mid; else hi = mid;
    }
    if (item.start < head.start) extra.push({ start: item.start, end: head.start });
    const tail = runs[lo]!;
    if (item.end > tail.end) extra.push({ start: tail.end, end: item.end });
  }
  // For Android, staged and unstaged come from different records and
  // do not describe the same session, so extra is the whole unstaged
  // record unless it truly overlaps staged sleep. Union then counts
  // overlap once. For iOS this also keeps a separate unstaged nap.
  return sleepUnionMinutes([...runs, ...extra]);
}

// A short awake gap inside one night must not split the main
// sleep into two days. A longer gap is a real break between
// sessions. A nap after a longer gap stands on its own and
// counts on the day it ends. That keeps nap handling honest
// instead of dropping an afternoon nap or folding it into the
// main sleep.
const SLEEP_SESSION_GAP_MS = 90 * 60 * 1000;
const SLEEP_INTERVAL_MAX_MS = 24 * 60 * 60 * 1000;

/** For a historical day, fetch just far enough past midnight to see
 * a continuation of the last staged sleep segment. Query by sample
 * start (not strict end): the continuing segment can end hours later
 * even though its start is inside the 90-minute session gap. */
export function sleepContinuationEnd(dayEnd: Date, now = Date.now()): Date {
  const end = dayEnd.getTime();
  return new Date(Math.max(end, Math.min(now, end + SLEEP_SESSION_GAP_MS)));
}

/**
 * Sleep for one local day attributed by wake time.
 * The old fixed window clipped a day sleep after a night shift
 * at noon and clipped an early evening sleep at its start. The
 * rest of that sleep then belonged to no day at all. Now every
 * session that ends on this day counts in full wherever it
 * started. A session that ends on another day counts there
 * instead so no session is counted twice and none is cut.
 * Callers query a wide window around the day and pass raw
 * intervals with no clipping.
 */
export function sleepMinutesForWakeDate(
  staged: SleepInterval[],
  unstaged: SleepInterval[],
  dayStartMs: number,
  dayEndMs: number,
): number | null {
  const sane = (intervals: SleepInterval[]) => clean(intervals)
    .filter(item => item.end - item.start <= SLEEP_INTERVAL_MAX_MS);
  const stagedClean = sane(staged);
  const unstagedClean = sane(unstaged);
  const tagged = [
    ...stagedClean.map(item => ({ ...item, staged: true })),
    ...unstagedClean.map(item => ({ ...item, staged: false })),
  ].sort((a, b) => a.start - b.start || a.end - b.end);
  if (!tagged.length) return null;
  const pickedStaged: SleepInterval[] = [];
  const pickedUnstaged: SleepInterval[] = [];
  let first = 0;
  let wakeAt = tagged[0]!.end;
  const complete = (endIndex: number) => {
    if (wakeAt < dayStartMs || wakeAt >= dayEndMs) return;
    for (let i = first; i < endIndex; i++) {
      const item = tagged[i]!;
      (item.staged ? pickedStaged : pickedUnstaged).push(item);
    }
  };
  for (let i = 1; i < tagged.length; i++) {
    const item = tagged[i]!;
    if (item.start - Math.max(0, wakeAt) > SLEEP_SESSION_GAP_MS) {
      complete(i);
      first = i;
      wakeAt = item.end;
    } else wakeAt = Math.max(wakeAt, item.end);
  }
  complete(tagged.length);
  if (!pickedStaged.length && !pickedUnstaged.length) return null;
  return mergedSleepMinutes(pickedStaged, pickedUnstaged);
}
