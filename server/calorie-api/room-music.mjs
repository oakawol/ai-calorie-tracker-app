// Room music party helpers.
// Playback uses only the official YouTube embed player.
// This module never extracts audio and never touches protected streams.
// The server only stores queue rows plus playback state with timestamps.

export const YOUTUBE_VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
export const MUSIC_REACTIONS = new Set(['❤️', '🔥', '😂', '👍', '😮', '🎉']);
export const MUSIC_QUEUE_MAX = 50;
export const MUSIC_POSITION_MAX_MS = 12 * 60 * 60 * 1000;

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

function cleanVideoId(value) {
  return typeof value === 'string' && YOUTUBE_VIDEO_ID_PATTERN.test(value) ? value : null;
}

function parseYouTubeUrl(text) {
  let url;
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
  if (host === 'youtu.be') return cleanVideoId(segments[0] || '');
  if (!YOUTUBE_HOSTS.has(host)) return null;
  if (segments[0] === 'watch') return cleanVideoId(url.searchParams.get('v') || '');
  if (['shorts', 'embed', 'live', 'v'].includes(segments[0])) {
    return cleanVideoId(segments[1] || '');
  }
  return null;
}

// Accepts a bare video id or a pasted official YouTube link.
// Anything else returns null so callers can show a clear error.
export function parseYouTubeVideoId(input) {
  if (typeof input !== 'string') return null;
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

export function youtubeWatchUrl(videoId) {
  return cleanVideoId(videoId) ? `https://www.youtube.com/watch?v=${videoId}` : null;
}

export function youtubeThumbnailUrl(videoId) {
  return cleanVideoId(videoId) ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null;
}

function cleanThumbnailUrl(value, videoId) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol === 'https:' && url.hostname === 'i.ytimg.com') return url.toString();
  } catch {
    // Fall through to the derived official thumbnail below.
  }
  return youtubeThumbnailUrl(videoId);
}

// The oEmbed target is built here from a validated id only.
// No caller supplied URL ever reaches fetch so there is no SSRF surface.
export function buildYouTubeOEmbedUrl(videoId) {
  if (!cleanVideoId(videoId)) return null;
  const url = new URL('https://www.youtube.com/oembed');
  url.searchParams.set('url', youtubeWatchUrl(videoId));
  url.searchParams.set('format', 'json');
  return url;
}

export function assertYouTubeOEmbedUrl(url) {
  const parsed = url instanceof URL ? url : new URL(String(url));
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'www.youtube.com' || parsed.pathname !== '/oembed') {
    throw new Error('oembed host not allowed');
  }
  return parsed;
}

// Returns title plus thumbnail from the official oEmbed endpoint.
// A missing or private video reports notFound so the queue can refuse it.
// A network or upstream failure reports unavailable so callers may still
// queue the validated id with a plain fallback title.
export async function fetchYouTubeOEmbed(videoId, fetchImpl = fetch) {
  const url = buildYouTubeOEmbedUrl(videoId);
  if (!url) return { ok: false, reason: 'bad_id' };
  assertYouTubeOEmbedUrl(url);
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
      headers: { Accept: 'application/json' },
    });
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
  if (response.status === 401 || response.status === 404) return { ok: false, reason: 'not_found' };
  if (!response.ok) return { ok: false, reason: 'unavailable' };
  let body;
  try {
    body = await response.json();
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
  const title = typeof body?.title === 'string' ? body.title.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  if (!title) return { ok: false, reason: 'unavailable' };
  return {
    ok: true,
    title,
    authorName: typeof body?.author_name === 'string' ? body.author_name.trim().slice(0, 120) : '',
    thumbnailUrl: cleanThumbnailUrl(body?.thumbnail_url, videoId),
  };
}

