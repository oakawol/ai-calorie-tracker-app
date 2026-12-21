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

// Whole recording summary with bounded memory.
// Samples fold into peak groups. When groups pass the cap the
// neighbouring groups merge by peak and each group then spans
// twice as many samples. Early sound therefore stays in the
// final bars even on a five minute note while the live bars
// keep showing only the newest samples exactly as before.
export const VOICE_WAVEFORM_SUMMARY_MAX_GROUPS = 64;
export const VOICE_WAVEFORM_BAR_COUNT = 32;

export interface VoiceWaveformSummary {
  peaks: number[];
  span: number;
  pendingPeak: number;
  pendingCount: number;
  sampleCount: number;
}

export function createVoiceWaveformSummary(): VoiceWaveformSummary {
  return { peaks: [], span: 1, pendingPeak: 0, pendingCount: 0, sampleCount: 0 };
}

export function addVoiceWaveformSample(summary: VoiceWaveformSummary, value: number): void {
  const level = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  summary.sampleCount += 1;
  if (level > summary.pendingPeak) summary.pendingPeak = level;
  summary.pendingCount += 1;
  if (summary.pendingCount < summary.span) return;
  summary.peaks.push(summary.pendingPeak);
  summary.pendingPeak = 0;
  summary.pendingCount = 0;
  if (summary.peaks.length <= VOICE_WAVEFORM_SUMMARY_MAX_GROUPS) return;
  const merged: number[] = [];
  for (let index = 0; index < summary.peaks.length; index += 2) {
    merged.push(Math.max(summary.peaks[index] ?? 0, summary.peaks[index + 1] ?? 0));
  }
  summary.peaks = merged;
  summary.span *= 2;
}

export function voiceWaveformSummaryBars(
  summary: VoiceWaveformSummary,
  bars = VOICE_WAVEFORM_BAR_COUNT,
): number[] {
  const safeBars = Math.max(1, Math.floor(bars));
  const groups = summary.pendingCount > 0
    ? [...summary.peaks, summary.pendingPeak]
    : [...summary.peaks];
  if (!groups.length) return Array.from({ length: safeBars }, () => 0.18);
  const out: number[] = [];
  for (let index = 0; index < safeBars; index += 1) {
    const start = Math.floor((index * groups.length) / safeBars);
    const end = Math.max(start + 1, Math.floor(((index + 1) * groups.length) / safeBars));
    let peak = 0;
    for (let group = start; group < end; group += 1) {
      if ((groups[group] ?? 0) > peak) peak = groups[group] ?? 0;
    }
    out.push(Math.max(0.12, Math.min(1, peak)));
  }
  return out;
}
