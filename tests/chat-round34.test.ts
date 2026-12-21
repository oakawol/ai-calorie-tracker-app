import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { roomLibraryKindForMessage, roomLibraryLinkEntries } from '../shared/chatProfile';
import { linkPreviewImageVersion } from '../shared/linkPreview';
import { applyMessageToRooms } from '../shared/roomCacheLogic';
import {
  mentionSuggestionNameIsUnique,
  parseRichTextSegments,
  uniqueMentionNames,
} from '../shared/roomChatLogic';
import { parseSaavnSongId } from '../shared/roomMusic';
import {
  SECRET_NOTIFICATION_TEXT,
  SECRET_REVEAL_GRACE_MS,
  hiddenSecretRevealTapState,
  isSecretNotificationData,
  nextSecretRevealTap,
} from '../shared/secretChat';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const profile = readFileSync('client/RoomProfile.tsx', 'utf8');
const roomChatLib = readFileSync('src/lib/roomChat.ts', 'utf8');

describe('round 34 edited link preview image cache', () => {
  it('preview identity changes when the link is edited or refetched', () => {
    const before = linkPreviewImageVersion({ url: 'https://a.example/', finalUrl: 'https://a.example/x', fetchedAt: 1, host: 'a.example' });
    const edited = linkPreviewImageVersion({ url: 'https://b.example/', finalUrl: 'https://b.example/y', fetchedAt: 1, host: 'b.example' });
    const refetched = linkPreviewImageVersion({ url: 'https://a.example/', finalUrl: 'https://a.example/x', fetchedAt: 2, host: 'a.example' });
    expect(edited).not.toBe(before);
    expect(refetched).not.toBe(before);
    expect(linkPreviewImageVersion(null)).toBe('');
  });

  it('cache key and both card effects carry the preview identity', () => {
    expect(roomChatLib).toContain('${kind}:${previewVersion}');
    expect(screen).toContain("roomLinkPreviewImageUri(roomId, message.id, 'image', version)");
    expect(screen).toContain("roomLinkPreviewImageUri(roomId, message.id, 'favicon', version)");
    expect(screen).toContain('previewVersion, roomId, status');
    expect(profile).toContain("roomLinkPreviewImageUri(roomId, message.id, 'image', previewVersion)");
  });
});

describe('round 34 duplicate display name no suggest highlight', () => {
  const members = [
    { userId: 'me', displayName: 'Me' },
    { userId: 'a', displayName: 'Sam' },
    { userId: 'b', displayName: 'sam' },
    { userId: 'c', displayName: 'Jo', nickname: 'Sam' },
    { userId: 'd', displayName: 'Aviral' },
    { userId: 'e', displayName: 'Everyone' },
  ];

  it('shared names and everyone stay out of highlight names', () => {
    expect(uniqueMentionNames(members)).toEqual(['Me', 'Jo', 'Aviral']);
    const segments = parseRichTextSegments('hi @Sam and @Aviral', uniqueMentionNames(members));
    expect(segments.filter(segment => segment.mention).map(segment => segment.text)).toEqual(['@Aviral']);
  });

  it('shared names and everyone are never suggested', () => {
    expect(mentionSuggestionNameIsUnique(members, 'Sam')).toBe(false);
    expect(mentionSuggestionNameIsUnique(members, 'Everyone')).toBe(false);
    expect(mentionSuggestionNameIsUnique(members, 'Aviral')).toBe(true);
    expect(screen).toContain('mentionSuggestionNameIsUnique(activeRoom.members, memberDisplayName(member))');
    expect(screen).toContain('uniqueMentionNames(activeRoom.members)');
  });
});

