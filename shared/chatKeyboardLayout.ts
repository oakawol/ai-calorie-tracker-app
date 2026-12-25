import { floatingChatHeaderClearance } from './floatingChatHeader';
import { REPLY_CARD_HEIGHT } from './replyCard';

export interface AvailableChatKeyboardLayoutInput {
  platform: string;
  /** Actual inner flex body's measured height. On Android, this is AFTER
   * both adjustResize and any residual KeyboardAvoidingView padding. On
   * iOS, the body remains full height and the composer owns the IME inset.
   * Pass 0 before measurement; the helper then preserves normal chrome. */
  bodyHeight: number;
  keyboardOpen: boolean;
  /** Current target bottom margin of the ordinary text composer. */
  composerBottom: number;
  width: number;
  safeTop: number;
  fontScale?: number;
  measuredComposerHeight?: number;
  pinned?: boolean;
  searching?: boolean;
  error?: boolean;
  replying?: boolean;
  mentionCount?: number;
  /** Other flow siblings, including their margins; exclude reply/mentions. */
  otherAccessoryHeight?: number;
}

export interface AvailableChatKeyboardLayout {
  usableHeight: number;
  compact: boolean;
  /** Small centered iMessage header for phone IME mode; extreme viewports use the single-row escape. */
  compactCenteredHeader: boolean;
  headerClearance: number;
  pinClearance: number;
  searchClearance: number;
  errorClearance: number;
  replyHeight: number;
  replyMarginBottom: number;
  composerMaxHeight: number;
  composerReserve: number;
  bottomGap: number;
  mentionMaxHeight: number;
  /** Render the pin action in compact chrome/menu rather than a full strip. */
  pinCollapsed: boolean;
  /** A whole suggestion row does not fit: offer an overlay instead of an
   * invisible or partial list. The mention query/draft remain unchanged. */
  mentionOverlay: boolean;
  listBudget: number;
  /** Total upper-region height allowed after reserving the composer. */
  upperBudget: number;
  /** Fixed upper contents exceed their budget. Use the independently
   * constrained upper flex wrapper so they cannot push down the composer. */
  upperConstrained: boolean;
  /** A complete composer cannot physically fit even without chat chrome. */
  composerFits: boolean;
}

const finiteNonNegative = (value: number | undefined): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
const IME_GAP = 12;
const DESIRED_LIST = 40;
const MIN_LIST = 24;
const MENTION_MAX = 248;
const MENTION_MARGIN = 6;

/**
 * Fit optional chrome into the space above the current composer while
 * preserving the normal premium layout. The list may legitimately have
 * no room in an extreme keyboard viewport: keep the composer as a
 * non-shrinking sibling of a bounded upper region, not inside overflowing
 * chrome. This helper describes the budget; native layout still measures
 * variable-height content.
 */
