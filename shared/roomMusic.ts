// Room music party client math.
// Playback uses JioSaavn audio streams via expo-audio.
// The server clock is the source of truth for every member.

export const SAAVN_SONG_ID_PATTERN = /^[A-Za-z0-9_-]{4,32}$/;

function cleanSongId(value: string): string | null {
  return SAAVN_SONG_ID_PATTERN.test(value) ? value : null;
}

function parseSaavnUrlCandidate(candidate: string): string | null {
  let text = candidate.trim();
  while (/[.,!?;:]/.test(text.slice(-1))) text = text.slice(0, -1);
  for (const [close, open] of [[')', '('], [']', '['], ['}', '{']] as const) {
    while (text.endsWith(close)
      && text.split(close).length > text.split(open).length) {
      text = text.slice(0, -1);
      while (/[.,!?;:]/.test(text.slice(-1))) text = text.slice(0, -1);
    }
  }
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    const host = url.hostname.toLowerCase();
    // Exact host or a real subdomain only. A suffix test also
    // accepted lookalike hosts ending in the same letters.
    const saavnHost = ['jiosaavn.com', 'saavn.com'].some(domain => host === domain || host.endsWith(`.${domain}`));
    if (!saavnHost) return null;
    if (url.username || url.password) return null;
    const defaultPort = url.protocol === 'https:' ? '443' : '80';
    if (url.port && url.port !== defaultPort) return null;
    const segments = url.pathname.split('/').filter(Boolean);
    // Only a song link carries a song id. An album or playlist
    // or artist link ends in its own id and taking that id as
    // a song queued the wrong thing or failed later. A real
    // song link has one slug then the id and nothing more.
    if (segments[0]?.toLowerCase() !== 'song' || segments.length !== 3) return null;
    const last = segments[2] ?? '';
    return cleanSongId(last);
  } catch {
    return null;
  }
}

