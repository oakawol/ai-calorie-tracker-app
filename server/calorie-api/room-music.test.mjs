import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyMusicControl, assertYouTubeOEmbedUrl, buildMusicPlayerHtml, buildYouTubeOEmbedUrl,
  buildYouTubeSearchUrl, fetchYouTubeOEmbed, musicPositionAt,
  parseYouTubeVideoId, repairMusicStateAfterRemoval, repairStaleMusicState,
} from './room-music.mjs';

test('youtube id parsing accepts official links and bare ids only', () => {
  assert.equal(parseYouTubeVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?si=abc'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeVideoId('https://music.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeVideoId('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeVideoId('ye suno https://youtu.be/dQw4w9WgXcQ please'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeVideoId('https://evil.example/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(parseYouTubeVideoId('https://www.youtube.com.evil.example/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(parseYouTubeVideoId('https://www.youtube.com/watch?v=short'), null);
  assert.equal(parseYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQQ'), null);
  assert.equal(parseYouTubeVideoId('https://www.youtube.com/playlist?list=PL1234567890'), null);
  assert.equal(parseYouTubeVideoId('not a link'), null);
  assert.equal(parseYouTubeVideoId(''), null);
  assert.equal(parseYouTubeVideoId(null), null);
});

test('oembed url is fixed to the official youtube host', async () => {
  const url = buildYouTubeOEmbedUrl('dQw4w9WgXcQ');
  assert.equal(url.hostname, 'www.youtube.com');
  assert.equal(url.pathname, '/oembed');
  assert.equal(url.searchParams.get('url'), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(buildYouTubeOEmbedUrl('bad'), null);
  assert.throws(() => assertYouTubeOEmbedUrl('https://169.254.169.254/oembed'));
  assert.throws(() => assertYouTubeOEmbedUrl('https://www.youtube.com/watch'));
  let seenUrl = null;
  const meta = await fetchYouTubeOEmbed('dQw4w9WgXcQ', async target => {
    seenUrl = target;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        title: '  Test   Song  ',
        author_name: 'Singer',
        thumbnail_url: 'https://evil.example/thumb.jpg',
      }),
    };
  });
  assert.equal(seenUrl.hostname, 'www.youtube.com');
  assert.equal(meta.ok, true);
  assert.equal(meta.title, 'Test Song');
  assert.equal(meta.thumbnailUrl, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  const missing = await fetchYouTubeOEmbed('dQw4w9WgXcQ', async () => ({ ok: false, status: 404 }));
  assert.deepEqual(missing, { ok: false, reason: 'not_found' });
  const down = await fetchYouTubeOEmbed('dQw4w9WgXcQ', async () => { throw new Error('down'); });
  assert.deepEqual(down, { ok: false, reason: 'unavailable' });
});

test('search url needs a key and stays on the official api host', () => {
  assert.equal(buildYouTubeSearchUrl('arijit', ''), null);
  const url = buildYouTubeSearchUrl('arijit singh', 'test-key');
  assert.equal(url.hostname, 'www.googleapis.com');
  assert.equal(url.pathname, '/youtube/v3/search');
  assert.equal(url.searchParams.get('videoEmbeddable'), 'true');
  assert.equal(url.searchParams.get('q'), 'arijit singh');
});

test('queue sync state math covers play pause seek next and late join', () => {
  const queue = ['a', 'b', 'c'];
  let state = { currentQueueId: null, status: 'idle', positionMs: 0, updatedAt: 1000, hostUserId: 'host' };
  let result = applyMusicControl(state, { type: 'play' }, 1000, queue);
  state = result.state;
  assert.equal(state.currentQueueId, 'a');
  assert.equal(state.status, 'playing');
  assert.equal(musicPositionAt(state, 11000), 10000);
  result = applyMusicControl(state, { type: 'pause' }, 11000, queue);
  state = result.state;
  assert.equal(state.status, 'paused');
  assert.equal(musicPositionAt(state, 99000), 10000);
  result = applyMusicControl(state, { type: 'seek', positionMs: 30000 }, 12000, queue);
  state = result.state;
  assert.equal(musicPositionAt(state, 99000), 30000);
  result = applyMusicControl(state, { type: 'play' }, 20000, queue);
  state = result.state;
  assert.equal(musicPositionAt(state, 25000), 35000);
  result = applyMusicControl(state, { type: 'ended', queueId: 'b' }, 26000, queue);
  assert.equal(result.changed, false);
  assert.equal(result.state.currentQueueId, 'a');
  result = applyMusicControl(state, { type: 'ended', queueId: 'a' }, 26000, queue);
  state = result.state;
  assert.equal(state.currentQueueId, 'b');
  assert.equal(state.positionMs, 0);
  assert.equal(state.status, 'playing');
  result = applyMusicControl(state, { type: 'next' }, 27000, queue);
  assert.equal(result.state.currentQueueId, 'c');
  result = applyMusicControl(result.state, { type: 'next' }, 28000, queue);
  assert.equal(result.state.currentQueueId, null);
  assert.equal(result.state.status, 'idle');
  assert.equal(applyMusicControl(state, { type: 'seek', positionMs: 'nope' }, 1, queue), null);
  assert.equal(applyMusicControl(state, { type: 'play_item', queueId: 'missing' }, 1, queue), null);
});

test('removing the playing song advances to the following song', () => {
  const state = { currentQueueId: 'b', status: 'playing', positionMs: 5000, updatedAt: 1000, hostUserId: 'host' };
  const repaired = repairMusicStateAfterRemoval(state, 'b', ['a', 'b', 'c'], 9000);
  assert.equal(repaired.changed, true);
  assert.equal(repaired.state.currentQueueId, 'c');
  assert.equal(repaired.state.positionMs, 0);
  const untouched = repairMusicStateAfterRemoval(state, 'a', ['a', 'b', 'c'], 9000);
  assert.equal(untouched.changed, false);
  assert.equal(untouched.state.currentQueueId, 'b');
  const last = repairMusicStateAfterRemoval(state, 'b', ['a', 'b'], 9000);
  assert.equal(last.state.currentQueueId, null);
  assert.equal(last.state.status, 'idle');
});

test('duration report and stale playing session repair', () => {
  const queue = ['a', 'b'];
  let state = { currentQueueId: 'a', status: 'playing', positionMs: 0, updatedAt: 1000, hostUserId: 'host', durationMs: 0 };
  let result = applyMusicControl(state, { type: 'duration', queueId: 'a', durationMs: 180000 }, 11000, queue);
  assert.equal(result.changed, true);
  state = result.state;
  assert.equal(state.durationMs, 180000);
  assert.equal(state.positionMs, 10000);
  assert.equal(applyMusicControl(state, { type: 'duration', queueId: 'b', durationMs: 1000 }, 12000, queue), null);
  const notYet = repairStaleMusicState(state, queue, 100000, true);
  assert.equal(notYet.changed, false);
  const advanced = repairStaleMusicState(state, queue, 200000, true);
  assert.equal(advanced.changed, true);
  assert.equal(advanced.state.currentQueueId, 'b');
  assert.equal(advanced.state.status, 'playing');
  assert.equal(advanced.state.durationMs, 0);
  const finished = repairStaleMusicState({ ...state, currentQueueId: 'b' }, queue, 200000, false);
  assert.equal(finished.state.currentQueueId, null);
  assert.equal(finished.state.status, 'idle');
  const legacyHostOnline = repairStaleMusicState(
    { currentQueueId: 'a', status: 'playing', positionMs: 0, updatedAt: 0, hostUserId: 'host', durationMs: 0 },
    queue, 3 * 60 * 60 * 1000, true,
  );
  assert.equal(legacyHostOnline.changed, false);
  const legacyHostOffline = repairStaleMusicState(
    { currentQueueId: 'a', status: 'playing', positionMs: 0, updatedAt: 0, hostUserId: 'host', durationMs: 0 },
    queue, 3 * 60 * 60 * 1000, false,
  );
  assert.equal(legacyHostOffline.changed, true);
  assert.equal(legacyHostOffline.state.currentQueueId, 'b');
  const paused = repairStaleMusicState({ ...state, status: 'paused' }, queue, 999000, false);
  assert.equal(paused.changed, false);
});


test('hosted player page carries a real referrer policy and validated id only', () => {
  const html = buildMusicPlayerHtml('dQw4w9WgXcQ', 42.9, true);
  assert.match(html, /strict-origin-when-cross-origin/);
  assert.match(html, /origin: 'https:\/\/oakawol\.online'/);
  assert.match(html, /autoplay: 1/);
  assert.match(html, /start: 42/);
  assert.equal(buildMusicPlayerHtml('bad', 0, true), null);
  assert.equal(buildMusicPlayerHtml('dQw4w9WgXcQ', -5, false).includes('autoplay: 0'), true);
});
