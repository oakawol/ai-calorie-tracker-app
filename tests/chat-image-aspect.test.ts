import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chatImageBubbleSize } from '../shared/roomImage';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('chat image aspect', () => {
  it('keeps a wide screenshot wide instead of square cropped', () => {
    expect(chatImageBubbleSize(1920, 1200)).toEqual({ width: 264, height: 165 });
    expect(chatImageBubbleSize(2400, 1080)).toEqual({ width: 264, height: 119 });
  });

  it('caps tall photos by height', () => {
    expect(chatImageBubbleSize(1080, 1920)).toEqual({ width: 186, height: 330 });
  });

  it('keeps exact aspect for tall screenshots and extreme shapes with no side gaps', () => {
    expect(chatImageBubbleSize(1179, 2556)).toEqual({ width: 152, height: 330 });
    expect(chatImageBubbleSize(4000, 500)).toEqual({ width: 264, height: 33 });
    expect(chatImageBubbleSize(500, 4000)).toEqual({ width: 41, height: 330 });
    expect(chatImageBubbleSize(undefined, undefined)).toEqual({ width: 236, height: 236 });
    expect(chatImageBubbleSize(0, 100)).toEqual({ width: 236, height: 236 });
  });

  it('bubble uses real dimensions contain and album tiles stay cover', () => {
    expect(screen).toContain('chatImageBubbleSize(message.width ?? probedSize?.width, message.height ?? probedSize?.height)');
    expect(screen).toContain('Image.getSize(uri');
    const bubble = screen.slice(screen.indexOf('function ImageBubble'), screen.indexOf('function AlbumTile'));
    expect(bubble).toContain('resizeMode="contain"');
    expect(bubble).toContain('aspectRatio: bubbleSize.width / bubbleSize.height');
    expect(bubble).not.toContain('resizeMode="cover"');
    expect(bubble).not.toContain('styles.imageBox');
    const album = screen.slice(screen.indexOf('function AlbumTile'), screen.indexOf('function AlbumBubble'));
    expect(album).toContain('resizeMode="cover"');
  });
});
