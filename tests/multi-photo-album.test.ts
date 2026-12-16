import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanAlbumFields, parseQueuedRoomEntries, ROOM_ALBUM_MAX_PHOTOS } from '../shared/roomChatLogic';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const swipe = readFileSync('client/MessageSwipe.tsx', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8');

describe('multi photo album', () => {
  it('caps albums at 30 photos', () => {
    expect(ROOM_ALBUM_MAX_PHOTOS).toBe(30);
    expect(cleanAlbumFields({ albumId: 'album-abc123', albumIndex: 29, albumCount: 30 })).toEqual({
      albumId: 'album-abc123', albumIndex: 29, albumCount: 30,
    });
    expect(cleanAlbumFields({ albumId: 'album-abc123', albumIndex: 30, albumCount: 31 })).toEqual({});
    expect(cleanAlbumFields({ albumId: 'bad id!', albumIndex: 0, albumCount: 2 })).toEqual({});
  });

  it('keeps album fields in the offline queue', () => {
    const entries = parseQueuedRoomEntries(JSON.stringify([{
      clientId: 'local-1', roomId: 'room-1', kind: 'image', text: '',
      albumId: 'album-abc123', albumIndex: 4, albumCount: 30,
      createdAt: 1, attempts: 0,
    }]));
    expect(entries[0]).toMatchObject({ albumId: 'album-abc123', albumIndex: 4, albumCount: 30 });
  });

  it('selects up to 30 photos in order with a tray', () => {
    expect(roomChat).toContain('allowsMultipleSelection: true');
    expect(roomChat).toContain('selectionLimit: limit');
    expect(roomChat).toContain('orderedSelection: true');
    expect(roomChat).toContain('Send {albumDraft.photos.length} photos');
    expect(roomChat).toContain('Add more');
    expect(roomChat).toContain('Retry failed');
    expect(roomChat).toContain('Cancel album upload');
    expect(roomChat).toContain('Videos go one at a time');
  });

  it('groups album photos into one grid with one HD badge', () => {
    expect(roomChat).toContain('function AlbumBubble');
    expect(roomChat).toContain("kind: 'album'");
    expect(roomChat).toContain('Photo ${(fullImage.album.findIndex');
    expect(roomChat).toContain('Save original to Gallery');
  });

  it('stores album fields on the server and pushes once', () => {
    expect(server).toContain("['album_id', 'TEXT']");
    expect(server).toContain('albumCountRaw <= 30');
    expect(server).toContain('if (!albumId || albumIndex === 0) void sendRoomPush(room, message);');
  });
});

describe('message swipe direction', () => {
  it('swipes right for Reply and left for reactions', () => {
    expect(swipe).toContain('if (gesture.dx >= MESSAGE_SWIPE_TRIGGER) callbacks.current.onReply();');
    expect(swipe).toContain('else if (gesture.dx <= -MESSAGE_SWIPE_TRIGGER) callbacks.current.onReact();');
    expect(swipe).not.toContain('if (gesture.dx <= -MESSAGE_SWIPE_TRIGGER) callbacks.current.onReply();');
  });
});
