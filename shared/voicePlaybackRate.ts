export const VOICE_PLAYBACK_RATES = [1, 1.5, 2] as const;
export type VoicePlaybackRate = (typeof VOICE_PLAYBACK_RATES)[number];
export const VOICE_PLAYBACK_RATE_STORAGE_KEY = 'oakawol.voicePlaybackRate.v1';

export type VoiceRateStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
};

export type VoiceRatePlayer = {
  playbackRate?: number;
  shouldCorrectPitch?: boolean;
  setPlaybackRate?: (rate: number, pitchCorrectionQuality?: 'low' | 'medium' | 'high') => void;
};

export function normalizeVoicePlaybackRate(value: unknown): VoicePlaybackRate {
  const parsed = typeof value === 'string' ? Number(value) : value;
  return VOICE_PLAYBACK_RATES.find(rate => rate === parsed) ?? 1;
}

export function nextVoicePlaybackRate(current: unknown): VoicePlaybackRate {
  const rate = normalizeVoicePlaybackRate(current);
  const index = VOICE_PLAYBACK_RATES.indexOf(rate);
  return VOICE_PLAYBACK_RATES[(index + 1) % VOICE_PLAYBACK_RATES.length] ?? 1;
}

export async function loadVoicePlaybackRate(storage: VoiceRateStorage): Promise<VoicePlaybackRate> {
  try {
    return normalizeVoicePlaybackRate(await storage.getItem(VOICE_PLAYBACK_RATE_STORAGE_KEY));
  } catch {
    return 1;
  }
}

export async function saveVoicePlaybackRate(storage: VoiceRateStorage, rate: VoicePlaybackRate): Promise<void> {
  try {
    await storage.setItem(VOICE_PLAYBACK_RATE_STORAGE_KEY, String(normalizeVoicePlaybackRate(rate)));
  } catch {
    return;
  }
}

export function applyVoicePlaybackRate(player: VoiceRatePlayer | null | undefined, rate: VoicePlaybackRate): boolean {
  if (!player) return false;
  const target = normalizeVoicePlaybackRate(rate);
  try {
    player.shouldCorrectPitch = true;
  } catch {
    void 0;
  }
  if (typeof player.setPlaybackRate === 'function') {
    try {
      player.setPlaybackRate(target, 'high');
      return true;
    } catch {
      void 0;
    }
  }
  try {
    player.playbackRate = target;
    return true;
  } catch {
    return false;
  }
}

export function voicePlaybackProgress(currentTime: unknown, duration: unknown, fallbackDurationMs: unknown): number {
  const position = typeof currentTime === 'number' && Number.isFinite(currentTime) ? currentTime : 0;
  const total = typeof duration === 'number' && Number.isFinite(duration) && duration > 0
    ? duration
    : typeof fallbackDurationMs === 'number' && Number.isFinite(fallbackDurationMs) && fallbackDurationMs > 0
      ? fallbackDurationMs / 1000
      : 0;
  if (total <= 0) return 0;
  return Math.min(1, Math.max(0, position / total));
}
