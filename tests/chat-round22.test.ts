import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { albumCaptionFor, resolveAlbumReaction, sameAlbum } from '../shared/chatReactions';
import { createPendingReadBatch, type PendingReadMark } from '../shared/pendingRead';
import {
  cachedPhotoBubbleUri,
  clearPhotoBubbleCache,
  evictPhotoBubble,
  evictPhotoBubbleRoom,
  forgetPhotoBubbleUri,
  peekPhotoBubbleSize,
  peekPhotoBubbleUri,
  photoBubbleIdentity,
  rememberPhotoBubbleSize,
  rememberPhotoBubbleUri,
} from '../shared/photoBubbleCache';
import {
  clientMessageIdentity,
  mergeCachedWithFresh,
  mergeFetchedMessages,
} from '../shared/roomCacheLogic';
import {
  albumIdentity,
  heavyWindowSlice,
  refreshAlbumCountsAfterRemoval,
  refreshAlbumCountsAfterRestore,
} from '../shared/roomChatLogic';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const fastImage = readFileSync('client/FastImage.tsx', 'utf8');
const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');

function msg(over: Record<string, unknown>) {
  return {
    id: 'm1',
    roomId: 'room',
    userId: 'me',
    createdAt: 1000,
    delivered: false,
    read: false,
    ...over,
  } as never;
}

describe('round 22 finding 1 client message identity is sender scoped', () => {
  it('identity differs across senders with the same client id', () => {
    expect(clientMessageIdentity({ userId: 'a', clientMessageId: 'c1' })).toBe('a|c1');
    expect(clientMessageIdentity({ userId: 'b', clientMessageId: 'c1' })).toBe('b|c1');
    expect(clientMessageIdentity({ userId: 'a' })).toBeNull();
  });

  it('fetched merge never replaces another sender queued copy', () => {
    const mineQueued = msg({ id: 'local-c1', userId: 'me', clientMessageId: 'c1', queued: true });
    const theirs = msg({ id: 's1', userId: 'other', clientMessageId: 'c1', createdAt: 2000 });
    const merged = mergeFetchedMessages([mineQueued], [theirs], [mineQueued]);
    expect(merged.map((item: { id: string }) => item.id).sort()).toEqual(['local-c1', 's1']);
  });

  it('fetched merge still replaces my queued copy with my server copy', () => {
    const mineQueued = msg({ id: 'local-c1', userId: 'me', clientMessageId: 'c1', queued: true });
    const mine = msg({ id: 's1', userId: 'me', clientMessageId: 'c1', createdAt: 2000 });
    const merged = mergeFetchedMessages([mineQueued], [mine], [mineQueued]);
    expect(merged.map((item: { id: string }) => item.id)).toEqual(['s1']);
  });

  it('cached merge keeps my queued copy when another sender used the client id', () => {
    const queued = msg({ id: 'local-c1', userId: 'me', clientMessageId: 'c1', queued: true });
    const theirs = msg({ id: 's1', userId: 'other', clientMessageId: 'c1', createdAt: 2000 });
    const { messages } = mergeCachedWithFresh([], [theirs], [queued]);
    expect(messages.map((item: { id: string }) => item.id).sort()).toEqual(['local-c1', 's1']);
  });

  it('screen keys, queued replacement and receipts are sender scoped', () => {
    expect(screen).toContain('item.userId === event.message.userId');
    expect(screen).toContain('keyExtractor={chatDisplayItemKey}');
    expect(screen).toContain('clientMessageIdentity(item)');
    expect(screen).not.toContain('item.message.clientMessageId ?? item.message.id) : item.key');
  });
});

