import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const tabLayout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
const rootLayout = readFileSync('app/_layout.tsx', 'utf8');
const deferred = readFileSync('client/Deferred.tsx', 'utf8');
const today = readFileSync('client/screens/TodayScreen.tsx', 'utf8');
const log = readFileSync('client/screens/LogScreen.tsx', 'utf8');
const progress = readFileSync('client/screens/ProgressScreen.tsx', 'utf8');
const garden = readFileSync('client/PixelGardenCard.tsx', 'utf8');

describe('mounted unfrozen tabs', () => {
  it('keeps visited tab screens attached without freezing touches', () => {
    expect(rootLayout).toContain('enableFreeze(false)');
    expect(tabLayout).toContain('freezeOnBlur: false');
    expect(tabLayout).toContain('lazy: true');
    // Detaching inactive screens made every return to a visited tab pay a
    // native reattach of the whole ScrollView tree, which read as lag on
    // iPhone and cheap Android. Visited tabs now stay attached and hidden,
    // so switching back is a visibility flip. Freeze stays off because it
    // historically broke touches; hidden loop animations gate on focus.
    expect(tabLayout).toContain('detachInactiveScreens={false}');
    expect(tabLayout).not.toContain('detachInactiveScreens screenOptions');
    expect(tabLayout).toContain('tabBar={() => null}');
    expect(tabLayout).not.toContain('<Slot />');
  });

  it('declares every route in the tab group', () => {
    for (const name of ['index', 'log', 'chat', 'progress', 'profile', 'ai-chat']) {
      expect(tabLayout).toContain(`name="${name}"`);
    }
  });

  it('answers a tab press instantly before navigation settles', () => {
    const press = tabLayout.indexOf('const onTabPress = useCallback');
    const preview = tabLayout.indexOf('setPreviewIndex(index);', press);
    const navigate = tabLayout.indexOf('router.navigate(TABS[index]!.path as never);', press);
    expect(press).toBeGreaterThan(-1);
    expect(preview).toBeGreaterThan(press);
    expect(navigate).toBeGreaterThan(preview);
    // The pill springs to the chosen slot on press too, not after the route.
    expect(tabLayout).toContain('slotForTab(index) * tabWidthRef.current');
  });

  it('keeps diary changes from rerendering the chrome and navigator', () => {
    // Header, navbar, sidebar and Tabs are memo components fed primitives,
    // so a new diary data identity rerenders only the thin shell.
    for (const name of ['DesktopSidebar', 'TabHeader', 'MobileTabBar', 'TabNavigator']) {
      expect(tabLayout).toContain(`const ${name} = React.memo(`);
    }
    expect(tabLayout).toContain('streakCurrent={n.streak.current}');
    expect(tabLayout).toContain('<TabNavigator bg={colors.bg} />');
    expect(tabLayout).not.toContain('{ ...nutritionData');
  });
});

describe('below-fold deferral', () => {
  it('reveals after interactions and a frame, with a timeout fallback', () => {
    expect(deferred).toContain('InteractionManager.runAfterInteractions');
    expect(deferred).toContain('requestAnimationFrame');
    expect(deferred).toContain('setTimeout(reveal, timeoutMs)');
    expect(deferred).toContain('task.cancel()');
    // Placeholder holds height so the scroll position does not jump.
    expect(deferred).toContain('minHeight');
    // Once shown it stays shown, including across remounts with a cache key.
    expect(deferred).toContain('shownKeys');
  });

  it('defers Home sections below the calorie card only', () => {
    const calorieCard = today.indexOf('TODAY CALORIES');
    const hydration = today.indexOf('<Deferred cacheKey="today-hydration-targets"');
    const belowFold = today.indexOf('<Deferred cacheKey="today-below-fold"');
    expect(calorieCard).toBeGreaterThan(-1);
    expect(hydration).toBeGreaterThan(calorieCard);
    expect(belowFold).toBeGreaterThan(hydration);
    expect(today.indexOf('Routines')).toBeGreaterThan(belowFold);
  });

  it('defers Nutrition meals, micronutrients and the search library', () => {
    expect(log).toContain('<Deferred cacheKey="log-below-fold"');
    expect(log).toContain('<Deferred cacheKey="log-search-library"');
    expect(log).toContain('<Deferred cacheKey="log-meals"');
    expect(log).toContain('<Deferred cacheKey="log-micronutrients"');
    // Search box itself is never deferred.
    const searchBox = log.indexOf('Search meals');
    expect(searchBox).toBeGreaterThan(-1);
    expect(log.indexOf('<Deferred cacheKey="log-search-library"')).toBeGreaterThan(searchBox);
  });

  it('defers Progress chart, photos and badges below the top stats', () => {
    const topStats = progress.indexOf('Days nourished');
    const chart = progress.indexOf('<Deferred cacheKey="progress-chart"');
    const belowFold = progress.indexOf('<Deferred cacheKey="progress-below-fold"');
    expect(topStats).toBeGreaterThan(-1);
    expect(chart).toBeGreaterThan(topStats);
    expect(belowFold).toBeGreaterThan(chart);
    expect(progress.indexOf('Badges')).toBeGreaterThan(belowFold);
    expect(progress.indexOf('>Photos<')).toBeGreaterThan(belowFold);
  });

  it('stops hidden loop animations while a tab stays attached', () => {
    // Progress streak flame and the Pixel Garden harvest pulse looped even
    // behind another tab once screens stay attached.
    expect(progress).toContain('kind="streakFlame" size={28} active={focused}');
    expect(garden).toContain('useIsFocused');
    expect(garden).toContain('stage === 3 && !reducedMotion && focused');
    expect(garden).toContain('cancelAnimation(pulse)');
    // Already focus gated loops stay gated.
    expect(today).toContain("const shimmerActive = focused && appActive && fill > 0 && !reduced && Platform.OS !== 'android'");
    expect(today).toContain('if (!shimmerActive)');
    expect(today).toContain('loop.stop(); shimmerAnim.stopAnimation();');
    // Nutrition's always-on decorative loops have been removed altogether.
    expect(log).not.toContain('Animated.loop(');
    expect(log).not.toContain('AppState.addEventListener');
  });
});
