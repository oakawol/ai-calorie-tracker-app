import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  chatMediaCacheFileIsPair,
  chatMediaCacheFileIsRole,
  chatMediaCacheFileName,
  chatMediaCacheFilesToPrune,
  chatMediaCacheIdentities,
  chatMediaCacheIdentity,
  findChatMediaCacheFile,
  parseChatMediaCacheFileName,
} from '../shared/chatMediaCacheLogic';
import {
  eligibleChatLinkUrl,
  firstChatLinkUrl,
  linkPreviewOpenUrl,
  loadingChatLinkPreview,
} from '../shared/linkPreview';
import {
  foldMentionText,
  heavyBottomExitAnchor,
  heavyWindowSlice,
  mentionMemberMatchesQuery,
  parseRichTextSegments,
} from '../shared/roomChatLogic';
import { parseSaavnSongId } from '../shared/roomMusic';
import {
  clearAllQueueEntryRetries,
  queueEntryRetry,
  recordQueueClaimRacePark,
  recordQueueEntryFailure,
} from '../src/lib/roomOfflineQueue';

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
const gameCard = readFileSync('client/ChatGameCard.tsx', 'utf8');
const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');

describe('round 40 heavy anchor bottom exit', () => {
  it('keeps every rendered row and the newest rows until clear', () => {
    const items = Array.from({ length: 100 }, (_, index) => ({
      key: `k${index}`,
      ids: [`m${index}`],
    }));
    const keyOf = (item: typeof items[number]) => item.key;
    const idsOf = (item: typeof items[number]) => item.ids;
    const rendered = heavyWindowSlice(items, 25, null, keyOf).visible;
    const anchor = heavyBottomExitAnchor(rendered, true, false, keyOf, idsOf);
    expect(anchor?.key).toBe('k75');
    const anchored = heavyWindowSlice(items, 25, anchor!.key, keyOf);
    expect(anchored.visible.map(keyOf)).toEqual(rendered.map(keyOf));
    const arrived = [
      ...items,
      ...Array.from({ length: 30 }, (_, index) => ({
        key: `k${100 + index}`,
        ids: [`m${100 + index}`],
      })),
    ];
    const grown = heavyWindowSlice(arrived, 25, anchor!.key, keyOf);
    expect(grown.visible.slice(0, 25).map(keyOf)).toEqual(rendered.map(keyOf));
    expect(grown.visible).toHaveLength(50);
    expect(grown.hiddenBelow).toBe(5);
    expect(heavyBottomExitAnchor(rendered, false, false, keyOf, idsOf)).toBeNull();
    expect(heavyBottomExitAnchor(rendered, true, true, keyOf, idsOf)).toBeNull();
    const scroll = screen.slice(
      screen.indexOf('if (wasAtBottom && !atBottomRef.current && composerFollowRoomRef.current !== activeRoomId)'),
      screen.indexOf('} else if (!wasAtBottom && atBottomRef.current)'),
    );
    expect(scroll).toContain('heavyBottomExitAnchor(');
    expect(scroll).toContain('displayItemsRef.current');
    expect(scroll).not.toContain('firstViewableHeavyAnchor(');
  });
});

describe('round 40 greek sigma fold', () => {
  it('final sigma and capital sigma fold to one form', () => {
    expect(foldMentionText('Νίκος')).toBe(foldMentionText('ΝΊΚΟΣ'));
    expect(foldMentionText('Σίσυφος')).toBe(foldMentionText('ΣΊΣΥΦΟΣ'));
    const segments = parseRichTextSegments('@ΝΊΚΟΣ hello', ['Νίκος']);
    expect(segments[0]).toEqual({ text: '@ΝΊΚΟΣ', mention: true });
    expect(mentionMemberMatchesQuery(
      { displayName: 'Νίκος' },
      'ΝΊΚΟΣ',
    )).toBe(true);
  });
});

describe('round 40 preview card fragment', () => {
  it('keeps the shared section through loading and open', () => {
    const shared = 'https://example.com/guide#install';
    expect(eligibleChatLinkUrl(shared)).toBe(shared);
    expect(firstChatLinkUrl(`see ${shared} now`)).toBe(shared);
    expect(loadingChatLinkPreview(`see ${shared}`)?.url).toBe(shared);
    expect(linkPreviewOpenUrl(
      { url: 'https://example.com/guide', host: 'example.com' },
      `see ${shared}`,
    )).toBe(shared);
    expect(linkPreviewOpenUrl(
      {
        url: 'https://example.com/guide',
        finalUrl: 'https://example.com/new#top',
        host: 'example.com',
      },
      `see ${shared}`,
    )).toBe('https://example.com/new#top');
    expect(linkPreviewOpenUrl(
      { url: 'https://example.com/guide', host: 'example.com' },
      'see https://other.example/guide#install',
    )).toBe('https://example.com/guide');
    expect(screen).toContain('linkPreviewOpenUrl(preview, message.text)');
  });
});

