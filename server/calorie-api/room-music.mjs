import { cancelProviderBody, readProviderJson } from './server-round5.mjs';
import { SAAVN_ENCRYPTED_URL_MAX, SAAVN_RESULTS_MAX, providerList } from './server-round12.mjs';
import { normalizeMusicThumbnailUrl, normalizeMusicUrl } from './server-round17.mjs';
// Room music party helpers.
// Playback uses JioSaavn audio streams via expo-audio on clients.
// The server stores queue rows plus playback state with timestamps.

export const SAAVN_SONG_ID_PATTERN = /^[A-Za-z0-9_-]{4,32}$/;
export const MUSIC_REACTIONS = new Set(['❤️', '🔥', '😂', '👍', '😮', '🎉']);
export const MUSIC_QUEUE_MAX = 50;
export const MUSIC_POSITION_MAX_MS = 12 * 60 * 60 * 1000;

const SAAVN_DES_KEY = '38346591';

// Pure-JS DES-ECB decryption (no OpenSSL legacy provider needed on Node 22+).
// Standard DES tables for decrypting JioSaavn's encrypted_media_url.
const IP = [58,50,42,34,26,18,10,2,60,52,44,36,28,20,12,4,62,54,46,38,30,22,14,6,64,56,48,40,32,24,16,8,57,49,41,33,25,17,9,1,59,51,43,35,27,19,11,3,61,53,45,37,29,21,13,5,63,55,47,39,31,23,15,7];
const FP = [40,8,48,16,56,24,64,32,39,7,47,15,55,23,63,31,38,6,46,14,54,22,62,30,37,5,45,13,53,21,61,29,36,4,44,12,52,20,60,28,35,3,43,11,51,19,59,27,34,2,42,10,50,18,58,26,33,1,41,9,49,17,57,25];
const E = [32,1,2,3,4,5,4,5,6,7,8,9,8,9,10,11,12,13,12,13,14,15,16,17,16,17,18,19,20,21,20,21,22,23,24,25,24,25,26,27,28,29,28,29,30,31,32,1];
const P = [16,7,20,21,29,12,28,17,1,15,23,26,5,18,31,10,2,8,24,14,32,27,3,9,19,13,30,6,22,11,4,25];
const PC1 = [57,49,41,33,25,17,9,1,58,50,42,34,26,18,10,2,59,51,43,35,27,19,11,3,60,52,44,36,63,55,47,39,31,23,15,7,62,54,46,38,30,22,14,6,61,53,45,37,29,21,13,5,28,20,12,4];
const PC2 = [14,17,11,24,1,5,3,28,15,6,21,10,23,19,12,4,26,8,16,7,27,20,13,2,41,52,31,37,47,55,30,40,51,45,33,48,44,49,39,56,34,53,46,42,50,36,29,32];
const SHIFTS = [1,1,2,2,2,2,2,2,1,2,2,2,2,2,2,1];
const SBOX = [
  [14,4,13,1,2,15,11,8,3,10,6,12,5,9,0,7,0,15,7,4,14,2,13,1,10,6,12,11,9,5,3,8,4,1,14,8,13,6,2,11,15,12,9,7,3,10,5,0,15,12,8,2,4,9,1,7,5,11,3,14,10,0,6,13],
  [15,1,8,14,6,11,3,4,9,7,2,13,12,0,5,10,3,13,4,7,15,2,8,14,12,0,1,10,6,9,11,5,0,14,7,11,10,4,13,1,5,8,12,6,9,3,2,15,13,8,10,1,3,15,4,2,11,6,7,12,0,5,14,9],
  [10,0,9,14,6,3,15,5,1,13,12,7,11,4,2,8,13,7,0,9,3,4,6,10,2,8,5,14,12,11,15,1,13,6,4,9,8,15,3,0,11,1,2,12,5,10,14,7,1,10,13,0,6,9,8,7,4,15,14,3,11,5,2,12],
  [7,13,14,3,0,6,9,10,1,2,8,5,11,12,4,15,13,8,11,5,6,15,0,3,4,7,2,12,1,10,14,9,10,6,9,0,12,11,7,13,15,1,3,14,5,2,8,4,3,15,0,6,10,1,13,8,9,4,5,11,12,7,2,14],
  [2,12,4,1,7,10,11,6,8,5,3,15,13,0,14,9,14,11,2,12,4,7,13,1,5,0,15,10,3,9,8,6,4,2,1,11,10,13,7,8,15,9,12,5,6,3,0,14,11,8,12,7,1,14,2,13,6,15,0,9,10,4,5,3],
  [12,1,10,15,9,2,6,8,0,13,3,4,14,7,5,11,10,15,4,2,7,12,9,5,6,1,13,14,0,11,3,8,9,14,15,5,2,8,12,3,7,0,4,10,1,13,11,6,4,3,2,12,9,5,15,10,11,14,1,7,6,0,8,13],
  [4,11,2,14,15,0,8,13,3,12,9,7,5,10,6,1,13,0,11,7,4,9,1,10,14,3,5,12,2,15,8,6,1,4,11,13,12,3,7,14,10,15,6,8,0,5,9,2,6,11,13,8,1,4,10,7,9,5,0,15,14,2,3,12],
  [13,2,8,4,6,15,11,1,10,9,3,14,5,0,12,7,1,15,13,8,10,3,7,4,12,5,6,11,0,14,9,2,7,11,4,1,9,12,14,2,0,6,10,13,15,3,5,8,2,1,14,7,4,10,8,13,15,12,9,0,3,5,6,11],
];

