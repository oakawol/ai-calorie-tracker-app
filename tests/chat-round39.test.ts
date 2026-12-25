import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { eligibleChatLinkUrl, firstChatLinkUrl } from '../shared/linkPreview';
import {
  createPendingChatRoomStore,
  PENDING_CHAT_ROOM_TTL_MS,
} from '../shared/pendingChatRoom';
import {
  firstViewableHeavyAnchor,
  mentionMemberMatchesQuery,
  mentionQueryForDraft,
  mentionSuggestionName,
  replaceMentionQuery,
  replaceMentionQueryAtCursor,
  sortChatViewableByDisplayOrder,
  buildChatDisplayOrder,
  filterDeletedChatSearchRows,
} from '../shared/roomChatLogic';
import { musicSeekTouchShouldFire, parseSaavnSongId } from '../shared/roomMusic';
import { extractRoomLinks, roomLibraryLinkEntries } from '../shared/chatProfile';

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => undefined),
    removeItem: vi.fn(async () => undefined),
    multiRemove: vi.fn(async () => undefined),
    getAllKeys: vi.fn(async () => []),
  },
}));

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const party = readFileSync('client/RoomMusicParty.tsx', 'utf8');
const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');
const videoQueue = readFileSync('src/lib/videoUploadQueue.ts', 'utf8');
const serverLink = readFileSync('server/calorie-api/link-preview.mjs', 'utf8');
const serverMusic = readFileSync('server/calorie-api/room-music.mjs', 'utf8');

describe('round 39 secret grace open room becomes secret', () => {
  it('local and socket secret changes clear the grace timer', () => {
    expect(screen).toContain(
      'if (showAiChat || !screenFocused) scheduleSecretHide();',
    );
    expect(screen).toContain('}, [activeRoomId, activeRoom?.secret, showAiChat, screenFocused, clearSecretHideTimer, scheduleSecretHide]);');
    expect(screen).toContain("event.type === 'room_secret'");
    expect(screen).toContain('runChatToggleCommand(sentRoomId, sentDraft, captured)');
  });
});

describe('round 39 client link private gate mirrors server', () => {
  it('localhost benchmark documentation multicast and special space stay out', () => {
    for (const dead of [
      'https://app.localhost/admin',
      'https://198.18.0.1/a',
      'https://198.19.255.1/a',
      'https://192.0.0.1/a',
      'https://192.0.2.1/a',
      'https://192.88.99.1/a',
      'https://198.51.100.1/a',
      'https://203.0.113.1/a',
      'https://224.0.0.1/a',
      'https://239.1.1.1/a',
      'https://240.0.0.1/a',
      'https://[::]/a',
      'https://[fe80::1]/a',
      'https://[fe9a::1]/a',
      'https://[fea0::1]/a',
      'https://[febf::1]/a',
      'https://[ff02::1]/a',
      'https://[fd00::1]/a',
      'https://[2001:db8::1]/a',
      'https://[2001::1]/a',
      'https://[2001:2::1]/a',
      'https://[3fff::1]/a',
      'https://[64:ff9b::808:808]/a',
      'https://[100::1]/a',
      'https://[5f00::1]/a',
    ]) {
      expect(eligibleChatLinkUrl(dead), dead).toBeNull();
      expect(firstChatLinkUrl(`${dead} then https://example.org/b`))
        .toBe('https://example.org/b');
    }
    expect(serverLink.match(/host\.endsWith\('\.localhost'\)/g)).toHaveLength(2);
    expect(extractRoomLinks(
      'https://198.18.0.1/a https://[ff02::1]/a https://example.org/b',
    )).toEqual(['https://example.org/b']);
    expect(roomLibraryLinkEntries({
      text: 'https://example.org/b',
      linkPreview: { url: 'https://198.18.0.1/a', finalUrl: 'https://198.18.0.1/a' },
    })).toEqual([{ url: 'https://example.org/b', openUrl: 'https://example.org/b', isPreview: false }]);
    expect(screen).toContain('const previewUrl = preview ? eligibleChatLinkUrl(preview.url) : null;');
  });

  it('public neighbours and lookalike hostnames still open', () => {
    for (const live of [
      'https://198.20.0.1/a',
      'https://223.255.255.1/a',
      'https://[2606:4700:4700::1111]/a',
      'https://fda.gov/news',
      'https://notlocalhost.com/a',
      'https://localhost.example.com/a',
    ]) {
      expect(eligibleChatLinkUrl(live), live).toBe(live);
    }
  });
});

