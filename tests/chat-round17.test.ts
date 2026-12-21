import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  gatedViewedReadMark,
  reconnectUnreadState,
  type UnreadMessageLike,
} from '../shared/unreadChat';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const overlay = readFileSync('client/MessageActionOverlay.tsx', 'utf8');
const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');

const msg = (id: string, seq: number): UnreadMessageLike => (
  { id, userId: 'friend', createdAt: seq * 100, seq }
);

describe('round 17 unread reconnect', () => {
  const anchor = { firstUnreadId: 'u1', firstUnreadAt: 100, firstUnreadSeq: 1, count: 10, unloadedCount: 7 };
  const loaded = [msg('u8', 8), msg('u9', 9), msg('u10', 10)];

  it('viewed rows behind a hole are not counted as unloaded', () => {
    // Server still counts all 10. One loaded row was viewed, so
    // remaining is 2 loaded plus 7 unloaded, never 10 again.
    expect(reconnectUnreadState(anchor, loaded, 'me', new Set(['u8']), 10, 0, 0)).toEqual({
      count: 10, unloadedCount: 7, remaining: 9,
    });
  });

  it('a read mark the server already received keeps the unloaded part', () => {
    // u8 and u9 were viewed and marked. Server unread is u10 plus
    // the 7 unloaded rows.
    expect(reconnectUnreadState(anchor, loaded, 'me', new Set(['u8', 'u9']), 8, 900, 9)).toEqual({
      count: 10, unloadedCount: 7, remaining: 8,
    });
  });

  it('reading on another device shrinks loaded and unloaded together', () => {
    expect(reconnectUnreadState(anchor, loaded, 'me', new Set(), 2, 1000, 10)).toEqual({
      count: 5, unloadedCount: 2, remaining: 2,
    });
    expect(reconnectUnreadState(anchor, loaded, 'me', new Set(), 0, 1000, 10).remaining).toBe(0);
  });

  it('reconnect wiring uses the shared formula and syncs the read position', () => {
    expect(screen).toContain('reconnectUnreadState(');
    expect(screen).not.toContain('result.unread - notViewed');
    expect(screen).toContain('lastMarkedReadRef.current = Math.max(lastMarkedReadRef.current, result.lastReadAt)');
  });
});

describe('round 17 read mark gate', () => {
  const loaded = [msg('u8', 8), msg('u9', 9)];

  it('unloaded unread blocks the mark, loaded hole free advances', () => {
    const viewed = new Set(['u8', 'u9']);
    expect(gatedViewedReadMark(loaded, viewed, 0, 'me', 0, 7)).toEqual({ at: 0, seq: 0 });
    expect(gatedViewedReadMark(loaded, viewed, 0, 'me', 0, 0)).toEqual({ at: 900, seq: 9 });
  });

  it('a pending mark is dropped when the hole is known', () => {
    expect(screen).toContain('gatedViewedReadMark(');
    expect(screen).toContain('pendingReadBatchRef.current.clearIfRoom(roomId);');
  });
});

describe('round 17 album reactions and overlay', () => {
  it('optimistic reaction clears my sibling copies and rolls them back', () => {
    expect(screen).toContain('previousAlbumReactions');
    expect(screen).toContain('sameAlbum(item, target) && item.id !== displayTargetId && item.reactions.some(r => r.userId === me)');
    expect(screen).toContain('const siblingPrevious = previousAlbumReactions.get(item.id);');
  });

  it('outside tap backdrop is a sibling under box-none content', () => {
    expect(overlay).toContain('accessibilityLabel="Close message options"');
    expect(overlay).toContain('style={StyleSheet.absoluteFill}');
    expect(overlay).not.toContain('onStartShouldSetResponder');
    expect(overlay.match(/pointerEvents="box-none"/g)?.length).toBeGreaterThanOrEqual(4);
    expect(overlay).toContain('<View pointerEvents="none" style={[styles.selectedBubble');
  });
});

describe('round 17 pills, link preview and account switch', () => {
  it('unread and new pills float absolute above the composer', () => {
    expect(screen.match(/position: 'absolute', alignSelf: 'center', bottom: roomUploadBarVisible \? 82 : 8/g)).toHaveLength(2);
    expect(screen).not.toContain('marginBottom: 8, shadowColor: \'#000\', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8, elevation: 5 }}');
  });

  it('link preview reserves the image height before the image loads', () => {
    expect(screen).toContain("{!!preview.hasImage && (");
    expect(screen).toContain("height: 132, backgroundColor: own ? 'rgba(255,255,255,0.10)' : dm.surfaceStrong");
  });

  it('account switch relies on the layout reset, never a hydrated zero', () => {
    expect(screen).not.toContain('setSocialUnread(0)');
    expect(layout).toContain('resetSocialUnread();');
  });

  it('secret, swipe and typing behaviour stays wired', () => {
    expect(screen).toContain('accessibilityLabel="Secret chat on"');
    expect(screen).toContain('onReply={() => { if (!message.deleted && !message.queued && !chatCoveredRef.current)');
    expect(screen).toContain('onReact={() => { if (!message.deleted && !message.queued && !chatCoveredRef.current) setReactionFor(reactionTarget); }}');
    expect(screen).toContain('socketRef.current?.sendTyping(typingRoomRef.current, true)');
  });
});
