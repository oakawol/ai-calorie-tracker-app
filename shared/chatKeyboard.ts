export function chatKeyboardBehavior(platform: string): 'padding' | 'height' {
  return platform === 'ios' ? 'padding' : 'height';
}

export function chatComposerBottomMargin(keyboardOpen: boolean, immersive = false): number {
  if (keyboardOpen) return 10;
  return immersive ? 18 : 118;
}
