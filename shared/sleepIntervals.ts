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
  const extra: SleepInterval[] = [];
  for (const item of clean(unstaged)) {
    const overlapping = stagedClean.filter(
      block => block.start < item.end && block.end > item.start,
    );
    const blocks = overlapping.length
      ? [{
          start: Math.min(...overlapping.map(block => block.start)),
          end: Math.max(...overlapping.map(block => block.end)),
        }]
      : [];
    let segments: SleepInterval[] = [item];
    for (const block of blocks) {
      const next: SleepInterval[] = [];
      for (const segment of segments) {
        if (block.end <= segment.start || block.start >= segment.end) {
          next.push(segment);
          continue;
        }
        if (segment.start < block.start) next.push({ start: segment.start, end: block.start });
        if (block.end < segment.end) next.push({ start: block.end, end: segment.end });
      }
      segments = next;
      if (!segments.length) break;
    }
    extra.push(...segments);
  }
  // For Android, staged and unstaged come from different records and
  // do not describe the same session, so extra is the whole unstaged
  // record unless it truly overlaps staged sleep. Union then counts
  // overlap once. For iOS this also keeps a separate unstaged nap.
  return sleepUnionMinutes([...stagedClean, ...extra]);
}

// A short awake gap inside one night must not split the main
// sleep into two days. A longer gap is a real break between
// sessions. A nap after a longer gap stands on its own and
// counts on the day it ends. That keeps nap handling honest
// instead of dropping an afternoon nap or folding it into the
// main sleep.
const SLEEP_SESSION_GAP_MS = 90 * 60 * 1000;
const SLEEP_INTERVAL_MAX_MS = 24 * 60 * 60 * 1000;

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
  const sessions: (typeof tagged)[] = [];
  let current: typeof tagged = [];
  let currentEnd = 0;
  for (const item of tagged) {
    if (current.length && item.start - currentEnd > SLEEP_SESSION_GAP_MS) {
      sessions.push(current);
      current = [];
      currentEnd = 0;
    }
    current.push(item);
    currentEnd = Math.max(currentEnd, item.end);
  }
  if (current.length) sessions.push(current);
  const pickedStaged: SleepInterval[] = [];
  const pickedUnstaged: SleepInterval[] = [];
  for (const session of sessions) {
    const wakeAt = Math.max(...session.map(item => item.end));
    if (wakeAt < dayStartMs || wakeAt >= dayEndMs) continue;
    for (const item of session) {
      (item.staged ? pickedStaged : pickedUnstaged).push({ start: item.start, end: item.end });
    }
  }
  if (!pickedStaged.length && !pickedUnstaged.length) return null;
  return mergedSleepMinutes(pickedStaged, pickedUnstaged);
}