function bytesToBits(bytes) {
  const bits = new Array(bytes.length * 8);
  for (let i = 0; i < bytes.length; i += 1) {
    for (let b = 0; b < 8; b += 1) bits[i * 8 + b] = (bytes[i] >> (7 - b)) & 1;
  }
  return bits;
}

function bitsToBytes(bits) {
  const out = new Uint8Array(bits.length / 8);
  for (let i = 0; i < out.length; i += 1) {
    let val = 0;
    for (let b = 0; b < 8; b += 1) val = (val << 1) | bits[i * 8 + b];
    out[i] = val;
  }
  return out;
}

function permute(bits, table) {
  return table.map(pos => bits[pos - 1]);
}

function desSubkeys(keyStr) {
  const keyBytes = Buffer.from(keyStr, 'utf8').subarray(0, 8);
  const kBits = permute(bytesToBits(keyBytes), PC1);
  let left = kBits.slice(0, 28);
  let right = kBits.slice(28);
  const keys = [];
  for (let round = 0; round < 16; round += 1) {
    const s = SHIFTS[round];
    left = left.slice(s).concat(left.slice(0, s));
    right = right.slice(s).concat(right.slice(0, s));
    keys.push(permute(left.concat(right), PC2));
  }
  return keys;
}

const SAAVN_SUBKEYS = desSubkeys(SAAVN_DES_KEY);

function desFeistel(right, subkey) {
  const expanded = permute(right, E);
  const xored = expanded.map((bit, i) => bit ^ subkey[i]);
  const out = [];
  for (let box = 0; box < 8; box += 1) {
    const chunk = xored.slice(box * 6, box * 6 + 6);
    const row = (chunk[0] << 1) | chunk[5];
    const col = (chunk[1] << 3) | (chunk[2] << 2) | (chunk[3] << 1) | chunk[4];
    const val = SBOX[box][row * 16 + col];
    out.push((val >> 3) & 1, (val >> 2) & 1, (val >> 1) & 1, val & 1);
  }
  return permute(out, P);
}

