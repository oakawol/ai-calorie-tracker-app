import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { directChatPeer, floatingChatGlass, floatingChatHeaderClearance, floatingChatHeaderLayout } from '../shared/floatingChatHeader';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const roomProfile = readFileSync('client/RoomProfile.tsx', 'utf8');

describe('floating chat header', () => {
  it('matches the approved preview sizes on a wide phone', () => {
    expect(floatingChatHeaderLayout(420)).toMatchObject({
      backSize: 44,
      avatarSize: 34,
      pillHeight: 74,
      actionSize: 44,
      paddingHorizontal: 16,
      actionGap: 4,
    });
    expect(floatingChatHeaderClearance(420, 47)).toBe(131);
  });

  it('keeps every action available on compact phones and tablets', () => {
    expect(floatingChatHeaderLayout(360)).toMatchObject({ backSize: 44, avatarSize: 32, actionSize: 44 });
    expect(floatingChatHeaderLayout(834)).toMatchObject({ backSize: 44, avatarSize: 34, actionSize: 44 });
    expect(roomChat).not.toContain('{!compactChat && (');
    expect(roomChat).not.toContain('accessibilityLabel="Music party"');
    expect(roomProfile).toContain("label: 'Music party'");
    expect(roomProfile).toContain("label: 'Search', icon: Search, action: onSearch");
    expect(roomChat).toContain('onSearch={() => handoffRoomProfile(() => setShowRoomSearch(true))}');
    expect(roomChat).not.toContain("accessibilityLabel={showRoomSearch ? 'Close search' : 'Search in chat'}");
    expect(roomChat).toContain('accessibilityLabel="Close search"');
    expect(roomChat).toContain('<MoreHorizontal');
  });

  it('keeps symmetric action columns and status below the avatar/name stack at phone and tablet widths', () => {
    for (const width of [320, 360, 390, 420, 834]) {
      const layout = floatingChatHeaderLayout(width);
      const center = width - 2 * (layout.paddingHorizontal + layout.sideWidth);
      expect(center).toBeGreaterThanOrEqual(120);
      expect(layout.sideWidth).toBe(layout.actionSize);
      expect(layout.actionSize).toBeGreaterThanOrEqual(44);
      expect(layout.pillHeight - layout.avatarSize - layout.namePillHeight).toBeGreaterThanOrEqual(18);
      expect(layout.actionTop + layout.actionSize / 2).toBe(layout.pillHeight / 2);
    }
  });

  it('selects the real peer, never the local user, even when a room icon exists', () => {
    const me = { userId: 'my-id', avatarId: 'my-avatar' };
    const peer = { userId: 'peer-id', avatarId: 'peer-avatar' };
    const room = { memberCount: 2, members: [me, peer], icon: { kind: 'photo' } };
    expect(directChatPeer(room, me.userId)).toBe(peer);
    expect(directChatPeer({ ...room, members: [peer, me] }, me.userId)).toBe(peer);
    expect(directChatPeer({ ...room, memberCount: 3 }, me.userId)).toBeUndefined();
    expect(directChatPeer({ ...room, members: [me] }, me.userId)).toBeUndefined();
    expect(directChatPeer(room, '')).toBeUndefined();
    expect(roomChat).toContain('<RoomPeerAvatar room={activeRoom} me={me} size={floatingHeader.avatarSize} />');
    expect(roomChat).toContain('if (headerPeer) setPfpView({ name: memberDisplayName(headerPeer)');
    expect(roomChat).not.toContain("activeRoom.icon?.kind === 'photo'");
  });

  it('uses solid neutral default chrome and preserves explicit wallpaper glass', () => {
    expect(floatingChatGlass(true, false).circle).toBe('#1B1B1B');
    expect(floatingChatGlass(true, false, true).circle).toBe('rgba(255,255,255,0.08)');
    expect(floatingChatGlass(false, false).circle).toBe('#F4F4F6');
    expect(floatingChatGlass(false, false, true).circle).toBe('rgba(255,255,255,0.68)');
    expect(floatingChatGlass(false, true).text).toBe('#FFFFFF');
    expect(roomChat).toContain("backgroundColor: 'transparent'");
    expect(roomChat).toContain('styles.floatingNamePill');
    expect(roomChat).toContain('floatingGlass.composer');
  });

  it('keeps messages below visible chrome and clears the unread divider', () => {
    expect(roomChat).toContain("roomHeader: { position: 'absolute'");
    expect(roomChat).toContain('const normalChatTopClearance = floatingHeaderClearance');
    expect(roomChat).toContain('paddingTop: 8, paddingBottom: chatListBottomPadding');
    expect(roomChat).toContain('viewOffset: 8');
    expect(roomChat).toContain('marginTop: chatTopClearance');
    expect(roomChat).toContain('backgroundColor: headerBackground');
  });

  it('keeps right actions accessible during typing or recording presence', () => {
    expect(roomChat).not.toContain('hideHeaderPresenceActions');
    expect(roomChat).toContain('width: floatingHeader.actionSize, height: floatingHeader.actionSize');
    expect(roomChat).not.toContain("status.kind === 'typing' ? '#4ADE80'");
    expect(roomChat).toContain("status.kind === 'recording' ? '#FF6B6B' : floatingGlass.muted");
    expect(floatingChatHeaderLayout(420).statusFontSize).toBe(11);
    expect(floatingChatHeaderLayout(390).statusFontSize).toBe(11);
    expect(floatingChatHeaderLayout(360).statusFontSize).toBe(10.5);
    expect(roomChat).not.toContain('adjustsFontSizeToFit minimumFontScale={0.72}');
    expect(roomChat).toContain('styles.onlineDot');
  });
});
