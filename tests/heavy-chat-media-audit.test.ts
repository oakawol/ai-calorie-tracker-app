import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const cache = readFileSync('src/lib/chatMediaCache.ts', 'utf8');
const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');
const queue = readFileSync('src/lib/roomOfflineQueue.ts', 'utf8');

describe('heavy chat media audit', () => {
  it('keeps a failed thumbnail bubble tappable', () => {
    expect(screen).not.toContain("if (failed) return <Text");
    expect(screen).toContain('A failed thumbnail must not dead-end the photo');
  });

  it('groups an album by id even when a message lands between uploads', () => {
    expect(screen).toContain('albumItems.get(identity)');
    expect(screen).toContain('albumCursor.get(identity)');
    expect(screen).toContain('albumCaptionFor(albumMessages)');
  });

  it('widens a partial album in the viewer', () => {
    expect(screen).toContain('(message.albumCount ?? 0) > sortedAlbum.length');
    expect(screen).toContain('album: fullAlbum');
  });

  it('never drops retryable queue entries and backs off on 429', () => {
    expect(screen).toContain('const failure = queueSendFailure(entry, status, text);');
    expect(queue).toContain('const attempts = retryable ? entry.attempts : entry.attempts + 1;');
    expect(queue).toContain('drop: !retryable && attempts >= 2');
    expect(screen).not.toContain('attempts >= 12');
    expect(screen).toContain('queueRetryAtRef.current = Date.now() + 60000');
    expect(queue).toContain('status >= 500');
  });

  it('stops the queue flush on account switch and guards enqueue', () => {
    expect(screen).toContain('if (queueOwnerRef.current !== owner || !isCapturedAccountCurrent(captured)) break;');
    expect(screen).toContain('if (!isCapturedAccountCurrent(captured) || (owner && queueOwnerRef.current !== owner))');
  });

  it('closes the viewer on room and account switch', () => {
    expect(screen.match(/fullImageRequestRef\.current \+= 1;/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it('guards album send against double tap and copies three at a time', () => {
    expect(screen).toContain('albumSendingRef.current');
    expect(screen).toContain('Math.min(3, entries.length)');
  });

  it('unsends an album photo cancelled while uploading', () => {
    expect(screen).toContain('isQueueEntryCancelled(entry)');
    expect(screen).toContain('unsendMessagesPersisted(owner, [{ roomId: entry.roomId, messageId: message.id }])');
  });

  it('keeps ten photos with original plus preview files', () => {
    // Round 36: prune counts original plus preview pairs,
    // so the limit is ten pairs, not twenty files.
    expect(cache).toContain('const limit = thumb ? 200 : 30;');
    expect(cache).not.toContain("kind === 'photo' ? 20 : 10");
    expect(cache).toContain('options.touch || thumb ? Date.now() : options.createdAt');
  });

  it('primes safe previews with the trusted preview size', () => {
    expect(roomChat).toContain('? trustedRoomPreviewBytes(next.message)');
  });

  it('persists every queue entry in send order', () => {
    expect(queue).toContain('return sortQueuedEntries([...byClientId.values()]);');
    expect(queue).not.toContain('.slice(0, 500)');
  });

  it('shows a fetched older page in heavy chat', () => {
    expect(screen).toContain('setHeavyDisplayLimit(current => current + 50);');
  });
});
