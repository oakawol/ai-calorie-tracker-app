// Axis lock for the message swipe. The first clear direction wins for the
// whole touch. A horizontal start locks the swipe so the chat list cannot
// move up or down while replying or reacting. A vertical start hands the
// touch to normal chat scrolling and the swipe never claims it.
export type MessageSwipeAxis = 'none' | 'horizontal' | 'vertical';

export function messageSwipeAxis(dx: number, dy: number, locked: MessageSwipeAxis): MessageSwipeAxis {
  if (locked !== 'none') return locked;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX > 10 && absX > absY * 1.2) return 'horizontal';
  if (absY > 8 && absY >= absX) return 'vertical';
  return 'none';
}

// Counted scroll lock for message swipes. Every row reported
// its own lock straight to the list, so one row releasing (or
// unmounting, or being recycled) unlocked scrolling while
// another row swipe still held it, and a stale release after
// leaving a room could fight the next room list. The count
// only flips the list on the first acquire and the last
// release, and reset on leave drops every held lock at once.
export interface SwipeScrollLock {
  acquire: () => boolean;
  release: () => boolean;
  reset: () => boolean;
  count: () => number;
}

// One touch guard per swipe row. A touch that starts while the
// row is disabled, a row disabled mid swipe, and a second
// finger landing during the swipe all cancel that touch for
// good: re enabling the row, lifting the second finger, or the
// long press menu opening under the first finger must never
// let the release fire Reply or Reactions afterwards. The
// cancel clears only when every finger has left the row.
export interface MessageSwipeTouchGuard {
  begin: (disabled: boolean, activeTouches: number) => boolean;
  noteTouches: (activeTouches: number) => void;
  setDisabled: (disabled: boolean) => void;
  cancelled: () => boolean;
  end: (remainingTouches: number) => void;
  settle: () => void;
}

export function createMessageSwipeTouchGuard(): MessageSwipeTouchGuard {
  let active = false;
  let cancelled = false;
  return {
    begin(disabled, activeTouches) {
      if (active) {
        if (activeTouches > 1) cancelled = true;
        return false;
      }
      active = true;
      cancelled = disabled || activeTouches > 1;
      return true;
    },
    noteTouches(activeTouches) {
      if (active && activeTouches > 1) cancelled = true;
    },
    setDisabled(disabled) {
      if (active && disabled) cancelled = true;
    },
    cancelled() {
      return cancelled;
    },
    end(remainingTouches) {
      if (remainingTouches > 0) {
        cancelled = true;
        return;
      }
      active = false;
      cancelled = false;
    },
    // The finger released outside the row, so the row touch
    // end never fired and the guard stayed active with its
    // cancel latched: every later swipe on that row began
    // inside a dead touch and could cancel itself. The pan
    // release or terminate settles the guard outright.
    settle() {
      active = false;
      cancelled = false;
    },
  };
}

export function createSwipeScrollLock(): SwipeScrollLock {
  let held = 0;
  return {
    acquire() {
      held += 1;
      return held === 1;
    },
    release() {
      if (held === 0) return false;
      held -= 1;
      return held === 0;
    },
    reset() {
      const wasHeld = held > 0;
      held = 0;
      return wasHeld;
    },
    count() {
      return held;
    },
  };
}
