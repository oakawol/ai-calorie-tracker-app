export const VOICE_PLAYBACK_RATES = [1, 1.5, 2] as const;
export type VoicePlaybackRate = (typeof VOICE_PLAYBACK_RATES)[number];
export const VOICE_PLAYBACK_RATE_STORAGE_KEY = 'oakawol.voicePlaybackRate.v1';
export const VOICE_PLAYBACK_RATES_BY_MESSAGE_STORAGE_KEY = 'oakawol.voicePlaybackRatesByMessage.v1';
const MAX_STORED_VOICE_RATES = 500;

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

export type VoicePlaybackRatesByMessage = Record<string, VoicePlaybackRate>;

const sessionVoicePlaybackRates: VoicePlaybackRatesByMessage = {};

function cleanMessageId(messageId: unknown): string {
  return typeof messageId === 'string' ? messageId.trim() : '';
}

function pruneVoicePlaybackRates(rates: VoicePlaybackRatesByMessage): VoicePlaybackRatesByMessage {
  const entries = Object.entries(rates).filter(([messageId, rate]) => cleanMessageId(messageId) && rate !== 1);
  return Object.fromEntries(entries.slice(-MAX_STORED_VOICE_RATES)) as VoicePlaybackRatesByMessage;
}

export function normalizeVoicePlaybackRatesByMessage(value: unknown): VoicePlaybackRatesByMessage {
  let parsed = value;
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value); } catch { return {}; }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const rates: VoicePlaybackRatesByMessage = {};
  for (const [messageId, rate] of Object.entries(parsed)) {
    const id = cleanMessageId(messageId);
    const normalized = normalizeVoicePlaybackRate(rate);
    if (id && normalized !== 1) rates[id] = normalized;
  }
  return pruneVoicePlaybackRates(rates);
}

export function getSessionVoicePlaybackRate(messageId: string): VoicePlaybackRate {
  return sessionVoicePlaybackRates[cleanMessageId(messageId)] ?? 1;
}

export function setSessionVoicePlaybackRate(messageId: string, rate: VoicePlaybackRate): VoicePlaybackRate {
  const id = cleanMessageId(messageId);
  const normalized = normalizeVoicePlaybackRate(rate);
  if (!id) return normalized;
  if (normalized === 1) delete sessionVoicePlaybackRates[id];
  else sessionVoicePlaybackRates[id] = normalized;
  const pruned = pruneVoicePlaybackRates(sessionVoicePlaybackRates);
  for (const key of Object.keys(sessionVoicePlaybackRates)) delete sessionVoicePlaybackRates[key];
  Object.assign(sessionVoicePlaybackRates, pruned);
  return normalized;
}

export async function loadVoicePlaybackRateForMessage(storage: VoiceRateStorage, messageId: string): Promise<VoicePlaybackRate> {
  const id = cleanMessageId(messageId);
  if (!id) return 1;
  try {
    const stored = normalizeVoicePlaybackRatesByMessage(await storage.getItem(VOICE_PLAYBACK_RATES_BY_MESSAGE_STORAGE_KEY));
    const merged = pruneVoicePlaybackRates({ ...stored, ...sessionVoicePlaybackRates });
    for (const key of Object.keys(sessionVoicePlaybackRates)) delete sessionVoicePlaybackRates[key];
    Object.assign(sessionVoicePlaybackRates, merged);
  } catch {
    return getSessionVoicePlaybackRate(id);
  }
  return getSessionVoicePlaybackRate(id);
}

export async function saveVoicePlaybackRateForMessage(storage: VoiceRateStorage, messageId: string, rate: VoicePlaybackRate): Promise<void> {
  const id = cleanMessageId(messageId);
  if (!id) return;
  setSessionVoicePlaybackRate(id, rate);
  try {
    const stored = normalizeVoicePlaybackRatesByMessage(await storage.getItem(VOICE_PLAYBACK_RATES_BY_MESSAGE_STORAGE_KEY));
    const merged = pruneVoicePlaybackRates({ ...stored, ...sessionVoicePlaybackRates });
    if (normalizeVoicePlaybackRate(rate) === 1) delete merged[id];
    for (const key of Object.keys(sessionVoicePlaybackRates)) delete sessionVoicePlaybackRates[key];
    Object.assign(sessionVoicePlaybackRates, merged);
    await storage.setItem(VOICE_PLAYBACK_RATES_BY_MESSAGE_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    return;
  }
}

export function resetSessionVoicePlaybackRates(): void {
  for (const key of Object.keys(sessionVoicePlaybackRates)) delete sessionVoicePlaybackRates[key];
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
