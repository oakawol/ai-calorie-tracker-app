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
  durationMs?: number;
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

export interface SanitizedRoomMusicSong {
  id: string;
  videoId: string;
  title: string;
  thumbnailUrl: string | null;
  authorName: string;
  addedBy: string;
  addedByName: string;
  createdAt: number;
  reactions: { userId: string; emoji: string }[];
}

export interface SanitizedRoomMusicInvite {
  id: string;
  queueId: string;
  hostUserId: string;
  hostName: string;
  createdAt: number;
  title: string;
  thumbnailUrl: string | null;
  videoId: string | null;
  accepted: { userId: string; displayName: string }[];
  declined: { userId: string; displayName: string }[];
  waiting: { userId: string; displayName: string }[];
}

export interface SanitizedRoomMusicState {
  roomId: string;
  queue: SanitizedRoomMusicSong[];
  currentQueueId: string | null;
  status: 'playing' | 'paused' | 'idle';
  positionMs: number;
  effectivePositionMs: number;
  updatedAt: number;
  serverNow: number;
  hostUserId: string | null;
  hostName: string | null;
  hostOnline: boolean;
  durationMs: number;
  ownerId: string;
  version: number;
  searchConfigured: boolean;
  durationReportConfigured: boolean;
  recipientCount: number;
  notice: string | null;
  invite: SanitizedRoomMusicInvite | null;
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function cleanText(value: unknown, fallback = '', maxLength = 200): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, maxLength) : fallback;
}

function cleanNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function cleanThumbnail(value: unknown, videoId: string): string | null {
  if (typeof value === 'string') {
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && url.hostname === 'i.ytimg.com') return url.toString();
    } catch {
      // Use the derived official thumbnail below.
    }
  }
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

function cleanPeople(value: unknown): { userId: string; displayName: string }[] {
  if (!Array.isArray(value)) return [];
  const people: { userId: string; displayName: string }[] = [];
  for (const entry of value.slice(0, 100)) {
    const person = recordValue(entry);
    const userId = cleanText(person?.userId, '', 100);
    if (!userId) continue;
    people.push({ userId, displayName: cleanText(person?.displayName, 'Friend', 80) || 'Friend' });
  }
  return people;
}

export const MUSIC_PLAYER_PAGE_URL = 'https://oakawol.online/calorie-api/music-player';
export const MUSIC_PLAYER_REFERER = 'https://app.reshape.nutrition/';

// YouTube now requires a real HTTP Referer from embedded players. A local
// HTML string inside a mobile WebView cannot reliably provide one. The
// player page is served from our own HTTPS origin so the embed request
// carries a real referer on Android and iPhone.
export function musicPlayerPageUrl(videoId: string, startSeconds: number, autoplay: boolean): string | null {
  if (!cleanVideoId(videoId)) return null;
  const url = new URL(MUSIC_PLAYER_PAGE_URL);
  url.searchParams.set('videoId', videoId);
  url.searchParams.set('start', String(Math.max(0, Math.floor(startSeconds || 0))));
  url.searchParams.set('autoplay', autoplay ? '1' : '0');
  return url.toString();
}

export function isMusicPlayerConfigError(code: number | undefined): boolean {
  return code === 152 || code === 153;
}

export function isMusicJoined(input: {
  me: string;
  hostUserId: string | null;
  ownerId: string;
  inviteHostUserId: string | null;
  inviteAccepted: boolean;
  joinedOpen: boolean;
}): boolean {
  if (input.joinedOpen) return true;
  if (input.inviteHostUserId) return input.inviteHostUserId === input.me || input.inviteAccepted;
  return input.hostUserId === input.me || input.ownerId === input.me;
}

export function musicRequestNotice(recipientCount: number): string | null {
  if (recipientCount > 0) return null;
  return 'You are the only one in the room right now. The song is playing for you. When a friend joins, invite everyone to listen together.';
}

