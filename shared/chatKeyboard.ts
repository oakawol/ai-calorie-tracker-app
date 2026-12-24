export const CHAT_KEYBOARD_GAP = 24;

export function chatKeyboardBehavior(platform: string): 'padding' | 'height' {
  return platform === 'ios' ? 'padding' : 'height';
}

export function chatComposerBottomMargin(keyboardOpen: boolean, immersive = false): number {
  if (keyboardOpen) return CHAT_KEYBOARD_GAP;
  return immersive ? 18 : 118;
}

export function chatComposerBottomPadding(keyboardOpen: boolean): number {
  return keyboardOpen ? CHAT_KEYBOARD_GAP : 18;
}

/** The composer consumes its own layout height. Reserve the legacy overlay
 * clearance only while upload progress or a jump pill actually occupies it.
 * Keyboard-open behavior is unchanged, including the upload bar exception. */
export function roomChatListBottomPadding(keyboardOpen: boolean, uploadBarVisible: boolean, jumpPillVisible: boolean): number {
  if (uploadBarVisible || (!keyboardOpen && jumpPillVisible)) return 76;
  return keyboardOpen ? 12 : 8;
}

/**
 * Keyboard animation timing shared by both chats.
 * iOS reports its own duration. Android reports after the keyboard is up,
 * so the composer glides with a fixed calm duration instead of jumping.
 */
export function chatKeyboardAnimationDuration(platform: string, eventDuration?: number): number {
  if (platform === 'ios' && eventDuration && eventDuration > 0) return eventDuration;
  return 240;
}