export function parseSaavnSongId(input: string): string | null {
  const text = input.trim().slice(0, 500);
  if (!text) return null;
  const bare = cleanSongId(text);
  if (bare) return bare;
  // Pasted share text carries words around the link. Scan
  // link shaped tokens in order and take the first real
  // JioSaavn song link. Lookalike hosts never match.
  const candidates = text.match(
    /(?:https?:\/\/|www\.)[^\s<>"']+|(?:[a-z0-9-]+\.)+(?:com|in|co)\/[^\s<>"']*/gi,
  ) ?? [];
  for (const candidate of candidates) {
    const songId = parseSaavnUrlCandidate(candidate);
    if (songId) return songId;
  }
  return parseSaavnUrlCandidate(text);
}

// The seek bar sits inside a scrolling sheet. A touch that
// starts on the bar and then scrolls the sheet still ends on
// the bar and used to seek when the finger lifted. Only a
// touch that stayed near its start may seek.
export const MUSIC_SEEK_TOUCH_SLOP_PX = 12;

export function musicSeekTouchShouldFire(
  start: { x: number; y: number } | null,
  end: { x: number; y: number },
): boolean {
  if (!start) return false;
  return Math.abs(end.x - start.x) <= MUSIC_SEEK_TOUCH_SLOP_PX
    && Math.abs(end.y - start.y) <= MUSIC_SEEK_TOUCH_SLOP_PX;
}

export interface MusicSyncState {
  status: 'playing' | 'paused' | 'idle';
  positionMs: number;
  updatedAt: number;
  serverNow: number;
  durationMs?: number;
}

export function musicClockOffsetMs(serverNow: number, deviceNow: number): number {
  return serverNow - deviceNow;
}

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

export const MUSIC_SYNC_MIN_GAP_MS = 3500;
export const MUSIC_CORRECTION_MIN_GAP_MS = 8000;
export const MUSIC_SEEK_DRIFT_MS = 4000;
// A paused room has one exact position. A host seek while
// paused, back to the start included, must move a joined
// paused player too. The playing drift band is too wide
// here: nothing is advancing, so a smaller difference is
// already the wrong place in the song.
export const MUSIC_PAUSED_SEEK_DIFF_MS = 1000;

export type AudioPlayerTransportState = 'playing' | 'paused' | 'buffering' | 'idle';

export function musicDriftDecision(input: {
  state: MusicSyncState;
  deviceNow: number;
  clockOffsetMs: number;
  playerPositionMs: number | null;
  playerState: AudioPlayerTransportState;
  joined: boolean;
}): MusicDriftAction {
  if (!input.joined) return { kind: 'none' };
  const expected = expectedMusicPositionMs(input.state, input.deviceNow, input.clockOffsetMs);
  if (input.playerState === 'buffering') return { kind: 'none' };
  const isPlaying = input.playerState === 'playing';
  const isPaused = input.playerState === 'paused' || input.playerState === 'idle';
  if (input.state.status !== 'playing') {
    if (isPlaying) return { kind: 'pause' };
    // Paused seek: the player stayed at the old position
    // while the room moved, so resuming later started from
    // the wrong place. Seek while still paused, never play.
    if (input.state.status === 'paused' && isPaused
      && input.playerPositionMs !== null
      && Math.abs(input.playerPositionMs - expected) > MUSIC_PAUSED_SEEK_DIFF_MS) {
      return { kind: 'seek', positionMs: expected };
    }
    return { kind: 'none' };
  }
  if (isPaused) return { kind: 'play', positionMs: expected };
  if (isPlaying && input.playerPositionMs !== null) {
    const drift = Math.abs(input.playerPositionMs - expected);
    if (drift > MUSIC_SEEK_DRIFT_MS) return { kind: 'seek', positionMs: expected };
  }
  return { kind: 'none' };
}

export function shouldApplyMusicSync(lastSyncAt: number, now: number, force = false): boolean {
  return force || lastSyncAt <= 0 || now - lastSyncAt >= MUSIC_SYNC_MIN_GAP_MS;
}

export function shouldApplyMusicCorrection(lastCorrectionAt: number, now: number): boolean {
  return lastCorrectionAt <= 0 || now - lastCorrectionAt >= MUSIC_CORRECTION_MIN_GAP_MS;
}

// A dismissed music banner stays dismissed for that song. The
// old rule cleared the dismissal on every playing status, so a
// host pause and play of the same song brought the banner back
// after the user had closed it. Only a different song, or a
// fresh session after idle, shows it again.
export interface MusicBannerState {
  status: 'playing' | 'paused' | 'idle';
  currentQueueId: string | null;
}

export function shouldUndismissMusicBanner(
  previous: MusicBannerState | null,
  next: MusicBannerState | null,
): boolean {
  if (!next?.currentQueueId) return false;
  if (!previous) return next.status === 'playing';
  if (previous.currentQueueId !== next.currentQueueId) return true;
  return previous.status === 'idle' && next.status !== 'idle';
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
  songId: string;
  videoId: string;
  title: string;
  thumbnailUrl: string | null;
  authorName: string;
  streamUrl: string | null;
  durationMs: number;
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
  songId: string | null;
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

function cleanHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.toString().replace(/^http:\/\//i, 'https://');
  } catch {
    return null;
  }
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

// Joined state is scoped to one party session: this room, this
// host and, when the join came through an invite, that invite.
// A room-only joined flag auto played the next session too: a
// new host invite started audio on a phone that never accepted
// it, and the room owner auto joined a friend session with no
// invite at all. The invite part only blocks a different
// invite, so the same host party stays joined when the invite
// leaves the payload on the next song, while a new invite from
// another host needs a fresh accept. Stopping or ending the
// session clears the scope in the party component.
export interface MusicJoinedScope {
  roomId: string;
  hostUserId: string | null;
  inviteId: string | null;
}

export function musicJoinedScopeFor(state: {
  roomId: string;
  hostUserId: string | null;
  invite: { id: string; hostUserId: string } | null;
} | null | undefined): MusicJoinedScope | null {
  if (!state?.roomId) return null;
  return {
    roomId: state.roomId,
    hostUserId: state.hostUserId ?? state.invite?.hostUserId ?? null,
    inviteId: state.invite?.id ?? null,
  };
}

export function isMusicJoined(input: {
  me: string;
  roomId: string;
  hostUserId: string | null;
  inviteId: string | null;
  inviteHostUserId: string | null;
  inviteAccepted: boolean;
  inviteDeclined?: boolean;
  joinedScope: MusicJoinedScope | null;
}): boolean {
  if (!input.me) return false;
  if (input.hostUserId === input.me || input.inviteHostUserId === input.me) return true;
  // A declined invite is not joined, even when an older local
  // joined scope for the same host and invite is still around:
  // declining on another device must stop the music here too,
  // and the host list must never show declined while this
  // phone keeps listening. Joining again flips the response
  // back to accepted on the server first.
  if (input.inviteId && input.inviteDeclined) return false;
  if (input.inviteId && input.inviteAccepted) return true;
  const scope = input.joinedScope;
  if (!scope || scope.roomId !== input.roomId) return false;
  const sessionHost = input.hostUserId ?? input.inviteHostUserId;
  if (scope.hostUserId !== sessionHost) return false;
  if (scope.inviteId && input.inviteId && scope.inviteId !== input.inviteId) return false;
  return true;
}

// The ended report for one song sends once, but a resume is a
// new run of that song: the host paused at the end, seeked
// back, or pressed play again after the player finished. The
// sent mark must clear then, or the second finish never
// advances the queue. It stays while the finished player sits
// at the end of a playing session, so one finish still sends
// exactly one ended report.
export function shouldClearMusicEndedSent(input: {
  status: 'playing' | 'paused' | 'idle';
  didJustFinish: boolean;
  playing: boolean;
  positionMs: number | null;
  durationMs: number;
}): boolean {
  if (input.status !== 'playing') return true;
  if (input.didJustFinish) return false;
  if (input.playing) return true;
  return input.durationMs > 0
    && input.positionMs !== null
    && input.positionMs < input.durationMs - 2000;
}

export function musicRequestNotice(recipientCount: number): string | null {
  if (recipientCount > 0) return null;
  return 'You are the only one in the room right now. The song is playing for you. When a friend joins, invite everyone to listen together.';
}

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
    const rawSongId = typeof song?.songId === 'string'
      ? song.songId
      : typeof song?.videoId === 'string'
        ? song.videoId
        : '';
    const songId = cleanSongId(rawSongId);
    if (!id || !songId || seen.has(id)) continue;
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
      songId,
      videoId: songId,
      title: cleanText(song?.title, 'JioSaavn song') || 'JioSaavn song',
      thumbnailUrl: cleanHttpsUrl(song?.thumbnailUrl),
      authorName: cleanText(song?.authorName, '', 120),
      streamUrl: cleanHttpsUrl(song?.streamUrl),
      durationMs: Math.max(0, Math.round(cleanNumber(song?.durationMs))),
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
    const rawInviteSongId = typeof rawInvite.songId === 'string'
      ? rawInvite.songId
      : typeof rawInvite.videoId === 'string'
        ? rawInvite.videoId
        : '';
    const songId = cleanSongId(rawInviteSongId);
    if (inviteId && queueId === currentQueueId && hostUserId) {
      invite = {
        id: inviteId,
        queueId,
        hostUserId,
        hostName: cleanText(rawInvite.hostName, 'Friend', 80) || 'Friend',
        createdAt: Math.max(0, cleanNumber(rawInvite.createdAt)),
        title: cleanText(rawInvite.title, 'JioSaavn song') || 'JioSaavn song',
        thumbnailUrl: cleanHttpsUrl(rawInvite.thumbnailUrl),
        songId,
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
    searchConfigured: raw.searchConfigured !== false,
    durationReportConfigured: raw.durationReportConfigured === true,
    recipientCount,
    notice: cleanText(raw.notice, '', 240) || null,
    invite,
  };
}

export function isMusicSessionPastEnd(
  state: MusicSyncState,
  durationMs: number,
  deviceNow: number,
  clockOffsetMs: number,
): boolean {
  if (state.status !== 'playing' || durationMs <= 0) return false;
  return expectedMusicPositionMs(state, deviceNow, clockOffsetMs) >= durationMs + 2000;
}

// Two loaded durations agree when they sit inside a small
// rounding band. The server uses the same band for a guest
// correction that needs a second member to agree.
export function musicDurationsAgree(firstMs: number, secondMs: number): boolean {
  if (!Number.isFinite(firstMs) || !Number.isFinite(secondMs)) return false;
  if (firstMs < 1000 || secondMs < 1000) return false;
  return Math.abs(firstMs - secondMs) <= Math.max(2000, Math.round(Math.max(firstMs, secondMs) * 0.01));
}

// The loaded stream length worth reporting. An unknown room
// length takes the loaded length. A known room length only
// changes when the loaded length disagrees past the rounding
// band and passes a plain sanity check. A loaded length far
// outside the known length looks like a broken stream report
// and never rewrites the room clock on its own.
export function musicDurationCorrectionMs(knownMs: number, loadedMs: number): number {
  const loaded = Math.round(Number(loadedMs) || 0);
  if (loaded < 1000 || loaded > 12 * 60 * 60 * 1000) return 0;
  const known = Math.round(Number(knownMs) || 0);
  if (known <= 0) return loaded;
  if (musicDurationsAgree(known, loaded)) return 0;
  if (loaded < known / 8 || loaded > known * 8) return 0;
  return loaded;
}

// Render identity for one music state.
// Every visible field counts here. Only the two clock fields
// stay out because the caller refreshes those in its ref
// without a rerender. Field checks replace string building
// over the whole queue and invite on every socket event.
function musicPeopleEqual(
  first: { userId: string; displayName: string }[],
  second: { userId: string; displayName: string }[],
): boolean {
  if (first === second) return true;
  if (first.length !== second.length) return false;
  return first.every((person, index) => {
    const other = second[index]!;
    return person.userId === other.userId && person.displayName === other.displayName;
  });
}

function musicQueueEqual(first: SanitizedRoomMusicSong[], second: SanitizedRoomMusicSong[]): boolean {
  if (first === second) return true;
  if (first.length !== second.length) return false;
  return first.every((song, index) => {
    const other = second[index]!;
    if (song === other) return true;
    return song.id === other.id
      && song.songId === other.songId
      && song.videoId === other.videoId
      && song.title === other.title
      && song.thumbnailUrl === other.thumbnailUrl
      && song.authorName === other.authorName
      && song.streamUrl === other.streamUrl
      && song.durationMs === other.durationMs
      && song.addedBy === other.addedBy
      && song.addedByName === other.addedByName
      && song.createdAt === other.createdAt
      && song.reactions.length === other.reactions.length
      && song.reactions.every((reaction, reactionIndex) => {
        const otherReaction = other.reactions[reactionIndex]!;
        return reaction.userId === otherReaction.userId && reaction.emoji === otherReaction.emoji;
      });
  });
}

function musicInviteEqual(
  first: SanitizedRoomMusicInvite | null,
  second: SanitizedRoomMusicInvite | null,
): boolean {
  if (first === second) return true;
  if (!first || !second) return false;
  return first.id === second.id
    && first.queueId === second.queueId
    && first.hostUserId === second.hostUserId
    && first.hostName === second.hostName
    && first.createdAt === second.createdAt
    && first.title === second.title
    && first.thumbnailUrl === second.thumbnailUrl
    && first.songId === second.songId
    && musicPeopleEqual(first.accepted, second.accepted)
    && musicPeopleEqual(first.declined, second.declined)
    && musicPeopleEqual(first.waiting, second.waiting);
}

export function roomMusicRenderEqual(
  first: SanitizedRoomMusicState,
  second: SanitizedRoomMusicState,
): boolean {
  if (first === second) return true;
  return first.roomId === second.roomId
    && first.currentQueueId === second.currentQueueId
    && first.status === second.status
    && first.positionMs === second.positionMs
    && first.updatedAt === second.updatedAt
    && first.hostUserId === second.hostUserId
    && first.hostName === second.hostName
    && first.hostOnline === second.hostOnline
    && first.durationMs === second.durationMs
    && first.ownerId === second.ownerId
    && first.version === second.version
    && first.searchConfigured === second.searchConfigured
    && first.durationReportConfigured === second.durationReportConfigured
    && first.recipientCount === second.recipientCount
    && first.notice === second.notice
    && musicQueueEqual(first.queue, second.queue)
    && musicInviteEqual(first.invite, second.invite);
}
