import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { headerPresenceStatus } from '../shared/presenceStatus';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const profile = readFileSync('client/RoomProfile.tsx', 'utf8');
const music = readFileSync('client/RoomMusicParty.tsx', 'utf8');
const game = readFileSync('client/ChatGameCard.tsx', 'utf8');
const bridge = readFileSync('client/ChatNotificationBridge.tsx', 'utf8');
const cache = readFileSync('src/lib/roomCache.ts', 'utf8');

describe('round eight room field revisions', () => {
  it('stamps pin mute silent nickname members and existence', () => {
    expect(screen).toContain('localRoomFieldRef');
    expect(screen).toContain('localRoomExistenceRef');
    expect(screen).toContain("fieldRevision: 'pending'");
    expect(screen).toContain('confirmRoomFields');
    expect(screen).toContain("'pinned', 'muted', 'mentionNotifications', 'silentSend', 'secret', 'members'");
  });

  it('merges snapshot fields only and rolls back fields only', () => {
    expect(screen).toContain("mergeRoomSnapshotFields(item, result.room, ['muted', 'mentionNotifications'])");
    expect(screen).toContain("mergeRoomSnapshotFields(room, result.room, [field])");
    expect(screen).toContain("mergeRoomSnapshotFields(room, result.room, ['wallpaper'])");
    expect(screen).toContain("mergeRoomSnapshotFields(item, { ...room, members }, ['members', 'memberCount'])");
    expect(screen).not.toContain('applyRooms(previous, undefined, { captured })');
  });

  it('guards pin banner by account room and sequence', () => {
    expect(screen).toContain('pinSeqRef.current !== seq || activeRoomRef.current !== roomId');
    expect(screen).toContain('const optimisticPinned = previousPinned.filter(id => id !== pinnedId);');
  });
});

describe('round eight social and profile', () => {
  it('orders social rooms and searches the visible preview', () => {
    expect(screen).toContain('const aAt = a.lastMessage?.createdAt ?? a.createdAt;');
    expect(screen).toContain('previewText(room.lastMessage, me, room.memberCount, room.members)');
    expect(screen).toContain('const albumTotal = mixed ? sorted.length : Math.max(sorted.length');
    expect(screen).toContain('Unread rooms ${unreadRoomCount}');
    expect(screen).not.toContain("<Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '900' }}>1</Text>");
  });

  it('refreshes library with sequence and retry and normalized nickname drafts', () => {
    expect(profile).toContain('libraryRevision');
    expect(profile).toContain('void loadLibrary(kind, true, true)');
    expect(profile).toContain('normalizeNickname');
    expect(profile).toContain('nicknameBaseRef');
    expect(profile).toContain('openingDocumentRef');
    expect(screen).toContain('libraryRevision={libraryRevision}');
  });

  it('counts other online members in a group', () => {
    const status = headerPresenceStatus({
      members: [
        { userId: 'me', online: true },
        { userId: 'a', online: true },
        { userId: 'b', online: false },
      ],
      memberCount: 3,
      me: 'me',
    });
    expect(status.label).toBe('3 members · 1 other online');
  });
});

describe('round eight music game bridge cache and busy guards', () => {
  it('fixes music count label reset and decline joined state', () => {
    expect(music).toContain('queue.length - (currentSong ? 1 : 0)');
    expect(music).toContain('Reset queue');
    expect(music).toContain("setDismissed(true); setJoinedScope(null);");
    expect(music).toContain('disabled={controlBusy}');
  });

  it('refreshes game expiry names and reopen actions', () => {
    expect(game).toContain('isChatGameInviteExpired(game, now)');
    expect(game).toContain('namesByUserId');
    expect(game).toContain('Reopen invite');
    expect(game).not.toContain('Accept invite');
    expect(screen).toContain('namesByUserId={Object.fromEntries(room.members.map');
  });

  it('uses live mute state and the DM title in banners', () => {
    expect(bridge).toContain('const lookupRooms = async () => {');
    expect(bridge).toContain('setSocialUnread(socialUnreadTotal(result.rooms), revision, secretUnreadCount(result.rooms));');
    expect(bridge).not.toContain('roomLookupAt');
    expect(bridge).toContain('roomDisplayTitle(room, me)');
  });

  it('serializes room cache work by generation', () => {
    expect(cache).toContain('generationByUser');
    expect(cache).toContain('operationByUser');
    expect(cache).toContain('generationByUser.set(userId, generationFor(userId) + 1);');
  });

  it('guards document download once and shows busy actions', () => {
    expect(screen).toContain('downloadBusyRef');
    expect(screen).toContain('disabled={busy}');
    expect(profile).toContain('disabled={!!openingDocument}');
  });
});
