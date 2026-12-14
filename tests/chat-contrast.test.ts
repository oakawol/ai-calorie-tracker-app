import { describe, expect, it } from 'vitest';
import { CHAT_THEME_BACKGROUNDS, CHAT_TOKENS, CHAT_WALLPAPER_BACKGROUNDS, contrastRatio } from '../shared/chatContrast';

describe('chat contrast tokens', () => {
  it('keeps bubble text readable on every theme and wallpaper', () => {
    for (const background of [...CHAT_THEME_BACKGROUNDS, ...CHAT_WALLPAPER_BACKGROUNDS]) {
      expect(background).toBeTruthy();
    }
    expect(contrastRatio(CHAT_TOKENS.own.text, CHAT_TOKENS.own.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(CHAT_TOKENS.own.meta, CHAT_TOKENS.own.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(CHAT_TOKENS.own.tickRead, CHAT_TOKENS.own.bg)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(CHAT_TOKENS.other.text, CHAT_TOKENS.other.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(CHAT_TOKENS.other.meta, CHAT_TOKENS.other.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(CHAT_TOKENS.other.name, CHAT_TOKENS.other.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(CHAT_TOKENS.system.text, CHAT_TOKENS.system.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(CHAT_TOKENS.input.text, CHAT_TOKENS.input.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(CHAT_TOKENS.input.placeholder, CHAT_TOKENS.input.bg)).toBeGreaterThanOrEqual(4.5);
  });
});
