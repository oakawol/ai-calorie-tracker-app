export interface StepsSnapshot {
  steps: number;
  goal: number;
  /** Estimated from steps and height. Null when height is unknown. */
  distanceKm: number | null;
  burnKcal: number;
  date: string;
  capturedAt: number;
  source: string;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function cleanStepsSnapshot(value: unknown): StepsSnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Partial<StepsSnapshot>;
  const steps = finiteNumber(input.steps);
  const goal = finiteNumber(input.goal);
  const distanceKm = input.distanceKm === null ? null : finiteNumber(input.distanceKm);
  const distanceKnown = input.distanceKm === null || distanceKm !== null;
  const burnKcal = finiteNumber(input.burnKcal);
  const capturedAt = finiteNumber(input.capturedAt);
  if (steps === null || goal === null || !distanceKnown || burnKcal === null || capturedAt === null) return null;
  if (steps < 0 || steps > 250000 || goal < 100 || goal > 100000) return null;
  if ((distanceKm !== null && (distanceKm < 0 || distanceKm > 500)) || burnKcal < 0 || burnKcal > 10000) return null;
  if (capturedAt < 946684800000 || capturedAt > Date.now() + 86400000) return null;
  const date = typeof input.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : '';
  if (!date) return null;
  const source = typeof input.source === 'string'
    ? input.source.replace(/\s+/g, ' ').trim().slice(0, 40)
    : '';
  return {
    steps: Math.round(steps),
    goal: Math.round(goal),
    distanceKm: distanceKm === null ? null : Math.round(distanceKm * 100) / 100,
    burnKcal: Math.round(burnKcal),
    date,
    capturedAt: Math.round(capturedAt),
    source: source || 'Health app',
  };
}

export function stepsProgress(snapshot: StepsSnapshot): number {
  return Math.max(0, Math.min(1, snapshot.steps / Math.max(1, snapshot.goal)));
}

export function stepsPercent(snapshot: StepsSnapshot): number {
  return Math.round(snapshot.steps / Math.max(1, snapshot.goal) * 100);
}

export function stepsRemaining(snapshot: StepsSnapshot): number {
  return Math.max(0, snapshot.goal - snapshot.steps);
}

export function stepsSnapshotText(snapshot: StepsSnapshot): string {
  return `My steps today: ${snapshot.steps.toLocaleString('en-IN')} of ${snapshot.goal.toLocaleString('en-IN')} steps`;
}

// Steps cards animate once per message in an app session. Scrolling a
// card out and back, or leaving and returning to Social, shows the
// final card instantly instead of replaying count up, glow and shimmer.
const animatedStepsMessages = new Set<string>();
const ANIMATED_STEPS_MESSAGE_LIMIT = 200;

export function stepsCardAnimationClaimed(messageId: string): boolean {
  return animatedStepsMessages.has(messageId);
}

export function claimStepsCardAnimation(messageId: string): boolean {
  if (!messageId || animatedStepsMessages.has(messageId)) return false;
  animatedStepsMessages.add(messageId);
  while (animatedStepsMessages.size > ANIMATED_STEPS_MESSAGE_LIMIT) {
    const oldest = animatedStepsMessages.values().next().value;
    if (oldest === undefined) break;
    animatedStepsMessages.delete(oldest);
  }
  return true;
}
