import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(`${process.cwd()}/${path}`, 'utf8');

describe('OTA optimizations', () => {
  it('chat row memo rerenders only the changed row', () => {
    const roomChat = read('client/screens/RoomChatScreen.tsx');
    expect(roomChat).toContain('function chatItemEqual');
    expect(roomChat).toContain('prev.contextKey === next.contextKey && prev.fresh === next.fresh');
    expect(roomChat).toContain('prev.highlighted === next.highlighted && prev.expanded === next.expanded');
    expect(roomChat).toContain('prev.gameBusy === next.gameBusy && chatItemEqual(prev.item, next.item)');
    expect(roomChat).toContain('renderRowRef.current(item)');
  });

  it('server chat thumbnail is 720px', () => {
    const server = read('server/calorie-api/server.mjs');
    expect(server).toContain("scale=w='min(720,iw)':h='min(720,ih)'");
  });

  it('prefetch only visible photos', () => {
    const roomChat = read('client/screens/RoomChatScreen.tsx');
    expect(roomChat).toContain('primeRoomMediaCache(activeRoomId, messages.slice(-8))');
    expect(roomChat).toContain('primeRoomMediaCache(roomId, viewableMessages, { media: false })');
  });

  it('wallpaper animation pauses during scroll', () => {
    const roomChat = read('client/screens/RoomChatScreen.tsx');
    const wallpaper = read('client/AnimatedChatWallpaper.tsx');
    expect(roomChat).toContain('paused={heavyChat || chatScrolling || showWallpaper || roomWallpaperPreference?.animation === false}');
    expect(roomChat).toContain('onMomentumScrollBegin={() => {');
    expect(roomChat).toContain('onMomentumScrollEnd={() => {');
    expect(wallpaper).toContain('paused || !focused || !appActive');
  });

  it('list batch tuning for cheap Android', () => {
    const roomChat = read('client/screens/RoomChatScreen.tsx');
    expect(roomChat).toContain("maxToRenderPerBatch={Platform.OS === 'android' ? 8 : 8}");
    expect(roomChat).toContain("maxToRenderPerBatch={Platform.OS === 'android' ? 4 : 6}");
  });
});
