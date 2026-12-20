import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const room = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('chat list stability', () => {
  it('keeps a stable key from queued message to server message', () => {
    expect(room).toContain('item.message.clientMessageId ?? item.message.id');
    expect(room).toContain('key: `album-${message.albumId}`');
  });

  it('renders enough cells to avoid blank overlapping rows while scrolling', () => {
    // iOS keeps the wide window; Android uses the audit tuning shared
    // with the room list (6 initial, batch 4, window 3, 32ms cells).
    expect(room).toContain("initialNumToRender={Platform.OS === 'android' ? 6 : 12}");
    expect(room).toContain("maxToRenderPerBatch={Platform.OS === 'android' ? 4 : 8}");
    expect(room).toContain("windowSize={Platform.OS === 'android' ? 3 : 7}");
    expect(room).toContain("updateCellsBatchingPeriod={Platform.OS === 'android' ? 32 : 16}");
  });

  it('opens at the newest message and repeats while Android settles', () => {
    expect(room).toContain('Chat always opens at the newest message');
    expect(room).toContain('[0, 90, 240, 480]');
    expect(room).toContain('openingSettleUntilRef');
    expect(room).not.toContain('Unread chats land on the New messages divider');
  });

  it('anchors to the bottom when keyboard or content height changes', () => {
    expect(room).toContain('onContentSizeChange');
    expect(room).toContain('onLayout');
    expect(room).toContain('scrollChatToEndIfNeeded');
    expect(room).toContain('contentHeight <= layoutHeight + 1');
    expect(room).toContain("bounces={Platform.OS !== 'android'}");
  });
});
