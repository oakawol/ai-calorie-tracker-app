// Room music party client math.
// Playback uses only the official YouTube embed player.
// The server clock is the source of truth for every member.

export const YOUTUBE_VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

function cleanVideoId(value: string): string | null {
  return YOUTUBE_VIDEO_ID_PATTERN.test(value) ? value : null;
}

function parseYouTubeUrl(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    try {
      url = new URL(`https://${text}`);
    } catch {
      return null;
    }
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be') return cleanVideoId(segments[0] ?? '');
  if (!YOUTUBE_HOSTS.has(host)) return null;
  if (segments[0] === 'watch') return cleanVideoId(url.searchParams.get('v') ?? '');
  if (segments[0] === 'shorts' || segments[0] === 'embed' || segments[0] === 'live' || segments[0] === 'v') {
    return cleanVideoId(segments[1] ?? '');
  }
  return null;
}

// Mirrors the server parser so bad links fail fast in the UI.
// The server still validates again before anything is queued.
export function parseYouTubeVideoId(input: string): string | null {
  const text = input.trim().slice(0, 500);
  if (!text) return null;
  const bare = cleanVideoId(text);
  if (bare) return bare;
  const direct = parseYouTubeUrl(text);
  if (direct) return direct;
  for (const token of text.split(/\s+/)) {
    if (!token.toLowerCase().includes('youtu')) continue;
    const found = parseYouTubeUrl(token.replace(/[),.;]+$/, ''));
    if (found) return found;
  }
  return null;
}

export interface MusicSyncState {
  status: 'playing' | 'paused' | 'idle';
  positionMs: number;
  updatedAt: number;
  serverNow: number;
}

// Clock offset learned when a state payload arrives.
// Positive means the server clock is ahead of this device.
export function musicClockOffsetMs(serverNow: number, deviceNow: number): number {
  return serverNow - deviceNow;
}

// Where the song should be on this device right now.
// Late joiners call this once and then let drift checks keep them close.
export function expectedMusicPositionMs(state: MusicSyncState, deviceNow: number, clockOffsetMs: number): number {
  const base = Math.max(0, state.positionMs);
  if (state.status !== 'playing') return base;
  const serverNow = deviceNow + clockOffsetMs;
  return base + Math.max(0, serverNow - state.updatedAt);
}

export type MusicDriftAction =
  | { kind: 'none' }
  | { kind: 'seek'; positionMs: number }
  | { kind: 'play'; positionMs: number }
  | { kind: 'pause' };

// Small drift is left alone so playback does not stutter.
// Big drift seeks once to the shared position.
// Player state codes follow the official embed API.
export function musicDriftDecision(input: {
  state: MusicSyncState;
  deviceNow: number;
  clockOffsetMs: number;
  playerPositionMs: number | null;
  playerState: number | null;
  joined: boolean;
}): MusicDriftAction {
  if (!input.joined) return { kind: 'none' };
  const expected = expectedMusicPositionMs(input.state, input.deviceNow, input.clockOffsetMs);
  const playerState = input.playerState;
  if (playerState === 3) return { kind: 'none' };
  const isPlaying = playerState === 1;
  const isPaused = playerState === 2 || playerState === 5 || playerState === -1;
  if (input.state.status !== 'playing') {
    return isPlaying ? { kind: 'pause' } : { kind: 'none' };
  }
  if (isPaused) return { kind: 'play', positionMs: expected };
  if (isPlaying && input.playerPositionMs !== null) {
    const drift = Math.abs(input.playerPositionMs - expected);
    if (drift > MUSIC_SEEK_DRIFT_MS) return { kind: 'seek', positionMs: expected };
  }
  return { kind: 'none' };
}

export const MUSIC_SYNC_MIN_GAP_MS = 3500;
export const MUSIC_CORRECTION_MIN_GAP_MS = 8000;
export const MUSIC_SEEK_DRIFT_MS = 4000;

export function shouldApplyMusicSync(lastSyncAt: number, now: number, force = false): boolean {
  return force || lastSyncAt <= 0 || now - lastSyncAt >= MUSIC_SYNC_MIN_GAP_MS;
}

export function shouldApplyMusicCorrection(lastCorrectionAt: number, now: number): boolean {
  return lastCorrectionAt <= 0 || now - lastCorrectionAt >= MUSIC_CORRECTION_MIN_GAP_MS;
}

export function formatMusicTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, '0') : String(minutes);
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}