export function decryptSaavnMediaUrl(encryptedUrl) {
  if (typeof encryptedUrl !== 'string' || !encryptedUrl.trim() || encryptedUrl.length > SAAVN_ENCRYPTED_URL_MAX) return null;
  let raw;
  try {
    raw = Buffer.from(encryptedUrl.trim(), 'base64');
  } catch {
    return null;
  }
  if (!raw.length || raw.length % 8 !== 0) return null;
  const plainChunks = [];
  for (let offset = 0; offset < raw.length; offset += 8) {
    const block = permute(bytesToBits(raw.subarray(offset, offset + 8)), IP);
    let left = block.slice(0, 32);
    let right = block.slice(32);
    for (let round = 15; round >= 0; round -= 1) {
      const f = desFeistel(right, SAAVN_SUBKEYS[round]);
      const nextRight = left.map((bit, i) => bit ^ f[i]);
      left = right;
      right = nextRight;
    }
    plainChunks.push(Buffer.from(bitsToBytes(permute(right.concat(left), FP))));
  }
  const combined = Buffer.concat(plainChunks);
  const pad = combined[combined.length - 1];
  const unpadded = pad >= 1 && pad <= 8 ? combined.subarray(0, combined.length - pad) : combined;
  const url = unpadded.toString('utf8').trim();
  return normalizeMusicUrl(url);
}

export function saavnBitrateUrl(url, bitrate = '320') {
  const normalized = normalizeMusicUrl(url);
  if (!normalized) return null;
  return normalized.replace(/_(96|160|320)\.mp4(\?.*)?$/i, `_${bitrate}.mp4$2`);
}

function cleanText(value, max = 200) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function cleanThumbnailUrl(value) {
  return normalizeMusicThumbnailUrl(value);
}

function parseSaavnUrlCandidate(candidate) {
  let text = candidate.trim();
  while (/[.,!?;:]/.test(text.slice(-1))) text = text.slice(0, -1);
  for (const [close, open] of [[')', '('], [']', '['], ['}', '{']]) {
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
    if ((segments[0] || '').toLowerCase() !== 'song' || segments.length !== 3) return null;
    const last = segments[2] || '';
    return SAAVN_SONG_ID_PATTERN.test(last) ? last : null;
  } catch {
    return null;
  }
}

