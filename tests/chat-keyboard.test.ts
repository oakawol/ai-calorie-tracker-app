import { describe, expect, it } from 'vitest';
import { chatComposerBottomMargin, chatKeyboardBehavior } from '../shared/chatKeyboard';

describe('chat keyboard handling', () => {
  it('lifts sheets with padding on iOS and height on Android', () => {
    expect(chatKeyboardBehavior('ios')).toBe('padding');
    expect(chatKeyboardBehavior('android')).toBe('height');
  });

  it('keeps the composer above the tab bar and snug above the keyboard', () => {
    expect(chatComposerBottomMargin(false)).toBe(118);
    expect(chatComposerBottomMargin(true)).toBe(10);
    expect(chatComposerBottomMargin(false, true)).toBe(18);
    expect(chatComposerBottomMargin(true, true)).toBe(10);
  });
});