describe('round 22 finding 2 album identity is sender scoped', () => {
  const mine = [
    { id: 'a1', userId: 'me', albumId: 'album-x', albumCount: 2, albumIndex: 0, createdAt: 1, reactions: [] as { userId: string; emoji: string }[] },
    { id: 'a2', userId: 'me', albumId: 'album-x', albumCount: 2, albumIndex: 1, createdAt: 2, reactions: [{ userId: 'me', emoji: '👍' }] },
  ];
  const theirs = [
    { id: 'b1', userId: 'other', albumId: 'album-x', albumCount: 2, albumIndex: 0, createdAt: 3, reactions: [{ userId: 'me', emoji: '🔥' }] },
    { id: 'b2', userId: 'other', albumId: 'album-x', albumCount: 2, albumIndex: 1, createdAt: 4, reactions: [] as { userId: string; emoji: string }[] },
  ];

  it('same album requires the same sender', () => {
    expect(sameAlbum(mine[0]!, mine[1]!)).toBe(true);
    expect(sameAlbum(mine[0]!, theirs[0]!)).toBe(false);
    expect(albumIdentity(mine[0]!)).not.toBe(albumIdentity(theirs[0]!));
  });

  it('reaction resolution never crosses into the other sender album', () => {
    const all = [...mine, ...theirs];
    expect(resolveAlbumReaction(all, mine[0]!, 'me', '❤️', false).targetId).toBe('a2');
    expect(resolveAlbumReaction(all, theirs[1]!, 'me', '❤️', false).targetId).toBe('b1');
  });

  it('screen grouping and server counts group by sender and album', () => {
    expect(screen).toContain('const identity = albumIdentity(message) ?? message.albumId;');
    expect(screen).toContain('sameAlbum(item, target)');
    const server = readFileSync('server/calorie-api/server.mjs', 'utf8');
    expect(server).toContain('GROUP BY user_id, album_id');
    expect(server).toContain('room_messages.user_id = ? AND room_messages.album_id = ?');
  });
});

describe('round 22 finding 3 pending read hole clear rolls back', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('clearing a pending mark for a hole rolls the caller back', () => {
    const rollbacks: PendingReadMark[] = [];
    const batch = createPendingReadBatch({
      send: () => new Promise<void>(() => undefined),
      onRollback: mark => { rollbacks.push(mark); },
    });
    batch.queue({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 1000, prevReadSeq: 1 });
    batch.clearIfRoom('room');
    expect(batch.peek()).toBeNull();
    expect(rollbacks).toEqual([
      expect.objectContaining({ roomId: 'room', at: 9000, seq: 9, prevReadAt: 1000, prevReadSeq: 1 }),
    ]);
    // The cleared mark never flushes over the hole later.
    vi.advanceTimersByTime(1000);
    expect(rollbacks).toHaveLength(1);
  });

  it('clearing another room still settles a failed chain for this room', async () => {
    const rollbacks: PendingReadMark[] = [];
    let rejectSend: (error: Error) => void = () => undefined;
    const batch = createPendingReadBatch({
      send: () => new Promise<void>((_resolve, reject) => { rejectSend = reject; }),
      onRollback: mark => { rollbacks.push(mark); },
    });
    batch.queue({ roomId: 'room-a', at: 5000, seq: 5, prevReadAt: 1000, prevReadSeq: 1 });
    batch.flush();
    batch.queue({ roomId: 'room-b', at: 6000, seq: 6, prevReadAt: 0 });
    rejectSend(new Error('offline'));
    await Promise.resolve();
    await Promise.resolve();
    // Pending room-b mark blocked the settle. Clearing room-a
    // for a hole must still roll its failed mark back.
    batch.clearIfRoom('room-a');
    expect(rollbacks).toEqual([
      expect.objectContaining({ roomId: 'room-a', at: 5000, prevReadAt: 1000 }),
    ]);
    expect(batch.peek()?.roomId).toBe('room-b');
  });

  it('caller rollback checks time and sequence', () => {
    expect(screen).toContain('mark.seq === undefined || lastMarkedReadSeqRef.current === mark.seq');
  });
});

