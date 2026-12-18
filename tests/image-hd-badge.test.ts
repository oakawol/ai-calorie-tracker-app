import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('chat image HD badge', () => {
  it('shows one HD badge without size inside chat', () => {
    expect(roomChat).toContain("isHdRoomImage(message) && !sticker");
    expect(roomChat).toContain("right: 8, bottom: 8");
    expect(roomChat).not.toContain('roomImageSizeLabel(message.bytes)');
    expect(roomChat.match(/>HD<\/Text>/g)).toHaveLength(2);
  });

  it('keeps stickers bare and videos to play plus duration', () => {
    expect(roomChat).toContain("resizeMode={sticker ? 'contain' : 'cover'}");
    expect(roomChat).toContain('{durationLabel(message.durationMs)}');
    expect(roomChat).not.toContain('sizeMb');
  });

  it('shows reply box arrows and save only in full screen', () => {
    expect(roomChat.slice(roomChat.indexOf('<Modal visible={!!fullImage}'))).not.toContain('Original quality');
    expect(roomChat).not.toContain('roomImageFullLabel(fullImage.message)');
    expect(roomChat).toContain("'Reply to this photo'");
    expect(roomChat).toContain('accessibilityLabel="Previous photo"');
    expect(roomChat).toContain('accessibilityLabel="Next photo"');
    expect(roomChat).toContain('Save photo to Gallery');
    expect(roomChat).toContain('onPress={saveFullImage}');
    expect(roomChat).toContain('Close full screen photo');
  });
});
