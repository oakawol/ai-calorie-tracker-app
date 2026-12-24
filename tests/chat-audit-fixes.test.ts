import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aggregateAlbumReactions, albumCanonicalMessage } from '../shared/chatReactions';
import { getSocialUnreadRevision, setSocialUnread, subscribeSocialUnread } from '../shared/socialUnread';
import { viewedReadAt, type UnreadMessageLike } from '../shared/unreadChat';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const overlay = readFileSync('client/MessageActionOverlay.tsx', 'utf8');
const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');

const msg = (id: string, userId: string, createdAt: number, extra: Partial<UnreadMessageLike> = {}): UnreadMessageLike => (
  { id, userId, createdAt, ...extra }
);

describe('badge revision race', () => {
  it('a stale poll cannot overwrite a newer local badge total', () => {
    const seen: number[] = [];
    const unsubscribe = subscribeSocialUnread(value => seen.push(value));
    setSocialUnread(3);
    const revisionAtPollStart = getSocialUnreadRevision();
    // Local change lands while the poll is in flight.
    setSocialUnread(1);
    expect(setSocialUnread(3, revisionAtPollStart)).toBe(false);
    expect(seen[seen.length - 1]).toBe(1);
    // A poll started after the local change still applies.
    expect(setSocialUnread(2, getSocialUnreadRevision())).toBe(true);
    expect(seen[seen.length - 1]).toBe(2);
    setSocialUnread(0);
    unsubscribe();
  });

  it('layout poll captures the revision and room refresh keeps local unread', () => {
    expect(layout).toContain('const revision = getSocialUnreadRevision();');
    expect(layout).toContain('setSocialUnread(summary.total, revision, summary.secretCount)');
    expect(roomChat).toContain("unread: 'server', unreadSeqAtStart");
    expect(roomChat).toContain("unread: 'local'");
    expect(roomChat).toContain('if (seq !== refreshRoomsSeqRef.current || !isCapturedAccountCurrent(captured) || (stillCurrent && !stillCurrent())) return null;');
  });
});

describe('voice cancel on room switch', () => {
  it('openRoom cancels the voice session of the previous room', () => {
    expect(roomChat).toContain('if (activeRoomRef.current !== room.id) cancelVoiceSession();');
    expect(roomChat).toContain('voiceSessionRef.current += 1;');
  });

  it('start and stop drop work that finishes after a switch', () => {
    const start = roomChat.slice(roomChat.indexOf('const startRecording ='), roomChat.indexOf('const toggleRecordingPause'));
    expect(start).toContain('voiceSessionRef.current === session && activeRoomRef.current === roomId');
    expect(start).toContain('if (!permission || !stillCurrent()) return;');
    const stop = roomChat.slice(roomChat.indexOf('const stopRecordingToPreview ='), roomChat.indexOf('const cancelRecording'));
    expect(stop).toContain('if (voiceSessionRef.current !== session || activeRoomRef.current !== roomId) {');
    expect(stop).toContain('if (uri) deleteVoiceFile(uri);');
  });

  it('preview only sends to the room it was recorded in', () => {
    expect(roomChat).toContain('if (!preview || busyRef.current || voiceStoppingRef.current || activeRoomRef.current !== preview.roomId) return;');
    expect(roomChat).toContain('roomId: preview.roomId, kind: \'voice\'');
  });
});

describe('album canonical message and aggregate reactions', () => {
  const album = [
    { id: 'p3', albumIndex: 2, createdAt: 300, reactions: [{ userId: 'a', emoji: '🔥' }, { userId: 'b', emoji: '❤️' }] },
    { id: 'p1', albumIndex: 0, createdAt: 100, reactions: [{ userId: 'a', emoji: '😂' }] },
    { id: 'p2', albumIndex: 1, createdAt: 200, reactions: [{ userId: 'c', emoji: '❤️' }] },
  ];

  it('canonical message is the lowest album index present', () => {
    expect(albumCanonicalMessage(album)?.id).toBe('p1');
    expect(albumCanonicalMessage(album.filter(entry => entry.albumIndex > 0))?.id).toBe('p2');
    expect(roomChat).toContain('existing.message = mediaBatch ? ([existing.message, message].sort(compareMediaBatchOrder)[0] ?? message) : albumCanonicalMessage([existing.message, message]) ?? message;');
  });

  it('reactions aggregate across photos with one per person', () => {
    expect(aggregateAlbumReactions(album)).toEqual([
      { userId: 'a', emoji: '😂' },
      { userId: 'c', emoji: '❤️' },
      { userId: 'b', emoji: '❤️' },
    ]);
    expect(roomChat).toContain('albumDisplayReactions(albumMessages, me)');
    expect(roomChat).toContain('resolveReactionAction(target, emoji, burst)');
  });
});

describe('queued swipe disabled and overlay cancel sending', () => {
  it('swipe is disabled while a message is queued', () => {
    expect(roomChat).toContain('disabled={message.deleted || !!message.queued} guardRef={chatCoveredRef}');
    expect(roomChat).toContain('if (!message.deleted && !message.queued) setReactionFor(reactionTarget);');
  });

  it('overlay offers only Cancel sending for a queued message', () => {
    expect(overlay).toContain('accessibilityLabel="Cancel sending"');
    expect(overlay).toContain('{!queued && <View style={[styles.reactionPill');
    expect(overlay).toContain('!(reactionsOnly && message.queued)');
    expect(roomChat).toContain('onCancelSending={() => { if (actionFor) cancelQueuedSending(actionFor); }}');
  });

  it('cancel removes the queue entry and unsends if already uploading', () => {
    expect(roomChat).toContain('markQueueClientCancelled(clientId);');
    expect(roomChat).toContain('isQueueEntryCancelled(entry)');
    expect(roomChat).toContain("showToast('Sending cancelled');");
  });
});

describe('unread contiguous viewedReadAt', () => {
  const messages = [
    msg('old', 'friend', 100),
    msg('new1', 'friend', 300),
    msg('mine', 'me', 350),
    msg('gone', 'friend', 360, { deleted: true }),
    msg('new2', 'friend', 400),
    msg('new3', 'other', 500),
  ];

  it('viewing only the newest message does not clear the hole', () => {
    expect(viewedReadAt(messages, new Set(['new3']), 250, 'me')).toBe(250);
    expect(viewedReadAt(messages, new Set(['new1', 'new3']), 250, 'me')).toBe(300);
  });

  it('contiguous viewed messages advance past own and deleted rows', () => {
    expect(viewedReadAt(messages, new Set(['new1', 'new2']), 250, 'me')).toBe(400);
    expect(viewedReadAt(messages, new Set(['new1', 'new2', 'new3']), 250, 'me')).toBe(500);
  });

  it('messages sharing one timestamp advance together or not at all', () => {
    const sameStamp = [msg('a', 'friend', 300), msg('b', 'other', 300), msg('c', 'friend', 400)];
    expect(viewedReadAt(sameStamp, new Set(['a', 'c']), 250, 'me')).toBe(250);
    expect(viewedReadAt(sameStamp, new Set(['a', 'b']), 250, 'me')).toBe(300);
  });

  it('viewable handler passes me and socket mark respects the hole', () => {
    expect(roomChat).toContain('gatedViewedReadMark(');
    expect(roomChat).toContain("covered: chatCoveredRef.current,");
    expect(roomChat).toContain("tileShown: arrivalShown,");
    expect(roomChat).toContain("seenAtBottom && !hasUnviewedHole");
  });
});