export function parseSaavnSongId(input) {
  if (typeof input !== 'string') return null;
  const text = input.trim().slice(0, 500);
  if (!text) return null;
  if (SAAVN_SONG_ID_PATTERN.test(text)) return text;
  // Pasted share text carries words around the link. Scan
  // link shaped tokens in order and take the first real
  // JioSaavn song link. Lookalike hosts never match.
  const candidates = text.match(
    /(?:https?:\/\/|www\.)[^\s<>"']+|(?:[a-z0-9-]+\.)+(?:com|in|co)\/[^\s<>"']*/gi,
  ) || [];
  for (const candidate of candidates) {
    const songId = parseSaavnUrlCandidate(candidate);
    if (songId) return songId;
  }
  return parseSaavnUrlCandidate(text);
}

function normalizeSaavnApiSong(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const songId = typeof raw.id === 'string' && SAAVN_SONG_ID_PATTERN.test(raw.id) ? raw.id : null;
  if (!songId) return null;
  const title = cleanText(raw.title || raw.song || raw.name, 200);
  if (!title) return null;
  const more = raw.more_info && typeof raw.more_info === 'object' ? raw.more_info : {};
  const artist = cleanText(
    more.primary_artists || raw.primary_artists || more.singers || raw.singers || more.music || '',
    120,
  ) || 'JioSaavn';
  const durationSec = Number(more.duration || raw.duration || 0);
  const durationMs = Number.isFinite(durationSec) && durationSec > 0 ? Math.round(durationSec * 1000) : 0;
  const encrypted = more.encrypted_media_url || raw.encrypted_media_url;
  const decrypted = decryptSaavnMediaUrl(encrypted);
  const is320 = more['320kbps'] === 'true' || more['320kbps'] === true || raw['320kbps'] === 'true';
  const streamUrl = decrypted ? saavnBitrateUrl(decrypted, is320 ? '320' : '160') : null;
  if (!streamUrl) return null;
  return {
    songId,
    title,
    authorName: artist,
    album: cleanText(more.album || raw.album || '', 120),
    durationMs,
    thumbnailUrl: cleanThumbnailUrl(raw.image),
    streamUrl,
  };
}

function normalizeSaavnDevSong(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const songId = typeof raw.id === 'string' && SAAVN_SONG_ID_PATTERN.test(raw.id) ? raw.id : null;
  if (!songId) return null;
  const title = cleanText(raw.name || raw.title, 200);
  if (!title) return null;
  const downloads = Array.isArray(raw.downloadUrl) ? raw.downloadUrl : [];
  const pick = (q) => downloads.find(entry => entry?.quality === q)?.url;
  const streamUrl = [pick('320kbps'), pick('160kbps'), pick('96kbps'), downloads[downloads.length - 1]?.url]
    .map(candidate => normalizeMusicUrl(candidate)).find(Boolean) || null;
  if (!streamUrl) return null;
  const images = Array.isArray(raw.image) ? raw.image : [];
  const thumb = images.find(entry => entry?.quality === '500x500')?.url || images[images.length - 1]?.url || (typeof raw.image === 'string' ? raw.image : null);
  const artists = Array.isArray(raw.artists?.primary)
    ? raw.artists.primary.map(a => a?.name).filter(Boolean).join(', ')
    : raw.primaryArtists || '';
  const durationSec = Number(raw.duration || 0);
  return {
    songId,
    title,
    authorName: cleanText(artists, 120) || 'JioSaavn',
    album: cleanText(raw.album?.name || '', 120),
    durationMs: Number.isFinite(durationSec) && durationSec > 0 ? Math.round(durationSec * 1000) : 0,
    thumbnailUrl: cleanThumbnailUrl(thumb),
    streamUrl,
  };
}

export async function fetchSaavnSearch(query, fetchImpl = fetch, baseUrl = process.env.SAAVN_API_BASE_URL || '') {
  const text = typeof query === 'string' ? query.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  if (!text) return { ok: true, results: [] };
  const customBase = String(baseUrl || '').trim().replace(/\/+$/, '');
  const url = customBase
    ? `${customBase}/search/songs?query=${encodeURIComponent(text)}&limit=12`
    : `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&p=1&n=12&q=${encodeURIComponent(text)}`;
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
    });
  } catch {
    return { ok: false, reason: 'unavailable', results: [] };
  }
  if (!response.ok) { cancelProviderBody(response); return { ok: false, reason: 'unavailable', results: [] }; }
  let body;
  try {
    body = await readProviderJson(response, 1048576);
  } catch {
    return { ok: false, reason: 'unavailable', results: [] };
  }
  const list = providerList(customBase
    ? (Array.isArray(body?.data?.results) ? body.data.results : body?.results)
    : body?.results, SAAVN_RESULTS_MAX);
  const results = [];
  for (const raw of list) {
    const item = customBase ? normalizeSaavnDevSong(raw) : normalizeSaavnApiSong(raw);
    if (item) results.push(item);
  }
  return { ok: true, results };
}

export async function fetchSaavnSongById(songId, fetchImpl = fetch, baseUrl = process.env.SAAVN_API_BASE_URL || '') {
  const cleanId = parseSaavnSongId(songId);
  if (!cleanId) return { ok: false, reason: 'bad_id' };
  const customBase = String(baseUrl || '').trim().replace(/\/+$/, '');
  const url = customBase
    ? `${customBase}/songs?ids=${encodeURIComponent(cleanId)}`
    : `https://www.jiosaavn.com/api.php?__call=song.getDetails&_format=json&_marker=0&api_version=4&ctx=web6dot0&pids=${encodeURIComponent(cleanId)}`;
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
    });
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
  if (response.status === 404) { cancelProviderBody(response); return { ok: false, reason: 'not_found' }; }
  if (!response.ok) { cancelProviderBody(response); return { ok: false, reason: 'unavailable' }; }
  let body;
  try {
    body = await readProviderJson(response, 1048576);
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
  const raw = customBase
    ? (Array.isArray(body?.data) ? body.data[0] : body?.data)
    : (Array.isArray(body?.songs) ? body.songs[0] : body?.[cleanId]);
  const song = customBase ? normalizeSaavnDevSong(raw) : normalizeSaavnApiSong(raw);
  if (!song) return { ok: false, reason: 'not_found' };
  return { ok: true, ...song };
}

