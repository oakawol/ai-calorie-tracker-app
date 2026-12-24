import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createBoundedComposerFollower } from '../shared/roomChatLogic';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
describe('Android first-send scroll feedback regression', () => {
  it('bounds repeated and alternating virtual content height echoes to at most three distinct commands', () => {
    const follower = createBoundedComposerFollower();
    follower.arm();
    const commands: number[] = [];
    for (let n = 0; n < 300; n++) {
      const geometry = [1200, 1600, 1800, 2000][n % 4]!;
      const offset = follower.take(geometry, 500, 250);
      if (offset !== null) commands.push(offset);
    }
    expect(commands).toEqual([700, 1100, 1300]);
    expect(follower.hasBudget()).toBe(false);
    expect(follower.take(2300, 500, 250)).toBeNull();
  });
  it('does not reissue the same target or spend budget for native clamps and settled end', () => {
    const follower = createBoundedComposerFollower();
    follower.arm();
    expect(follower.take(1000, 500, 500)).toBeNull();
    expect(follower.take(1000, 520, 500)).toBeNull();
    expect(follower.take(1200, 500, 500)).toBe(700);
    for (let n = 0; n < 100; n++) expect(follower.take(1200 + n % 2, 500, 250)).toBeNull();
    expect(follower.take(1248, 522, 700)).toBe(726);
    expect(follower.hasBudget()).toBe(true);
  });
  it('rearms only on a genuine next input and cancels all work on keyboard hide or room exit', () => {
    const follower = createBoundedComposerFollower();
    follower.arm();
    expect(follower.take(1200, 500, 200)).toBe(700);
    follower.cancel();
    expect(follower.take(1500, 500, 200)).toBeNull();
    follower.arm();
    expect(follower.take(1500, 500, 200)).toBe(1000);
  });
  it('applies residual keyboard overlap without a recursive height avoider', () => {
    const main = screen.slice(screen.indexOf('<ChatTransition leaving={leavingChat}'), screen.indexOf('const roomLargeAlbum') > screen.indexOf('<ChatTransition leaving={leavingChat}') ? screen.indexOf('const roomLargeAlbum') : undefined);
    expect(main).toContain("behavior={Platform.OS === 'android' ? 'padding' : undefined}");
    expect(main).not.toContain("behavior={Platform.OS === 'android' ? chatKeyboardBehavior(Platform.OS) : undefined}");
    expect(main).not.toContain("enabled={Platform.OS !== 'android'}");
    const config = JSON.parse(readFileSync('app.json', 'utf8'));
    expect(config.expo.android.softwareKeyboardLayoutMode ?? 'resize').toBe('resize');
  });
  it('keeps native history anchoring outside composer follow; no Android scroll callback rearms or schedules a correction', () => {
    expect(screen).toContain("maintainVisibleContentPosition={Platform.OS === 'android' && androidComposerFollowRoom === activeRoomId");
    expect(screen).toContain('? undefined : { minIndexForVisible: 0 }}');
    const scroll = screen.slice(screen.indexOf('onScroll={event => {', screen.indexOf('{!chatListReady ?')), screen.indexOf('keyboardDismissMode="interactive"', screen.indexOf('{!chatListReady ?')));
    expect(scroll).toContain("if (Platform.OS !== 'android' && viewportChanged) followComposerViewport();");
    expect(scroll).toContain('if (!androidFollowing || revealedOpeningRef.current !== renderedOpeningToken)');
    expect(scroll).not.toContain('androidComposerFollower.arm()');
    const follow = screen.slice(screen.indexOf('const followComposerViewport'), screen.indexOf('const scrollChatToEndIfNeeded'));
    expect(follow).toContain('androidComposerFollower.take');
    expect(follow).toContain('androidComposerFollower.hasBudget()');
    expect(follow).toContain('openRoomTokenRef.current === token && revealedOpeningRef.current === token');
    const hide = screen.slice(screen.indexOf("const hide = Keyboard.addListener", screen.indexOf('const composerBottomTarget')), screen.indexOf('const recordStartRef'));
    expect(hide).toContain("if (Platform.OS === 'android') cancelComposerFollow();");
  });
});
