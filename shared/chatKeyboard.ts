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