describe('round 39 heavy anchor viewable union display order', () => {
  type Row = { key: string; ids: string[] };
  const row = (key: string): Row => ({ key, ids: [key] });

  it('the topmost viewable row anchors even when sources report out of order', () => {
    const ordered = [row('k1'), row('k2'), row('k3'), row('k4')];
    const union = [row('k3'), row('k4'), row('k1')];
    expect(sortChatViewableByDisplayOrder(union, ordered, item => item.key)
      .map(item => item.key)).toEqual(['k1', 'k3', 'k4']);
    expect(firstViewableHeavyAnchor(
      union, true, false, item => item.key, item => item.ids, ordered,
    )).toEqual({ key: 'k1', ids: ['k1'] });
    expect(screen).toContain('sortChatViewableByDisplayOrder(');
    expect(screen).toContain('displayItemsRef.current,');
  });

  it('reuses the same display index without scanning every row per viewability event', () => {
    const ordered = Array.from({ length: 10_000 }, (_, i) => row('k' + i));
    const keyOf = vi.fn((item: Row) => item.key);
    const order = buildChatDisplayOrder(ordered, keyOf);
    expect(keyOf).toHaveBeenCalledTimes(10_000);
    keyOf.mockClear();
    const visible = [row('k9000'), row('k4'), row('unknown1'), row('k2000'), row('unknown2')];
    for (let i = 0; i < 100; i++) {
      expect(sortChatViewableByDisplayOrder(visible, ordered, keyOf, order).map(item => item.key))
        .toEqual(['k4', 'k2000', 'k9000', 'unknown1', 'unknown2']);
    }
    expect(keyOf.mock.calls.length).toBeLessThan(3_000);
    expect(buildChatDisplayOrder([row('x'), row('y'), row('x')], item => item.key).get('x')).toBe(0);
    expect(screen).toContain('displayOrderRef.current?.rows !== displayItemsRef.current');
    expect(screen).toContain('if (displayOrderRef.current?.rows !== visibleDisplayItems)');
  });
});

describe('search result deletion fences', () => {
  it('filters server search snapshots against authoritative deletion state and search-only removed IDs', () => {
    const result = [
      { id: 'live', roomId: 'room-a', text: 'live' },
      { id: 'deleted', roomId: 'room-a', text: 'private old text' },
      { id: 'hidden', roomId: 'room-a', text: 'private hidden text' },
      { id: 'foreign', roomId: 'room-b', text: 'another room' },
      { id: 'already-deleted', roomId: 'room-a', text: '', deleted: true },
    ];
    const current = [{ ...result[1]!, deleted: true }, { ...result[0]!, roomId: 'room-b', deleted: true }];
    const fence = new Set(['hidden']);
    expect(filterDeletedChatSearchRows(result, current, 'room-a', fence).map(item => item.id)).toEqual(['live']);
    fence.delete('hidden'); // explicit same-room restore
    expect(filterDeletedChatSearchRows(result, current, 'room-a', fence).map(item => item.id)).toEqual(['live','hidden']);
    expect(filterDeletedChatSearchRows(result, [], null)).toEqual([]);
    expect(screen).toContain('searchDeletedRef.current.ids.add(messageId)');
    expect(screen).toContain('fence.token === openRoomTokenRef.current');
    expect(screen).toContain('filterDeletedChatSearchRows(result.messages, searchAuthoritativeRows(roomId, messagesRef.current), roomId, searchDeletedIds(roomId), searchText.toLowerCase())');
  });
});

