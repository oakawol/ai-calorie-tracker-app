import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
const add = readFileSync('client/FloatingAdd.tsx', 'utf8');
describe('premium lightweight navigation', () => {
  it('uses flat borderless header and opaque monochrome bottom navigation without native blur', () => {
    const header = layout.slice(layout.indexOf("const TabHeader ="), layout.indexOf("const MobileTabBar ="));
    expect(header).toContain("borderWidth: 0, borderBottomWidth: 0, backgroundColor: 'transparent'");
    expect(header).not.toContain("StyleSheet.absoluteFill");
    expect(header).toContain(">CALORIE TRACKER</Text>");
    expect(layout).toContain("backgroundColor: colors.card, borderColor: colors.line");
    expect(layout).not.toContain('GuardedBlurView');
    expect(layout).toContain('freezeOnBlur: false');
    expect(layout).toContain("pointerEvents={immersive ? 'none' : 'auto'}");
    expect(layout).toContain("backgroundColor: colors.cardInner, borderWidth: 0");
    expect(layout).toContain("color={active ? colors.text : colors.muted}");
    expect(layout).not.toContain("colors[tab.accent]");
    expect(layout).toContain('backgroundColor: colors.danger');
    expect(layout).toContain('streakFlame" size={23} active={!immersive} loop={false}');
  });
  it('keeps selection compact, safe-area aware and respects reduce motion', () => {
    expect(layout).toContain('bottom: navLayout.paddingBottom');
    expect(layout).toContain('navigationBarLayout(n.appSettings.navigationStyle, insets.bottom)');
    expect(layout).toContain('if (reducedMotion) { pillX.setValue(target); return; }');
    expect(layout).toContain('pillIntentRef.current?.target === target && pillIntentRef.current.reduced === reducedMotion');
    expect(layout).toContain('const index = navigate ? previewRef.current : activeIndex');
    expect(layout).toContain('if (index < 0 || index >= TABS.length)');
    expect(layout).toContain('if (!pillPanRef.current) pillPanRef.current = PanResponder.create');
    expect(layout).not.toContain('<PopValue');
  });
  it('guards duplicate food navigation and retains all methods', () => {
    expect(add.indexOf('if (navigatingRef.current) return;')).toBeLessThan(add.indexOf("router.push({ pathname: '/log'"));
    expect(add).toContain('navigatingRef.current = false;');
    for (const mode of ['Photo', 'Voice', 'Search', 'Barcode']) expect(add).toContain("mode: '" + mode + "'");
    expect(add).toContain('accessibilityRole="header"');
    expect(add).not.toContain('icons/check');
    expect(add).not.toContain('GuardedBlurView');
    expect(add).toContain('backgroundColor: C.text');
    expect(add).toContain('<Plus color={C.bg}');
    expect(add).toContain("animationType={reducedMotion ? 'none' : 'slide'}");
    expect(add).toContain('<ScrollView style={{ flexShrink: 1 }}');
    expect(add).toContain('accessibilityViewIsModal');
    expect(add).toContain('compact ? 44 : 46');
    expect(add).toContain('paddingBottom: Math.max(22, insets.bottom + 14)');
    expect(add).toContain('borderBottomWidth: index === ACTIONS.length - 1 ? 0 : StyleSheet.hairlineWidth');
    expect(add).toContain('contentContainerStyle={{ paddingBottom: 2 }}');
    expect(add).not.toContain('backgroundColor: C.cardInner');
  });
});
