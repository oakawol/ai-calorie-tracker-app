export type JourneyGoal = 'lose' | 'gain' | 'maintain';

export const MAINTAIN_RANGE_KG = 0.5;

export function maintainWeightRange(goalWeight: number): { low: number; high: number } {
  return {
    low: goalWeight - MAINTAIN_RANGE_KG,
    high: goalWeight + MAINTAIN_RANGE_KG,
  };
}

export function journeyProgress(
  startWeight: number,
  latestWeight: number,
  goalWeight: number,
  goal: JourneyGoal = 'lose',
): number {
  if (![startWeight, latestWeight, goalWeight].every(value => Number.isFinite(value) && value >= 30 && value <= 400)) return 0;
  if (goal === 'maintain') {
    const distanceBeyondRange = Math.max(0, Math.abs(latestWeight - goalWeight) - MAINTAIN_RANGE_KG);
    if (distanceBeyondRange === 0) return 1;
    const startDistanceBeyondRange = Math.max(0, Math.abs(startWeight - goalWeight) - MAINTAIN_RANGE_KG);
    return Math.min(1, Math.max(0, 1 - distanceBeyondRange / Math.max(1, startDistanceBeyondRange)));
  }
  const total = startWeight - goalWeight;
  if (Math.abs(total) < 0.05) return Math.abs(latestWeight - goalWeight) <= 0.05 ? 1 : 0;
  return Math.min(1, Math.max(0, (startWeight - latestWeight) / total));
}