// Position the room should be at right now given the server clock.
// Late joiners use this same math from the state endpoint response.
export function musicPositionAt(state, serverNowMs) {
  if (!state || !state.currentQueueId) return 0;
  const base = Math.min(MUSIC_POSITION_MAX_MS, Math.max(0, Number(state.positionMs) || 0));
  if (state.status !== 'playing') return base;
  const updatedAt = Number.isFinite(Number(state.updatedAt)) && state.updatedAt !== null && state.updatedAt !== undefined ? Number(state.updatedAt) : Number(serverNowMs);
  const elapsed = Math.max(0, Number(serverNowMs) - updatedAt);
  return Math.min(MUSIC_POSITION_MAX_MS, base + elapsed);
}

function clampPositionMs(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.min(MUSIC_POSITION_MAX_MS, Math.max(0, Math.round(parsed)));
}

// Two loaded durations agree inside a small rounding band.
// The client uses the same band before it reports a fix.
export function musicDurationsAgree(firstMs, secondMs) {
  const first = Number(firstMs);
  const second = Number(secondMs);
  if (!Number.isFinite(first) || !Number.isFinite(second)) return false;
  if (first < 1000 || second < 1000) return false;
  return Math.abs(first - second) <= Math.max(2000, Math.round(Math.max(first, second) * 0.01));
}