describe('round 22 finding 4 cache eviction and image error recovery', () => {
  beforeEach(() => { clearPhotoBubbleCache(); });
  afterEach(() => { clearPhotoBubbleCache(); });

  it('evicting one bubble and one room leaves other rooms warm', () => {
    const identity = photoBubbleIdentity({ id: 's1', userId: 'me', clientMessageId: 'c1' });
    rememberPhotoBubbleSize('room-a', identity, 800, 600);
    rememberPhotoBubbleUri('room-a', identity, 'file:///a.jpg');
    rememberPhotoBubbleUri('room-b', identity, 'file:///b.jpg');
    evictPhotoBubble('room-a', identity);
    expect(peekPhotoBubbleUri('room-a', identity)).toBeNull();
    expect(peekPhotoBubbleSize('room-a', identity)).toBeNull();
    expect(peekPhotoBubbleUri('room-b', identity)).toBe('file:///b.jpg');
    evictPhotoBubbleRoom('room-b');
    expect(peekPhotoBubbleUri('room-b', identity)).toBeNull();
  });

  it('forgetting a failed uri keeps the probed size', () => {
    const identity = photoBubbleIdentity({ id: 's1', userId: 'me' });
    rememberPhotoBubbleSize('room', identity, 800, 600);
    rememberPhotoBubbleUri('room', identity, 'file:///gone.jpg');
    forgetPhotoBubbleUri('room', identity);
    expect(cachedPhotoBubbleUri('room', identity)).toBeNull();
    expect(peekPhotoBubbleSize('room', identity)).toEqual({ width: 800, height: 600 });
  });

  it('leave, delete and unsent paths evict and FastImage reports errors', () => {
    expect(screen).toContain('evictPhotoBubbleRoom(roomId);');
    expect(screen).toContain('evictRoomThumbCache(roomId);');
    expect(screen).toContain('removeCachedRoomMediaById(roomId, messageId);');
    expect(screen).toContain('onError={handleImageError}');
    expect(fastImage).toContain('onError={onError}');
    expect(roomChat).toContain('evictPhotoBubble(roomId, photoBubbleIdentity(message));');
    expect(roomChat).toContain('export function evictCachedRoomThumb');
  });
});

describe('round 22 finding 5 deleted and hidden album actual count', () => {
  const siblings = () => ([
    { id: 'p1', userId: 'me', albumId: 'album-a', albumCount: 3, albumIndex: 1, albumCanonicalId: 'p0', albumCaption: 'Trip', deleted: false },
    { id: 'p2', userId: 'me', albumId: 'album-a', albumCount: 3, albumIndex: 2, albumCanonicalId: 'p0', albumCaption: 'Trip', deleted: false },
    { id: 'q1', userId: 'other', albumId: 'album-a', albumCount: 3, albumIndex: 1, deleted: false },
  ]);

  it('unloaded deleted head refreshes loaded siblings from server actual', () => {
    const next = refreshAlbumCountsAfterRemoval(siblings(), ['p0'], [{
      id: 'p0', userId: 'me', albumId: 'album-a', albumCount: 2,
      albumCanonicalId: 'p1', albumCaption: null,
    } as never]);
    expect(next[0]).toMatchObject({ albumCount: 2, albumCanonicalId: 'p1' });
    expect(next[0]?.albumCaption).toBeUndefined();
    expect(next[1]?.albumCount).toBe(2);
    // The other sender album with the same id is untouched.
    expect(next[2]?.albumCount).toBe(3);
  });

  it('unloaded hidden photo without actual count decrements siblings', () => {
    const next = refreshAlbumCountsAfterRemoval(siblings(), ['p0'], [{
      userId: 'me', albumId: 'album-a',
    }]);
    expect(next[0]?.albumCount).toBe(2);
    expect(next[2]?.albumCount).toBe(3);
  });

  it('cleanup actual zero clears caption and canonical on siblings', () => {
    const next = refreshAlbumCountsAfterRemoval(siblings(), ['p0', 'p1', 'p2'], [{
      userId: 'me', albumId: 'album-a', albumCount: 0,
      albumCanonicalId: null, albumCaption: null,
    }]);
    expect(next[0]?.albumCount).toBe(0);
    expect(next[0]?.albumCaption).toBeUndefined();
    expect(next[2]?.albumCount).toBe(3);
  });

  it('restore takes the server actual count exactly, sender scoped', () => {
    const current = siblings().map(item => ({ ...item, albumCount: 5 }));
    const next = refreshAlbumCountsAfterRestore(current, {
      id: 'p0', userId: 'me', albumId: 'album-a', albumCount: 3,
      albumCanonicalId: 'p0', albumCaption: 'Trip',
    });
    expect(next[0]?.albumCount).toBe(3);
    expect(next[2]?.albumCount).toBe(5);
  });

  it('server keeps album identity on deleted rows', () => {
    const server = readFileSync('server/calorie-api/server.mjs', 'utf8');
    expect(server).not.toContain('album_id = NULL');
    expect(server).not.toContain('client_message_id = NULL');
    expect(server).toContain('albumCaption: row.album_id ? albumState?.caption ?? null : undefined');
  });
});

