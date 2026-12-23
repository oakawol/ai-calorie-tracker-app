import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { musicDriftDecision, MUSIC_PAUSED_SEEK_DIFF_MS } from '../shared/roomMusic';
import { firstChatLinkUrl, loadingChatLinkPreview } from '../shared/linkPreview';
import {
  chatDistanceFromEnd,
  CHAT_AT_BOTTOM_DISTANCE_PX,
  shouldSnapChatToEndOnLayoutChange,
  typingLaneRemovalCompensationPx,
} from '../shared/roomChatLogic';
import {
  chatMediaCacheFileIsPair,
  chatMediaCacheFileIsRole,
  chatMediaCacheFileName,
  chatMediaCacheFilesToPrune,
  findChatMediaCacheFile,
  parseChatMediaCacheFileName,
} from '../shared/chatMediaCacheLogic';
import {
  SECRET_NOTIFICATION_TEXT,
  SECRET_REVEAL_GRACE_MS,
  secretNotificationData,
} from '../shared/secretChat';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const party = readFileSync('client/RoomMusicParty.tsx', 'utf8');
const roomChatLib = readFileSync('src/lib/roomChat.ts', 'utf8');
const mediaCache = readFileSync('src/lib/chatMediaCache.ts', 'utf8');

const hoisted = vi.hoisted(() => {
  const storage = {
    map: new Map<string, string>(),
    getItem: vi.fn(async (key: string) => storage.map.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { storage.map.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { storage.map.delete(key); }),
    multiRemove: vi.fn(async (keys: string[]) => { keys.forEach(key => storage.map.delete(key)); }),
  };
  return { storage };
});

vi.mock('@react-native-async-storage/async-storage', () => ({ default: hoisted.storage }));

beforeEach(() => {
  vi.resetModules();
  hoisted.storage.map.clear();
  vi.clearAllMocks();
});

describe('round 36 music seek start paused diff', () => {
  const paused = {
    status: 'paused' as const, positionMs: 0, updatedAt: 100000, serverNow: 160000,
  };
  const base = { state: paused, deviceNow: 160000, clockOffsetMs: 0, joined: true };

  it('a paused seek to the start moves a paused player deep in the song', () => {
    expect(musicDriftDecision({ ...base, playerPositionMs: 60000, playerState: 'paused' }))
      .toEqual({ kind: 'seek', positionMs: 0 });
    expect(musicDriftDecision({
      ...base,
      state: { ...paused, positionMs: 45000 },
      playerPositionMs: 60000,
      playerState: 'idle',
    })).toEqual({ kind: 'seek', positionMs: 45000 });
  });

  it('small paused difference and idle room stay still, playing player pauses first', () => {
    expect(musicDriftDecision({
      ...base, playerPositionMs: MUSIC_PAUSED_SEEK_DIFF_MS, playerState: 'paused',
    })).toEqual({ kind: 'none' });
    expect(musicDriftDecision({
      ...base,
      state: { ...paused, status: 'idle' as const },
      playerPositionMs: 60000,
      playerState: 'paused',
    })).toEqual({ kind: 'none' });
    expect(musicDriftDecision({ ...base, playerPositionMs: 60000, playerState: 'playing' }))
      .toEqual({ kind: 'pause' });
    expect(musicDriftDecision({ ...base, playerPositionMs: null, playerState: 'paused' }))
      .toEqual({ kind: 'none' });
  });

  it('play from near the start seeks by difference, not target size', () => {
    expect(party).toContain('Math.abs(positionMs - seekMs) > MUSIC_PAUSED_SEEK_DIFF_MS');
    expect(party).not.toContain('if (seekMs > 1500) {');
  });
});

describe('round 36 headless queue retry timer unsends', () => {
  it('retry delay wakes at park expiry and on the plain beat otherwise', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    expect(queue.HEADLESS_QUEUE_RETRY_MS).toBe(20000);
    expect(queue.headlessQueueRetryDelayMs(100000, 40000)).toBe(60000);
    expect(queue.headlessQueueRetryDelayMs(40000, 40000)).toBe(20000);
    expect(queue.headlessQueueRetryDelayMs(0, 40000)).toBe(20000);
    expect(queue.headlessQueueRetryDelayMs(Number.NaN, 40000)).toBe(20000);
  });

  it('headless flush timers parked work and failed unsends, token guarded', () => {
    expect(roomChatLib).toContain('const offlineFlushRetryTimers = new Map');
    expect(roomChatLib).toContain('function scheduleOfflineFlushRetry(ownerId: string, token: string, retryAt: number)');
    expect(roomChatLib).toContain('if (await oracleSessionToken().catch(() => null) !== token) return;');
    // Failed pending unsend at flush start and a cancelled
    // landed unsend both note the retry beat.
    expect(roomChatLib.match(/noteRetry\(Date\.now\(\) \+ HEADLESS_QUEUE_RETRY_MS\)/g)?.length)
      .toBe(2);
    expect(roomChatLib).toContain('noteRetry(Number.isFinite(parkedUntil)');
    expect(roomChatLib).toContain('noteRetry(Date.now() + delay);');
    expect(roomChatLib).toContain('if (retryAt && flushToken) scheduleOfflineFlushRetry(ownerId, flushToken, retryAt);');
  });
});