// Search runs only when the operator configured a lawful Data API key.
// The host and path are fixed here and the key stays on the server.
export function buildYouTubeSearchUrl(query, apiKey) {
  const text = typeof query === 'string' ? query.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  if (!text || !apiKey) return null;
  const url = new URL('https://www.googleapis.com/youtube/v3/search');
  url.searchParams.set('part', 'snippet');
  url.searchParams.set('type', 'video');
  url.searchParams.set('videoEmbeddable', 'true');
  url.searchParams.set('safeSearch', 'moderate');
  url.searchParams.set('maxResults', '10');
  url.searchParams.set('q', text);
  url.searchParams.set('key', apiKey);
  return url;
}

export async function fetchYouTubeSearch(query, apiKey, fetchImpl = fetch) {
  const url = buildYouTubeSearchUrl(query, apiKey);
  if (!url) return { ok: false, reason: 'not_configured', results: [] };
  if (url.protocol !== 'https:' || url.hostname !== 'www.googleapis.com' || url.pathname !== '/youtube/v3/search') {
    throw new Error('search host not allowed');
  }
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'application/json' },
    });
  } catch {
    return { ok: false, reason: 'unavailable', results: [] };
  }
  if (!response.ok) return { ok: false, reason: 'unavailable', results: [] };
  let body;
  try {
    body = await response.json();
  } catch {
    return { ok: false, reason: 'unavailable', results: [] };
  }
  const results = [];
  for (const item of Array.isArray(body?.items) ? body.items : []) {
    const videoId = cleanVideoId(item?.id?.videoId || '');
    if (!videoId) continue;
    const snippet = item.snippet || {};
    results.push({
      videoId,
      title: typeof snippet.title === 'string' ? snippet.title.replace(/\s+/g, ' ').trim().slice(0, 200) : 'YouTube video',
      authorName: typeof snippet.channelTitle === 'string' ? snippet.channelTitle.trim().slice(0, 120) : '',
      thumbnailUrl: cleanThumbnailUrl(snippet.thumbnails?.medium?.url || snippet.thumbnails?.high?.url, videoId),
    });
  }
  return { ok: true, results };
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

