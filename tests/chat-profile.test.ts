import { describe, expect, it } from 'vitest';
import { CHAT_PROFILE_TABS, extractRoomLinks, memberDisplayName, roomDisplayTitle, roomLibraryKindForMessage } from '../shared/chatProfile';
import fs from 'node:fs';

describe('chat profile', () => {
  it('uses nickname before the account name', () => {
    expect(memberDisplayName({ userId: '1', displayName: 'Aviral', nickname: 'Bhai' })).toBe('Bhai');
    expect(memberDisplayName({ userId: '1', displayName: 'Aviral', nickname: ' ' })).toBe('Aviral');
  });

  it('uses the other nickname as a direct chat title only', () => {
    const members = [
      { userId: 'me', displayName: 'Me' },
      { userId: 'friend', displayName: 'Friend Name', nickname: 'Bestie' },
    ];
    expect(roomDisplayTitle({ name: 'Friend Name', memberCount: 2, members }, 'me')).toBe('Bestie');
    expect(roomDisplayTitle({ name: 'Gym Group', memberCount: 3, members }, 'me')).toBe('Gym Group');
  });

  it('keeps exactly the approved library tabs', () => {
    expect(CHAT_PROFILE_TABS.map(tab => tab.label)).toEqual(['Documents', 'Images and videos', 'Links']);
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
    for (const label of ['Search', 'Music party', 'Customize', 'Theme and font', 'Nicknames', 'Change group icon']) {
      expect(source).toContain(label);
    }
    expect(source.indexOf('Nicknames')).toBeLessThan(source.indexOf('Change group icon'));
    for (const rejected of ['Disappearing messages', 'Privacy and safety', 'Create a group chat', "Something isn't working", 'Search messages', 'Change chat background', 'Mute notifications']) {
      expect(source).not.toContain(rejected);
    }
  });
});
