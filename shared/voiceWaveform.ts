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


export const LIVE_RECORDING_BAR_COUNT = 24;

// The newest real microphone sample is always the rightmost bar. Older
// samples scroll left as recording continues. Empty space stays quiet.
export function liveRecordingBars(samples: number[], count = LIVE_RECORDING_BAR_COUNT): number[] {
  const safeCount = Math.max(1, Math.floor(count));
  const clean = samples
    .filter(value => Number.isFinite(value))
    .map(value => Math.min(1, Math.max(0.04, value)));
  const recent = clean.slice(-safeCount);
  return [...Array.from({ length: safeCount - recent.length }, () => 0.06), ...recent];
}