describe('round 36 failed album copy flush later text', () => {
  it('both enqueues flush after the reservation release on every path', () => {
    const single = screen.slice(
      screen.indexOf('const enqueueMessage = useCallback'),
      screen.indexOf('const enqueueAlbum = useCallback'),
    );
    const album = screen.slice(
      screen.indexOf('const enqueueAlbum = useCallback'),
      screen.indexOf('useEffect(() => {\n    const owner = n.user?.id'),
    );
    for (const enqueue of [single, album]) {
      const finallyAt = enqueue.indexOf('} finally {');
      const releaseAt = enqueue.indexOf('reservation.release();', finallyAt);
      const flushAt = enqueue.indexOf('void flushQueue();', finallyAt);
      expect(finallyAt).toBeGreaterThan(-1);
      expect(releaseAt).toBeGreaterThan(finallyAt);
      expect(flushAt).toBeGreaterThan(releaseAt);
      // No flush before the release: a later text was order
      // blocked behind the reservation at that point.
      expect(enqueue.indexOf('void flushQueue();')).toBe(flushAt);
    }
    expect(album).toContain('throw copyFailure;');
  });

  it('a later text waits behind the reservation and frees on release', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    const reservation = queue.reserveQueueOrder('room-a');
    const laterText = {
      clientId: 't1', roomId: 'room-a', kind: 'text', text: 'hi',
      createdAt: 1000, attempts: 0, queueSeq: reservation.seq + 1,
    };
    expect(queue.isQueueEntryOrderBlocked(laterText as never)).toBe(true);
    reservation.release();
    expect(queue.isQueueEntryOrderBlocked(laterText as never)).toBe(false);
  });
});

describe('round 36 first ineligible link second eligible client', () => {
  it('skips local, credential and nonstandard port first links', () => {
    expect(firstChatLinkUrl('dekho http://127.0.0.1/admin aur https://example.com/page'))
      .toBe('https://example.com/page');
    expect(firstChatLinkUrl('dekho https://user:pass@example.com/a aur https://example.org/b'))
      .toBe('https://example.org/b');
    expect(firstChatLinkUrl('dekho https://example.com:8443/a aur https://example.org/b'))
      .toBe('https://example.org/b');
    expect(firstChatLinkUrl('dekho http://localhost:3000/a aur https://example.org/b'))
      .toBe('https://example.org/b');
    expect(loadingChatLinkPreview('http://192.168.1.1/router https://example.com/x')?.url)
      .toBe('https://example.com/x');
  });

  it('first eligible still wins and none eligible stays null', () => {
    expect(firstChatLinkUrl('https://example.com/a https://example.org/b'))
      .toBe('https://example.com/a');
    expect(firstChatLinkUrl('http://127.0.0.1/admin http://localhost/x')).toBeNull();
    expect(firstChatLinkUrl('koi link nahi')).toBeNull();
  });
});

