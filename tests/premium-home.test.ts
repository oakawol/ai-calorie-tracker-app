import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync('client/screens/TodayScreen.tsx', 'utf8');
const dashboard = source.slice(source.indexOf('export default function TodayScreen'), source.indexOf('const RoutinesCard ='));
const steps = source.slice(source.indexOf('const StepsPremiumCard ='), source.indexOf('function RoutineAddRow'));
const routines = source.slice(source.indexOf('const RoutinesCard ='), source.indexOf('const RewardsSheetContent ='));

describe('premium Home dashboard', () => {
  it('puts compact steps first after greeting and keeps the calorie and Nutrition access underneath', () => {
    expect(dashboard.indexOf('<IndoreWeather')).toBeLessThan(dashboard.indexOf('<StepsPremiumCard'));
    expect(dashboard.indexOf('<StepsPremiumCard')).toBeLessThan(dashboard.indexOf('<CalorieRing'));
    expect(dashboard.indexOf('<StepsPremiumCard')).toBeLessThan(dashboard.indexOf('<FestivalHomeDecoration'));
    expect(dashboard).toContain('onPress={openSteps}');
    expect(steps).toContain('accessibilityLabel="Open steps detail"');
    expect(steps).toContain('padding: compact ? 12 : 14, gap: 9');
    expect(steps).toContain('height: 7, borderRadius: 999');
    expect(steps).not.toContain('[0, 25, 50, 75, 100]');
    for (const label of ['Est. burn', 'Est. distance', 'Left']) expect(steps).toContain(label);
    expect(dashboard).toContain('accessibilityLabel="Open Nutrition for today" onPress={() => go(\'/log\')}');
    expect(dashboard).toContain('minHeight: 44, minWidth: 44');
    expect(dashboard.indexOf('<StepsPremiumCard')).toBeLessThan(dashboard.indexOf('<Deferred cacheKey="today-hydration-targets"'));
    expect(dashboard).toContain("fontVariant: ['tabular-nums']");
  });
  it('does not exaggerate small step totals or leave an infinite animation running', () => {
    expect(steps).toContain('Math.min(100, steps / Math.max(1, goal) * 100)');
    expect(steps).not.toContain('Math.max(7,');
    expect(steps).toContain('inputRange: [0, 100], outputRange: [0, 1]');
    expect(steps).toContain('{ iterations: 1 }');
    expect(steps).toContain('loop.stop(); shimmerAnim.stopAnimation()');
  });
  it('never paints previous account/day health and clears requests on focus loss', () => {
    expect(dashboard).toContain('healthSnapshot?.owner === owner && healthSnapshot?.date === clock.date');
    expect(dashboard).toContain('request === healthRequestRef.current');
    expect(dashboard).toContain('healthScopeRef.current.owner === owner');
    expect(dashboard).toContain('healthScopeRef.current.date === clock.date');
    expect(dashboard).toContain('healthScopeRef.current.foreground');
    expect(dashboard).toContain('clearInterval(timer); healthRequestRef.current += 1');
    expect(dashboard).toContain("appState !== 'background' && appState !== 'inactive'");
    expect(dashboard.match(/if \(!foreground\) return undefined;/g)).toHaveLength(2);
    expect(dashboard).toContain('summary.date !== clock.date');
  });
  it('refreshes color-dependent target cards on theme changes and avoids hidden reward content', () => {
    const targets = dashboard.slice(dashboard.indexOf('const targets = useMemo'), dashboard.indexOf('const doneCount'));
    expect(targets).toContain('color: colors.blue');
    expect(targets).toContain('[colors, goal.calories');
    expect(dashboard).toContain("sheet === 'rewards' ? <RewardsSheetContent active /> : null");
    expect(dashboard).toContain("animationType={reducedMotion ? 'none' : 'slide'}");
  });
  it('isolates routine work and keeps delete separate from the checkbox', () => {
    expect(dashboard).toContain("<RoutinesCard key={owner ?? 'guest'} compact={compact} />");
    expect(dashboard).not.toContain('setBusy(');
    expect(routines).toContain('pendingRef.current += 1');
    expect(routines).toContain('pendingRef.current -= 1');
    expect(routines).toContain('pendingRef.current === 0');
    const checkbox = routines.indexOf('accessibilityRole="checkbox"');
    const closeCheckbox = routines.indexOf('</FeedbackPressable>', checkbox);
    const remove = routines.indexOf("accessibilityLabel={'Delete routine '");
    expect(checkbox).toBeGreaterThan(-1);
    expect(closeCheckbox).toBeGreaterThan(checkbox);
    expect(remove).toBeGreaterThan(closeCheckbox);
    expect(routines).toContain('width: 44, minHeight: 44');
    expect(source).toContain("current.trim() === submitted ? '' : current");
  });
});
