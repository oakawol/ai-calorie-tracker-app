import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyHiddenToRooms,
  applyMessageToRooms,
  applyRoomFieldToRooms,
  cacheableMessages,
  clearUnreadInRooms,
  mergeCachedWithFresh,
  roomCacheKey,
  ROOM_CACHE_FIRST_PAGE,
  type CacheRoomLike,
} from '../shared/roomCacheLogic';

const msg = (id: string, createdAt: number, extra: Record<string, unknown> = {}) => ({
  id, roomId: 'room1', userId: 'other', createdAt, ...extra,
});
const room = (id: string, unread = 0): CacheRoomLike => ({
  id, unread, mentionUnread: 0, lastMessage: null, wallpaper: null, icon: null, pinnedMessageIds: [] as string[],
});

describe('instant DM loading cache', () => {
  it('keeps cache keys account scoped', () => {
    expect(roomCacheKey('userA', 'rooms')).not.toBe(roomCacheKey('userB', 'rooms'));
    expect(roomCacheKey('userA', 'room.room1')).toContain('userA');
  });

  it('caches only server messages without local file paths', () => {
    const cached = cacheableMessages([
      msg('a', 1, { localUri: 'file:///private.jpg' }),
      msg('local-x', 2, { queued: true, localUri: 'file:///queued.jpg' }),
    ]);
    expect(cached.map(item => item.id)).toEqual(['a']);
    expect(cached[0]).not.toHaveProperty('localUri');
  });

  it('merges fresh page over cache and reports only new ids for slide in', () => {
    const cached = [msg('a', 1), msg('b', 2)];
    const fresh = [msg('b', 2, { text: 'edited' }), msg('c', 3)];
    const queued = [msg('local-q', 4, { queued: true, clientMessageId: 'q' })];
    const merged = mergeCachedWithFresh(cached, fresh, queued);
    expect(merged.messages.map(item => item.id)).toEqual(['a', 'b', 'c', 'local-q']);
    expect(merged.freshIds).toEqual(['c']);
  });

  it('drops queued copy once the server confirms it', () => {
    const merged = mergeCachedWithFresh([], [msg('s1', 5, { clientMessageId: 'q' })], [msg('local-q', 5, { queued: true, clientMessageId: 'q' })]);
    expect(merged.messages.map(item => item.id)).toEqual(['s1']);
  });

  it('updates room list locally from a socket message without a full fetch', () => {
    const rooms = [room('room1'), room('room2')];
    const next = applyMessageToRooms(rooms, msg('m1', 10), 'me', null);
    expect(next[0]?.id).toBe('room1');
    expect(next[0]?.unread).toBe(1);
    expect(next[0]?.lastMessage?.id).toBe('m1');
    const active = applyMessageToRooms(next, msg('m2', 11), 'me', 'room1');
    expect(active.find(item => item.id === 'room1')?.unread).toBe(0);
  });

  it('hidden and wallpaper and icon events update rooms locally', () => {
    const rooms = [{ ...room('room1', 2), lastMessage: msg('m1', 1), pinnedMessageIds: ['m1'] }];
    const hidden = applyHiddenToRooms(rooms, 'room1', 'm1');
    expect(hidden[0]?.lastMessage).toBeNull();
    expect(hidden[0]?.pinnedMessageIds).toEqual([]);
    const wallpaper = applyRoomFieldToRooms(hidden, 'room1', 'wallpaper', { kind: 'preset', id: 'sunset' });
    expect(wallpaper[0]?.wallpaper).toEqual({ kind: 'preset', id: 'sunset' });
    expect(clearUnreadInRooms(rooms, 'room1')[0]?.unread).toBe(0);
  });

  it('first page stays small', () => {
    expect(ROOM_CACHE_FIRST_PAGE).toBe(30);
  });
});

describe('DM loading screen wiring', () => {
  const screen = fs.readFileSync(path.join(process.cwd(), 'client/screens/RoomChatScreen.tsx'), 'utf8');
  const roomChat = fs.readFileSync(path.join(process.cwd(), 'src/lib/roomChat.ts'), 'utf8');
  const server = fs.readFileSync(path.join(process.cwd(), 'server/calorie-api/server.mjs'), 'utf8');

  it('updates in background with skeleton only with no cache', () => {
    expect(screen).not.toContain('Updating…');
    expect(screen).toContain('SkeletonBubbles');
    expect(screen).toContain('loadCachedRoomMessages');
    expect(screen).toContain('loadCachedRooms');
    expect(screen).toContain('clearRoomCache(previous)');
  });

  it('batches delivered receipts and shares one thumbnail cache', () => {
    expect(roomChat).toContain('queueRoomDelivered');
    expect(roomChat).toContain('const thumbCache = new Map');
    expect(roomChat).toContain('clearRoomThumbCache');
  });

  it('photo preview derivative is sharp and original stays for tap and save', () => {
    expect(server).toContain('.thumb-q95-v4.jpg');
    expect(server).toContain('scale=w=\'min(1080,iw)\':h=\'min(1080,ih)\':force_original_aspect_ratio=decrease');
    expect(server).toContain("'-q:v', '2'");
    expect(server).toContain('.original.');
    expect(server).toContain('.preview-v4.');
    expect(server).toContain('private, max-age=604800, immutable');
    expect(server).toContain('thumb-q95-v4-${row.id}');
    // Original media route still serves the untouched file.
    expect(screen).toContain('roomImageFileUri');
  });
});
