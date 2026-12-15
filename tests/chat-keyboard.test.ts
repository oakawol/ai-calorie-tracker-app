import { describe, expect, it } from 'vitest';
import { CHAT_INPUT_STYLE } from '../shared/chatInput';
import {
  CHAT_KEYBOARD_GAP,
  chatComposerBottomMargin,
  chatComposerBottomPadding,
  chatKeyboardBehavior,
} from '../shared/chatKeyboard';

describe('chat keyboard handling', () => {
  it('lifts sheets with padding on iOS and height on Android', () => {
    expect(chatKeyboardBehavior('ios')).toBe('padding');
    expect(chatKeyboardBehavior('android')).toBe('height');
  });

  it('keeps a comfortable gap above the keyboard', () => {
    expect(CHAT_KEYBOARD_GAP).toBe(24);
    expect(chatComposerBottomMargin(false)).toBe(118);
    expect(chatComposerBottomMargin(true)).toBe(24);
    expect(chatComposerBottomMargin(false, true)).toBe(18);
    expect(chatComposerBottomMargin(true, true)).toBe(24);
    expect(chatComposerBottomPadding(true)).toBe(24);
    expect(chatComposerBottomPadding(false)).toBe(18);
  });

  it('shares one baseline for placeholder cursor and typed text', () => {
    expect(CHAT_INPUT_STYLE.paddingTop).toBe(CHAT_INPUT_STYLE.paddingBottom);
    expect(CHAT_INPUT_STYLE.minHeight).toBeGreaterThanOrEqual(
      CHAT_INPUT_STYLE.lineHeight + CHAT_INPUT_STYLE.paddingTop + CHAT_INPUT_STYLE.paddingBottom,
    );
    expect(CHAT_INPUT_STYLE.includeFontPadding).toBe(true);
    expect(CHAT_INPUT_STYLE.textAlignVertical).toBe('center');
  });
});