// Music is optional room decoration. A corrupt payload must degrade to a
// quiet idle card and must never stop the chat room itself from opening.
export function sanitizeRoomMusicState(value: unknown, expectedRoomId = ''): SanitizedRoomMusicState | null {
  const raw = recordValue(value);
  if (!raw) return null;
  const roomId = cleanText(raw.roomId, expectedRoomId, 100) || expectedRoomId;
  if (!roomId || (expectedRoomId && roomId !== expectedRoomId)) return null;
  const queue: SanitizedRoomMusicSong[] = [];
  const seen = new Set<string>();
  for (const entry of Array.isArray(raw.queue) ? raw.queue.slice(0, 50) : []) {
    const song = recordValue(entry);
    const id = cleanText(song?.id, '', 100);
    const videoId = typeof song?.videoId === 'string' ? cleanVideoId(song.videoId) : null;
    if (!id || !videoId || seen.has(id)) continue;
    seen.add(id);
    const reactions: { userId: string; emoji: string }[] = [];
    for (const reactionEntry of Array.isArray(song?.reactions) ? song.reactions.slice(0, 100) : []) {
      const reaction = recordValue(reactionEntry);
      const userId = cleanText(reaction?.userId, '', 100);
      const emoji = cleanText(reaction?.emoji, '', 16);
      if (userId && emoji) reactions.push({ userId, emoji });
    }
    queue.push({
      id,
      videoId,
      title: cleanText(song?.title, 'YouTube song') || 'YouTube song',
      thumbnailUrl: cleanThumbnail(song?.thumbnailUrl, videoId),
      authorName: cleanText(song?.authorName, '', 120),
      addedBy: cleanText(song?.addedBy, '', 100),
      addedByName: cleanText(song?.addedByName, 'Friend', 80) || 'Friend',
      createdAt: Math.max(0, cleanNumber(song?.createdAt)),
      reactions,
    });
  }
  const requestedCurrent = cleanText(raw.currentQueueId, '', 100);
  const currentQueueId = queue.some(song => song.id === requestedCurrent) ? requestedCurrent : null;
  const rawStatus = cleanText(raw.status, 'idle', 20);
  const status = currentQueueId && (rawStatus === 'playing' || rawStatus === 'paused') ? rawStatus : 'idle';
  const positionMs = currentQueueId
    ? Math.min(12 * 60 * 60 * 1000, Math.max(0, cleanNumber(raw.positionMs)))
    : 0;
  const serverNow = Math.max(0, cleanNumber(raw.serverNow, Date.now())) || Date.now();
  const updatedAt = Math.min(serverNow, Math.max(0, cleanNumber(raw.updatedAt, serverNow)));
  const recipientCount = Math.max(0, Math.floor(cleanNumber(raw.recipientCount)));
  let invite: SanitizedRoomMusicInvite | null = null;
  const rawInvite = recordValue(raw.invite);
  if (rawInvite && currentQueueId && recipientCount > 0) {
    const inviteId = cleanText(rawInvite.id, '', 100);
    const queueId = cleanText(rawInvite.queueId, '', 100);
    const hostUserId = cleanText(rawInvite.hostUserId, '', 100);
    const videoId = typeof rawInvite.videoId === 'string' ? cleanVideoId(rawInvite.videoId) : null;
    if (inviteId && queueId === currentQueueId && hostUserId) {
      invite = {
        id: inviteId,
        queueId,
        hostUserId,
        hostName: cleanText(rawInvite.hostName, 'Friend', 80) || 'Friend',
        createdAt: Math.max(0, cleanNumber(rawInvite.createdAt)),
        title: cleanText(rawInvite.title, 'YouTube song') || 'YouTube song',
        thumbnailUrl: videoId ? cleanThumbnail(rawInvite.thumbnailUrl, videoId) : null,
        videoId,
        accepted: cleanPeople(rawInvite.accepted),
        declined: cleanPeople(rawInvite.declined),
        waiting: cleanPeople(rawInvite.waiting),
      };
    }
  }
  return {
    roomId,
    queue,
    currentQueueId,
    status,
    positionMs,
    effectivePositionMs: Math.min(12 * 60 * 60 * 1000, Math.max(0, cleanNumber(raw.effectivePositionMs, positionMs))),
    updatedAt,
    serverNow,
    hostUserId: cleanText(raw.hostUserId, '', 100) || null,
    hostName: cleanText(raw.hostName, '', 80) || null,
    hostOnline: raw.hostOnline === true,
    durationMs: currentQueueId ? Math.min(12 * 60 * 60 * 1000, Math.max(0, cleanNumber(raw.durationMs))) : 0,
    ownerId: cleanText(raw.ownerId, '', 100),
    version: Math.max(0, Math.floor(cleanNumber(raw.version))),
    searchConfigured: raw.searchConfigured === true,
    durationReportConfigured: raw.durationReportConfigured === true,
    recipientCount,
    notice: cleanText(raw.notice, '', 240) || null,
    invite,
  };
}