// Pure playback transition used by the server and covered by unit tests.
// queueIds is the ordered queue. The caller persists and broadcasts.
export function applyMusicControl(state, action, serverNowMs, queueIds, durationByQueueId = null) {
  const current = {
    currentQueueId: state?.currentQueueId || null,
    status: ['playing', 'paused', 'idle'].includes(state?.status) ? state.status : 'idle',
    positionMs: clampPositionMs(state?.positionMs) ?? 0,
    updatedAt: Number.isFinite(Number(state?.updatedAt)) && state?.updatedAt !== null && state?.updatedAt !== undefined ? Number(state.updatedAt) : serverNowMs,
    hostUserId: state?.hostUserId || null,
    durationMs: clampPositionMs(state?.durationMs) ?? 0,
  };
  const queue = Array.isArray(queueIds) ? queueIds : [];
  const type = action?.type;
  if (type === 'play') {
    const target = current.currentQueueId && queue.includes(current.currentQueueId)
      ? current.currentQueueId
      : queue[0] || null;
    if (!target) return { state: { ...current, status: 'idle', positionMs: 0, updatedAt: serverNowMs }, changed: current.status !== 'idle' };
    const sameSong = target === current.currentQueueId;
    const resumeMs = sameSong ? musicPositionAt(current, serverNowMs) : 0;
    // Play at the exact end restarts the song.
    // A paused end position has nothing left to play.
    const restart = sameSong && current.durationMs > 0 && resumeMs >= current.durationMs;
    return {
      state: {
        ...current,
        currentQueueId: target,
        status: 'playing',
        positionMs: restart ? 0 : resumeMs,
        updatedAt: serverNowMs,
        durationMs: sameSong ? current.durationMs : (clampPositionMs(durationByQueueId?.[target]) ?? 0),
      },
      changed: true,
    };
  }
  if (type === 'pause') {
    if (!current.currentQueueId) return { state: current, changed: false };
    // Pause clamps to the known duration.
    // The room clock can run past the song end.
    const positionMs = current.durationMs > 0
      ? Math.min(musicPositionAt(current, serverNowMs), current.durationMs)
      : musicPositionAt(current, serverNowMs);
    return {
      state: { ...current, status: 'paused', positionMs, updatedAt: serverNowMs },
      changed: true,
    };
  }
  if (type === 'seek') {
    const target = clampPositionMs(action?.positionMs);
    // An idle room has no live song to move inside. A seek
    // there parked a position the next play resumed from.
    if (!current.currentQueueId || current.status === 'idle' || target === null) return null;
    // A known duration bounds the seek. Past the end the
    // room sat beyond the song and end handling stalled.
    const bounded = current.durationMs > 0
      ? Math.min(target, current.durationMs)
      : target;
    return {
      state: { ...current, positionMs: bounded, updatedAt: serverNowMs },
      changed: true,
    };
  }
  if (type === 'play_item') {
    if (!queue.includes(action?.queueId)) return null;
    const nextDuration = clampPositionMs(durationByQueueId?.[action.queueId]) ?? 0;
    return {
      state: { ...current, currentQueueId: action.queueId, status: 'playing', positionMs: 0, updatedAt: serverNowMs, durationMs: nextDuration },
      changed: true,
    };
  }
  if (type === 'next' || type === 'ended') {
    // A late ended from a client player must never restart or
    // advance a paused or stopped room. Manual next is separate
    // and still advances from any status.
    if (type === 'ended' && (action?.queueId !== current.currentQueueId
      || current.status !== 'playing')) {
      return { state: current, changed: false };
    }
    const index = queue.indexOf(current.currentQueueId);
    const nextId = index >= 0 ? queue[index + 1] || null : queue[0] || null;
    const nextDuration = nextId ? (clampPositionMs(durationByQueueId?.[nextId]) ?? 0) : 0;
    return {
      state: {
        ...current,
        currentQueueId: nextId,
        status: nextId ? 'playing' : 'idle',
        positionMs: 0,
        updatedAt: serverNowMs,
        durationMs: nextDuration,
      },
      changed: true,
    };
  }
  if (type === 'stop') {
    return {
      state: { ...current, status: 'idle', positionMs: 0, updatedAt: serverNowMs, durationMs: 0 },
      changed: true,
    };
  }
  if (type === 'duration') {
    const durationMs = clampPositionMs(action?.durationMs);
    if (!current.currentQueueId || action?.queueId !== current.currentQueueId || !durationMs || durationMs < 1000) return null;
    if (current.durationMs > 0) {
      // A known length can be wrong and the loaded stream is
      // the truth. A rounding band needs no change. A wild
      // report needs no change either. A guest correction
      // needs a second member with an agreeing loaded length
      // while a controller correction stands on its own.
      if (musicDurationsAgree(current.durationMs, durationMs)) return { state: current, changed: false };
      if (durationMs < current.durationMs / 8 || durationMs > current.durationMs * 8) {
        return { state: current, changed: false };
      }
      const trusted = action?.durationTrusted === true;
      const agreement = Math.floor(Number(action?.durationAgreementCount) || 0);
      if (!trusted && agreement < 2) return { state: current, changed: false };
    }
    return {
      state: {
        ...current,
        positionMs: Math.min(musicPositionAt(current, serverNowMs), durationMs),
        updatedAt: serverNowMs,
        durationMs,
      },
      changed: true,
    };
  }
  return null;
}

