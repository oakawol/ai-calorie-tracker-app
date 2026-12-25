import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { composerFollowEndOffset } from '../shared/roomChatLogic';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
describe('composer send transition', () => {
  it('uses actual padded end rather than the virtual last-cell guess', () => {
    expect(composerFollowEndOffset(1048, 450, 550)).toBe(598);
    expect(composerFollowEndOffset(1048, 450, 598)).toBeNull();
    expect(composerFollowEndOffset(1048, 450, 597)).toBeNull();
  });
  it('handles one-line shrink and appended row together in a forward-only movement', () => {
    // Two-line composer becomes 22pt shorter; new row adds 48pt.
    const firstOffset = 1000 - 450;
    const finalOffset = composerFollowEndOffset(1048, 472, firstOffset);
    expect(finalOffset).toBe(firstOffset + 26);
    expect(composerFollowEndOffset(1048, 472, finalOffset!)).toBeNull();
  });
  it('lets native clamp a growing viewport or short thread without a reverse scroll', () => {
    expect(composerFollowEndOffset(1000, 472, 550)).toBeNull();
    expect(composerFollowEndOffset(100, 450, 0)).toBeNull();
    expect(composerFollowEndOffset(1000, 0, 550)).toBeNull();
    expect(composerFollowEndOffset(NaN, 450, 550)).toBeNull();
  });
  it('commits the optimistic row then clears the composer before flushing', () => {
    const enqueue = screen.slice(screen.indexOf('const enqueueMessage = useCallback'), screen.indexOf('const enqueueAlbum = useCallback'));
    expect(enqueue.indexOf('resortQueuedBubbles([...current, queuedToMessage(next)])')).toBeLessThan(enqueue.indexOf('onQueued?.()'));
    expect(enqueue.indexOf('onQueued?.()')).toBeLessThan(enqueue.indexOf('void flushQueue()'));
    const send = screen.slice(screen.indexOf('const sendText ='), screen.indexOf('const startChatGame'));
    expect(send).toContain('}, captured, () => {');
    expect(send).toContain('if (activeRoomRef.current === sentRoomId && draftRef.current === sentDraft) setDraft(\'\');');
    expect(send).toContain('finishSentDraft();');
  });
  it('coalesces composer follow and bypasses delayed text scrolls while keeping media fallback', () => {
    const follow = screen.slice(screen.indexOf('const followComposerViewport'), screen.indexOf('const scrollChatToEndIfNeeded'));
    expect(follow).toContain('composerFollowFrameRef.current === null');
    expect(follow).toContain('composerFollowEndOffset');
    expect(follow).not.toContain('scrollToEnd');
    const start = screen.indexOf('// New messages follow only');
    const appends = screen.slice(start, screen.indexOf('const applyViewedChange =', start));
    expect(appends.indexOf('if (!ownMedia && followComposerViewport()) return;')).toBeLessThan(appends.indexOf('const timers'));
    expect(appends.match(/if \(!ownMedia && followComposerViewport\(\)\) return;/g)).toHaveLength(2);
    expect(appends).toContain('...(ownMedia ? [260] : [])');
    expect(screen).toContain('onSend={() => { if (!composerRoomCurrent()) return; if (!editing && !heavyCappedRef.current && !showRoomSearchRef.current) armComposerFollow(activeRoom.id);');
  });
});
