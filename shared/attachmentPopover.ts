/** Anchor the floating menu above the actual composer, including multiline
 * drafts and iOS keyboard avoidance. Keep the menu constrained on short or
 * split-screen windows; its inner scroll view handles all five choices. */
export function attachmentPopoverLayout(
  width: number, height: number, safeTop: number, composerBottom: number, composerHeight: number,
) {
  const bottom = Math.max(0, composerBottom) + Math.max(0, composerHeight) + 8;
  return {
    left: 12,
    bottom,
    width: Math.max(0, Math.min(254, width - 24)),
    maxHeight: Math.max(0, Math.min(440, height - Math.max(0, safeTop) - bottom - 16)),
  };
}
