import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
const add = readFileSync('client/FloatingAdd.tsx', 'utf8');
describe('premium lightweight navigation', () => {
  it('disables chrome blur while chat is immersive', () => {
    expect(layout.match(/immersive \? <View pointerEvents="none" style=\{\[StyleSheet.absoluteFill, \{ backgroundColor: colors.card \}\]\} \/> : <GuardedBlurView/g)).toHaveLength(2);
    expect(layout).toContain('freezeOnBlur: false');
  });
  it('guards duplicate food navigation and retains all methods', () => {
    expect(add.indexOf('if (navigatingRef.current) return;')).toBeLessThan(add.indexOf("router.push({ pathname: '/log'"));
    expect(add).toContain('navigatingRef.current = false;');
    for (const mode of ['Photo', 'Voice', 'Search', 'Barcode']) expect(add).toContain("mode: '" + mode + "'");
    expect(add).toContain('accessibilityRole="header"');
    expect(add).not.toContain('icons/check');
  });
});
