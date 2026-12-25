import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createCoachViewportFollow, type CoachViewportState } from '../client/coachViewportFollow';

function makeHarness() {
  const state: CoachViewportState = {
    owner: 'a', conversation: 'chat', inverted: false, focused: true, atBottom: true, scrolling: false,
  };
  const scheduled = new Map<number, () => void>();
  const scrolls: boolean[] = [];
  let next = 0;
  const follow = createCoachViewportFollow({
    getState: () => ({ ...state }),
    request: callback => { scheduled.set(++next, callback); return next; },
    cancel: handle => { scheduled.delete(handle); },
    scroll: inverted => scrolls.push(inverted),
  });
  const flush = () => {
    const callbacks = [...scheduled.values()];
    scheduled.clear();
    callbacks.forEach(callback => callback());
  };
  return { state, scheduled, scrolls, follow, flush };
}

describe('coach viewport following', () => {
  it('coalesces multiple layout and send events and reads the live inverted edge', () => {
    const h = makeHarness();
    h.follow.schedule();
    h.follow.schedule();
    h.state.inverted = true;
    h.follow.schedule();
    expect(h.scheduled.size).toBe(1);
    h.flush();
    expect(h.scrolls).toEqual([true]);
    h.follow.schedule();
    h.flush();
    expect(h.scrolls).toEqual([true, true]);
  });

  it('does not scroll a conversation after switching accounts or history', () => {
    const h = makeHarness();
    h.follow.schedule();
    h.state.owner = 'b';
    h.flush();
    h.follow.schedule();
    h.state.conversation = 'other';
    h.flush();
    expect(h.scrolls).toEqual([]);
  });

  it('replaces a queued frame when a new chat ID arrives before it runs', () => {
    const h = makeHarness();
    h.state.conversation = null;
    h.follow.schedule();
    h.state.conversation = 'backend-id';
    h.state.inverted = true;
    h.follow.schedule();
    expect(h.scheduled.size).toBe(1);
    h.flush();
    expect(h.scrolls).toEqual([true]);
  });

  it('does not yank the history or run after blur, drag or explicit cancellation', () => {
    const h = makeHarness();
    h.state.atBottom = false;
    h.follow.schedule();
    expect(h.scheduled.size).toBe(0);
    h.state.atBottom = true;
    h.follow.schedule();
    h.state.scrolling = true;
    h.flush();
    h.state.scrolling = false;
    h.follow.schedule();
    h.state.focused = false;
    h.flush();
    h.state.focused = true;
    h.follow.schedule();
    h.follow.cancel();
    expect(h.scheduled.size).toBe(0);
    h.flush();
    expect(h.scrolls).toEqual([]);
  });

  it('keeps keyboard and compact-width controls bounded without changing send or voice features', () => {
    const screen = readFileSync('client/screens/AiChatScreen.tsx', 'utf8');
    expect(screen).toContain('maxHeight: inputMaxHeight || (keyboardOpen ? 74 : CHAT_INPUT_STYLE.maxHeight)');
    expect(screen).toContain('const toolWidth = tinyChat ? 34 : 40');
    expect(screen).toContain("duration: reducedMotion || Platform.OS === 'android' ? 0");
    expect(screen).toContain('coachGestureRef.current = true;\n          cancelCoachScroll()');
    expect(screen).toContain('scrollToEnd(true)');
    expect(screen).toContain('onVoicePress={handleVoicePress}');
    expect(screen).toContain('onToggleDictation={handleToggleDictation}');
    expect(screen).toContain('onAttachPress={handleAttachPress}');
  });
});
