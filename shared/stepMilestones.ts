/**
 * Pure step-milestone math shared by the foreground sync, the Android
 * WorkManager task and the iOS HealthKit background wake handler.
 * Milestones are goal percentages plus every 2,000 steps, so a user
 * still gets cheered on after passing the goal.
 */
export function crossedStepMilestones(steps: number, goal: number): string[] {
  const crossed: string[] = [];
  if (!Number.isFinite(steps) || steps <= 0) return crossed;
  if (goal > 0) {
    for (const pct of [25, 50, 75, 100]) {
      if (steps >= Math.ceil(goal * pct / 100)) crossed.push(`pct-${pct}`);
    }
  }
  for (let mark = 2000; mark <= steps; mark += 2000) crossed.push(`steps-${mark}`);
  return crossed;
}

/**
 * The single milestone worth notifying about now: the highest crossed
 * milestone that has not been notified yet today. Returning only one
 * keeps a late first sync (or a background wake after a long walk)
 * from spamming a pile of notifications. All crossed milestones are
 * still marked seen by the caller.
 */
export function highestFreshStepMilestone(
  steps: number,
  goal: number,
  seen: ReadonlySet<string> | readonly string[],
): string | null {
  const seenSet = seen instanceof Set ? seen : new Set(seen);
  const fresh = crossedStepMilestones(steps, goal).filter(item => !seenSet.has(item));
  return fresh.length ? fresh[fresh.length - 1]! : null;
}
