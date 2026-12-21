import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firstChatLinkUrl } from '../shared/linkPreview';
import { roomCacheKey } from '../shared/roomCacheLogic';
import {
  mentionNameMatchesQuery,
  mentionQueryForDraft,
  replaceMentionQuery,
  resortQueuedBubbles,
} from '../shared/roomChatLogic';
import { shouldUndismissMusicBanner } from '../shared/roomMusic';
import {
  SECRET_NOTIFICATION_TEXT,
  SECRET_REVEAL_GRACE_MS,
} from '../shared/secretChat';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const party = readFileSync('client/RoomMusicParty.tsx', 'utf8');
const roomCacheLib = readFileSync('src/lib/roomCache.ts', 'utf8');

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

afterEach(() => {
  vi.useRealTimers();
});

const room = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, unread: 0, members: [], memberCount: 2, ...extra,
});
const msg = (id: string, roomId: string, createdAt: number) => ({
  id, roomId, userId: 'other', createdAt, kind: 'text', text: id, deleted: false,
});

describe('round 33 finding 1 room A messages never save under room B', () => {
  it('cache write drops rows tagged with another room', async () => {
    const cache = await import('../src/lib/roomCache');
    await cache.saveCachedRoomMessages(
      'user1', 'roomB',
      [msg('a1', 'roomA', 1), msg('b1', 'roomB', 2)] as never[],
      false, [],
    );
    const loaded = await cache.loadCachedRoomMessages('user1', 'roomB');
    expect(loaded?.messages.map(item => item.id)).toEqual(['b1']);
    const raw = JSON.parse(hoisted.storage.map.get(roomCacheKey('user1', 'room.roomB')) ?? '{}');
    expect(raw.messages.map((item: { id: string }) => item.id)).toEqual(['b1']);
  });

  it('a poisoned cache heals on load', async () => {
    const cache = await import('../src/lib/roomCache');
    hoisted.storage.map.set(roomCacheKey('user1', 'room.roomB'), JSON.stringify({
      messages: [msg('a1', 'roomA', 1), msg('b1', 'roomB', 2)],
      hasMore: false, pinnedMessageIds: [], savedAt: 1,
    }));
    const loaded = await cache.loadCachedRoomMessages('user1', 'roomB');
    expect(loaded?.messages.map(item => item.id)).toEqual(['b1']);
  });

  it('switching rooms clears the old rows and the save effect is tag guarded', () => {
    expect(screen).toContain('messagesRef.current.some(message => message.roomId && message.roomId !== room.id)');
    expect(screen).toContain('messages.some(message => message.roomId && message.roomId !== activeRoomId)');
    expect(roomCacheLib).toContain('message.roomId === roomId');
  });
});

