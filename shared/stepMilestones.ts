/**
 * Pure step milestone math shared by the foreground sync and the
 * background step checks. Milestones are goal percentages plus
 * every 2000 steps. Huge health readings are capped before any
 * list is built or stored.
 */
export const MAX_STEP_MILESTONE_STEPS = 250000;

export function cappedStepMilestoneSteps(steps: number): number {
  if (!Number.isFinite(steps) || steps <= 0) return 0;
  return Math.min(MAX_STEP_MILESTONE_STEPS, Math.floor(steps));
}

function goalScope(goal: number): number | null {
  if (!Number.isFinite(goal) || goal <= 0) return null;
  const scope = Math.ceil(goal);
  return scope <= MAX_STEP_MILESTONE_STEPS ? scope : null;
}

// Seen goal complete entries carry the goal they belong to.
// Raising the goal lets goal complete fire again.
// Other percent entries stay shared across every goal.
export function stepMilestoneSeenKey(milestone: string, goal: number): string {
  const scope = goalScope(goal);
  return milestone === 'pct-100' && scope !== null
    ? `${milestone}@${scope}`
    : milestone;
}

export function boundedStepMilestoneSeen(seen: Iterable<unknown>): string[] {
  const bounded = new Set<string>();
  for (const item of seen) {
    if (typeof item !== 'string') continue;
    const pct = /^(pct-(?:25|50|75|100))$|^(pct-100)@(\d+)$/.exec(item);
    if (pct) {
      if (pct[1] !== undefined) {
        bounded.add(pct[1]);
      } else {
        const scope = Number(pct[3]);
        if (Number.isSafeInteger(scope) && scope >= 1
          && scope <= MAX_STEP_MILESTONE_STEPS) {
          bounded.add(`${pct[2]}@${scope}`);
        }
      }
      continue;
    }
    const match = /^steps-(\d+)$/.exec(item);
    if (!match) continue;
    const mark = Number(match[1]);
    if (Number.isSafeInteger(mark) && mark >= 2000
      && mark <= MAX_STEP_MILESTONE_STEPS && mark % 2000 === 0) {
      bounded.add(`steps-${mark}`);
    }
  }
  const entries = [...bounded];
  const pctEntries = entries.filter(item => item.startsWith('pct-'));
  if (pctEntries.length <= 64) return entries;
  const keptPct = new Set(pctEntries.slice(-64));
  return entries.filter(item => !item.startsWith('pct-') || keptPct.has(item));
}

/** A milestone below the first threshold cannot need a persisted seen-set. */
export function hasCrossedStepMilestone(steps: number, goal: number): boolean {
  const cappedSteps = cappedStepMilestoneSteps(steps);
  return cappedSteps > 0 && (cappedSteps >= 2000 ||
    (Number.isFinite(goal) && goal > 0 && cappedSteps >= Math.ceil(goal * 25 / 100)));
}

export function crossedStepMilestones(steps: number, goal: number): string[] {
  const crossed: string[] = [];
  const cappedSteps = cappedStepMilestoneSteps(steps);
  if (cappedSteps <= 0) return crossed;
  if (Number.isFinite(goal) && goal > 0) {
    for (const pct of [25, 50, 75, 100]) {
      if (cappedSteps >= Math.ceil(goal * pct / 100)) crossed.push(`pct-${pct}`);
    }
  }
  for (let mark = 2000; mark <= cappedSteps; mark += 2000) crossed.push(`steps-${mark}`);
  return crossed;
}

export function crossedStepMilestoneSeenKeys(steps: number, goal: number): string[] {
  return crossedStepMilestones(steps, goal)
    .map(item => stepMilestoneSeenKey(item, goal));
}

/**
 * The single milestone worth notifying about now. It is the highest
 * crossed milestone that has not been notified yet today. Returning
 * only one keeps a late first sync from spamming notifications.
 * Rank is the real step threshold. A goal percent wins a tie with
 * a step mark because its copy says more.
 */
export function highestFreshStepMilestone(
  steps: number,
  goal: number,
  seen: ReadonlySet<string> | readonly string[],
): string | null {
  const seenSet = new Set(boundedStepMilestoneSeen(seen));
  const fresh = crossedStepMilestones(steps, goal)
    .filter(item => !seenSet.has(item) && !seenSet.has(stepMilestoneSeenKey(item, goal)));
  let best: string | null = null;
  let bestThreshold = -1;
  for (const item of fresh) {
    const threshold = item.startsWith('pct-')
      ? Math.ceil(goal * Number(item.slice(4)) / 100)
      : Number(item.slice('steps-'.length));
    if (threshold > bestThreshold
      || (threshold === bestThreshold && item.startsWith('pct-') && best?.startsWith('steps-'))) {
      best = item;
      bestThreshold = threshold;
    }
  }
  return best;
}