describe('round 36 at bottom 90 snap truly end', () => {
  it('within 90 is at bottom but a layout change there never snaps', () => {
    expect(CHAT_AT_BOTTOM_DISTANCE_PX).toBe(90);
    expect(chatDistanceFromEnd(1000, 600, 320)).toBe(80);
    // Reading 80px up, a row grows: no snap to truly end.
    expect(shouldSnapChatToEndOnLayoutChange({
      atBottom: true, distanceBefore: 80, distanceAfter: 100,
    })).toBe(false);
    expect(shouldSnapChatToEndOnLayoutChange({
      atBottom: true, distanceBefore: 89, distanceAfter: 89,
    })).toBe(false);
  });

  it('truly at the end before the change keeps the end after it', () => {
    expect(shouldSnapChatToEndOnLayoutChange({
      atBottom: true, distanceBefore: 0, distanceAfter: 76,
    })).toBe(true);
    expect(shouldSnapChatToEndOnLayoutChange({
      atBottom: true, distanceBefore: 1, distanceAfter: 300,
    })).toBe(true);
    expect(shouldSnapChatToEndOnLayoutChange({
      atBottom: true, distanceBefore: 0, distanceAfter: 0,
    })).toBe(false);
    expect(shouldSnapChatToEndOnLayoutChange({
      atBottom: false, distanceBefore: 0, distanceAfter: 76,
    })).toBe(false);
  });

  it('screen passes the pre change distance from content and layout', () => {
    expect(screen).toContain('scrollChatToEndIfNeeded(false, distanceBefore);');
    expect(screen.match(/scrollChatToEndIfNeeded\(false, distanceBefore\)/g)).toHaveLength(2);
    expect(screen).toContain(') < CHAT_AT_BOTTOM_DISTANCE_PX);');
    expect(screen).not.toContain('contentOffset.y < 90');
  });
});

describe('round 36 typing lane removal compensating scroll no layout change', () => {
  it('compensation is the exact shortfall only near the end', () => {
    // Truly at the end: full lane height compensates and
    // the rows stay put, truly at the new end.
    expect(typingLaneRemovalCompensationPx(76, 0)).toBe(76);
    expect(typingLaneRemovalCompensationPx(76, 30)).toBe(46);
    expect(typingLaneRemovalCompensationPx(76, 76)).toBe(0);
    // Scrolled up past the lane: no visible layout change,
    // no compensating scroll.
    expect(typingLaneRemovalCompensationPx(76, 200)).toBe(0);
    expect(typingLaneRemovalCompensationPx(0, 0)).toBe(0);
    expect(typingLaneRemovalCompensationPx(Number.NaN, 0)).toBe(0);
  });

  it('lane reports measured height before removal and drag wins', () => {
    const lane = screen.slice(
      screen.indexOf('function ChatPresenceLane'),
      screen.indexOf('function durationLabel'),
    );
    expect(lane).toContain('onRemovingRef.current?.(laneHeightRef.current);');
    expect(lane.indexOf('onRemovingRef.current?.(laneHeightRef.current);'))
      .toBeLessThan(lane.indexOf('setShown(false);'));
    expect(lane).toContain('laneHeightRef.current = event.nativeEvent.layout.height + (compact ? 6 : 8);');
    expect(screen).toContain('onRemoving={handlePresenceLaneRemoving}');
    expect(screen).toContain('if (chatDraggingRef.current) return;');
    expect(screen).toContain('const compensation = typingLaneRemovalCompensationPx(laneHeight, distanceBefore);');
  });
});