describe('round 33 finding 2 secret rooms cache never starves', () => {
  it('busy updates cannot push the write past the max wait', async () => {
    vi.useFakeTimers();
    const cache = await import('../src/lib/roomCache');
    const saves: Promise<void>[] = [];
    saves.push(cache.saveCachedRooms('user1', [room('r1', { name: 'v1' })] as never[], 'user1'));
    for (let version = 2; version <= 5; version += 1) {
      await vi.advanceTimersByTimeAsync(700);
      saves.push(cache.saveCachedRooms(
        'user1', [room('r1', { name: `v${version}` })] as never[], 'user1',
      ));
    }
    // 2800 ms in, still inside the 3000 ms max wait.
    expect(hoisted.storage.map.has(roomCacheKey('user1', 'rooms'))).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    await Promise.all(saves);
    const raw = JSON.parse(hoisted.storage.map.get(roomCacheKey('user1', 'rooms')) ?? '{}');
    expect(raw.rooms[0].name).toBe('v5');
  });

  it('secret and mute saves flush at once and background flush writes pending', async () => {
    vi.useFakeTimers();
    const cache = await import('../src/lib/roomCache');
    await cache.saveCachedRooms(
      'user1', [room('r1', { secret: true, muted: true })] as never[], 'user1',
      { immediate: true },
    );
    let raw = JSON.parse(hoisted.storage.map.get(roomCacheKey('user1', 'rooms')) ?? '{}');
    expect(raw.rooms[0].secret).toBe(true);
    expect(raw.rooms[0].muted).toBe(true);
    // A plain debounced save, then the background flush.
    const pending = cache.saveCachedRooms(
      'user1', [room('r1', { secret: true, muted: false })] as never[], 'user1',
    );
    await cache.flushCachedRooms('user1');
    await pending;
    raw = JSON.parse(hoisted.storage.map.get(roomCacheKey('user1', 'rooms')) ?? '{}');
    expect(raw.rooms[0].muted).toBe(false);
  });

  it('secret mute and leave diffs save immediate and background flushes', () => {
    expect(screen).toContain('room.secret !== previous.secret');
    expect(screen).toContain('room.muted !== previous.muted');
    expect(screen).toContain('urgentCacheSave ? { immediate: true } : undefined');
    expect(screen).toContain('void flushCachedRooms(generationAccountRef.current)');
    expect(roomCacheLib).toContain('ROOMS_SAVE_MAX_WAIT_MS = 3000');
  });

  it('secret copy and grace stay exact', () => {
    expect(SECRET_NOTIFICATION_TEXT).toBe('Check your steps.');
    expect(SECRET_REVEAL_GRACE_MS).toBe(10 * 60 * 1000);
  });
});

describe('round 33 finding 3 album and text display order follows tap order', () => {
  const albumPhoto = (index: number, extra: Record<string, unknown> = {}) => ({
    id: `local-album-${index}`, clientMessageId: `album-${index}`,
    queued: true, queueSeq: 100, albumId: 'album1', albumIndex: index,
    albumCount: 3, createdAt: 1000 + index, ...extra,
  });
  const textBubble = (extra: Record<string, unknown> = {}) => ({
    id: 'local-text', clientMessageId: 'text1',
    queued: true, queueSeq: 200, createdAt: 2000, ...extra,
  });

  it('album tapped first stays above a text bubble that painted first', () => {
    const shown = resortQueuedBubbles([
      textBubble(), albumPhoto(0), albumPhoto(1), albumPhoto(2),
    ]);
    expect(shown.map(item => item.id)).toEqual([
      'local-album-0', 'local-album-1', 'local-album-2', 'local-text',
    ]);
  });

  it('confirmation resorts instead of keeping copy finish order', () => {
    // Text confirmed while the album still queues.
    const midFlight = resortQueuedBubbles([
      textBubble({ id: 'srv-text', queued: false, seq: 10 }),
      albumPhoto(0), albumPhoto(1), albumPhoto(2),
    ]);
    expect(midFlight.map(item => item.id)).toEqual([
      'local-album-0', 'local-album-1', 'local-album-2', 'srv-text',
    ]);
    // All confirmed: server seq decides.
    const landed = resortQueuedBubbles([
      textBubble({ id: 'srv-text', queued: false, seq: 10 }),
      albumPhoto(0, { id: 'srv-0', queued: false, seq: 7 }),
      albumPhoto(1, { id: 'srv-1', queued: false, seq: 8 }),
      albumPhoto(2, { id: 'srv-2', queued: false, seq: 9 }),
    ]);
    expect(landed.map(item => item.id)).toEqual(['srv-0', 'srv-1', 'srv-2', 'srv-text']);
  });

  it('rows from other people never move', () => {
    const other = { id: 'other1', createdAt: 1500, seq: 5 };
    const shown = resortQueuedBubbles([textBubble(), other, albumPhoto(0)]);
    expect(shown.map(item => item.id)).toEqual(['local-album-0', 'other1', 'local-text']);
  });

  it('screen stamps queueSeq on bubbles and confirmation', () => {
    expect(screen).toContain('queueSeq: entry.queueSeq,');
    expect(screen).toContain('resortQueuedBubbles([...current, queuedToMessage(next)])');
    expect(screen).toContain('const confirmed = typeof entry.queueSeq === \'number\'');
  });
});