// After a queue row is removed the current pointer may need repair.
// Removing the playing song advances to the following queued song.
// Removing a paused or stopped current song only moves the pointer:
// the next song keeps that same paused or idle status and never
// starts playing on its own.
export function repairMusicStateAfterRemoval(state, removedQueueId, queueIdsBeforeRemoval, serverNowMs, durationByQueueId = null) {
  const current = {
    currentQueueId: state?.currentQueueId || null,
    status: ['playing', 'paused', 'idle'].includes(state?.status) ? state.status : 'idle',
    positionMs: clampPositionMs(state?.positionMs) ?? 0,
    updatedAt: Number.isFinite(Number(state?.updatedAt)) && state?.updatedAt !== null && state?.updatedAt !== undefined ? Number(state.updatedAt) : serverNowMs,
    hostUserId: state?.hostUserId || null,
    durationMs: clampPositionMs(state?.durationMs) ?? 0,
  };
  if (current.currentQueueId !== removedQueueId) return { state: current, changed: false };
  const before = Array.isArray(queueIdsBeforeRemoval) ? queueIdsBeforeRemoval : [];
  const index = before.indexOf(removedQueueId);
  const nextId = index >= 0 ? before[index + 1] || null : null;
  return {
    state: {
      ...current,
      currentQueueId: nextId,
      status: nextId ? current.status : 'idle',
      positionMs: 0,
      updatedAt: serverNowMs,
      // The next song keeps its known duration. Zeroing it made
      // the progress bar and end detection forget a known length
      // until a client reported the duration again.
      durationMs: nextId ? (clampPositionMs(durationByQueueId?.[nextId]) ?? 0) : 0,
    },
    changed: true,
  };
}

export const MUSIC_STALE_PLAYING_MS = 2 * 60 * 60 * 1000;

export function repairStaleMusicState(state, queueIds, serverNowMs, hostOnline, durationByQueueId = null) {
  const current = {
    currentQueueId: state?.currentQueueId || null,
    status: ['playing', 'paused', 'idle'].includes(state?.status) ? state.status : 'idle',
    positionMs: clampPositionMs(state?.positionMs) ?? 0,
    updatedAt: Number.isFinite(Number(state?.updatedAt)) && state?.updatedAt !== null && state?.updatedAt !== undefined ? Number(state.updatedAt) : serverNowMs,
    hostUserId: state?.hostUserId || null,
    durationMs: clampPositionMs(state?.durationMs) ?? 0,
  };
  const queue = Array.isArray(queueIds) ? queueIds : [];
  if (!current.currentQueueId || current.status !== 'playing') {
    return { state: current, changed: false };
  }
  const effective = musicPositionAt(current, serverNowMs);
  const pastKnownEnd = current.durationMs > 0 && effective >= current.durationMs + 3000;
  const legacyStale = current.durationMs <= 0 && !hostOnline && effective >= MUSIC_STALE_PLAYING_MS;
  if (!pastKnownEnd && !legacyStale) return { state: current, changed: false };
  // An unknown current length cannot be walked. A hostless
  // session this stale stops instead of reviving the next song
  // from its start long after the party ended.
  if (legacyStale) {
    return {
      state: {
        ...current,
        currentQueueId: null,
        status: 'idle',
        positionMs: 0,
        updatedAt: serverNowMs,
        durationMs: 0,
      },
      changed: true,
    };
  }
  // Walk the elapsed time through every later song whose
  // length is known. Advancing one song from zero revived a
  // queue that had already played out while nobody reported
  // an ending. The walk lands inside the song that would be
  // playing now or stops idle when the queue has played out.
  // An unknown later length stops the walk on that song with
  // the carried position. Its loaded length can repair the
  // clock once a client reports it.
  let remainingMs = effective;
  let index = queue.indexOf(current.currentQueueId);
  let durationMs = current.durationMs;
  while (index >= 0 && durationMs > 0 && remainingMs >= durationMs) {
    remainingMs -= durationMs;
    index += 1;
    if (index >= queue.length) break;
    durationMs = clampPositionMs(durationByQueueId?.[queue[index]]) ?? 0;
  }
  const nextId = index >= 0 && index < queue.length ? queue[index] : null;
  return {
    state: {
      ...current,
      currentQueueId: nextId,
      status: nextId ? 'playing' : 'idle',
      positionMs: nextId ? remainingMs : 0,
      updatedAt: serverNowMs,
      durationMs: nextId ? durationMs : 0,
    },
    changed: true,
  };
}
