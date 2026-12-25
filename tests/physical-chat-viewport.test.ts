import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compactLastSeenLabel } from '../shared/presenceStatus';

const room = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const chart = readFileSync('client/screens/ProgressScreen.tsx', 'utf8');
describe('physical Android viewport regressions', () => {
  it('shows a loading state before awaiting slow or failed storage', () => {
    const open = room.slice(room.indexOf('const openRoom = useCallback'), room.indexOf('// Layout effect so old account rooms'));
    expect(open.indexOf('setLoading(true);')).toBeLessThan(open.indexOf('await loadCachedRoomMessages'));
    expect(open).toContain('loadCachedRoomMessages(captured.accountId, room.id).catch(() => null)');
    expect(room).toContain('openingHidden && <View style={StyleSheet.absoluteFill}');
  });
  it('leaves chat without restoring tab chrome before the scene exits', () => {
    const leave = room.slice(room.indexOf('const leaveChat = useCallback'), room.indexOf('secretHideCleanupRef.current ='));
    expect(leave).toContain('Keyboard.dismiss();');
    expect(leave).not.toContain('setChatImmersive(false)');
    expect(room).toContain('setChatImmersive(!!activeRoomId || showAiChat)');
    expect(readFileSync('client/ChatTransition.tsx', 'utf8')).toContain('useLayoutEffect');
  });
  it('retains time and date in compact Android header labels', () => {
    expect(compactLastSeenLabel('Last seen today 10:21 pm')).toBe('Seen 10:21 pm');
    expect(compactLastSeenLabel('Last seen yesterday 8:22 am')).toBe('Yesterday 8:22 am');
    expect(compactLastSeenLabel('Last seen 12 Dec 8:22 am')).toBe('12 Dec 8:22 am');
    expect(compactLastSeenLabel('Last seen a while ago')).toBe('Seen a while ago');
    expect(room).toContain('accessibilityLabel={status.label}');
  });
  it('follows the focused composer across keyboard and content resize, without overriding drag or history', () => {
    expect(room).toContain('if (!composerFollowing || revealedOpeningRef.current !== renderedOpeningToken)');
    expect(room).not.toContain('if (viewportChanged && followComposerViewport()) return');
    expect(room).toContain('if (followComposerViewport()) {');
    expect(room).toContain('Actual viewability, not a scheduled snap, determines read receipts.');
    expect(room).toContain('composerFollowRoomRef.current === roomId && activeRoomRef.current === roomId && !chatDraggingRef.current');
    expect(room).toContain('onBlur={() => { if (composerRoomCurrent()) cancelComposerFollow(); }}');
    expect(room).toContain('chatDraggingRef.current = false;\n    setChatScrolling(false);');
    expect(room).toContain('resetChatViewport();\n    flushRoomMessageCache();');
    expect(room).toContain('activeRoomRef.current !== activeRoomId || openRoomTokenRef.current !== followToken');
    expect(room).toContain('cancelComposerFollow();\n          chatDraggingRef.current = true;');
    expect(room).toContain('const jumpToMessage = useCallback((messageId: string, opening = false) => {');
    expect(room).toContain('if (!opening) revealOpeningPosition(jumpToken);\n    cancelComposerFollow();')
    expect(room).toContain('maxHeight: inputMaxHeight ?? (keyboardOpen ? 66 : 106)');
    expect(room).toContain('paddingBottom: chatListBottomPadding');
    const list = room.slice(room.indexOf('{!chatListReady ?'), room.indexOf('{(replyTo || editing) && (', room.indexOf('{!chatListReady ?')));
    expect(list.match(/bottom: roomUploadBarVisible \? 82 : 8/g)).toHaveLength(2);
  });
  it('renders target label in native text outside SVG clipping bounds', () => {
    expect(chart).toContain('>Target {formatWeightKg(n.profile.targetWeight, unitSystem)}</Text>');
    expect(chart).toContain('y1={chart.targetY} y2={chart.targetY}');
    expect(chart).not.toContain('textAnchor="end">Target');
  });
});
