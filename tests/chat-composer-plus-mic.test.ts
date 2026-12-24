import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('chat composer plus and mic', () => {
  it('keeps only plus and mic visible beside the input', () => {
    const composer = roomChat.slice(roomChat.indexOf('const RoomComposer'), roomChat.indexOf('function RecordingComposer'));
    expect(composer).toContain("'Add to chat'");
    expect(composer).toContain('accessibilityLabel="Record voice note"');
    expect(composer).toContain('accessibilityLabel="Send message"');
    expect(composer).not.toContain('<Camera');
    expect(composer).not.toContain('<ImageIcon');
    expect(composer).not.toContain('<Smile');
    expect(composer).toContain("outputRange: ['0deg', '45deg']");
  });

  it('opens one floating glass popover with only the approved actions', () => {
    for (const label of ['Media', 'Documents', 'Camera', 'Steps', 'Games']) {
      expect(roomChat).toContain(`label: '${label}'`);
    }
    for (const label of ['Photos', 'Videos', 'Stickers', 'Emoji', 'Music', 'Location', 'Poll', 'More']) {
      expect(roomChat).not.toContain(`label: '${label}'`);
    }
    expect(roomChat).toContain('Add to chat');
    expect(roomChat).toContain('accessibilityViewIsModal={showAttach}');
    expect(roomChat).toContain('attachmentPopoverLayout(windowWidth, windowHeight, insets.top, composerBottomTarget, attachmentAnchorHeight)');
    expect(roomChat).toContain("sendGalleryMedia(['images', 'videos'])");
    expect(roomChat).not.toContain("sendGalleryMedia(['images'])");
    expect(roomChat).not.toContain("sendGalleryMedia(['videos'])");
    expect(roomChat).toContain('sendDocument()');
    expect(roomChat).toContain('setShowCamera(true)');
    expect(roomChat).toContain('onPress: () => void sendSteps()');
  });

  it('uses layered translucent glass with spring rise and reduced motion fade', () => {
    expect(roomChat).toContain("backgroundColor: colorScheme === 'light' ? 'rgba(250,250,252,0.96)' : 'rgba(30,30,33,0.96)'");
    expect(roomChat).toContain('LinearGradient');
    expect(roomChat).toContain('borderRadius: 30');
    expect(roomChat).toContain("minHeight: 48, flexDirection: 'row'");
    expect(roomChat).toContain('Animated.spring(attachAnim');
    expect(roomChat).toContain('reducedMotion');
    expect(roomChat).not.toContain('Send something');
  });

  it('games start real synced invites and stickers send real messages', () => {
    expect(roomChat).toContain('CHAT_GAME_TYPES.map');
    expect(roomChat).toContain('startChatGame(gameType)');
    expect(roomChat).toContain('createRoomGame(roomId, gameType');
    expect(roomChat).not.toContain('Dice roll:');
    expect(roomChat).toContain('sendStickerEmoji');
  });
});
