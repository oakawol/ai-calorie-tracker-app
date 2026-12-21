// Fresh message slide plays once per room message in this
// app session. Android can remount a row inside the fresh
// window while scrolling. The remount starts settled instead
// of replaying the slide and wobbling the row.
const claimedSlideKeys = new Set<string>();
const CLAIMED_SLIDE_LIMIT = 300;

export function chatSlideInClaimed(slideKey: string): boolean {
  return Boolean(slideKey) && claimedSlideKeys.has(slideKey);
}

export function claimChatSlideIn(slideKey: string): boolean {
  if (!slideKey || claimedSlideKeys.has(slideKey)) return false;
  claimedSlideKeys.add(slideKey);
  while (claimedSlideKeys.size > CLAIMED_SLIDE_LIMIT) {
    const oldest = claimedSlideKeys.values().next().value;
    if (oldest === undefined) break;
    claimedSlideKeys.delete(oldest);
  }
  return true;
}
