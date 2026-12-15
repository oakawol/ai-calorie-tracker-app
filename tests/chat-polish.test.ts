import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('chat screenshot polish', () => {
  it('keeps the room header readable by moving secondary actions into options', () => {
    expect(roomChat).toContain('seen today ${time}');
    expect(roomChat).toContain('lastSeenLabel(other?.lastSeenAt, compactChat)');
    expect(roomChat).toContain('adjustsFontSizeToFit minimumFontScale={0.82}');
    expect(roomChat).not.toContain('accessibilityLabel="Copy room invite code"');
    expect(roomChat).toContain('Chat background badlo');
  });

  it('uses profile photos in compact voice bubbles', () => {
    expect(roomChat).toContain('localPhotoUri={own ? n.profile.profilePhotoDataUri : undefined}');
    expect(roomChat).toContain('Math.max(196, Math.min(230, windowWidth - 118))');
    expect(roomChat).toContain('normalizeWaveform(message.waveform, 24)');
    expect(roomChat).not.toContain('width: 238');
  });

  it('keeps deleted system emoji and composer spacing compact', () => {
    expect(roomChat).toContain('<Ban size={15}');
    expect(roomChat).not.toContain('🚫 Ye message delete ho gaya');
    expect(roomChat).toContain("maxWidth: '88%'");
    expect(roomChat).toContain('emojiCount === 3 ? 40');
    expect(roomChat).not.toContain('accessibilityLabel="Paste message"');
    expect(roomChat).toContain('composerIcon: { width: 36, height: 42 }');
  });
});