it('search snapshot cannot display earlier edited text and respects the active query', () => {
  const old = {id:'m',roomId:'r',text:'old secret',senderName:'Alice',editedAt:1};
  const fresh = {...old,text:'new content',editedAt:2};
  expect(filterDeletedChatSearchRows([old],[fresh],'r',undefined,'old')).toEqual([]);
  expect(filterDeletedChatSearchRows([old],[fresh],'r',undefined,'alice')).toEqual([fresh]);
  expect(filterDeletedChatSearchRows([fresh],[old],'r',undefined,'new')).toEqual([fresh]);
});

describe('round 39 pending unsend permanent answers', () => {
  it('only forbidden and missing clear while retryable answers stay', async () => {
    const queue = await import('../src/lib/roomOfflineQueue');
    expect(queue.isPermanentPendingUnsendFailure({ status: 403 })).toBe(true);
    expect(queue.isPermanentPendingUnsendFailure({ status: 404 })).toBe(true);
    for (const error of [
      new Error('offline'),
      { status: 401 },
      { status: 408 },
      { status: 429 },
      { status: 500 },
      { status: 503 },
      null,
      undefined,
    ]) {
      expect(queue.isPermanentPendingUnsendFailure(error)).toBe(false);
    }
    expect(screen).toContain('if (isPermanentPendingUnsendFailure(error)) done.push(item);');
    expect(roomChat.match(/isPermanentPendingUnsendFailure\(error\)/g)).toHaveLength(2);
    expect(videoQueue).toContain('if (isPermanentPendingUnsendFailure(error)) {');
  });
});

describe('round 39 notification repeat tap', () => {
  it('same room repeat refreshes expiry and notifies again', () => {
    const store = createPendingChatRoomStore();
    const seen: (string | null)[] = [];
    store.subscribe(pending => seen.push(pending?.roomId ?? null));
    store.set('room1', 'account1', 1000);
    const repeatAt = 1000 + PENDING_CHAT_ROOM_TTL_MS - 1000;
    store.set('room1', null, repeatAt);
    expect(seen).toEqual(['room1', 'room1']);
    expect(store.peek(repeatAt)).toEqual({
      roomId: 'room1', setAt: repeatAt, accountId: 'account1',
    });
    expect(store.peek(1000 + PENDING_CHAT_ROOM_TTL_MS + 1)).not.toBeNull();
  });
});

describe('round 39 mention suggestions at cursor', () => {
  it('mid draft cursor opens and picking keeps text after the cursor', () => {
    const draft = 'hi @av please check';
    const cursor = 'hi @av'.length;
    expect(mentionQueryForDraft(draft, cursor)).toBe('av');
    expect(replaceMentionQueryAtCursor(draft, 'Aviral', cursor)).toEqual({
      text: 'hi @Aviral please check',
      cursor: 'hi @Aviral'.length,
    });
    expect(replaceMentionQuery('hi @aviral please', 'Aviral', cursor))
      .toBe('hi @Aviral please');
    expect(mentionQueryForDraft('mail a@b.com and more', 'mail a@b'.length)).toBeNull();
    expect(screen).toContain('onSelectionChange={event => {');
    expect(screen).toContain('updateMentionQuery(draftRef.current, cursor);');
    expect(screen).toContain('draftCursorRef.current ?? undefined');
  });

  it('nickname and display name both match', () => {
    const member = { displayName: 'Aviral Shukla', nickname: 'Bhai' };
    expect(mentionMemberMatchesQuery(member, 'av')).toBe(true);
    expect(mentionMemberMatchesQuery(member, 'shuk')).toBe(true);
    expect(mentionMemberMatchesQuery(member, 'bh')).toBe(true);
    expect(mentionMemberMatchesQuery(member, 'zz')).toBe(false);
    expect(mentionMemberMatchesQuery({ displayName: 'Aviral' }, 'av')).toBe(true);
    expect(screen).toContain('mentionMemberMatchesQuery(member, mentionQuery)');
    const members = [
      { userId: 'a', displayName: 'Aviral', nickname: 'Sam' },
      { userId: 'b', displayName: 'Sam' },
      { userId: 'c', displayName: 'Jo', nickname: 'Bhai' },
      { userId: 'd', displayName: 'Jo' },
    ];
    expect(mentionSuggestionName(members, members[0]!)).toBe('Aviral');
    expect(mentionSuggestionName(members, members[2]!)).toBe('Bhai');
    expect(mentionSuggestionName(members, members[1]!)).toBeNull();
  });
});

