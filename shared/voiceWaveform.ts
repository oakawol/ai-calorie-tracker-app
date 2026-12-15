// Smooth voice progress between audio status updates.
export function smoothVoiceProgress(current: number, target: number, deltaMs: number): number {
  const safeCurrent = Math.min(1, Math.max(0, current));
  const safeTarget = Math.min(1, Math.max(0, target));
  if (Math.abs(safeTarget - safeCurrent) > 0.35) return safeTarget;
  const step = 1 - Math.exp(-Math.max(0, deltaMs) / 90);
  const next = safeCurrent + (safeTarget - safeCurrent) * step;
  return Math.abs(safeTarget - next) < 0.0005 ? safeTarget : next;
}

export function smoothVoiceAmplitude(current: number, playing: boolean, deltaMs: number): number {
  const target = playing ? 1 : 0;
  const step = 1 - Math.exp(-Math.max(0, deltaMs) / 140);
  const next = current + (target - current) * step;
  return Math.abs(target - next) < 0.01 ? target : next;
}
