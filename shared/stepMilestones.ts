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

export function boundedStepMilestoneSeen(seen: Iterable<unknown>): string[] {
  const bounded = new Set<string>();
  for (const item of seen) {
    if (typeof item !== 'string') continue;
    if (item === 'pct-25' || item === 'pct-50' || item === 'pct-75' || item === 'pct-100') {
      bounded.add(item);
      continue;
    }
    const match = /^steps-(\d+)$/.exec(item);
    if (!match) continue;
    const mark = Number(match[1]);
    if (Number.isSafeInteger(mark) && mark >= 2000
      && mark <= MAX_STEP_MILESTONE_STEPS && mark % 2000 === 0) {
      bounded.add(`steps-${mark}`);
    }
    if (bounded.size >= 129) break;
  }
  return [...bounded];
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
  const fresh = crossedStepMilestones(steps, goal).filter(item => !seenSet.has(item));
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