describe('round 33 finding 4 fc and fd hostnames are not private hosts', () => {
  it('real hostnames starting with fc or fd keep their preview', () => {
    expect(firstChatLinkUrl('see https://fda.gov/news')).toContain('fda.gov');
    expect(firstChatLinkUrl('see https://www.fcbarcelona.com/en')).toContain('fcbarcelona.com');
    expect(firstChatLinkUrl('see https://fdroid.org/packages')).toContain('fdroid.org');
    expect(firstChatLinkUrl('see https://10.example.com/x')).toContain('10.example.com');
  });

  it('private IP hosts still get no preview', () => {
    expect(firstChatLinkUrl('http://[fd00::1]/admin')).toBeNull();
    expect(firstChatLinkUrl('http://[fc00::1]/admin')).toBeNull();
    expect(firstChatLinkUrl('http://[fe80::1]/admin')).toBeNull();
    expect(firstChatLinkUrl('http://192.168.1.1/admin')).toBeNull();
    expect(firstChatLinkUrl('http://10.0.0.5/admin')).toBeNull();
    expect(firstChatLinkUrl('http://127.0.0.1/admin')).toBeNull();
  });
});

describe('round 33 finding 5 mention suggestions survive punctuation names', () => {
  it('typing punctuation in a name keeps the query open', () => {
    expect(mentionQueryForDraft('hi @C++')).toBe('c++');
    expect(mentionQueryForDraft('hi @A/')).toBe('a/');
    expect(mentionQueryForDraft('hi @(Bo')).toBe('(bo');
    expect(mentionQueryForDraft('hi @Aviral!')).toBe('aviral!');
    expect(mentionQueryForDraft('hi @Mr. X?')).toBe('mr. x?');
    expect(mentionNameMatchesQuery('C++ Dost', 'c++')).toBe(true);
    expect(mentionNameMatchesQuery('(Boss)', '(bo')).toBe(true);
    expect(mentionNameMatchesQuery('Aviral!', 'aviral!')).toBe(true);
  });

  it('picking replaces the whole punctuation query', () => {
    expect(replaceMentionQuery('hi @C++', 'C++ Dost')).toBe('hi @C++ Dost ');
    expect(replaceMentionQuery('hi @(Bo', '(Boss)')).toBe('hi @(Boss) ');
  });

  it('emails and link paths still open no suggestions', () => {
    expect(mentionQueryForDraft('mail a@b.com')).toBeNull();
    expect(mentionQueryForDraft('see https://example.com/@user')).toBeNull();
    expect(mentionQueryForDraft('hi,@av')).toBe('av');
    expect(mentionQueryForDraft('hi! @av')).toBe('av');
  });
});

describe('round 33 finding 6 dismissed music banner stays dismissed', () => {
  const state = (status: 'playing' | 'paused' | 'idle', id: string | null) => ({
    status, currentQueueId: id,
  });

  it('pause and play of the same song never undismisses', () => {
    expect(shouldUndismissMusicBanner(state('playing', 's1'), state('paused', 's1'))).toBe(false);
    expect(shouldUndismissMusicBanner(state('paused', 's1'), state('playing', 's1'))).toBe(false);
    expect(shouldUndismissMusicBanner(state('playing', 's1'), state('playing', 's1'))).toBe(false);
  });

  it('a new song or a fresh session shows the banner again', () => {
    expect(shouldUndismissMusicBanner(state('paused', 's1'), state('playing', 's2'))).toBe(true);
    expect(shouldUndismissMusicBanner(state('idle', 's1'), state('playing', 's1'))).toBe(true);
    expect(shouldUndismissMusicBanner(null, state('playing', 's1'))).toBe(true);
    expect(shouldUndismissMusicBanner(state('playing', 's1'), state('idle', null))).toBe(false);
  });

  it('the party uses the helper, not every playing status', () => {
    expect(party).toContain('shouldUndismissMusicBanner(bannerStateRef.current, next)');
    expect(party).not.toContain("if (music?.status === 'playing') setDismissed(false);");
  });
});
