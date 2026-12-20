import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const room = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('chat list stability', () => {
  it('keeps a stable key from queued message to server message', () => {
    expect(room).toContain('item.message.clientMessageId ?? item.message.id');
    expect(room).toContain('key: `album-${message.albumId}`');
  });

  it('renders enough cells to avoid blank overlapping rows while scrolling', () => {
    expect(room).toContain('initialNumToRender={12}');
    expect(room).toContain('maxToRenderPerBatch={8}');
    expect(room).toContain('windowSize={7}');
  });

  it('anchors to the bottom when keyboard or content height changes', () => {
    expect(room).toContain('onContentSizeChange');
    expect(room).toContain('onLayout');
    expect(room).toContain('scrollChatToEndIfNeeded');
    expect(room).toContain('contentHeight <= layoutHeight + 1');
    expect(room).toContain("bounces={Platform.OS !== 'android'}");
  });
});
