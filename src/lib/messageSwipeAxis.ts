// Axis lock for the message swipe. The first clear direction wins for the
// whole touch. A horizontal start locks the swipe so the chat list cannot
// move up or down while replying or reacting. A vertical start hands the
// touch to normal chat scrolling and the swipe never claims it.
export type MessageSwipeAxis = 'none' | 'horizontal' | 'vertical';

export function messageSwipeAxis(dx: number, dy: number, locked: MessageSwipeAxis): MessageSwipeAxis {
  if (locked !== 'none') return locked;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX > 4 && absX > absY * 1.2) return 'horizontal';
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
