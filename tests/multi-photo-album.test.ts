import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanAlbumFields, mixedMediaGroups, parseQueuedRoomEntries, ROOM_ALBUM_MAX_PHOTOS, ROOM_MEDIA_MAX_ITEMS } from '../shared/roomChatLogic';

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
    expect(roomChat).toContain('Send ${albumDraft.photos.length} photos');
    expect(roomChat).toContain('Add more');
    expect(roomChat).toContain('Retry failed');
    expect(roomChat).toContain('Cancel album upload');
    expect(roomChat).not.toContain('Videos go one at a time');
  });

  it('groups album photos into one grid with one HD badge', () => {
    expect(roomChat).toContain('function AlbumBubble');
    expect(roomChat).toContain("kind: 'album'");
    expect(roomChat).toContain('of ${fullImage.album.length}');
    expect(roomChat).toContain('Save photo to Gallery');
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

describe('mixed photo and video media pick', () => {
  const item = (type: string, id: string) => ({ type, id });

  it('keeps selection order with photo runs as albums and videos alone', () => {
    const groups = mixedMediaGroups([
      item('image', 'p1'), item('image', 'p2'), item('video', 'v1'),
      item('image', 'p3'), item('video', 'v2'), item('video', 'v3'),
      item('image', 'p4'), item('image', 'p5'), item('image', 'p6'),
    ]);
    expect(groups.map(group => [group.kind, group.items.map(entry => entry.id)])).toEqual([
      ['album', ['p1', 'p2']],
      ['video', ['v1']],
      ['photo', ['p3']],
      ['video', ['v2']],
      ['video', ['v3']],
      ['album', ['p4', 'p5', 'p6']],
    ]);
  });

  it('caps one pick at 30 items total', () => {
    expect(ROOM_MEDIA_MAX_ITEMS).toBe(30);
    const many = Array.from({ length: 40 }, (_, index) => item(index % 2 ? 'video' : 'image', `m${index}`));
    const groups = mixedMediaGroups(many);
    expect(groups.reduce((sum, group) => sum + group.items.length, 0)).toBe(30);
  });

  it('wires the Media button to the mixed send path', () => {
    expect(roomChat).toContain('mixedMediaGroups(assets)');
    expect(roomChat).toContain('pickGalleryAssets(ROOM_MEDIA_MAX_ITEMS, mediaTypes)');
    expect(roomChat).toContain("sendGalleryMedia(['images', 'videos'])");
  });
});
