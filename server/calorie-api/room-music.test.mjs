import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyMusicControl, decryptSaavnMediaUrl, fetchSaavnSearch,
  fetchSaavnSongById, musicPositionAt, parseSaavnSongId,
  repairMusicStateAfterRemoval, repairStaleMusicState, saavnBitrateUrl,
} from './room-music.mjs';

test('saavn song id parsing accepts jiosaavn links and bare ids only', () => {
  assert.equal(parseSaavnSongId('5WXAlhc2'), '5WXAlhc2');
  assert.equal(parseSaavnSongId('https://www.jiosaavn.com/song/kesariya/5WXAlhc2'), '5WXAlhc2');
  assert.equal(parseSaavnSongId('https://saavn.com/song/track/AbCdEf12'), 'AbCdEf12');
  assert.equal(parseSaavnSongId('https://evil.example/song/kesariya/5WXAlhc2'), null);
  assert.equal(parseSaavnSongId('not a link'), null);
  assert.equal(parseSaavnSongId(''), null);
  assert.equal(parseSaavnSongId(null), null);
});

test('saavn bitrate upgrade and DES decryption work cleanly', () => {
  assert.equal(
    saavnBitrateUrl('https://aac.saavncdn.com/123/track_96.mp4', '320'),
    'https://aac.saavncdn.com/123/track_320.mp4',
  );
  assert.equal(decryptSaavnMediaUrl(''), null);
  assert.equal(decryptSaavnMediaUrl('not-valid-base64!'), null);
  const decrypted = decryptSaavnMediaUrl('ID2ieOjCrwfgWvL5sXl4B1ImC5QfbsDyryhkSYK5IH2E7FCO52VR6yhNbcEbes5iCcja4+W8xhE0SwtCJToN4Bw7tS9a8Gtq');
  assert.ok(decrypted?.startsWith('https://'));
  assert.ok(decrypted?.endsWith('.mp4'));
});

test('fetchSaavnSearch normalizes saavn.dev and jiosaavn API payloads', async () => {
  const custom = await fetchSaavnSearch('kesariya', async () => ({
    ok: true,
    json: async () => ({
      data: {
        results: [{
          id: '5WXAlhc2',
          name: 'Kesariya &amp; More',
          duration: 268,
          image: [{ quality: '500x500', url: 'https://c.saavncdn.com/123/art-500x500.jpg' }],
          artists: { primary: [{ name: 'Arijit Singh' }] },
          downloadUrl: [{ quality: '320kbps', url: 'https://aac.saavncdn.com/123/track_320.mp4' }],
        }],
      },
    }),
  }), 'https://saavn.dev/api');
  assert.equal(custom.ok, true);
  assert.equal(custom.results.length, 1);
  assert.equal(custom.results[0].songId, '5WXAlhc2');
  assert.equal(custom.results[0].title, 'Kesariya & More');
  assert.equal(custom.results[0].authorName, 'Arijit Singh');
  assert.equal(custom.results[0].durationMs, 268000);
  assert.equal(custom.results[0].streamUrl, 'https://aac.saavncdn.com/123/track_320.mp4');

  const missing = await fetchSaavnSongById('bad!', async () => ({ ok: true }));
  assert.deepEqual(missing, { ok: false, reason: 'bad_id' });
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
  assert.equal(result.state.durationMs, 180000);
  const past = repairStaleMusicState(result.state, queue, 185000, true);
  assert.equal(past.changed, true);
  assert.equal(past.state.currentQueueId, 'b');
});
