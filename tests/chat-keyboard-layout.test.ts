import { describe, expect, it } from 'vitest';
import { availableChatKeyboardLayout, type AvailableChatKeyboardLayoutInput } from '../shared/chatKeyboardLayout';
import { floatingChatHeaderClearance } from '../shared/floatingChatHeader';
import { REPLY_CARD_HEIGHT } from '../shared/replyCard';

const base: AvailableChatKeyboardLayoutInput = {
  platform: 'ios', bodyHeight: 568, keyboardOpen: true, composerBottom: 292,
  width: 320, safeTop: 20, measuredComposerHeight: 66, pinned: true, replying: true,
};

describe('adaptive chat keyboard layout', () => {
  it('preserves normal premium layout before measurement and without the IME', () => {
    for (const input of [
      { ...base, bodyHeight: 0 },
      { ...base, bodyHeight: 568, keyboardOpen: false, composerBottom: 14 },
      { ...base, width: 768, safeTop: 47, bodyHeight: 1024, composerBottom: 312 },
    ]) {
      const result = availableChatKeyboardLayout(input);
      expect(result.compact).toBe(false);
      expect(result.headerClearance).toBe(floatingChatHeaderClearance(input.width, input.safeTop));
      expect(result.pinClearance).toBe(48);
      expect(result.replyHeight).toBe(REPLY_CARD_HEIGHT);
      expect(result.replyMarginBottom).toBe(8);
      expect(result.composerMaxHeight).toBe(input.keyboardOpen ? 66 : 106);
      expect(result.pinCollapsed).toBe(false);
    }
  });

  it('keeps the approved compact centered header at identical height on both platforms and keyboard states', () => {
    const normalPhone = { ...base, width: 390, safeTop: 47, bodyHeight: 844, composerBottom: 312 };
    const ios = availableChatKeyboardLayout(normalPhone);
    const android = availableChatKeyboardLayout({ ...normalPhone, platform: 'android', bodyHeight: 544, composerBottom: 12 });
    expect(ios).toEqual(android);
    expect(ios).toMatchObject({ compact: true, compactCenteredHeader: true, headerClearance: 131, pinClearance: 40, replyHeight: 44, composerFits: true });
    expect(ios.headerClearance).toBe(floatingChatHeaderClearance(390,47));
    expect(ios.listBudget).toBeGreaterThanOrEqual(100);
    const closed=availableChatKeyboardLayout({ ...normalPhone, keyboardOpen:false, composerBottom:14 });
    expect(closed.compact).toBe(false); expect(closed.compactCenteredHeader).toBe(false);
    expect(closed.headerClearance).toBe(ios.headerClearance);
    const compactFallback=availableChatKeyboardLayout(base);
    expect(compactFallback.compact).toBe(true); expect(compactFallback.compactCenteredHeader).toBe(false);
    const large=availableChatKeyboardLayout({ ...normalPhone, fontScale:2.5 });
    expect(large.compactCenteredHeader).toBe(true);
  });

  it('does not change the permanent centered header when ordinary keyboards show or hide', () => {
    for (const width of [320, 360, 390, 420, 834]) {
      for (const platform of ['android','ios']) {
        const bodyHeight=platform==='android'?410:710;
        const open=availableChatKeyboardLayout({...base, width, safeTop:24, platform, bodyHeight, composerBottom:platform==='android'?12:312, replying:false, pinned:true});
        const closed=availableChatKeyboardLayout({...base, width, safeTop:24, platform, bodyHeight:710, keyboardOpen:false, composerBottom:14, replying:false, pinned:true});
        expect(open.headerClearance).toBe(closed.headerClearance);
        expect(open.composerFits).toBe(true);
      }
    }
  });

  it('subtracts iOS IME once and does not subtract already resized Android', () => {
    const ios = availableChatKeyboardLayout(base);
    const android = availableChatKeyboardLayout({
      ...base, platform: 'android', bodyHeight: 288, composerBottom: 12,
    });
    // Android residual-overlay padding also produces the same measured body.
    expect(android).toEqual(ios);
    expect(ios.usableHeight).toBe(288);
    expect(ios.bottomGap).toBe(12);
    expect(ios.upperBudget).toBe(208);
  });

  it('fits the complete compact composer and keeps the pin and reply context', () => {
    const value = availableChatKeyboardLayout(base);
    // Native Yoga reference: 320×568 portrait, safeTop20, keyboard280.
    // Original: input y290–356 under keyboard top288, 0/66 visible.
    // Compact: upper208, input68, gap12; input y208–276, 68/68 visible.
    expect(value).toMatchObject({
      compact: true, headerClearance: 76, pinClearance: 40,
      replyHeight: 44, replyMarginBottom: 4, composerReserve: 68,
      listBudget: 44, upperConstrained: false, composerFits: true,
    });
    expect(value.upperBudget + value.composerReserve + value.bottomGap).toBe(value.usableHeight);
  });

  it('keeps a full readable accessibility-scaled input line', () => {
    const value = availableChatKeyboardLayout({ ...base, fontScale: 2.5, measuredComposerHeight: 44 });
    expect(value.composerMaxHeight).toBe(75);
    expect(value.composerReserve).toBe(77);
    expect(value.replyHeight).toBe(57);
    expect(value.composerFits).toBe(true);
    expect(value.pinCollapsed).toBe(true);
    expect(value.pinClearance).toBe(0);
    expect(value.listBudget).toBeGreaterThanOrEqual(24);
  });

  it('prioritizes at least one selectable mention row over the message list', () => {
    const value = availableChatKeyboardLayout({ ...base, mentionCount: 5 });
    expect(value.pinCollapsed).toBe(true);
    expect(value.mentionOverlay).toBe(false);
    expect(value.mentionMaxHeight).toBeGreaterThanOrEqual(48);
    expect(value.mentionMaxHeight).toBeLessThanOrEqual(248);
    expect(value.listBudget).toBeGreaterThanOrEqual(0);
    expect(value.headerClearance + value.pinClearance + value.replyHeight + value.replyMarginBottom
      + value.mentionMaxHeight + 6 + value.listBudget).toBeLessThanOrEqual(value.upperBudget);
  });

  it('does not show stale composer mentions with search input active', () => {
    const value = availableChatKeyboardLayout({ ...base, searching: true, mentionCount: 6 });
    expect(value.compact).toBe(true);
    expect(value.mentionMaxHeight).toBe(0);
    expect(value.mentionOverlay).toBe(false);
    expect(value.pinCollapsed).toBe(true);
    expect(value.composerFits).toBe(true);
  });

  it('signals an overlay instead of an invisible partial mention row in extreme space', () => {
    const value = availableChatKeyboardLayout({
      ...base, platform: 'android', bodyHeight: 180, composerBottom: 12,
      fontScale: 2.5, mentionCount: 6,
    });
    expect(value).toMatchObject({
      compact: true, pinCollapsed: true, mentionOverlay: true, mentionMaxHeight: 0,
      upperConstrained: true, listBudget: 0, composerFits: true,
    });
    expect(value.upperBudget).toBe(91);
    // Bounded upper sibling can clip excess chrome without moving input.
    expect(value.upperBudget + value.composerReserve + value.bottomGap).toBe(180);
  });

  it('handles invalid measurements without negative geometry or false compaction', () => {
    const value = availableChatKeyboardLayout({
      ...base, bodyHeight: Number.NaN, composerBottom: Number.POSITIVE_INFINITY,
      measuredComposerHeight: -20, fontScale: Number.NaN, otherAccessoryHeight: -100,
    });
    expect(value.compact).toBe(false);
    expect(value.usableHeight).toBe(0);
    expect(value.listBudget).toBe(0);
    expect(value.composerFits).toBe(false);
    for (const field of Object.values(value)) {
      if (typeof field === 'number') expect(Number.isFinite(field) && field >= 0).toBe(true);
    }
  });

  it('maintains finite bounded geometry across seeded valid viewport combinations', () => {
    let seed = 191238;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    for (let i = 0; i < 2000; i++) {
      const input = {
        ...base,
        platform: random() < 0.5 ? 'android' : 'ios',
        bodyHeight: 160 + Math.floor(random() * 1000),
        composerBottom: random() < 0.5 ? 12 : 250 + Math.floor(random() * 100),
        width: 320 + Math.floor(random() * 600), safeTop: Math.floor(random() * 60),
        fontScale: 1 + random() * 2, pinned: random() < 0.5, replying: random() < 0.5,
        searching: random() < 0.5, error: random() < 0.5, mentionCount: Math.floor(random() * 6),
        otherAccessoryHeight: random() < 0.2 ? Math.floor(random() * 250) : 0,
      };
      if (input.platform === 'android') input.composerBottom = 12;
      const value = availableChatKeyboardLayout(input);
      for (const field of Object.values(value)) {
        if (typeof field === 'number') expect(Number.isFinite(field) && field >= 0).toBe(true);
      }
      expect(value.mentionMaxHeight).toBeLessThanOrEqual(248);
      expect(value.listBudget).toBeLessThanOrEqual(value.upperBudget);
      if (value.composerFits) expect(value.upperBudget + value.composerReserve + value.bottomGap).toBeCloseTo(value.usableHeight);
      if (value.compact && value.mentionOverlay) expect(value.mentionMaxHeight).toBe(0);
      if (!value.compact) expect(value.headerClearance).toBe(floatingChatHeaderClearance(input.width, input.safeTop));
    }
  });
});
