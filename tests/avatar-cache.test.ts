import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  avatarCacheAccountFolder,
  avatarCacheExtensionForMime,
  avatarCacheFileName,
  avatarCacheIdentity,
  newestAvatarCacheFile,
} from '../shared/avatarCacheLogic';

const read = (path: string) => readFileSync(path, 'utf8');

describe('persistent avatar cache', () => {
  it('scopes stored icons to the signed in account', () => {
    expect(avatarCacheAccountFolder('user one')).not.toBe(avatarCacheAccountFolder('user two'));
    expect(avatarCacheAccountFolder('user one')).toMatch(/^account-[a-z0-9]+$/);
  });

  it('names group and profile files by identity and version', () => {
    expect(avatarCacheFileName('group', 'room 1', 123, '.PNG')).toBe(`${avatarCacheIdentity('group', 'room 1')}-123.png`);
    expect(avatarCacheFileName('profile', 'user 1', 456, 'jpg')).toBe(`${avatarCacheIdentity('profile', 'user 1')}-456.jpg`);
    expect(avatarCacheExtensionForMime('image/webp')).toBe('webp');
    expect(avatarCacheExtensionForMime(null)).toBe('jpg');
  });

  it('keeps the newest older icon while a changed icon downloads', () => {
    const identity = avatarCacheIdentity('group', 'room 1');
    const files = [
      { name: `${identity}-100.jpg`, uri: 'file:///old.jpg' },
      { name: `${identity}-200.png`, uri: 'file:///newer.jpg' },
      { name: 'profile-other-999.jpg', uri: 'file:///other.jpg' },
    ];
    expect(newestAvatarCacheFile(files, 'group', 'room 1')?.uri).toBe('file:///newer.jpg');
    expect(newestAvatarCacheFile(files, 'group', 'missing room')).toBeNull();
  });

  it('stores files in the private document folder and clears on logout', () => {
    const cache = read('src/lib/avatarCache.ts');
    const store = read('src/store.tsx');
    expect(cache).toContain("new Directory(Paths.document, 'avatar-cache'");
    expect(cache).toContain('cachedAvatarUriSync');
    expect(cache).toContain('pruneOlderVersions');
    expect(cache).toContain('directory.delete()');
    expect(store).toContain('setActiveAvatarCacheAccount(oracleUser.id)');
    expect(store).toContain('clearAvatarCache(userRef.current.id)');
    expect(store).toContain('clearAvatarCache(owner)');
  });

  it('renders actual member profile photos from cache before any download', () => {
    const roomChat = read('client/screens/RoomChatScreen.tsx');
    const profileAvatar = read('client/ProfileAvatar.tsx');
    expect(roomChat).not.toContain("cachedAvatarUriSync('group'");
    expect(roomChat).not.toContain("loadCachedAvatarUri('group'");
    expect(roomChat).toContain('<RoomPeerAvatar room={room} me={me} size={44} />');
    expect(roomChat).not.toContain('roomIconDataUri');
    expect(profileAvatar).toContain("cachedAvatarUriSync('profile', userId, updatedAt)");
    expect(profileAvatar).toContain("loadCachedAvatarUri('profile', userId, updatedAt");
    expect(profileAvatar).not.toContain('oracleDownloadProfilePhotoDataUri');
  });
});