export function availableChatKeyboardLayout(input: AvailableChatKeyboardLayoutInput): AvailableChatKeyboardLayout {
  const body = finiteNonNegative(input.bodyHeight);
  const measured = body > 0;
  const safeTop = finiteNonNegative(input.safeTop);
  const bottom = finiteNonNegative(input.composerBottom);
  // Android's inner measured body excludes both native adjustResize and
  // the KAV residual padding. Never subtract its keyboard height again.
  // On iOS the ordinary composer's margin includes the IME plus 12pt.
  const iosIme = input.keyboardOpen && input.platform === 'ios'
    ? Math.max(0, bottom - IME_GAP) : 0;
  const usableHeight = Math.max(0, body - iosIme);
  const bottomGap = bottom - iosIme;
  const scale = Math.max(1, finiteNonNegative(input.fontScale) || 1);
  const normalMaxHeight = input.keyboardOpen ? 66 : 106;
  // At large accessibility sizes, keep one scaled line plus existing
  // 10pt top/bottom padding. The field can scroll the rest of a long draft.
  const composerMaxHeight = Math.max(normalMaxHeight, Math.ceil(22 * scale + 20));
  // Include the composer's 1pt enclosing border on top/bottom. Measure
  // the actual row as well, rather than assuming every draft is one line.
  const composerReserve = Math.max(composerMaxHeight + 2, finiteNonNegative(input.measuredComposerHeight));
  const upperBudget = Math.max(0, usableHeight - composerReserve - bottomGap);
  const width = finiteNonNegative(input.width) || 390;
  const normalHeader = floatingChatHeaderClearance(width, safeTop);
  const other = finiteNonNegative(input.otherAccessoryHeight);
  const mentionCount = Math.floor(finiteNonNegative(input.mentionCount));
  const suggestionRow = Math.max(48, Math.ceil(17 * scale + 18));
  const mentionDesired = mentionCount ? Math.min(MENTION_MAX, suggestionRow * mentionCount) : 0;
  const mentionBlock = mentionDesired ? mentionDesired + MENTION_MARGIN : 0;
  const normalPin = input.pinned ? 48 : 0;
  const normalSearch = input.searching ? 60 : 0;
  const normalError = input.error ? 52 : 0;
  const normalReply = input.replying ? REPLY_CARD_HEIGHT : 0;
  const normalReplyMargin = input.replying ? 8 : 0;
  const normalNeed = normalHeader + normalPin + normalSearch + normalError
    + normalReply + normalReplyMargin + other + mentionBlock + DESIRED_LIST;
  // On opening or while keyboard closed, preserve the existing layout.
  // The measured child body is independent of descendants, so compacting
  // chrome doesn't create a measurement feedback loop.
  // The chat header is already compact regardless of IME state. Retain
  // the phone's compact accessory budgets while typing; only the extreme
  // viewport fallback is allowed to change the header's fixed geometry.
  const compact = measured && input.keyboardOpen && (width < 600 || normalNeed > upperBudget);
  let compactCenteredHeader = false;
  let headerClearance = normalHeader;
  let pinClearance = normalPin;
  let searchClearance = normalSearch;
  let errorClearance = normalError;
  let replyHeight = normalReply;
  let replyMarginBottom = normalReplyMargin;
  let pinCollapsed = false;
  if (compact) {
    // Single-row header: 44pt controls + 4pt top/bottom + 4pt clearance.
    headerClearance = safeTop + 56;
    pinClearance = input.pinned ? 40 : 0;
    searchClearance = input.searching ? Math.max(48, Math.ceil(21 * scale + 12)) : 0;
    errorClearance = input.error ? Math.max(36, Math.ceil(18 * scale + 12)) : 0;
    // Compact preview displays one line, with the complete accessible
    // sender/text summary. Let that line grow with accessibility scaling.
    replyHeight = input.replying ? Math.max(44, Math.ceil(18 * scale + 12)) : 0;
    replyMarginBottom = input.replying ? 4 : 0;
    // Preserve the iMessage centered avatar/name in ordinary phone IME
    // mode. Require meaningful remaining message space and all controls;
    // narrow, accessibility-scaled or very short screens keep the already
    // validated single-row escape rather than clip the composer.
    const centeredClearance = normalHeader;
    const centeredList = upperBudget - centeredClearance - pinClearance
      - searchClearance - errorClearance - replyHeight - replyMarginBottom - other - mentionBlock;
    compactCenteredHeader = width >= 320 && centeredList >= MIN_LIST && (scale <= 1.35 || centeredList >= 100);
    if (compactCenteredHeader) headerClearance = centeredClearance;
    const leftWithPin = upperBudget - headerClearance - pinClearance
      - searchClearance - errorClearance - replyHeight - replyMarginBottom - other;
    const interactiveNeed = mentionCount && !input.searching
      ? suggestionRow + MENTION_MARGIN : MIN_LIST;
    if (pinClearance && leftWithPin < interactiveNeed) {
      pinCollapsed = true;
      pinClearance = 0;
    }
  }
  const fixedUpper = headerClearance + pinClearance + searchClearance
    + errorClearance + replyHeight + replyMarginBottom + other;
  const availableForListAndMentions = Math.max(0, upperBudget - fixedUpper);
  let mentionMaxHeight = MENTION_MAX;
  let mentionOverlay = false;
  let usedMentionBlock = mentionBlock;
  if (compact && mentionCount) {
    // The active input accessory takes priority over message-list height.
    // Search uses the keyboard itself, not the chat composer; don't show
    // stale composer mention results over the search field.
    const candidate = input.searching ? 0
      : Math.min(mentionDesired, Math.max(0, availableForListAndMentions - MENTION_MARGIN));
    mentionOverlay = !input.searching && candidate < suggestionRow;
    mentionMaxHeight = mentionOverlay ? 0 : candidate;
    usedMentionBlock = mentionMaxHeight > 0 ? mentionMaxHeight + MENTION_MARGIN : 0;
  }
  return {
    usableHeight, compact, compactCenteredHeader, headerClearance, pinClearance, searchClearance,
    errorClearance, replyHeight, replyMarginBottom, composerMaxHeight,
    composerReserve, bottomGap, mentionMaxHeight, pinCollapsed, mentionOverlay,
    listBudget: Math.max(0, availableForListAndMentions - usedMentionBlock),
    upperBudget,
    upperConstrained: measured && fixedUpper > upperBudget,
    composerFits: measured && usableHeight >= composerReserve + bottomGap,
  };
}