// Pure playback transition used by the server and covered by unit tests.
// queueIds is the ordered queue. The caller persists and broadcasts.
export function applyMusicControl(state, action, serverNowMs, queueIds) {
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
    return {
      state: {
        ...current,
        currentQueueId: target,
        status: 'playing',
        positionMs: sameSong ? musicPositionAt(current, serverNowMs) : 0,
        updatedAt: serverNowMs,
        durationMs: sameSong ? current.durationMs : 0,
      },
      changed: true,
    };
  }
  if (type === 'pause') {
    if (!current.currentQueueId) return { state: current, changed: false };
    return {
      state: { ...current, status: 'paused', positionMs: musicPositionAt(current, serverNowMs), updatedAt: serverNowMs },
      changed: true,
    };
  }
  if (type === 'seek') {
    const target = clampPositionMs(action?.positionMs);
    if (!current.currentQueueId || target === null) return null;
    return {
      state: { ...current, positionMs: target, updatedAt: serverNowMs },
      changed: true,
    };
  }
  if (type === 'play_item') {
    if (!queue.includes(action?.queueId)) return null;
    return {
      state: { ...current, currentQueueId: action.queueId, status: 'playing', positionMs: 0, updatedAt: serverNowMs, durationMs: 0 },
      changed: true,
    };
  }
  if (type === 'next' || type === 'ended') {
    if (type === 'ended' && action?.queueId !== current.currentQueueId) {
      return { state: current, changed: false };
    }
    const index = queue.indexOf(current.currentQueueId);
    const nextId = index >= 0 ? queue[index + 1] || null : queue[0] || null;
    return {
      state: {
        ...current,
        currentQueueId: nextId,
        status: nextId ? 'playing' : 'idle',
        positionMs: 0,
        updatedAt: serverNowMs,
        durationMs: 0,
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
    if (!current.currentQueueId || action?.queueId !== current.currentQueueId || !durationMs) return null;
    if (durationMs === current.durationMs) return { state: current, changed: false };
    return {
      state: {
        ...current,
        positionMs: musicPositionAt(current, serverNowMs),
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
export function repairMusicStateAfterRemoval(state, removedQueueId, queueIdsBeforeRemoval, serverNowMs) {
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
      status: nextId ? current.status === 'paused' ? 'paused' : 'playing' : 'idle',
      positionMs: 0,
      updatedAt: serverNowMs,
      durationMs: 0,
    },
    changed: true,
  };
}

export const MUSIC_STALE_PLAYING_MS = 2 * 60 * 60 * 1000;

// A playing session is finished when its shared position is past the known
// song length. That is the stuck state left behind when every player was
// closed or backgrounded before the ended event could be sent. Legacy
// sessions without a known length only expire when the host is offline and
// the position has been growing for hours. Advancing here means the next
// payload any member fetches is already unstuck.
export function repairStaleMusicState(state, queueIds, serverNowMs, hostOnline) {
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
  const index = queue.indexOf(current.currentQueueId);
  const nextId = index >= 0 ? queue[index + 1] || null : null;
  return {
    state: {
      ...current,
      currentQueueId: nextId,
      status: nextId ? 'playing' : 'idle',
      positionMs: 0,
      updatedAt: serverNowMs,
      durationMs: 0,
    },
    changed: true,
  };
}


// The embedded player page is served from our own HTTPS origin. YouTube
// requires a real HTTP Referer from embedded players and a local HTML
// string inside a mobile WebView cannot reliably provide one. Only a
// validated video id plus bounded numbers reach this template.
export function buildMusicPlayerHtml(videoId, startSeconds = 0, autoplay = true) {
  if (!cleanVideoId(videoId)) return null;
  const start = Math.min(43200, Math.max(0, Math.floor(Number(startSeconds) || 0)));
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="strict-origin-when-cross-origin">
<style>html,body{margin:0;padding:0;background:#000;height:100%;overflow:hidden}#player{width:100%;height:100%}</style></head>
<body><div id="player"></div>
<script>
var player = null; var pending = []; var ready = false;
function post(payload){ if(window.ReactNativeWebView){ window.ReactNativeWebView.postMessage(JSON.stringify(payload)); } }
window.__musicCmd = function(cmd){
  if(!player || !ready){ pending.push(cmd); return; }
  if(cmd.type === 'play'){ player.playVideo(); }
  if(cmd.type === 'pause'){ player.pauseVideo(); }
  if(cmd.type === 'seek'){ player.seekTo(cmd.seconds, true); }
  if(cmd.type === 'load'){ player.loadVideoById({ videoId: cmd.videoId, startSeconds: cmd.seconds }); }
  if(cmd.type === 'cue'){ player.cueVideoById({ videoId: cmd.videoId, startSeconds: cmd.seconds }); }
};
post({ kind: 'booting' });
var bootTimer = setInterval(function(){ if(!ready){ post({ kind: 'booting' }); } else { clearInterval(bootTimer); } }, 2000);
</script>
<script src="https://www.youtube.com/iframe_api" onerror="post({kind:'script_error'})"></script>
<script>
function onYouTubeIframeAPIReady(){
  player = new YT.Player('player', {
    videoId: ${JSON.stringify(videoId)},
    playerVars: { autoplay: ${autoplay ? 1 : 0}, controls: 1, enablejsapi: 1, playsinline: 1, rel: 0, start: ${start}, origin: 'https://oakawol.online' },
    events: {
      onReady: function(){ ready = true; post({ kind: 'ready' }); var queued = pending; pending = []; queued.forEach(function(cmd){ window.__musicCmd(cmd); }); },
      onStateChange: function(event){ var data = player.getVideoData ? player.getVideoData() : null; post({ kind: 'state', state: event.data, videoId: data ? data.video_id : null }); },
      onError: function(event){ post({ kind: 'error', code: event.data }); }
    }
  });
  setInterval(function(){
    if(player && player.getCurrentTime){
      var data = player.getVideoData ? player.getVideoData() : null;
      post({ kind: 'time', seconds: player.getCurrentTime(), duration: player.getDuration ? player.getDuration() : 0, state: player.getPlayerState ? player.getPlayerState() : -1, videoId: data ? data.video_id : null });
    }
  }, 1000);
}
</script></body></html>`;
}