describe('round 39 game card busy scope', () => {
  it('only the busy game message greys its card', () => {
    expect(screen).toContain('busy={gameBusyIds.has(message.id)}');
    expect(screen).not.toContain('busy={gameBusyIds.has(message.id) || busy}');
    expect(screen).toContain('gameBusyIds.has(item.message.id)}');
    expect(screen).not.toContain('(busy || gameBusyIds.has(item.message.id))');
  });
});

describe('round 39 music seek and song links', () => {
  it('seek fires only when the touch stayed near its start', () => {
    expect(musicSeekTouchShouldFire({ x: 100, y: 200 }, { x: 104, y: 206 })).toBe(true);
    expect(musicSeekTouchShouldFire({ x: 100, y: 200 }, { x: 100, y: 260 })).toBe(false);
    expect(musicSeekTouchShouldFire({ x: 100, y: 200 }, { x: 180, y: 200 })).toBe(false);
    expect(musicSeekTouchShouldFire(null, { x: 100, y: 200 })).toBe(false);
    expect(party).toContain('onTouchStart={e => {');
    expect(party).toContain('onTouchCancel={() => { seekTouchStartRef.current = null; }}');
    expect(party).toContain('musicSeekTouchShouldFire(start, {');
  });

  it('album and playlist links reject while song links pass', () => {
    expect(parseSaavnSongId('https://www.jiosaavn.com/song/kesariya/5WXAlhc2'))
      .toBe('5WXAlhc2');
    for (const dead of [
      'https://www.jiosaavn.com/album/kesariya/AbCd1234',
      'https://www.jiosaavn.com/playlist/top-hits/AbCd1234',
      'https://www.jiosaavn.com/artist/arijit-singh/AbCd1234',
      'https://www.jiosaavn.com/featured/top-hits/AbCd1234',
    ]) {
      expect(parseSaavnSongId(dead), dead).toBeNull();
    }
    expect(parseSaavnSongId(
      'https://www.jiosaavn.com/album/x/AbCd1234 https://www.jiosaavn.com/song/y/5WXAlhc2',
    )).toBe('5WXAlhc2');
    expect(serverMusic).toContain("!== 'song'");
    expect(party).toContain("setNotice('Paste a JioSaavn song link.');");
  });
});

describe('round 39 room message cache flush', () => {
  it('leave and background and room switch flush the pending save', () => {
    const leave = screen.slice(
      screen.indexOf('const leaveChat = useCallback'),
      screen.indexOf('secretHideCleanupRef.current ='),
    );
    expect(leave).toContain('flushRoomMessageCache();');
    const open = screen.slice(
      screen.indexOf('const openRoom = useCallback'),
      screen.indexOf('scrollToIndexRetryRef.current = 0;', screen.indexOf('const openRoom = useCallback')),
    );
    expect(open).toContain('flushRoomMessageCache();');
    expect(screen).toContain("if (state === 'background') { stopTypingRef.current(); flushRoomMessageCache(); }");
    expect(screen).toContain('cancelDeferredFocus(); if (isCapturedAccountCurrent(captured)) stopTypingRef.current(); flushRoomMessageCache();');
    expect(screen).toContain('pendingRoomMessageCacheRef.current = {');
    expect(screen).toContain('cacheSaveTimerRef.current = setTimeout(flushRoomMessageCache, Math.min(600, Math.max(0, firstAt + 3000 - Date.now())));');
    expect(screen).toContain('useEffect(() => () => flushRoomMessageCache(), [flushRoomMessageCache]);');
  });
});
