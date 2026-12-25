/** The measured inner flex body is AFTER native resize and KAV residual
 * padding on BOTH platforms. Do not subtract keyboard height again. */
export interface CoachKeyboardLayoutInput {
  bodyHeight: number;
  keyboardOpen: boolean;
  safeTop: number;
  safeBottom: number;
  fontScale?: number;
  hasPhoto?: boolean;
  hasVoiceNote?: boolean;
  smartFallback?: boolean;
  /** Reserve inline tools before opening them; callers may pass false if
   * their tools are already an overlay. Default true keeps the threshold
   * stable when the tools button itself is pressed. */
  reserveInlineTools?: boolean;
  /** Optional measured intrinsic NORMAL heights, including margins. Never
   * feed a previously compact/capped node's measurement back as normal. */
  normalPhotoHeight?: number;
  normalVoiceNoteHeight?: number;
  normalToolsHeight?: number;
  normalHeaderHeight?: number;
  normalSmartHintHeight?: number;
}
export interface CoachKeyboardLayout {
  compact: boolean;
  usableHeight: number;
  /** Keep the normal header unless compact. Compact header uses a single
   * row of 44pt controls plus safe-area/top/bottom padding. */
  headerHeight: number;
  smartHintHeight: number;
  /** Compact tools menu uses a non-flow popover/native action menu. */
  toolsOverlay: boolean;
  photoHeight: number;
  photoOverlay: boolean;
  voiceNoteHeight: number;
  voiceNoteOverlay: boolean;
  inputMaxHeight: number;
  composerReserve: number;
  upperBudget: number;
  listBudget: number;
  /** A keyboard-dismiss escape is required if the entire scaled line and
   * its controls cannot physically fit even after removing optional UI. */
  composerFits: boolean;
}
const nn = (value: number | undefined) => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
const DESIRED_LIST = 36;
const ROW_EXTRA = 10; // 4pt padding each side + enclosing borders.
export function availableCoachKeyboardLayout(input: CoachKeyboardLayoutInput): CoachKeyboardLayout {
  const usableHeight = nn(input.bodyHeight);
  const scale = Math.max(1, nn(input.fontScale) || 1);
  const safeTop = nn(input.safeTop);
  const normalInput = Math.max(input.keyboardOpen ? 74 : 104, Math.ceil(22 * scale + 18));
  const minInput = Math.max(42, Math.ceil(22 * scale + 18));
  // Existing outer composer: 4(top)+8(bottom) when IME open; border.
  const outer = (input.keyboardOpen ? 4 + 8 : 8 + Math.max(14, nn(input.safeBottom) + 8)) + 1;
  const normalHeader = Math.max(safeTop + (input.keyboardOpen ? 9 : 16) + Math.max(44, Math.ceil(40 * scale)) + 1, nn(input.normalHeaderHeight));
  const normalPhoto = input.hasPhoto ? Math.max(54, Math.ceil(34 * scale)) + 8 : 0;
  const normalVoice = input.hasVoiceNote ? Math.ceil(15 * scale) + 6 : 0;
  const normalTools = input.reserveInlineTools === false ? 0 : Math.max(17, Math.ceil(17 * scale)) + 16 + 12 + 8 + 1;
  const normalHint = input.smartFallback ? Math.ceil(15 * scale) + 4 : 0;
  let photoHeight = input.hasPhoto ? Math.max(normalPhoto, nn(input.normalPhotoHeight)) : 0;
  let voiceNoteHeight = input.hasVoiceNote ? Math.max(normalVoice, nn(input.normalVoiceNoteHeight)) : 0;
  const toolsHeight = normalTools ? Math.max(normalTools, nn(input.normalToolsHeight)) : 0;
  let smartHintHeight = input.smartFallback ? Math.max(normalHint, nn(input.normalSmartHintHeight)) : 0;
  let headerHeight = normalHeader;
  let inputMaxHeight = normalInput;
  let photoOverlay = false;
  let voiceNoteOverlay = false;
  // Reserve optional normal tool row even closed, to make compact decision
  // stable while opening it. Before a body measurement, preserve UI.
  const normalReserve = outer + ROW_EXTRA + Math.max(44, normalInput) + photoHeight + voiceNoteHeight + toolsHeight;
  const compact = usableHeight > 0 && input.keyboardOpen &&
    headerHeight + smartHintHeight + normalReserve + DESIRED_LIST > usableHeight;
  if (compact) {
    headerHeight = safeTop + 44 + 9 + 1;
    // A compact header may show the smart warning as accessible info rather
    // than allocating a second flow row.
    smartHintHeight = 0;
    photoHeight = input.hasPhoto ? Math.max(36, Math.ceil(17 * scale)) + 4 : 0;
    voiceNoteHeight = input.hasVoiceNote ? Math.ceil(15 * scale) + 4 : 0;
    const rowFloor = outer + ROW_EXTRA + Math.max(44, minInput);
    // Preserve a complete input and its controls before optional previews.
    // If previews cannot fit, an accessible tools/menu item must expose
    // remove photo / full note rather than dropping them.
    if (headerHeight + rowFloor + photoHeight + voiceNoteHeight > usableHeight && voiceNoteHeight) {
      voiceNoteOverlay = true;
      voiceNoteHeight = 0;
    }
    if (headerHeight + rowFloor + photoHeight + voiceNoteHeight > usableHeight && photoHeight) {
      photoOverlay = true;
      photoHeight = 0;
    }
    const availableInput = usableHeight - headerHeight - outer - ROW_EXTRA - photoHeight - voiceNoteHeight - DESIRED_LIST;
    inputMaxHeight = Math.max(minInput, Math.min(normalInput, Math.floor(availableInput)));
  }
  const composerReserve = outer + ROW_EXTRA + Math.max(44, inputMaxHeight)
    + photoHeight + voiceNoteHeight + (compact ? 0 : toolsHeight);
  const upperBudget = Math.max(0, usableHeight - composerReserve);
  return {
    compact, usableHeight, headerHeight, smartHintHeight, toolsOverlay: compact,
    photoHeight, photoOverlay, voiceNoteHeight, voiceNoteOverlay, inputMaxHeight,
    composerReserve, upperBudget, listBudget: Math.max(0, upperBudget - headerHeight - smartHintHeight),
    composerFits: usableHeight > 0 && composerReserve <= usableHeight,
  };
}
