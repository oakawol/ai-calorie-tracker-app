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
