import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepsPercent } from '../shared/stepsCard';

const overlay = readFileSync('client/MessageActionOverlay.tsx', 'utf8');
const stepsCard = readFileSync('client/StepsChatCard.tsx', 'utf8');

describe('round 16 chat layout', () => {
  it('scrolls the action overlay inside safe-area padding', () => {
    expect(overlay).toContain("import { useSafeAreaInsets } from 'react-native-safe-area-context';");
    expect(overlay).toContain('const insets = useSafeAreaInsets();');
    for (const side of ['top', 'bottom', 'left', 'right']) {
      expect(overlay).toContain(`Math.max(18, insets.${side} + 12)`);
    }
    expect(overlay).toContain('<ScrollView');
    expect(overlay).toContain('contentContainerStyle={styles.contentScrollContent}');
    expect(overlay).toContain("contentScrollContent: { flexGrow: 1, justifyContent: 'center'");
    expect(overlay).toContain('showsVerticalScrollIndicator={false}');
    // Outside tap still closes and content taps still stay inside.
    expect(overlay).toContain('accessibilityLabel="Close message options"');
    expect(overlay).toContain('onStartShouldSetResponder={() => true}');
  });

  it('dismisses the composer keyboard and avoids it if it returns', () => {
    expect(overlay).toContain('if (visible) Keyboard.dismiss();');
    // The menu content and the emoji picker each sit in an avoider.
    expect(overlay.match(/<KeyboardAvoidingView/g)).toHaveLength(2);
    expect(overlay).toContain('style={styles.contentAvoider}');
    expect(overlay).toContain('keyboardShouldPersistTaps="handled"');
  });

  it('keeps menu text flexible and font-capped in fixed chrome', () => {
    expect(overlay).toContain(
      "menuText: { flex: 1, flexShrink: 1, minWidth: 0, fontSize: 18, lineHeight: 24, fontWeight: '500' }",
    );
    const cappedMenuLabels = overlay.match(
      /<Text numberOfLines=\{1\} adjustsFontSizeToFit minimumFontScale=\{0\.82\} maxFontSizeMultiplier=\{1\.15\} style=\{\[styles\.menuText/g,
    );
    // Save video, Save/Share/Copy photo, Open/Copy/Share link,
    // Cancel sending, Reply, Pin and Unsend/Delete for me.
    expect(cappedMenuLabels).toHaveLength(11);
    expect(overlay).toContain('<Text maxFontSizeMultiplier={1.1} style={emojiStyle}>');
    expect(overlay).toContain('maxFontSizeMultiplier={1.15} style={[styles.sender,');
    expect(overlay).toContain('maxFontSizeMultiplier={1.15} style={[styles.time,');
  });

  it('offers Save Share Copy photo rows only through optional props', () => {
    for (const prop of ['onSavePhoto', 'onSharePhoto', 'onCopyPhoto']) {
      expect(overlay).toContain(`${prop}?: () => void;`);
      expect(overlay).toContain(
        `!queued && message.kind === 'image' && message.mediaStatus !== 'processing' && message.mediaStatus !== 'failed' && ${prop}`,
      );
      // Close first so a share sheet never presents under this modal.
      expect(overlay).toContain(`onClose(); ${prop}();`);
    }
    expect(overlay).toContain('>Save photo</Text>');
    expect(overlay).toContain('>Share photo</Text>');
    expect(overlay).toContain('>Copy photo</Text>');
    expect(overlay.indexOf('>Save photo</Text>')).toBeLessThan(overlay.indexOf('>Share photo</Text>'));
    expect(overlay.indexOf('>Share photo</Text>')).toBeLessThan(overlay.indexOf('>Copy photo</Text>'));
    expect(overlay.indexOf('>Copy photo</Text>')).toBeLessThan(overlay.indexOf('>Reply</Text>'));
    // One claimed menu action per open covers the new rows too.
    expect(overlay.match(/claimMenuAction\(\)/g)?.length).toBeGreaterThanOrEqual(11);
  });

  it('shrinks the steps ring and padding on narrow cards and large fonts', () => {
    expect(stepsCard).toContain('const { width, fontScale } = useWindowDimensions();');
    expect(stepsCard).toContain('const compact = cardWidth < 300;');
    expect(stepsCard).toContain(
      'const ringSize = cardWidth < 252 || fontScale > 1.45 ? 86 : compact || fontScale > 1.25 ? 98 : RING_SIZE;',
    );
    expect(stepsCard).toContain('const ringRadius = ringSize / 2 - 8;');
    expect(stepsCard).toContain('const ringCircumference = 2 * Math.PI * ringRadius;');
    expect(stepsCard).toContain('paddingHorizontal: cardPadding, paddingTop: cardPadding');
    expect(stepsCard).toContain('width: ringSize - 28');
    expect(stepsCard).not.toContain('RING_RADIUS');
    expect(stepsCard).not.toContain('RING_CIRCUMFERENCE');
  });

  it('caps the steps badge at 999+% but speaks the real percent', () => {
    const extreme = {
      steps: 250000, goal: 100, distanceKm: 500, burnKcal: 10000,
      date: '2026-12-21', capturedAt: Date.now(), source: 'Health app',
    };
    expect(stepsPercent(extreme)).toBe(250000);
    expect(stepsCard).toContain("const badgePercent = percent > 999 ? '999+%' : `${percent}%`;");
    expect(stepsCard).toContain('>{badgePercent}</Text>');
    expect(stepsCard).toContain('${percent} percent complete.');
    expect(stepsCard).toContain('flexShrink: 0, maxWidth: 104');
  });

  it('caps every steps card text and keeps stat text flexible', () => {
    const textCount = stepsCard.match(/<Text/g)?.length ?? 0;
    const cappedCount = stepsCard.match(/maxFontSizeMultiplier=/g)?.length ?? 0;
    expect(textCount).toBeGreaterThan(0);
    expect(cappedCount).toBe(textCount);
    expect(stepsCard).toContain("flexShrink: 1, minWidth: 0, color: '#22C55E'");
    expect(stepsCard).toContain('flexShrink: 1, minWidth: 0, color: CREAM,');
    expect(stepsCard).toContain('flexShrink: 1, minWidth: 0, color: AMBER,');
    expect(stepsCard).toContain('>BURN</Text>');
    expect(stepsCard).toContain('>DISTANCE</Text>');
  });

  it('preserves the Warm Amber steps design', () => {
    expect(stepsCard).toContain("const AMBER = '#F59E0B';");
    expect(stepsCard).toContain("const AMBER_SOFT = 'rgba(245,158,11,0.13)';");
    expect(stepsCard).toContain("const CREAM = '#FFF7E8';");
    expect(stepsCard).toContain("backgroundColor: '#211609'");
    expect(stepsCard).toContain("colors={['#1A120B', '#2B1A0E']}");
    expect(stepsCard).toContain('<Stop offset="0" stopColor="#FBBF24" />');
    expect(stepsCard).toContain('<Stop offset="1" stopColor="#D97706" />');
  });
});
