/** A shape for an ordinary text bubble; cards/media retain their own geometry. */
export function groupedTextBubbleCorners(own: boolean, firstOfRun: boolean, lastOfRun: boolean) {
  const round = 19;
  return {
    borderTopLeftRadius: !own && !firstOfRun ? 7 : round,
    borderTopRightRadius: own && !firstOfRun ? 7 : round,
    borderBottomLeftRadius: !own ? (lastOfRun ? 8 : 7) : round,
    borderBottomRightRadius: own ? (lastOfRun ? 8 : 7) : round,
  };
}

/** A single decorative tail on the last ordinary text bubble of a run.
 * Translucent custom colors are excluded because overlaying a path would
 * double its alpha at the seam. The bubble's grouped geometry is retained.
 */
export function showGroupedTextTail(kind: string, lastOfRun: boolean, deleted: boolean, bareEmoji: boolean, fill: string): boolean {
  return kind === 'text' && lastOfRun && !deleted && !bareEmoji && /^#[\da-f]{6}$/i.test(fill);
}

// Mirrored for received messages. The narrow concave curve joins the body
// at the small lower corner and ends in a short, softly rounded tip.
export const CHAT_BUBBLE_TAIL_PATH = 'M0 0 H5 C5 5 6 9 10 11 Q11 12 9 12 C5 12 2 10 0 8 Z';
