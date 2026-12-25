import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  chatMediaCacheAccountFolder,
  chatMediaCacheFileName,
  chatMediaCacheFilesToPrune,
  chatMediaCacheRoomFolder,
  chatMediaCacheSizeLabel,
  findChatMediaCacheFile,
  selectChatMediaCacheWindow,
} from '../shared/chatMediaCacheLogic';

const read = (path: string) => readFileSync(path, 'utf8');

describe('chat media phone cache', () => {
  it('selects the last ten photos and last ten videos per chat', () => {
    const messages = [
      ...Array.from({ length: 14 }, (_, index) => ({
        id: `photo-${index}`,
        kind: 'image',
        createdAt: 1000 + index,
      })),
      ...Array.from({ length: 13 }, (_, index) => ({
        id: `video-${index}`,
        kind: 'video',
        createdAt: 2000 + index,
        mediaStatus: 'ready',
      })),
      { id: 'text-new', kind: 'text', createdAt: 9999 },
      { id: 'photo-deleted', kind: 'image', createdAt: 9998, deleted: true },
      { id: 'video-processing', kind: 'video', createdAt: 9997, mediaStatus: 'processing' },
    ];
    const selected = selectChatMediaCacheWindow(messages);
    expect(selected.filter(message => message.kind === 'image')).toHaveLength(10);
    expect(selected.filter(message => message.kind === 'video')).toHaveLength(10);
    expect(selected.map(message => message.id)).toContain('photo-13');
    expect(selected.map(message => message.id)).not.toContain('photo-3');
    expect(selected.map(message => message.id)).toContain('video-12');
    expect(selected.map(message => message.id)).not.toContain('video-2');
  });

  it('replaces the least recently used saved item', () => {
    const files = Array.from({ length: 11 }, (_, index) => ({
      name: chatMediaCacheFileName(`message-${index}`, 1000 + index, 5000 + index, 'jpg'),
      uri: `file:///message-${index}.jpg`,
    }));
    const prune = chatMediaCacheFilesToPrune(files);
    expect(prune).toHaveLength(1);
    expect(prune[0]?.uri).toBe('file:///message-0.jpg');
    expect(findChatMediaCacheFile(files, 'message-10')?.uri).toBe('file:///message-10.jpg');
  });

  it('scopes folders to account and room without raw ids', () => {
    expect(chatMediaCacheAccountFolder('user one')).not.toBe(chatMediaCacheAccountFolder('user two'));
    expect(chatMediaCacheRoomFolder('room one')).not.toBe(chatMediaCacheRoomFolder('room two'));
    expect(chatMediaCacheAccountFolder('user one')).toMatch(/^account-[a-z0-9]+$/);
    expect(chatMediaCacheRoomFolder('room one')).toMatch(/^room-[a-z0-9]+$/);
    expect(chatMediaCacheSizeLabel(214 * 1024 * 1024)).toBe('214.0 MB');
  });

  it('stores originals and thumbnails in private phone storage', () => {
    const cache = read('src/lib/chatMediaCache.ts');
    const roomChat = read('src/lib/roomChat.ts');
    expect(cache).toContain("new Directory(Paths.document, 'chat-media-cache'");
    expect(cache).toContain('cachedChatMediaUriSync');
    expect(cache).toContain('cachedChatMediaThumbUriSync');
    expect(cache).toContain('chatMediaCacheFilesToPrune');
    expect(cache).toContain('const limit = thumb ? 200 : 30;');
    expect(cache).toContain('Never rename on touch');
    expect(cache).toContain('clearChatMediaRoomCache');
    expect(roomChat).toContain('primeRoomMediaCacheFromLibrary');
    expect(roomChat).toContain('loadCachedChatMediaThumb');
    expect(roomChat).toContain('roomVideoFileUri');
    expect(roomChat).not.toContain('Paths.cache, `room-image-');
  });

  it('renders saved media first and primes each opened chat', () => {
    const screen = read('client/screens/RoomChatScreen.tsx');
    const profile = read('client/RoomProfile.tsx');
    const modal = read('client/RoomVideoModal.tsx');
    expect(screen).toContain('roomMediaThumbCachedUriSync(roomId, message)');
    expect(screen).toContain('primeRoomMediaCache(activeRoomId, messages.slice(-8))');
    expect(screen).toContain('primeRoomMediaCacheFromLibrary(room.id, () =>');
    expect(screen).toContain('roomMediaThumbCachedUriSync(roomId, message)');
    expect(screen).toContain('roomImageFileInfo(roomId, message, refresh)');
    expect(profile).toContain('roomMediaThumbCachedUriSync(roomId, message)');
    expect(modal).toContain('roomMediaCachedUriSync(roomId, message)');
    expect(modal).toContain('roomVideoSource(roomId, message.id, message)');
  });

  it('keeps a photo burst light and replies to the open photo', () => {
    const screen = read('client/screens/RoomChatScreen.tsx');
    const roomChat = read('src/lib/roomChat.ts');
    expect(screen).toContain('primeRoomMediaCache(event.roomId, [event.message], { media: false })');
    expect(screen).not.toContain('.catch(() => roomImageFileUri(roomId, message))');
    expect(screen).toContain('cachePolicy="memory-disk"');
    expect(roomChat).toContain('THUMB_DOWNLOAD_LIMIT = 2');
    expect(roomChat).toContain("!keep.has(queued.message.id)");
    expect(screen).toContain('Reply to this photo');
    expect(screen).toContain('text, replyTo: messageId');
    expect(screen).toContain('bottom: keyboardOpen ? 12');
    expect(screen).not.toContain('roomImageFullLabel(fullImage.message)');
    expect(screen).toContain('accessibilityLabel="Previous photo"');
    expect(screen).toContain('accessibilityLabel="Next photo"');
    expect(screen).toContain('viewerCanPrev(fullImage.album, fullImage.message.id)');
    expect(screen).toContain('viewerCanNext(fullImage.album, fullImage.message.id)');
  });

  it('saves the original video instead of the phone preview', () => {
    const actions = read('src/lib/roomVideoActions.ts');
    expect(actions).toContain('roomOriginalSource(roomId, message.id)');
    expect(actions).toContain('message.originalBytes || message.bytes');
    expect(actions).toContain('createDownloadResumable');
    expect(actions).not.toContain('roomMediaCachedUriSync(roomId, message)');
  });

  it('shows Settings count size and clear with strong haptic', () => {
    const settings = read('client/screens/SettingsScreen.tsx').replace(/\r\n/g, '\n');
    expect(settings).toContain('Chat media on phone');
    expect(settings).toContain('Recent chat photos and videos stay ready offline. Large originals download once when you open them.');
    expect(settings).toContain('chatMediaStats.photos');
    expect(settings).toContain('chatMediaStats.videos');
    expect(settings).toContain('chatMediaCacheSizeLabel(chatMediaStats.bytes)');
    expect(settings).toContain('Clear chat media cache');
    expect(settings).toContain('void hapticStrongSelection();\n                      clearChatMediaCache');
  });

  it('clears on logout switch delete leave and message removal', () => {
    const store = read('src/store.tsx');
    const screen = read('client/screens/RoomChatScreen.tsx');
    expect(store).toContain('setActiveChatMediaCacheAccount(oracleUser.id)');
    expect(store).toContain('clearChatMediaCache(userRef.current.id)');
    expect(store).toContain('clearChatMediaCache(owner)');
    expect(store).toContain('setActiveChatMediaCacheAccount(null)');
    expect(screen).toContain('clearChatMediaCache(previous)');
    expect(screen).toContain('clearChatMediaRoomCache(roomId, captured.accountId)');
    expect(screen).toContain('removeCachedRoomMedia(event.roomId, event.message)');
    expect(screen).toContain('removeCachedRoomMediaById(event.roomId, event.messageId)');
  });
});