describe('round 36 photo prune pairs', () => {
  const pairFiles = (index: number, accessed: number) => [
    {
      name: chatMediaCacheFileName(`photo-${index}`, 1000 + index, accessed, 'jpg'),
      uri: `file:///photo-${index}-original.jpg`,
    },
    {
      name: chatMediaCacheFileName(`photo-${index}-preview-v4`, 1000 + index, accessed + 1, 'jpg'),
      uri: `file:///photo-${index}-preview.jpg`,
    },
  ];

  it('pair halves share one identity and carry their role', () => {
    const original = parseChatMediaCacheFileName(
      chatMediaCacheFileName('photo-1', 1000, 5000, 'jpg'),
    );
    const preview = parseChatMediaCacheFileName(
      chatMediaCacheFileName('photo-1-preview-v4', 1000, 5001, 'jpg'),
    );
    expect(original?.identity).toBe(preview?.identity);
    expect(original?.role).toBe('original');
    expect(preview?.role).toBe('preview');
    expect(chatMediaCacheFileIsRole(preview!, 'photo-1-preview-v4')).toBe(true);
    expect(chatMediaCacheFileIsRole(preview!, 'photo-1')).toBe(false);
    expect(chatMediaCacheFileIsPair(preview!, 'photo-1')).toBe(true);
    expect(chatMediaCacheFileIsPair(original!, 'photo-1-preview-v4')).toBe(true);
  });

  it('prune keeps ten whole pairs and drops the eleventh pair together', () => {
    const files = Array.from({ length: 11 }, (_, index) => pairFiles(index, 5000 + index * 10))
      .flat();
    const prune = chatMediaCacheFilesToPrune(files);
    expect(prune.map(file => file.uri).sort()).toEqual([
      'file:///photo-0-original.jpg',
      'file:///photo-0-preview.jpg',
    ]);
    expect(findChatMediaCacheFile(files, 'photo-10')?.uri)
      .toBe('file:///photo-10-original.jpg');
    expect(findChatMediaCacheFile(files, 'photo-10-preview-v4')?.uri)
      .toBe('file:///photo-10-preview.jpg');
  });

  it('a pair ranks by its newest half and duplicates keep newest per role', () => {
    const files = [
      ...pairFiles(0, 9000),
      // Preview touched just now, original old: pair stays.
      {
        name: chatMediaCacheFileName('photo-1', 1001, 1000, 'jpg'),
        uri: 'file:///photo-1-original.jpg',
      },
      {
        name: chatMediaCacheFileName('photo-1-preview-v4', 1001, 9999, 'jpg'),
        uri: 'file:///photo-1-preview.jpg',
      },
      {
        name: chatMediaCacheFileName('photo-1', 1001, 500, 'jpg'),
        uri: 'file:///photo-1-original-old.jpg',
      },
    ];
    const prune = chatMediaCacheFilesToPrune(files, 1);
    expect(prune.map(file => file.uri)).toContain('file:///photo-0-original.jpg');
    expect(prune.map(file => file.uri)).toContain('file:///photo-0-preview.jpg');
    expect(prune.map(file => file.uri)).toContain('file:///photo-1-original-old.jpg');
    expect(prune.map(file => file.uri)).not.toContain('file:///photo-1-original.jpg');
    expect(prune.map(file => file.uri)).not.toContain('file:///photo-1-preview.jpg');
  });

  it('legacy files still find and cache prune counts pairs', () => {
    const legacy = parseChatMediaCacheFileName('5000-1000-abc123.jpg');
    expect(legacy?.role).toBeNull();
    expect(mediaCache).toContain('const limit = thumb ? 200 : 30;');
    expect(mediaCache).not.toContain("kind === 'photo' ? 20");
    expect(mediaCache).toContain('chatMediaCacheFileIsRole(parsed, messageId)');
    expect(mediaCache).toContain('chatMediaCacheFileIsPair(parsed, messageId)');
  });
});

describe('round 36 secret exact android wobble', () => {
  it('secret copy, grace and payload stay exact', () => {
    expect(SECRET_NOTIFICATION_TEXT).toBe('Check your steps.');
    expect(SECRET_REVEAL_GRACE_MS).toBe(10 * 60 * 1000);
    expect(secretNotificationData()).toEqual({ url: '/', type: 'secret_steps', secret: true });
  });

  it('android list keeps no bounce and the snap guard applies there too', () => {
    expect(screen).toContain("bounces={Platform.OS !== 'android'}");
    expect(screen).toContain('shouldSnapChatToEndOnLayoutChange({');
    expect(screen).toContain('typingLaneRemovalCompensationPx(laneHeight, distanceBefore)');
  });
});