describe('round 34 links tab second caption finalUrl', () => {
  it('second link lists, preview row opens finalUrl, no duplicate preview row', () => {
    const entries = roomLibraryLinkEntries({
      text: 'see https://example.com and https://second.example/page.',
      linkPreview: { url: 'https://example.com/', finalUrl: 'https://example.com/final' },
    });
    expect(entries).toEqual([
      { url: 'https://example.com/', openUrl: 'https://example.com/final', isPreview: true },
      { url: 'https://second.example/page', openUrl: 'https://second.example/page', isPreview: false },
    ]);
  });

  it('caption links classify into links as well as media', () => {
    expect(roomLibraryKindForMessage({ kind: 'image', text: 'look https://example.com/x' })).toEqual(['media', 'links']);
    expect(roomLibraryKindForMessage({ kind: 'video', text: 'no link' })).toEqual(['media']);
    expect(roomLibraryKindForMessage({ kind: 'image', text: 'look https://example.com/x', deleted: true })).toEqual([]);
  });

  it('profile opens openUrl and preview art only on the preview row', () => {
    expect(profile).toContain('Linking.openURL(item.openUrl)');
    expect(profile).toContain('item.isPreview ? <LinkPreviewThumb');
    expect(profile).toContain('const preview = item.isPreview ? item.message.linkPreview : undefined;');
  });
});

describe('round 34 game start unread', () => {
  const room = {
    id: 'room1', name: 'Room', unread: 3, mentionUnread: 1, lastMessage: null,
    wallpaper: null, icon: null, pinnedMessageIds: [],
  } as never;

  it('own game message never clears unseen unread', () => {
    const own = {
      id: 'g1', roomId: 'room1', userId: 'me', createdAt: 10, kind: 'game', text: 'Game', deleted: false,
    } as never;
    const next = applyMessageToRooms([room], own, 'me', 'room1');
    expect(next[0]).toMatchObject({ unread: 3, mentionUnread: 1 });
    expect((next[0] as unknown as { lastMessage?: { id: string } }).lastMessage?.id).toBe('g1');
  });

  it('seen message from someone else still clears', () => {
    const other = {
      id: 'm1', roomId: 'room1', userId: 'other', createdAt: 10, kind: 'text', text: 'hi', deleted: false,
    } as never;
    expect(applyMessageToRooms([room], other, 'me', 'room1')[0]).toMatchObject({ unread: 0, mentionUnread: 0 });
    expect(screen).toContain('applyMessageToRooms(roomsRef.current, message, me, null)');
  });
});

describe('round 34 music uppercase host exact', () => {
  it('uppercase scheme and host parse, lookalike hosts do not', () => {
    expect(parseSaavnSongId('HTTPS://WWW.JIOSAAVN.COM/song/name/AbCd1234')).toBe('AbCd1234');
    expect(parseSaavnSongId('www.jiosaavn.com/song/name/AbCd1234')).toBe('AbCd1234');
    expect(parseSaavnSongId('https://music.saavn.com/song/name/AbCd1234')).toBe('AbCd1234');
    expect(parseSaavnSongId('https://eviljiosaavn.com/song/name/AbCd1234')).toBeNull();
    expect(parseSaavnSongId('https://fake-saavn.com/song/name/AbCd1234')).toBeNull();
    expect(parseSaavnSongId('https://jiosaavn.com.evil.example/song/name/AbCd1234')).toBeNull();
  });
});

describe('round 34 secret exact', () => {
  it('Check your steps, Home tap data, 3 taps, further taps keep, 10 minutes', () => {
    expect(SECRET_NOTIFICATION_TEXT).toBe('Check your steps.');
    expect(SECRET_REVEAL_GRACE_MS).toBe(10 * 60 * 1000);
    expect(isSecretNotificationData({ secret: 'true' })).toBe(true);
    let state = hiddenSecretRevealTapState();
    state = nextSecretRevealTap(state, 1000);
    expect(state.revealed).toBe(false);
    state = nextSecretRevealTap(state, 1200);
    expect(state.revealed).toBe(false);
    state = nextSecretRevealTap(state, 1400);
    expect(state.revealed).toBe(true);
    for (const at of [2000, 3000, 4000, 5000]) {
      state = nextSecretRevealTap(state, at);
      expect(state.revealed).toBe(true);
    }
  });
});
