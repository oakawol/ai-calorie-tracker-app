import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { directChatPeer, floatingChatGlass, floatingChatHeaderClearance, floatingChatHeaderLayout } from '../shared/floatingChatHeader';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const roomProfile = readFileSync('client/RoomProfile.tsx', 'utf8');

describe('floating chat header', () => {
  it('matches the approved preview sizes on a wide phone', () => {
    expect(floatingChatHeaderLayout(420)).toMatchObject({
      backSize: 46,
      avatarSize: 60,
      pillHeight: 112,
      actionSize: 46,
      paddingHorizontal: 16,
      actionGap: 4,
    });
    expect(floatingChatHeaderClearance(420, 47)).toBe(179);
  });

  it('keeps every action available on compact phones and tablets', () => {
    expect(floatingChatHeaderLayout(360)).toMatchObject({ backSize: 44, avatarSize: 58, actionSize: 44 });
    expect(floatingChatHeaderLayout(834)).toMatchObject({ backSize: 46, avatarSize: 60, actionSize: 46 });
    expect(roomChat).not.toContain('{!compactChat && (');
    expect(roomChat).not.toContain('accessibilityLabel="Music party"');
    expect(roomProfile).toContain("label: 'Music party'");
    expect(roomChat).toContain("'Search in chat'");
    expect(roomChat).toContain("'Close search'");
    expect(roomChat).toContain('<MoreHorizontal');
  });

  it('keeps symmetric action columns and status below the avatar/name stack at phone and tablet widths', () => {
    for (const width of [320, 360, 390, 420, 834]) {
      const layout = floatingChatHeaderLayout(width);
      const center = width - 2 * (layout.paddingHorizontal + layout.sideWidth);
      expect(center).toBeGreaterThanOrEqual(120);
      expect(layout.sideWidth).toBe(2 * layout.actionSize + layout.actionGap);
      expect(layout.actionSize).toBeGreaterThanOrEqual(44);
      expect(layout.pillHeight - layout.avatarSize - layout.namePillHeight).toBeGreaterThanOrEqual(24);
      expect(layout.actionTop + layout.actionSize / 2).toBe(layout.avatarSize / 2);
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
    expect(roomChat).toContain('<ProfileAvatar name={memberDisplayName(headerPeer)} userId={headerPeer.userId} avatarRef={headerPeer.avatarId}');
    expect(roomChat).toContain('if (headerPeer) setPfpView({ name: memberDisplayName(headerPeer)');
    expect(roomChat).toContain("else if (activeRoom.icon?.kind === 'photo') setPfpView");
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
    expect(roomChat).toContain('const chatTopClearance = floatingHeaderClearance');
    expect(roomChat).toContain('paddingTop: 8, paddingBottom: keyboardOpen && !roomUploadBarVisible ? 12 : 76');
    expect(roomChat).toContain('viewOffset: 8');
    expect(roomChat).toContain('marginTop: loading && !messages.length ? 0 : chatTopClearance');
    expect(roomChat).toContain('backgroundColor: headerBackground');
  });

  it('keeps right actions accessible during typing or recording presence', () => {
    expect(roomChat).not.toContain('hideHeaderPresenceActions');
    expect(roomChat).toContain('width: floatingHeader.actionSize, height: floatingHeader.actionSize');
    expect(roomChat).toContain("status.kind === 'typing' ? '#4ADE80'");
    expect(floatingChatHeaderLayout(420).statusFontSize).toBe(13.5);
    expect(floatingChatHeaderLayout(390).statusFontSize).toBe(13);
    expect(floatingChatHeaderLayout(360).statusFontSize).toBe(12.5);
    expect(roomChat).not.toContain('adjustsFontSizeToFit minimumFontScale={0.72}');
    expect(roomChat).toContain('styles.onlineDot');
  });
});
