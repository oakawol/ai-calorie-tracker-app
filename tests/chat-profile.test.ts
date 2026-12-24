import { describe, expect, it } from 'vitest';
import { CHAT_PROFILE_TABS, chatRoomPeer, extractRoomLinks, memberDisplayName, roomDisplayTitle, roomLibraryKindForMessage } from '../shared/chatProfile';
import fs from 'node:fs';

describe('chat profile', () => {
  it('uses nickname before the account name', () => {
    expect(memberDisplayName({ userId: '1', displayName: 'Aviral', nickname: 'Bhai' })).toBe('Bhai');
    expect(memberDisplayName({ userId: '1', displayName: 'Aviral', nickname: ' ' })).toBe('Aviral');
  });

  it('uses actual peer nickname or display name for a direct chat, preserving multi titles', () => {
    const members = [
      { userId: 'me', displayName: 'Me' },
      { userId: 'friend', displayName: 'Friend Name', nickname: 'Bestie' },
    ];
    expect(roomDisplayTitle({ name: 'Old custom title', memberCount: 2, members }, 'me')).toBe('Bestie');
    expect(roomDisplayTitle({ name: 'Old custom title', memberCount: 2, members: [members[0]!, { ...members[1]!, nickname: ' ' }] }, 'me')).toBe('Friend Name');
    expect(roomDisplayTitle({ name: 'Fallback', memberCount: 2, members: [members[0]!] }, 'me')).toBe('Fallback');
    expect(roomDisplayTitle({ name: 'Fallback', memberCount: 2, members }, '')).toBe('Fallback');
    expect(roomDisplayTitle({ name: 'Gym Group', memberCount: 3, members }, 'me')).toBe('Gym Group');
  });

  it('chooses first actual other member in deterministic order, never self or corrupt identities', () => {
    const me = { userId: 'me', displayName: 'Me', avatarId: 'photo:1797350000000' };
    const first = { userId: 'a', displayName: 'First', avatarId: 'photo:1797350000001' };
    const second = { userId: 'b', displayName: 'Second', avatarId: 'photo:1797350000002' };
    const malformed = [null, undefined, { userId: '' }, { userId: 1 }, { userId: ' me ' }, { userId: '   ' }] as unknown as typeof first[];
    expect(chatRoomPeer({ members: [...malformed, me, first, second] }, 'me')).toBe(first);
    expect(chatRoomPeer({ members: [second, me, first] }, 'me')).toBe(second);
    expect(chatRoomPeer({ members: [me, ...malformed] }, 'me')).toBeUndefined();
    expect(chatRoomPeer({ members: null as unknown as typeof first[] }, 'me')).toBeUndefined();
    expect(chatRoomPeer({ members: [me, first] }, '')).toBeUndefined();
    expect(memberDisplayName({ userId: 'a', displayName: 4 as unknown as string, nickname: {} as string })).toBe('Friend');
  });

  it('keeps exactly the approved library tabs', () => {
    expect(CHAT_PROFILE_TABS.map(tab => tab.label)).toEqual(['Documents', 'Media', 'Links']);
  });

  it('categorizes history and hides deleted items', () => {
    expect(roomLibraryKindForMessage({ kind: 'document' })).toEqual(['documents']);
    expect(roomLibraryKindForMessage({ kind: 'image' })).toEqual(['media']);
    expect(roomLibraryKindForMessage({ kind: 'video' })).toEqual(['media']);
    expect(roomLibraryKindForMessage({ kind: 'text', text: 'See https://example.com/a.' })).toEqual(['links']);
    expect(roomLibraryKindForMessage({ kind: 'image', deleted: true })).toEqual([]);
  });

  it('extracts clean unique links', () => {
    expect(extractRoomLinks('https://example.com/a, and https://example.com/a')).toEqual(['https://example.com/a']);
  });

  it('profile source keeps approved rows and drops rejected rows', () => {
    const source = fs.readFileSync('client/RoomProfile.tsx', 'utf8');
    for (const label of ['Search', 'Music party', 'Customize', 'Theme and font', 'Nicknames', 'View profile photo']) {
      expect(source).toContain(label);
    }
    expect(source).not.toContain('Change group icon');
    expect(source).toContain('onViewAvatar?: () => void;');
    for (const rejected of ['Disappearing messages', 'Privacy and safety', 'Create a group chat', "Something isn't working", 'Search messages', 'Change chat background', 'Mute notifications']) {
      expect(source).not.toContain(rejected);
    }
  });
});