describe('round 40 music song parser exact shape', () => {
  it('only one slug then the id passes', () => {
    expect(parseSaavnSongId('https://www.jiosaavn.com/song/kesariya/5WXAlhc2'))
      .toBe('5WXAlhc2');
    expect(parseSaavnSongId(
      'Listen https://www.jiosaavn.com/song/kesariya/5WXAlhc2?utm_source=share',
    )).toBe('5WXAlhc2');
    for (const dead of [
      'https://www.jiosaavn.com/song/5WXAlhc2',
      'https://www.jiosaavn.com/song/kesariya/extra/5WXAlhc2',
      'https://user:pass@www.jiosaavn.com/song/kesariya/5WXAlhc2',
      'https://www.jiosaavn.com:8443/song/kesariya/5WXAlhc2',
    ]) {
      expect(parseSaavnSongId(dead), dead).toBeNull();
    }
  });
});

describe('round 40 queue claim race park', () => {
  it('keeps failures and a later park expiry', () => {
    clearAllQueueEntryRetries();
    expect(recordQueueClaimRacePark('fresh', 1000)).toBe(3000);
    expect(queueEntryRetry('fresh')).toEqual({ failures: 0, retryAt: 3000 });
    recordQueueEntryFailure('parked', 8, 90000);
    expect(recordQueueClaimRacePark('parked', 1000)).toBe(90000);
    expect(queueEntryRetry('parked')).toEqual({ failures: 8, retryAt: 90000 });
    expect(screen).toContain('queueClaimRetryTimerRef.current = setTimeout(');
    expect(roomChat).toContain('noteRetry(recordQueueClaimRacePark(entry.clientId));');
  });
});

describe('round 40 media cache identity', () => {
  it('widens identity with an id suffix and keeps legacy files', () => {
    const id = '123e4567-e89b-42d3-a456-426614174000';
    const identity = chatMediaCacheIdentity(id);
    expect(identity).toHaveLength(28);
    expect(identity.endsWith('174000')).toBe(true);
    expect(chatMediaCacheIdentity(`${id}-preview-v4`)).toBe(identity);
    expect(chatMediaCacheIdentity('123e4567-e89b-42d3-a456-426614174001'))
      .not.toBe(identity);

    const identities = chatMediaCacheIdentities(id);
    const legacyOriginal = parseChatMediaCacheFileName(
      `5000-1000-${identities[1]}-original.jpg`,
    );
    const legacyPreview = parseChatMediaCacheFileName(
      `5001-1000-${identities[1]}-preview.jpg`,
    );
    const oldPreview = parseChatMediaCacheFileName(
      `5002-1000-${identities[2]}.jpg`,
    );
    expect(chatMediaCacheFileIsRole(legacyOriginal!, id)).toBe(true);
    expect(chatMediaCacheFileIsRole(legacyPreview!, `${id}-preview-v4`)).toBe(true);
    expect(chatMediaCacheFileIsRole(oldPreview!, `${id}-preview-v4`)).toBe(true);
    expect(chatMediaCacheFileIsPair(legacyOriginal!, `${id}-preview-v4`)).toBe(true);

    const files = [
      { name: `5000-1000-${identities[1]}-original.jpg`, uri: 'file:///legacy.jpg' },
      {
        name: chatMediaCacheFileName(`${id}-preview-v4`, 1000, 5001, 'jpg'),
        uri: 'file:///new-preview.jpg',
      },
      {
        name: chatMediaCacheFileName('other-photo', 1000, 9000, 'jpg'),
        uri: 'file:///other.jpg',
      },
    ];
    expect(findChatMediaCacheFile(files, id)?.uri).toBe('file:///legacy.jpg');
    const prune = chatMediaCacheFilesToPrune(files, 1);
    expect(prune.map(file => file.uri)).toEqual([
      'file:///legacy.jpg',
      'file:///new-preview.jpg',
    ]);
  });
});

describe('round 40 game reopen', () => {
  it('old card never greys while the parent guards repeat taps', () => {
    const reopen = gameCard.slice(gameCard.indexOf('accessibilityLabel="Reopen game invite"'));
    expect(reopen).toContain('onReopen();');
    expect(reopen).not.toContain('setPending(true)');
    expect(screen).toContain('const reopenChatGame = async (message: RoomMessage) => {');
    expect(screen).toContain('gameInFlightRef.current.has(message.id)');
    expect(screen).toContain('onReopen={() => void reopenChatGame(message)}');
  });
});
