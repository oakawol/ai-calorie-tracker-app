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

// Stored rates load once per session. Every voice bubble used to read
// and parse the whole stored map on mount. Concurrent bubbles share
// one flight. A failed read is not marked loaded, so a later bubble
// can retry. Ids touched before the load finishes win over storage,
// so a rate set or cleared early is never resurrected by the load.
let sessionRatesLoadedFor: VoiceRateStorage | null = null;
let sessionRatesLoad: { storage: VoiceRateStorage; job: Promise<boolean> } | null = null;
let sessionRatesGeneration = 0;
const sessionRatesTouched = new Set<string>();
let sessionRatesSaveQueue: Promise<unknown> = Promise.resolve();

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
  if (!sessionRatesLoadedFor) sessionRatesTouched.add(id);
  if (normalized === 1) delete sessionVoicePlaybackRates[id];
  else sessionVoicePlaybackRates[id] = normalized;
  const pruned = pruneVoicePlaybackRates(sessionVoicePlaybackRates);
  for (const key of Object.keys(sessionVoicePlaybackRates)) delete sessionVoicePlaybackRates[key];
  Object.assign(sessionVoicePlaybackRates, pruned);
  return normalized;
}

function ensureSessionVoicePlaybackRatesLoaded(storage: VoiceRateStorage): Promise<boolean> {
  if (sessionRatesLoadedFor === storage) return Promise.resolve(true);
  if (sessionRatesLoad?.storage === storage) return sessionRatesLoad.job;
  const generation = sessionRatesGeneration;
  const job = (async (): Promise<boolean> => {
    try {
      const stored = normalizeVoicePlaybackRatesByMessage(await storage.getItem(VOICE_PLAYBACK_RATES_BY_MESSAGE_STORAGE_KEY));
      if (sessionRatesGeneration !== generation) return false;
      for (const id of sessionRatesTouched) delete stored[id];
      const merged = pruneVoicePlaybackRates({ ...stored, ...sessionVoicePlaybackRates });
      for (const key of Object.keys(sessionVoicePlaybackRates)) delete sessionVoicePlaybackRates[key];
      Object.assign(sessionVoicePlaybackRates, merged);
      sessionRatesTouched.clear();
      sessionRatesLoadedFor = storage;
      return true;
    } catch {
      return false;
    }
  })();
  sessionRatesLoad = { storage, job };
  const clear = () => { if (sessionRatesLoad?.job === job) sessionRatesLoad = null; };
  void job.then(clear, clear);
  return job;
}

export async function loadVoicePlaybackRateForMessage(storage: VoiceRateStorage, messageId: string): Promise<VoicePlaybackRate> {
  const id = cleanMessageId(messageId);
  if (!id) return 1;
  await ensureSessionVoicePlaybackRatesLoaded(storage);
  return getSessionVoicePlaybackRate(id);
}

export async function saveVoicePlaybackRateForMessage(storage: VoiceRateStorage, messageId: string, rate: VoicePlaybackRate): Promise<void> {
  const id = cleanMessageId(messageId);
  if (!id) return;
  setSessionVoicePlaybackRate(id, rate);
  const generation = sessionRatesGeneration;
  // Load first so the write below never drops stored rates for other
  // messages. If the read fails, keep the session value only and do
  // not overwrite storage with a partial map.
  if (!(await ensureSessionVoicePlaybackRatesLoaded(storage))) return;
  if (sessionRatesGeneration !== generation) return;
  // Writes run one at a time and snapshot the session when they run,
  // so a slow earlier write can never land after a newer one and
  // bring back an old map.
  const job = sessionRatesSaveQueue.catch(() => undefined).then(async () => {
    if (sessionRatesGeneration !== generation) return;
    await storage.setItem(
      VOICE_PLAYBACK_RATES_BY_MESSAGE_STORAGE_KEY,
      JSON.stringify(pruneVoicePlaybackRates({ ...sessionVoicePlaybackRates })),
    );
  });
  sessionRatesSaveQueue = job;
  try {
    await job;
  } catch {
    return;
  }
}

export function resetSessionVoicePlaybackRates(): void {
  sessionRatesGeneration += 1;
  sessionRatesLoadedFor = null;
  sessionRatesLoad = null;
  sessionRatesTouched.clear();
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

// Only one voice note plays at a time across every bubble and the
// recording preview. Claiming playback pauses the previous note.
// Releasing only clears the claim when it still belongs to the
// caller, so a stale bubble cleanup cannot free a newer note.
export interface ActiveVoiceNote {
  id: string;
  pause: () => void;
}

let activeVoiceNote: ActiveVoiceNote | null = null;

export function claimActiveVoiceNote(id: string, pause: () => void): void {
  if (activeVoiceNote && activeVoiceNote.id !== id) {
    try { activeVoiceNote.pause(); } catch { /* previous note already gone */ }
  }
  activeVoiceNote = { id, pause };
}

export function releaseActiveVoiceNote(id: string, pause?: () => void): void {
  if (activeVoiceNote?.id === id && (!pause || activeVoiceNote.pause === pause)) {
    activeVoiceNote = null;
  }
}

export function resetActiveVoiceNote(): void {
  activeVoiceNote = null;
}

// Native recording and playback share an audio session on iOS. Block
// new playback from the instant capture claims it, invalidate pending
// playback fetches, and wait for any already-issued mode change before
// enabling recording. No stale playback can later disable recording.
export function createChatVoiceModeCoordinator(pausePlayback: () => void) {
  let generation = 0;
  let capture: symbol | null = null;
  let playbackMode: Promise<unknown> = Promise.resolve();
  const canPlayback = (epoch: number) => capture === null && generation === epoch;
  return {
    epoch: () => generation,
    canPlayback,
    async configurePlayback(epoch: number, configure: () => Promise<unknown>): Promise<boolean> {
      if (!canPlayback(epoch)) return false;
      const previous = playbackMode;
      const next = previous.catch(() => undefined).then(async () => {
        if (!canPlayback(epoch)) return false;
        try { await configure(); } catch { /* playback may still be available */ }
        return canPlayback(epoch);
      });
      playbackMode = next;
      return next;
    },
    beginCapture() {
      if (capture !== null) return null;
      const token = Symbol('chat-recording');
      capture = token;
      generation += 1;
      pausePlayback();
      return { token, ready: playbackMode.catch(() => undefined) };
    },
    endCapture(token: symbol) {
      if (capture === token) capture = null;
    },
  };
}

export const chatVoiceMode = createChatVoiceModeCoordinator(() => {
  const previous = activeVoiceNote;
  activeVoiceNote = null;
  try { previous?.pause(); } catch { /* native player already gone */ }
});

// Native interruption can pause an already playing note without a
// button tap. Keep the optimistic play intent while initial loading or
// buffering, but clear it on a confirmed pause after actual playback.
export function reconcileVoicePlaybackIntent(
  desired: boolean,
  established: boolean,
  status: { playing?: boolean; isBuffering?: boolean; isLoaded?: boolean },
): { desired: boolean; established: boolean; playing?: boolean } {
  if (!desired) return { desired: false, established: false, playing: false };
  if (status.playing === true) return { desired, established: true, playing: true };
  if (status.playing === false && established && status.isBuffering === false && status.isLoaded !== false) {
    return { desired: false, established: false, playing: false };
  }
  return { desired, established };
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
