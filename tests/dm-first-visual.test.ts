import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHAT_PROFILE_TABS } from '../shared/chatProfile';
import { contrastRatio, dmChatTheme } from '../shared/chatContrast';

const screen = fs.readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const profile = fs.readFileSync('client/RoomProfile.tsx', 'utf8');

describe('DM-first chat presentation', () => {
  it('keeps the real code and creation paths behind the new labels', () => {
    expect(screen).toContain('>Chats</Text>');
    expect(screen).toContain('>Enter code</Text>');
    expect(screen).toContain('>New chat</Text>');
    expect(screen).toContain('placeholder="Search chats or people"');
    expect(screen).toContain('onPress={() => setShowJoin(true)}');
    expect(screen).toContain('onPress={() => setShowCreate(true)}');
    expect(screen).toContain('await createRoom(newRoomName.trim()');
    expect(screen).toContain('await joinRoom(joinCode,');
  });
  it('keeps shared chats filtering and the secret reveal gesture on the same id', () => {
    expect(screen).toContain("{ id: 'groups', label: 'Shared chats' }");
    expect(screen).toContain("if (tab.id === 'groups')");
    expect(screen).toContain('nextSecretRevealTap(secretTapRef.current, Date.now())');
    expect(screen).toContain("setRoomFilter('groups')");
    expect(screen).toContain("roomFilter === 'groups' && Math.max(room.memberCount, room.members.length) <= 2");
  });
  it('places actual chats above the Coach card without leaking it into secret mode', () => {
    const list = screen.slice(screen.indexOf('data={visibleRooms}'), screen.indexOf('renderItem={renderSocialItem}'));
    expect(list).toContain('ListFooterComponent={!secretRevealed ? (');
    expect(list).toContain('openAiCoach()');
    expect(list).toContain('openAiCoach(chip.prompt)');
    for (const action of ['Protein', 'Water', 'Walk']) expect(list).toContain(`label: '${action}'`);
  });
  it('keeps real profile actions and media/document/link loaders', () => {
    expect(CHAT_PROFILE_TABS.map(t => t.id)).toEqual(['documents', 'media', 'links']);
    expect(CHAT_PROFILE_TABS.map(t => t.label)).toEqual(['Documents', 'Media', 'Links']);
    expect(profile).toContain('onPress={onCopyInvite}');
    expect(profile).toContain('action: onMusic');
    expect(profile).toContain('action: onSearch');
    expect(profile).toContain('onPress={onCustomize}');
    expect(profile).toContain('onPress={() => setShowNicknames(true)}');
    expect(profile).toContain('onPress={() => selectTab(item.id)}');
    for (const kind of ['media', 'documents', 'links']) {
      expect(profile).toContain(`onEndReached={() => void loadLibrary('${kind}')}`);
    }
  });
  it('uses a readable Apple-blue selected control in both themes', () => {
    for (const scheme of ['dark', 'light']) {
      const dm = dmChatTheme(scheme);
      expect(contrastRatio(dm.accentText, dm.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(dm.text, dm.surfaceStrong)).toBeGreaterThanOrEqual(4.5);
    }
    expect(profile).toContain("backgroundColor: selected ? dm.accent : 'transparent'");
  });
});


it('keeps the actual photo unadorned and clears previous contact overlays on room reopen', () => {
  expect(profile).not.toContain("borderColor: '#FF8A3D'");
  const open = screen.slice(screen.indexOf('const openRoom = useCallback'), screen.indexOf('// Layout effect so old account rooms'));
  expect(open).toContain('profileHandoffRef.current = null;');
  expect(open).toContain('setShowMembers(false);');
  expect(open).toContain('setPfpView(null);');
});
