import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parsePersistedPushToken,
  pushTokenPersistKey,
  pushTokenPersistScope,
} from '../shared/pushTokenPersist';
import {
  applyMessageUpdateToRooms,
  mergePrefetchedRoomCache,
  roomCacheKey,
} from '../shared/roomCacheLogic';
import { isMusicJoined, musicJoinedScopeFor } from '../shared/roomMusic';
import {
  SECRET_NOTIFICATION_TEXT,
  SECRET_REVEAL_GRACE_MS,
  secretNotificationData,
} from '../shared/secretChat';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const store = readFileSync('src/store.tsx', 'utf8');
const roomChatLib = readFileSync('src/lib/roomChat.ts', 'utf8');
const notifications = readFileSync('src/services/chatNotifications.ts', 'utf8');
const party = readFileSync('client/RoomMusicParty.tsx', 'utf8');
const gameCard = readFileSync('client/ChatGameCard.tsx', 'utf8');

const hoisted = vi.hoisted(() => {
  const storage = {
    map: new Map<string, string>(),
    getItem: vi.fn(async (key: string) => storage.map.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { storage.map.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { storage.map.delete(key); }),
    multiRemove: vi.fn(async (keys: string[]) => { keys.forEach(key => storage.map.delete(key)); }),
    getAllKeys: vi.fn(async () => [...storage.map.keys()]),
  };
  return { storage };
});

vi.mock('@react-native-async-storage/async-storage', () => ({ default: hoisted.storage }));

beforeEach(() => {
  vi.resetModules();
  hoisted.storage.map.clear();
  vi.clearAllMocks();
});

const msg = (id: string, createdAt: number, extra: Record<string, unknown> = {}) => ({
  id, roomId: 'room1', userId: 'other', createdAt, seq: createdAt,
  kind: 'text', text: id, deleted: false, ...extra,
});

describe('round 35 secret cache logout delete clear account scoped', () => {
  it('clear removes rooms, messages and orphan keys for one account only', async () => {
    const cache = await import('../src/lib/roomCache');
    await cache.saveCachedRooms(
      'user1',
      [{ id: 'secret1', name: 'Secret', secret: true, unread: 2, members: [], memberCount: 2 }] as never[],
      'user1',
      { immediate: true },
    );
    await cache.saveCachedRoomMessages('user1', 'secret1', [msg('s1', 1, { roomId: 'secret1' })] as never[], false, []);
    await cache.saveCachedRooms(
      'user2',
      [{ id: 'room2', name: 'Room', unread: 0, members: [], memberCount: 2 }] as never[],
      'user2',
      { immediate: true },
    );
    // Orphan key with no index entry, as an older build could leave.
    hoisted.storage.map.set(roomCacheKey('user1', 'room.orphan'), JSON.stringify({
      messages: [msg('o1', 2, { roomId: 'orphan' })], hasMore: false, pinnedMessageIds: [], savedAt: 1,
    }));

    await cache.clearRoomCache('user1');

    const remaining = [...hoisted.storage.map.keys()];
    expect(remaining.some(key => key.startsWith(roomCacheKey('user1', '')))).toBe(false);
    expect(remaining).toContain(roomCacheKey('user2', 'rooms'));
    expect(await cache.loadCachedRooms('user1')).toBeNull();
    expect((await cache.loadCachedRooms('user2'))?.rooms).toHaveLength(1);
  });

  it('logout, delete and account switch clear the scoped cache', () => {
    expect(store).toContain("import { clearRoomCache } from './lib/roomCache';");
    expect(store.match(/await clearRoomCache\(owner\)/g)).toHaveLength(2);
    expect(store).toContain('await clearRoomCache(previousOwner)');
  });

  it('secret copy and payload stay exact', () => {
    expect(SECRET_NOTIFICATION_TEXT).toBe('Check your steps.');
    expect(SECRET_REVEAL_GRACE_MS).toBe(10 * 60 * 1000);
    expect(secretNotificationData()).toEqual({ url: '/', type: 'secret_steps', secret: true });
  });
});

describe('round 35 cancelled upload account switch pending unsend', () => {
  it('screen records the unsend before the account switch break', () => {
    const cancelledAt = screen.indexOf('if (isQueueEntryCancelled(entry)) {\n            // Cancelled while this message was already uploading.');
    const recordAt = screen.indexOf('void unsendMessagesPersisted(owner, [{ roomId: entry.roomId, messageId: message.id }]);', cancelledAt);
    const breakAt = screen.indexOf('if (queueOwnerRef.current !== owner || !isCapturedAccountCurrent(captured)) break;', recordAt);
    expect(cancelledAt).toBeGreaterThan(-1);
    expect(recordAt).toBeGreaterThan(cancelledAt);
    expect(breakAt).toBeGreaterThan(recordAt);
    // The delete itself never runs under the new account session.
    expect(screen).toContain('if (owner && queueOwnerRef.current && queueOwnerRef.current !== owner) return;');
  });

  it('headless flush records under the old owner and deletes only while current', () => {
    const recordAt = roomChatLib.indexOf('await recordPendingMessageUnsends(ownerId, [unsend]);');
    const guardAt = roomChatLib.indexOf('if (await ownerTokenCurrent()) {', recordAt);
    const deleteAt = roomChatLib.indexOf('await deleteRoomMessage(entry.roomId, landedId, token);', recordAt);
    expect(recordAt).toBeGreaterThan(-1);
    expect(guardAt).toBeGreaterThan(recordAt);
    expect(deleteAt).toBeGreaterThan(guardAt);
    expect(roomChatLib).toContain('if (!await ownerTokenCurrent()) break;\n      try {\n        await deleteRoomMessage(pending.roomId, pending.messageId, token);');
  });
});

describe('round 35 slow prefetch merge cache not overwrite', () => {
  it('union keeps newer cached rows and edits, stale ties keep cache', () => {
    const cached = [
      msg('m1', 1, { text: 'edited', editedAt: 50 }),
      msg('m2', 2, { reactions: [{ userId: 'me', emoji: '❤️' }] }),
      msg('m3', 3),
    ] as never[];
    const prefetched = [
      msg('m1', 1, { text: 'old' }),
      msg('m2', 2),
      msg('m0', 0),
    ] as never[];
    const merged = mergePrefetchedRoomCache(cached, prefetched) as unknown as Array<Record<string, unknown>>;
    expect(merged.map(item => item.id)).toEqual(['m0', 'm1', 'm2', 'm3']);
    expect(merged.find(item => item.id === 'm1')?.text).toBe('edited');
    expect(merged.find(item => item.id === 'm2')?.reactions).toEqual([{ userId: 'me', emoji: '❤️' }]);
  });

  it('a cache saved after the prefetch started merges instead of replacing', async () => {
    const cache = await import('../src/lib/roomCache');
    await cache.saveCachedRoomMessages(
      'user1', 'room1',
      [msg('m1', 1), msg('m2', 2), msg('m3', 3)] as never[],
      true, ['m3'],
    );
    const savedAt = JSON.parse(hoisted.storage.map.get(roomCacheKey('user1', 'room.room1')) ?? '{}').savedAt;
    // Slow page from before m3 existed, with stale pinned and hasMore.
    await cache.saveCachedRoomMessages(
      'user1', 'room1',
      [msg('m1', 1), msg('m2', 2)] as never[],
      false, [],
      { prefetchStartedAt: savedAt - 1000 },
    );
    const loaded = await cache.loadCachedRoomMessages('user1', 'room1');
    expect(loaded?.messages.map(item => item.id)).toEqual(['m1', 'm2', 'm3']);
    expect(loaded?.hasMore).toBe(true);
    expect(loaded?.pinnedMessageIds).toEqual(['m3']);
    expect(screen).toContain('{ prefetchStartedAt: now, writeFence, verifiedMembership: true }');
  });
});

describe('round 35 edit mention badge', () => {
  const room = (extra: Record<string, unknown> = {}) => ({
    id: 'room1', unread: 2, mentionUnread: 0,
    lastMessage: msg('m2', 2), wallpaper: null, icon: null, pinnedMessageIds: [],
    ...extra,
  }) as never;

  it('edit adding my mention raises the badge, removing it drops it', () => {
    const previous = msg('m1', 1, { mentions: [] });
    const edited = msg('m1', 1, { mentions: ['me'], editedAt: 10 });
    const raised = applyMessageUpdateToRooms([room()], edited as never, {
      me: 'me', message: previous as never, wasUnread: true, mentioned: false,
    }) as unknown as Array<Record<string, unknown>>;
    expect(raised[0]?.unread).toBe(2);
    expect(raised[0]?.mentionUnread).toBe(1);

    const lowered = applyMessageUpdateToRooms(
      [room({ mentionUnread: 1 })],
      msg('m1', 1, { mentions: [], editedAt: 20 }) as never,
      { me: 'me', message: edited as never, wasUnread: true, mentioned: true },
    ) as unknown as Array<Record<string, unknown>>;
    expect(lowered[0]?.unread).toBe(2);
    expect(lowered[0]?.mentionUnread).toBe(0);
  });

  it('a read message edit and a repeat event never move the badge', () => {
    const rooms = [room()];
    const edited = msg('m1', 1, { mentions: ['me'], editedAt: 10 });
    expect(applyMessageUpdateToRooms(rooms, edited as never, {
      me: 'me', message: msg('m1', 1, { mentions: [] }) as never, wasUnread: false, mentioned: false,
    })).toBe(rooms);
    const raised = applyMessageUpdateToRooms(rooms, edited as never, {
      me: 'me', message: msg('m1', 1, { mentions: [] }) as never, wasUnread: true, mentioned: false,
    });
    expect(applyMessageUpdateToRooms(raised, edited as never, {
      me: 'me', message: edited as never, wasUnread: true, mentioned: true,
    })).toBe(raised);
    expect(screen).toContain('messageUnreadInfo(event.roomId, previous ?? null)');
    expect(screen).toContain('if (!previous && !event.message.deleted && event.message.editedAt)');
  });
});

describe('round 35 decline invite joined', () => {
  const scope = musicJoinedScopeFor({
    roomId: 'room1', hostUserId: 'host', invite: { id: 'inv1', hostUserId: 'host' },
  });
  const joined = (patch: Record<string, unknown> = {}) => isMusicJoined({
    me: 'me', roomId: 'room1', hostUserId: 'host', inviteId: 'inv1',
    inviteHostUserId: 'host', inviteAccepted: false, joinedScope: scope, ...patch,
  } as never);

  it('declined is not joined even with an older local scope', () => {
    expect(joined()).toBe(true);
    expect(joined({ inviteDeclined: true })).toBe(false);
    expect(joined({ inviteDeclined: true, inviteAccepted: true })).toBe(false);
    expect(party).toContain('inviteDeclined,\n    joinedScope,');
  });

  it('joining after a decline flips the server response to accepted', () => {
    expect(party).toContain("const updated = await respondRoomMusicInvite(roomId, invite.id, 'accepted');");
    expect(party.match(/onPress=\{joinListenTogether\}/g)).toHaveLength(2);
  });
});

describe('round 35 finished rematch opponent left', () => {
  it('card hides rematch when the opponent is not in the roster', () => {
    expect(gameCard).toContain('const opponentLeft = status === \'finished\'');
    expect(gameCard).toContain('left this room. Start a fresh invite to play again.');
    expect(gameCard).toContain("{status === 'finished' && !!side && !opponentLeft && (");
  });
});

describe('round 35 push logout cold permission revoked token persist scoped', () => {
  it('persist key is scoped per session and the record parses strictly', () => {
    expect(pushTokenPersistKey('session-a')).not.toBe(pushTokenPersistKey('session-b'));
    expect(pushTokenPersistKey('session-a')).toContain(pushTokenPersistScope('session-a'));
    expect(pushTokenPersistKey('session-a')).not.toContain('session-a');
    expect(parsePersistedPushToken(JSON.stringify({
      token: 'device-token', tokenType: 'expo', registeredAt: 5,
    }))).toEqual({ token: 'device-token', tokenType: 'expo', registeredAt: 5 });
    expect(parsePersistedPushToken('not json')).toBeNull();
    expect(parsePersistedPushToken(JSON.stringify({ token: '' }))).toBeNull();
    expect(parsePersistedPushToken(null)).toBeNull();
  });

  it('register persists and cold unregister reads it before any permission check', () => {
    expect(notifications).toContain('await persistRegisteredPushToken(session, token, tokenType, lastRegisteredAt);');
    const loadAt = notifications.indexOf('const persisted = await loadPersistedPushToken(session);');
    const permissionAt = notifications.indexOf('if (await permissionGranted(module, false))', loadAt);
    expect(loadAt).toBeGreaterThan(-1);
    expect(permissionAt).toBeGreaterThan(loadAt);
    expect(notifications).toContain('if (removed?.ok) {');
    expect(notifications).toContain('await AsyncStorage.removeItem(pushTokenPersistKey(session))');
  });
});
