// Round 17 media privacy and provider helpers. Pure functions so the
// rules can be tested without booting the server. server.mjs, push.mjs
// and room-music.mjs wire them in.

// Every production SQLite open waits this long for a writer instead of
// failing at once with SQLITE_BUSY. The server, the backup job and the
// weekly report job share one database file.
export const SQLITE_BUSY_TIMEOUT_MS = 5000;
export const SQLITE_BUSY_TIMEOUT_PRAGMA = `PRAGMA busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS};`;

// ffprobe bounds. A hostile or broken file must not make the probe
// scan gigabytes or decode for a minute. Ten seconds wall clock, an
// 8 MiB probe window and five seconds of analysed stream are plenty
// for the headers and first frames this server reads.
export const FFPROBE_TIMEOUT_MS = 10000;
export const FFPROBE_BOUND_ARGS = [
  '-probesize', String(8 * 1024 * 1024),
  '-analyzeduration', String(5 * 1000 * 1000),
];

// Push badge cap. The unread total already caps at 100 in the API.
// The tray badge follows the same cap on every provider.
export const PUSH_BADGE_MAX = 100;
export function cappedPushBadge(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.min(PUSH_BADGE_MAX, Math.floor(parsed));
}

// Public health is only a liveness answer. Storage counts, model
// names and provider state need a session or direct loopback.
export function publicHealthPayload() {
  return { ok: true, service: 'oakawol-calorie-api' };
}

// Music URLs come from a provider answer or a client echo of one.
// Only the Saavn CDN may serve stream and thumbnail bytes. Anything
// else, including credentials, odd ports and lookalike hosts, is
// dropped instead of stored or handed to a client. Old queue rows go
// through the same normaliser on read, so a bad stored row heals to
// null or to the canonical https form without a migration.
export const MUSIC_STREAM_URL_MAX = 4096;
export const MUSIC_THUMBNAIL_URL_MAX = 2048;
const MUSIC_CDN_HOST = 'saavncdn.com';

export function normalizeMusicUrl(value, kind = 'stream') {
  const max = kind === 'thumbnail' ? MUSIC_THUMBNAIL_URL_MAX : MUSIC_STREAM_URL_MAX;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text || text.length > max) return null;
  let url;
  try { url = new URL(text); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  if (url.port && url.port !== '443' && url.port !== '80') return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (host !== MUSIC_CDN_HOST && !host.endsWith(`.${MUSIC_CDN_HOST}`)) return null;
  url.protocol = 'https:';
  url.hostname = host;
  url.port = '';
  url.hash = '';
  const normalized = url.toString();
  return normalized.length <= max ? normalized : null;
}

export function normalizeMusicThumbnailUrl(value) {
  const normalized = normalizeMusicUrl(value, 'thumbnail');
  if (!normalized) return null;
  return normalized.replace(/-(?:50x50|150x150)\./i, '-500x500.');
}

// APNs provider token errors. Apple answers 403 with one of these
// reasons when the cached JWT is expired or no longer accepted. The
// sender drops the cached token and retries exactly once with a
// fresh one. Every other failure keeps its reason as the error code.
export const APNS_PROVIDER_TOKEN_REASONS = new Set([
  'ExpiredProviderToken',
  'InvalidProviderToken',
  'MissingProviderToken',
]);
export function apnsProviderTokenRejected(status, reason) {
  return Number(status) === 403 && APNS_PROVIDER_TOKEN_REASONS.has(String(reason || ''));
}
export function apnsErrorCode(status, reason) {
  if (Number(status) === 200) return '';
  const clean = String(reason || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  return clean || `HTTP_${Number(status) || 0}`;
}

// Media metadata state stored on room_messages.media_metadata_version.
// 0 pending: an old row the backfill has not proven yet.
// 1 stripped: the original is proven metadata free and may be served.
// 2 blocked: stripping could not be proven, so the original is never
// served. Preview and thumbnail were remade through a stripping path,
// so they may still be served.
export const MEDIA_METADATA_PENDING = 0;
export const MEDIA_METADATA_STRIPPED = 1;
export const MEDIA_METADATA_BLOCKED = 2;
export function mediaOriginalServable(version) {
  return Number(version) === MEDIA_METADATA_STRIPPED;
}
export function mediaDerivativeServable(version) {
  return Number(version) === MEDIA_METADATA_STRIPPED
    || Number(version) === MEDIA_METADATA_BLOCKED;
}

// Bounded backfill batch. A pass seeds at most this many old rows.
// Rows that share one stored object join the same group so the
// object is stripped and repointed once, in one transaction.
export const MEDIA_METADATA_BACKFILL_BATCH = 2;
export const MEDIA_METADATA_GROUP_MAX = 100;

// Container muxer for a metadata strip remux of a video or audio
// original. Copying streams into the same container keeps the
// original bytes of the media itself and drops container and stream
// metadata. Unknown containers return null and the caller fails
// closed instead of guessing.
const STRIP_MUXERS = {
  'video/mp4': 'mp4',
  'video/x-m4v': 'mp4',
  'video/quicktime': 'mov',
  'video/x-matroska': 'matroska',
  'video/webm': 'webm',
  'video/x-msvideo': 'avi',
  'video/mpeg': 'mpeg',
  'video/3gpp': '3gp',
  'audio/mp4': 'mp4',
  'audio/x-m4a': 'mp4',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/opus': 'ogg',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/aac': 'adts',
  'audio/webm': 'webm',
  'audio/x-matroska': 'matroska',
};
export function metadataStripMuxer(mimeType) {
  return STRIP_MUXERS[String(mimeType || '').toLowerCase()] || null;
}

// ffmpeg arguments that strip an original by remuxing with stream
// copy. No re-encode. Global, per stream and chapter metadata are
// all dropped. MP4 family output is faststart so playback still
// starts before the whole file arrives.
export function buildMetadataStripArgs({ sourcePath, outputPath, mimeType, kind }) {
  const muxer = metadataStripMuxer(mimeType);
  if (!muxer) return null;
  const maps = kind === 'video'
    ? ['-map', '0:v', '-map', '0:a?', '-map', '0:s?']
    : ['-map', '0:a'];
  const fastStart = ['mp4', 'mov', '3gp'].includes(muxer)
    ? ['-movflags', '+faststart'] : [];
  const id3 = muxer === 'mp3' ? ['-id3v2_version', '0', '-write_id3v1', '0'] : [];
  return [
    '-y', '-v', 'error', '-i', sourcePath,
    ...maps,
    '-c', 'copy',
    '-map_metadata', '-1',
    '-map_metadata:s:v', '-1',
    '-map_metadata:s:a', '-1',
    '-map_metadata:s:s', '-1',
    '-map_chapters', '-1',
    ...id3,
    ...fastStart,
    '-f', muxer,
    outputPath,
  ];
}