describe('round 22 finding 6 partial album caption and canonical target', () => {
  it('caption comes from any row on a partial page', () => {
    const partial = [
      { id: 'p2', userId: 'me', albumId: 'a', albumIndex: 2, albumCaption: 'Trip', createdAt: 3 },
      { id: 'p3', userId: 'me', albumId: 'a', albumIndex: 3, albumCaption: 'Trip', createdAt: 4 },
    ];
    expect(albumCaptionFor(partial)).toBe('Trip');
    expect(screen).toContain('albumCaptionFor(albumMessages)');
  });

  it('reaction targets the stable canonical head before it loads', () => {
    const partial = [
      { id: 'p2', userId: 'me', albumId: 'a', albumCount: 4, albumIndex: 2, albumCanonicalId: 'p0', createdAt: 3, reactions: [] as { userId: string; emoji: string }[] },
      { id: 'p3', userId: 'me', albumId: 'a', albumCount: 4, albumIndex: 3, albumCanonicalId: 'p0', createdAt: 4, reactions: [] as { userId: string; emoji: string }[] },
    ];
    const resolved = resolveAlbumReaction(partial, partial[0]!, 'me', '❤️', false);
    expect(resolved.targetId).toBe('p0');
    expect(resolved.displayTargetId).toBe('p2');
  });

  it('server sends caption and canonical id on every album row', () => {
    const server = readFileSync('server/calorie-api/server.mjs', 'utf8');
    expect(server).toContain('albumCanonicalId: albumState?.canonicalId');
    expect(server).toContain('albumCaption: albumState?.caption');
    expect(server).toContain('scrubMessageAlbumHead');
  });
});

describe('round 22 finding 7 heavy window anchor', () => {
  const items = Array.from({ length: 40 }, (_, index) => ({ key: `k${index}` }));
  const keyOf = (item: { key: string }) => item.key;

  it('arrivals while anchored grow below without dropping the anchor row', () => {
    const before = heavyWindowSlice(items, 25, 'k15', keyOf);
    expect(before.visible[0]?.key).toBe('k15');
    expect(before.hidden).toBe(15);
    const arrived = [...items, { key: 'k40' }, { key: 'k41' }];
    const after = heavyWindowSlice(arrived, 25, 'k15', keyOf);
    expect(after.visible[0]?.key).toBe('k15');
    expect(after.visible.at(-1)?.key).toBe('k41');
    expect(after.visible.length).toBe(before.visible.length + 2);
  });

  it('no anchor keeps the plain newest window', () => {
    const window = heavyWindowSlice(items, 25, null, keyOf);
    expect(window.visible).toHaveLength(25);
    expect(window.visible[0]?.key).toBe('k15');
    expect(window.hidden).toBe(15);
  });

  it('a missing anchor falls back to the newest window', () => {
    const window = heavyWindowSlice(items, 25, 'gone', keyOf);
    expect(window.visible[0]?.key).toBe('k15');
    expect(window.anchorIndex).toBe(-1);
  });

  it('screen pins the anchor when leaving the bottom', () => {
    expect(screen).toContain('heavyWindowSlice(');
    expect(screen).toContain('setHeavyAnchorKey(chatDisplayItemKey(first));');
  });
});
