export function chatKeyboardBehavior(platform: string): 'padding' | 'height' {
  return platform === 'ios' ? 'padding' : 'height';
}

export function chatComposerBottomMargin(keyboardOpen: boolean): number {
  return keyboardOpen ? 10 : 118;
}
