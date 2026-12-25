import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DM_CHAT_DARK, DM_CHAT_LIGHT, contrastRatio, dmChatTheme } from '../shared/chatContrast';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const roomProfile = readFileSync('client/RoomProfile.tsx', 'utf8');

describe('Instagram DM chat polish', () => {
  it('uses pure black and white system themes with neutral own bubbles', () => {
    expect(dmChatTheme('dark')).toBe(DM_CHAT_DARK);
    expect(dmChatTheme('light')).toBe(DM_CHAT_LIGHT);
    expect(DM_CHAT_DARK.bg).toBe('#000000');
    expect(DM_CHAT_LIGHT.bg).toBe('#FFFFFF');
    expect(DM_CHAT_DARK.own).toBe('#0068D9');
    expect(DM_CHAT_LIGHT.own).toBe('#0068D9');
    expect(contrastRatio(DM_CHAT_DARK.ownText, DM_CHAT_DARK.own)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(DM_CHAT_LIGHT.ownText, DM_CHAT_LIGHT.own)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(DM_CHAT_DARK.ownMeta, DM_CHAT_DARK.own)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(DM_CHAT_LIGHT.ownMeta, DM_CHAT_LIGHT.own)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(DM_CHAT_DARK.otherText, DM_CHAT_DARK.other)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(DM_CHAT_LIGHT.otherText, DM_CHAT_LIGHT.other)).toBeGreaterThanOrEqual(4.5);
    expect(roomChat).toContain('dmChatTheme(useColorScheme())');
  });

  it('keeps circular header actions and active status readable', () => {
    expect(roomChat).toContain('styles.headerCircle');
    expect(roomChat).toContain('Active now');
    expect(roomChat).toContain('headerPresenceStatus({');
    expect(roomChat).toContain('backgroundColor: dm.online');
    expect(roomChat).toContain('<ChatWallpaperPicker');
    expect(readFileSync('client/ChatWallpaperPicker.tsx', 'utf8')).toContain('Chat wallpaper');
    expect(roomChat).toContain('Search messages');
    expect(roomChat).not.toContain('accessibilityLabel="Music party"');
    expect(roomProfile).toContain("label: 'Music party'");
  });

  it('uses integrated reply quote strip and bubble free emoji', () => {
    expect(roomChat).toContain('borderLeftWidth: 4');
    expect(roomChat).toContain("message.replyTo.userId === me ? 'You'");
    expect(roomChat).not.toContain("'You replied'");
    expect(roomChat).toContain("bareEmoji ? { paddingHorizontal: 2, paddingVertical: 2, backgroundColor: 'transparent' }");
    expect(roomChat).not.toContain("borderBottomRightRadius: 5");
    expect(roomChat).toContain('<Ban size={15}');
  });

  it('uses profile photos in voice bubbles and full width purple recording', () => {
    expect(roomChat).toContain('localPhotoUri={own ? n.profile.profilePhotoDataUri : undefined}');
    expect(roomChat).toContain('Math.max(210, Math.min(258, windowWidth - 104))');
    expect(roomChat).toContain('normalizeWaveform(message.waveform, 24)');
    expect(roomChat).toContain('stopRecordingToPreview(true)');
    expect(roomChat).toContain('accessibilityLabel="Cancel voice note"');
    expect(roomChat).toContain('accessibilityLabel="Send voice note"');
  });

  it('uses plus and mic composer order', () => {
    const plus = roomChat.indexOf("accessibilityLabel={keyboardDismissOnly ? keyboardDismissLabel ?? 'Hide keyboard to show chat controls' : attachOpen ? 'Close attachments' : 'Add to chat'}");
    const input = roomChat.indexOf('placeholder="Message"');
    const mic = roomChat.indexOf('accessibilityLabel="Record voice note"');
    expect(plus).toBeGreaterThan(-1);
    expect(plus).toBeLessThan(input);
    expect(input).toBeLessThan(mic);
    expect(roomChat).not.toContain('accessibilityLabel="Gallery"');
    expect(roomChat).not.toContain('accessibilityLabel="Stickers and emoji"');
    expect(roomChat).not.toContain('accessibilityLabel="More attachments"');
    expect(roomChat).not.toContain('accessibilityLabel="Paste message"');
  });
});
