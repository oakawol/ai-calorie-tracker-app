import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { floatingChatGlass, floatingChatHeaderClearance, floatingChatHeaderLayout } from '../shared/floatingChatHeader';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const roomProfile = readFileSync('client/RoomProfile.tsx', 'utf8');

describe('floating chat header', () => {
  it('matches the approved preview sizes on a wide phone', () => {
    expect(floatingChatHeaderLayout(420)).toMatchObject({
      backSize: 52,
      avatarSize: 36,
      pillHeight: 84,
      actionSize: 48,
      paddingHorizontal: 16,
      actionGap: 4,
    });
    expect(floatingChatHeaderClearance(420, 47)).toBe(151);
  });

  it('keeps every action available on compact phones and tablets', () => {
    expect(floatingChatHeaderLayout(360)).toMatchObject({ backSize: 42, avatarSize: 34, actionSize: 42 });
    expect(floatingChatHeaderLayout(834)).toMatchObject({ backSize: 52, avatarSize: 36, actionSize: 48 });
    expect(roomChat).not.toContain('{!compactChat && (');
    expect(roomChat).not.toContain('accessibilityLabel="Music party"');
    expect(roomProfile).toContain("label: 'Music party'");
    expect(roomChat).toContain("'Search in chat'");
    expect(roomChat).toContain("'Close search'");
    expect(roomChat).toContain('<MoreHorizontal');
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
    expect(roomChat).toContain('width: 44, height: 44');
    expect(roomChat).toContain("status.kind === 'typing' ? '#4ADE80'");
    expect(floatingChatHeaderLayout(420).statusFontSize).toBe(13.5);
    expect(floatingChatHeaderLayout(390).statusFontSize).toBe(13);
    expect(floatingChatHeaderLayout(360).statusFontSize).toBe(12.5);
    expect(roomChat).not.toContain('adjustsFontSizeToFit minimumFontScale={0.72}');
    expect(roomChat).toContain('styles.onlineDot');
  });
});
