import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyRoomReceipts,
  mentionQueryForDraft,
  type RoomReceipt,
} from '../shared/roomChatLogic';
import {
  cacheableMessages,
  roomCacheKey,
  ROOM_CACHE_MAX_MESSAGES,
  type CacheMessageLike,
} from '../shared/roomCacheLogic';

const roomChatScreen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const roomChatLib = readFileSync('src/lib/roomChat.ts', 'utf8');
const roomCacheLib = readFileSync('src/lib/roomCache.ts', 'utf8');
const messageSwipe = readFileSync('client/MessageSwipe.tsx', 'utf8');

const hoisted = vi.hoisted(() => {
  const storage = {
    map: new Map<string, string>(),
    getItem: vi.fn(async (key: string) => storage.map.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { storage.map.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { storage.map.delete(key); }),
    multiRemove: vi.fn(async (keys: string[]) => { keys.forEach(key => storage.map.delete(key)); }),
  };
  const clipboard = { mode: 'success' as 'success' | 'fail' | 'false' };
  return { storage, clipboard };
});

vi.mock('@react-native-async-storage/async-storage', () => ({ default: hoisted.storage }));
vi.mock('expo-clipboard', () => ({
  setStringAsync: async () => {
    if (hoisted.clipboard.mode === 'fail') throw new Error('clipboard unavailable');
    return hoisted.clipboard.mode !== 'false';
  },
}));
vi.mock('../src/lib/oracleAuth', () => ({
  CALORIE_API_URL: 'https://example.test/calorie-api',
  oracleSessionToken: async () => 'token-1',
}));
vi.mock('../src/lib/chatMediaCache', () => ({
  activeChatMediaCacheAccount: () => null,
  cachedChatMediaThumbUriSync: () => null,
  cachedChatMediaUriSync: () => null,
  loadCachedChatMedia: async () => '',
  loadCachedChatMediaThumb: async () => '',
  registerChatMemoryCacheClear: () => undefined,
  registerChatMemoryRoomCacheClear: () => undefined,
  removeCachedChatMedia: () => undefined,
}));

beforeEach(() => {
  vi.resetModules();
  hoisted.storage.map.clear();
  vi.clearAllMocks();
  hoisted.clipboard.mode = 'success';
});

describe('round 15 chat search and mentions', () => {
  it('tags search results with room and query and caps the count label', () => {
    expect(roomChatScreen).toContain(
      'useState<{ roomId: string; query: string; messages: RoomMessage[] } | null>(null)',
    );
    expect(roomChatScreen).toContain(
      'setSearchResults({ roomId, query: searchText.toLowerCase(), messages: result.messages })',
    );
    expect(roomChatScreen).toContain(
      'searchResults.roomId === activeRoomId && searchResults.query === query',
    );
    expect(roomChatScreen).not.toContain('return searchResults ?? messages.filter');
    // Server search can return more rows than the loaded page, so
    // the denominator never drops below the visible count.
    expect(roomChatScreen).toContain(
      '`${visibleMessages.length} of ${Math.max(messages.length, visibleMessages.length)}`',
    );
  });

  it('opens mentions only at a word start and closes after selection', () => {
    expect(mentionQueryForDraft('@')).toBe('');
    expect(mentionQueryForDraft('hi @av')).toBe('av');
    expect(mentionQueryForDraft('@José')).toBe('josé');
    // Multiword names keep working while typing the next word.
    expect(mentionQueryForDraft('hi @Gym D')).toBe('gym d');
    expect(mentionQueryForDraft('@Gym ')).toBe('gym ');
    expect('gym dost'.includes(mentionQueryForDraft('@Gym ')!)).toBe(true);
    // Picking a member inserts "@Name ". The kept trailing space
    // matches no member name, so the suggestion list closes.
    const selected = mentionQueryForDraft('@Aviral ');
    expect(selected).toBe('aviral ');
    expect(['aviral', 'gym dost'].some(name => name.includes(selected!))).toBe(false);
    const selectedMultiword = mentionQueryForDraft('@Gym Dost ');
    expect(['aviral', 'gym dost'].some(name => name.includes(selectedMultiword!))).toBe(false);
    // An email address never opens suggestions.
    expect(mentionQueryForDraft('a@b')).toBeNull();
    expect(mentionQueryForDraft('mail me at a@b.com')).toBeNull();
    expect(mentionQueryForDraft('no mention here')).toBeNull();
    expect(roomChatScreen).toContain('mentionQueryForDraft,');
    expect(roomChatScreen).not.toContain('function mentionQueryForDraft');
  });
});

describe('round 15 copy link', () => {
  it('returns false when the clipboard write fails', async () => {
    const { copyClipboardText } = await import('../src/lib/roomChat');
    hoisted.clipboard.mode = 'success';
    await expect(copyClipboardText('https://example.test')).resolves.toBe(true);
    hoisted.clipboard.mode = 'fail';
    await expect(copyClipboardText('https://example.test')).resolves.toBe(false);
    hoisted.clipboard.mode = 'false';
    await expect(copyClipboardText('https://example.test')).resolves.toBe(false);
    expect(roomChatScreen).toContain(
      "copyClipboardText(url).then(ok => showToast(ok ? 'Link copied' : 'Link could not be copied.'))",
    );
    expect(roomChatLib).not.toContain('setStringAsync(text).catch(() => undefined)');
  });
});

interface ReceiptMessage {
  userId: string;
  createdAt: number;
  queued?: boolean;
  delivered: boolean;
  read: boolean;
}

// The pre-round-15 algorithm, kept as the oracle for equivalence.
function referenceReceipts(messages: ReceiptMessage[], receipts: RoomReceipt[]): ReceiptMessage[] {
  if (!receipts.length) return messages;
  if (messages.every(message => (message.queued ? !message.delivered && !message.read : message.read && message.delivered))) return messages;
  let next: ReceiptMessage[] | null = null;
  messages.forEach((message, index) => {
    if (!message.queued && message.read && message.delivered) return;
    let updated: ReceiptMessage | null = null;
    if (message.queued) {
      if (!message.delivered && !message.read) return;
      updated = { ...message, delivered: false, read: false };
    } else {
      const others = receipts.filter(receipt => receipt.userId !== message.userId
        && (receipt.joinedAt === undefined || receipt.joinedAt <= message.createdAt));
      if (!others.length) return;
      const read = message.read || others.every(receipt => receipt.readAt >= message.createdAt);
      const delivered = message.delivered || read
        || others.every(receipt => Math.max(receipt.deliveredAt, receipt.readAt) >= message.createdAt);
      if (delivered === message.delivered && read === message.read) return;
      updated = { ...message, delivered, read };
    }
    next ??= [...messages];
    next[index] = updated;
  });
  return next ?? messages;
}

describe('round 15 room receipts', () => {
  it('keeps identity, queued reset and late joiner semantics', () => {
    const settled = [
      { userId: 'me', createdAt: 10, delivered: true, read: true },
      { userId: 'me', createdAt: 20, queued: true, delivered: false, read: false },
    ];
    expect(applyRoomReceipts(settled, [{ userId: 'other', deliveredAt: 30, readAt: 30 }])).toBe(settled);

    const queued = [
      { userId: 'me', createdAt: 10, queued: true, delivered: true, read: true },
      { userId: 'friend', createdAt: 10, delivered: true, read: true },
    ];
    const reset = applyRoomReceipts(queued, [{ userId: 'friend', deliveredAt: 30, readAt: 30 }]);
    expect(reset[0]).toEqual({ userId: 'me', createdAt: 10, queued: true, delivered: false, read: false });
    expect(reset[1]).toBe(queued[1]);

    // The late joiner blocks only messages sent after they joined.
    const messages = [
      { userId: 'me', createdAt: 100, delivered: false, read: false },
      { userId: 'me', createdAt: 250, delivered: false, read: false },
    ];
    const receipts: RoomReceipt[] = [
      { userId: 'me', deliveredAt: 300, readAt: 300, joinedAt: 1 },
      { userId: 'friend', deliveredAt: 300, readAt: 300, joinedAt: 1 },
      { userId: 'late', deliveredAt: 0, readAt: 0, joinedAt: 200 },
    ];
    const next = applyRoomReceipts(messages, receipts);
    expect(next[0]).toEqual({ userId: 'me', createdAt: 100, delivered: true, read: true });
    expect(next[1]).toBe(messages[1]);

    // No other recipients means no upgrade, even with read preset.
    const alone = [{ userId: 'me', createdAt: 10, delivered: false, read: true }];
    expect(applyRoomReceipts(alone, [{ userId: 'me', deliveredAt: 30, readAt: 30 }])).toBe(alone);
  });

  it('matches the old per-message scan on generated cases', () => {
    let seed = 15;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const users = ['me', 'friend', 'other', 'late'];
    for (let round = 0; round < 200; round += 1) {
      const receipts: RoomReceipt[] = users
        .filter(() => random() > 0.15)
        .map(userId => ({
          userId,
          deliveredAt: Math.floor(random() * 400),
          readAt: Math.floor(random() * 400),
          joinedAt: random() > 0.4 ? Math.floor(random() * 300) : undefined,
        }));
      const messages: ReceiptMessage[] = Array.from({ length: 12 }, () => ({
        userId: users[Math.floor(random() * users.length)]!,
        createdAt: Math.floor(random() * 300),
        queued: random() > 0.8,
        delivered: random() > 0.5,
        read: random() > 0.5,
      }));
      const expected = referenceReceipts(messages, receipts);
      const actual = applyRoomReceipts(messages, receipts);
      expect(actual).toEqual(expected);
      expect(actual === messages).toBe(expected === messages);
      actual.forEach((message, index) => {
        if (expected[index] === messages[index]) expect(message).toBe(messages[index]);
      });
    }
    expect(roomChatScreen).toContain('applyRoomReceipts(current, event.receipts!)');
  });
});

function cacheMessage(id: string, seq: number, extra: Partial<CacheMessageLike> = {}): CacheMessageLike {
  return { id, roomId: 'room1', userId: 'other', createdAt: seq, seq, ...extra };
}

describe('round 15 cacheable messages', () => {
  it('keeps the last 60 of an ordered list and strips local fields', () => {
    const messages = Array.from({ length: 80 }, (_, index) => cacheMessage(`m${index}`, index, {
      localUri: `file:///photo-${index}.jpg`,
    }));
    messages.splice(40, 0, cacheMessage('local-queued', 40, { queued: true, seq: undefined }));
    messages.push(cacheMessage('local-tail', 100, { queued: true, seq: undefined }));
    const cached = cacheableMessages(messages);
    expect(cached).toHaveLength(ROOM_CACHE_MAX_MESSAGES);
    expect(cached[0]?.id).toBe('m20');
    expect(cached.at(-1)?.id).toBe('m79');
    expect(cached.every(message => !('localUri' in message) && !('queued' in message))).toBe(true);
    expect(cached[0]).not.toBe(messages[21]);
    expect(cacheableMessages([])).toEqual([]);
    expect(cacheableMessages([cacheMessage('local-x', 1, { queued: true })])).toEqual([]);
  });

  it('falls back to sorting when the list is out of order', () => {
    const reversed = Array.from({ length: 80 }, (_, index) => cacheMessage(`m${79 - index}`, 79 - index));
    const cached = cacheableMessages(reversed);
    expect(cached.map(message => message.id)).toEqual(
      Array.from({ length: 60 }, (_, index) => `m${index + 20}`),
    );
    const mixed = [cacheMessage('m3', 3), cacheMessage('m1', 1), cacheMessage('m2', 2)];
    expect(cacheableMessages(mixed).map(message => message.id)).toEqual(['m1', 'm2', 'm3']);
  });
});

describe('round 15 room cache hashing', () => {
  it('hashes raw reads with savedAt normalized so unchanged saves skip writes', async () => {
    const message = cacheMessage('m1', 1);
    const key = roomCacheKey('user1', 'room.room1');
    hoisted.storage.map.set(key, JSON.stringify({
      messages: [message],
      hasMore: false,
      pinnedMessageIds: [],
      savedAt: 111,
    }));
    const cache = await import('../src/lib/roomCache');
    const loaded = await cache.loadCachedRoomMessages('user1', 'room1');
    expect(loaded?.messages.map(item => item.id)).toEqual(['m1']);
    // Same content at a new savedAt time: no room write.
    await cache.saveCachedRoomMessages('user1', 'room1', [message] as never[], false, []);
    expect(hoisted.storage.setItem.mock.calls.filter(([itemKey]) => itemKey === key)).toHaveLength(0);
    // Changed content writes once, and repeating it skips again.
    const changed = cacheMessage('m2', 2);
    await cache.saveCachedRoomMessages('user1', 'room1', [changed] as never[], false, []);
    await cache.saveCachedRoomMessages('user1', 'room1', [changed] as never[], false, []);
    expect(hoisted.storage.setItem.mock.calls.filter(([itemKey]) => itemKey === key)).toHaveLength(1);
  });

  it('stringifies each payload once', () => {
    expect(roomCacheLib.match(/JSON\.stringify/g)).toHaveLength(1);
    expect(roomCacheLib).toContain('lastHashByKey.set(key, jsonHash(raw));');
    expect(roomCacheLib).toContain('const json = JSON.stringify(value) ?? \'\';');
    expect(roomCacheLib).toContain('json.replace(/,"savedAt":\\d+(?=\\}$)/, \',"savedAt":0\')');
    expect(roomCacheLib).not.toContain('payloadHash');
  });
});

describe('round 15 media signature and deleted scan', () => {
  it('hashes media rows incrementally with no arrays', () => {
    expect(roomChatScreen).toContain('let mediaCount = 0;');
    expect(roomChatScreen).toContain('const id = message.id;');
    expect(roomChatScreen).toContain('const flag = message.deleted ? 49 : 48;');
    expect(roomChatScreen).toContain(
      "const signature = `${mediaCount}:${(first >>> 0).toString(36)}:${(second >>> 0).toString(36)}`;",
    );
    expect(roomChatScreen).not.toContain('.map(message => `${message.id}:${message.deleted');
    expect(roomChatScreen).not.toContain(".filter(message => message.kind === 'image' || message.kind === 'video')");
  });

  it('scans for deleted viewer or player media only when one is open', () => {
    expect(roomChatScreen).toContain('if (viewerId || playerId) {');
    expect(roomChatScreen).toContain('handleDeletedMessage(activeRoomId, message.id, message);');
  });

  it('preserves the 18px swipe trigger and typing footer', () => {
    expect(messageSwipe).toContain('MESSAGE_SWIPE_TRIGGER = 18');
    expect(roomChatScreen).toContain('<MessageSwipe');
    expect(roomChatScreen).toContain('ListFooterComponent={(');
    expect(roomChatScreen).toContain('typers={activeTypers}');
    expect(roomChatScreen).toContain('recorders={activeRecorders}');
  });
});