// A playing session whose shared position is already past the known song
// length is finished even when no phone sent the ended event. This happens
// when every player was closed or backgrounded at the end of the song.
export function isMusicSessionPastEnd(
  state: MusicSyncState,
  durationMs: number,
  deviceNow: number,
  clockOffsetMs: number,
): boolean {
  if (state.status !== 'playing' || durationMs <= 0) return false;
  return expectedMusicPositionMs(state, deviceNow, clockOffsetMs) >= durationMs + 2000;
}

export const MUSIC_PLAYER_READY_TIMEOUT_MS = 8000;
export const MUSIC_PLAYER_HEARTBEAT_TIMEOUT_MS = 9000;
export const MUSIC_PLAYER_BUFFER_TIMEOUT_MS = 15000;
export const MUSIC_PLAYER_MAX_AUTO_RETRIES = 1;

export type MusicPlayerWatchdogAction = 'none' | 'retry' | 'fail' | 'tap_to_play';

// The player is never allowed to sit behind a loading poster forever.
// A missing ready event or heartbeat gets one clean remount. After that the
// WebView is removed and the room gets explicit recovery controls. A ready
// player that the platform refused to autoplay gets a direct tap target.
export function musicPlayerWatchdogDecision(input: {
  active: boolean;
  ready: boolean;
  expectedPlaying: boolean;
  playerState: number | null;
  startedAt: number;
  lastHeartbeatAt: number;
  stateChangedAt: number;
  now: number;
  autoRetries: number;
  tapPromptDismissedAt?: number;
}): MusicPlayerWatchdogAction {
  if (!input.active || input.startedAt <= 0) return 'none';
  const retryOrFail = input.autoRetries < MUSIC_PLAYER_MAX_AUTO_RETRIES ? 'retry' : 'fail';
  if (!input.ready) {
    return input.now - input.startedAt >= MUSIC_PLAYER_READY_TIMEOUT_MS ? retryOrFail : 'none';
  }
  if (input.lastHeartbeatAt > 0 && input.now - input.lastHeartbeatAt >= MUSIC_PLAYER_HEARTBEAT_TIMEOUT_MS) {
    return retryOrFail;
  }
  if (input.expectedPlaying && input.playerState === 3
    && input.now - input.stateChangedAt >= MUSIC_PLAYER_BUFFER_TIMEOUT_MS) {
    return retryOrFail;
  }
  if (input.expectedPlaying && (input.playerState === -1 || input.playerState === 2 || input.playerState === 5)
    && input.now - input.stateChangedAt >= 2500) {
    // After the user taps our prompt the overlay must stay away long enough
    // for a direct tap on the official player controls. A native tap inside
    // the WebView is what autoplay policy accepts.
    if (input.tapPromptDismissedAt && input.now - input.tapPromptDismissedAt < 15000) return 'none';
    return 'tap_to_play';
  }
  return 'none';
}

export interface MusicPlayerCommand {
  type: 'play' | 'pause' | 'seek' | 'load' | 'cue';
  seconds?: number;
  videoId?: string;
  queueId?: string;
}

// Commands issued while YouTube is still booting must not vanish. Only the
// newest load or cue matters. Play and pause collapse to the newest intent.
export function queueMusicPlayerCommand(
  pending: MusicPlayerCommand[],
  command: MusicPlayerCommand,
): MusicPlayerCommand[] {
  if (command.type === 'load' || command.type === 'cue') return [command];
  const withoutTransport = pending.filter(item => item.type !== 'play' && item.type !== 'pause');
  if (command.type === 'seek') {
    return [...withoutTransport.filter(item => item.type !== 'seek'), command];
  }
  return [...withoutTransport, command];
}

// The embed may load its own subresources, but a top frame tap must never
// navigate the chat WebView away to a watch, consent or sign in page.
export function shouldAllowMusicWebViewNavigation(url: string, isTopFrame: boolean): boolean {
  if (url === 'about:blank' || url.startsWith('data:')) return true;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (!isTopFrame) return true;
  if (parsed.hostname === 'oakawol.online' && parsed.pathname === '/calorie-api/music-player') return true;
  // Some WebViews report the player iframe as the top frame. The official
  // embed path must load or the player sits on the loading poster forever.
  // Watch and sign in pages stay blocked.
  const embedHost = parsed.hostname === 'www.youtube.com' || parsed.hostname === 'www.youtube-nocookie.com';
  return embedHost && parsed.pathname.startsWith('/embed/');
}
