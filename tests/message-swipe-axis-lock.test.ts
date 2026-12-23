import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { messageSwipeAxis } from '../src/lib/messageSwipeAxis';

const swipe = readFileSync('client/MessageSwipe.tsx', 'utf8');
const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('message swipe horizontal lock', () => {
  it('locks horizontal on a clear sideways start', () => {
    expect(messageSwipeAxis(14, 2, 'none')).toBe('horizontal');
    expect(messageSwipeAxis(-14, -2, 'none')).toBe('horizontal');
  });

  it('a tap with slight finger drift stays a tap', () => {
    expect(messageSwipeAxis(6, 2, 'none')).toBe('none');
    expect(messageSwipeAxis(-8, -3, 'none')).toBe('none');
  });

  it('hands a clear vertical start to normal chat scrolling', () => {
    expect(messageSwipeAxis(2, 12, 'none')).toBe('vertical');
    expect(messageSwipeAxis(-3, -12, 'none')).toBe('vertical');
  });

  it('keeps the first locked axis for the whole touch', () => {
    expect(messageSwipeAxis(2, 40, 'horizontal')).toBe('horizontal');
    expect(messageSwipeAxis(40, 2, 'vertical')).toBe('vertical');
  });

  it('stays undecided on tiny movement', () => {
    expect(messageSwipeAxis(2, 2, 'none')).toBe('none');
  });

  it('claims in capture phase and refuses termination once locked', () => {
    expect(swipe).toContain('onMoveShouldSetPanResponderCapture');
    expect(swipe).toContain('onPanResponderTerminationRequest: () => false');
    expect(swipe).toContain('MESSAGE_SWIPE_TRIGGER = 18');
    expect(swipe).toContain('gesture.dx >= MESSAGE_SWIPE_TRIGGER');
    expect(swipe).toContain('gesture.dx <= -MESSAGE_SWIPE_TRIGGER');
  });

  it('stops the chat list scrolling only while the swipe is locked', () => {
    expect(roomChat).toContain('onLockChange={handleSwipeLockChange}');
  });

  it('lets swipe reach messages while the keyboard is open', () => {
    expect(roomChat).toContain('keyboardShouldPersistTaps="handled"');
  });
});
