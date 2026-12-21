import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  isTabletLandscape,
  TABLET_COLUMN_GAP,
  TABLET_CONTENT_MAX_WIDTH,
  TABLET_NAVBAR_MAX_WIDTH,
  tabletContentWidth,
  tabletNavbarLeft,
  tabletNavbarWidth,
} from '../shared/tabletLayout';

describe('tablet landscape layout', () => {
  it('only treats native landscape tablets as tablet landscape', () => {
    expect(isTabletLandscape(1180, 820, 'android')).toBe(true);
    expect(isTabletLandscape(1180, 820, 'ios')).toBe(true);
    expect(isTabletLandscape(820, 1180, 'android')).toBe(false);
    expect(isTabletLandscape(430, 932, 'ios')).toBe(false);
    expect(isTabletLandscape(1440, 900, 'web')).toBe(false);
  });

  it('centers content and the bottom navbar at preview widths', () => {
    expect(TABLET_CONTENT_MAX_WIDTH).toBe(1180);
    expect(TABLET_NAVBAR_MAX_WIDTH).toBe(760);
    expect(TABLET_COLUMN_GAP).toBe(24);
    expect(tabletContentWidth(1600)).toBe(1180);
    expect(tabletContentWidth(900)).toBe(900);
    expect(tabletNavbarWidth(1600)).toBe(760);
    expect(tabletNavbarLeft(1600)).toBe(420);
    expect(tabletNavbarWidth(720)).toBe(688);
    expect(tabletNavbarLeft(720)).toBe(16);
  });

  it('uses bottom navigation and two Nutrition columns on tablet landscape', () => {
    const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
    const page = readFileSync('client/ui.tsx', 'utf8');
    const log = readFileSync('client/screens/LogScreen.tsx', 'utf8');
    const floatingAdd = readFileSync('client/FloatingAdd.tsx', 'utf8');

    expect(layout).toContain('const desktop = width >= 900 && !tabletLandscape');
    expect(layout).toContain('tabletLandscape && { left: tabletNavbar.left, right: undefined, width: tabletNavbar.width }');
    expect(layout).toContain('maxWidth: tabletLandscape ? TABLET_CONTENT_MAX_WIDTH : 1320');
    expect(page).toContain('maxWidth: TABLET_CONTENT_MAX_WIDTH, alignSelf: \'center\', paddingHorizontal: 34');
    expect(log).toContain('Nutrition summary');
    expect(log).toContain('>Meals</Text>');
    expect(log).toContain('flex: 1.08');
    expect(log).toContain('flex: 0.92');
    expect(log).toContain("{ width: '100%', minWidth: 0, gap: 8, paddingBottom: 8 }");
    expect(log).toContain("flexBasis: '47%'");
    expect(log).toContain('alignItems: \'flex-start\'');
    expect(floatingAdd).toContain('right: tabletLandscape ? 24');
    expect(floatingAdd).toContain('bottom: Math.max(112, insets.bottom + 102)');
  });

  it('keeps phone portrait structure and strong tablet tap haptics', () => {
    const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
    const log = readFileSync('client/screens/LogScreen.tsx', 'utf8');
    const floatingAdd = readFileSync('client/FloatingAdd.tsx', 'utf8');

    expect(log).toContain('<Heading eyebrow="NUTRITION"');
    expect(log).toContain('width: tabletLandscape ? undefined : 54');
    expect(log).toContain('tabletLandscape ? hapticStrongSelection() : hapticRingTick()');
    expect(log).toContain("onPress={() => { void hapticStrongSelection(); setMeal(m.id);");
    expect(layout).toContain('tabletLandscape ? hapticStrongSelection() : hapticTabSelect()');
    expect(floatingAdd).toContain('tabletLandscape ? hapticStrongSelection() : hapticButtonPress()');
  });
});
