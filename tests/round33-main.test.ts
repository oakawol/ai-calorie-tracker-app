import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { globalAddResetsToToday, isExternalAddParams, isWidgetAddUrl } from '../shared/addEntryDate';
import { companionEventDecision, companionSeenKey } from '../shared/companionEvents';
import { onboardingMode, shouldResetJourneyStart } from '../shared/journeyMode';
import {
  LOW_MICRO_THRESHOLD_PCT,
  microPercentSpokenLabel,
  microSummary,
  spokenMicroLabel,
} from '../shared/microSummary';
import type { FoodLog } from '../shared/types';
import {
  weeklyAverage,
  weeklyAverageLabel,
  weeklyProteinAction,
  weeklyShareAverageLines,
} from '../shared/weeklyAverage';

const source = (path: string) => readFileSync(`${process.cwd()}/${path}`, 'utf8');
const log = (patch: Partial<FoodLog>): FoodLog => ({
  id: 'log',
  name: 'Custom food',
  serving: '1 serving',
  source: 'manual',
  macros: { calories: 100, protein: 5, carbs: 10, fat: 3 },
  date: '2026-12-21',
  meal: 'lunch',
  createdAt: '2026-12-21T06:00:00.000Z',
  ...patch,
});

describe('round33 main', () => {
  it('start new journey resets start weight and date only in new mode', () => {
    expect(onboardingMode('new')).toBe('new');
    expect(onboardingMode('review')).toBe('review');
    expect(onboardingMode(undefined)).toBe('review');
    expect(onboardingMode('anything')).toBe('review');
    expect(shouldResetJourneyStart('new', true)).toBe(true);
    expect(shouldResetJourneyStart('review', true)).toBe(false);
    expect(shouldResetJourneyStart('review', false)).toBe(true);

    const profile = source('client/screens/ProfileScreen.tsx');
    expect(profile).toContain("title=\"Start a new journey\" secondary onPress={() => router.push({ pathname: '/onboarding', params: { mode: 'new' } })}");
    expect(profile).toContain("params: { mode: 'review' }");
    const onboarding = source('app/onboarding.tsx');
    expect(onboarding).toContain('New journey mode belongs to the owner who opened it');
    expect(onboarding).toContain("const mode = requestedMode === 'new' && modeOwner === owner ? 'new' : 'review';");
    expect(onboarding).toContain("completeOnboarding(profile, { newJourney: mode === 'new' })");
    const store = source('src/store.tsx');
    expect(store).toContain("shouldResetJourneyStart(options?.newJourney ? 'new' : 'review'");
    expect(store).toContain('startWeight: explicitStart ? profile.weight');
    expect(store).toContain('journeyStartDate: explicitStart ? diaryToday');
  });

  it('global and widget add reset to today and past stays only from Nutrition', () => {
    for (const path of ['/', '/chat', '/progress', '/profile', '/ai-chat']) {
      expect(globalAddResetsToToday(path), path).toBe(true);
    }
    expect(globalAddResetsToToday('/log')).toBe(false);
    expect(globalAddResetsToToday('/log/')).toBe(false);

    expect(isExternalAddParams('Search', undefined)).toBe(true);
    expect(isExternalAddParams('Photo', undefined)).toBe(true);
    expect(isExternalAddParams('Search', '123')).toBe(false);
    expect(isExternalAddParams('Nope', undefined)).toBe(false);
    // Android and iOS widgets use the same link shape and shared code.
    expect(isWidgetAddUrl('reshape://log?mode=Search')).toBe(true);
    expect(isWidgetAddUrl('reshape://log?mode=Photo')).toBe(true);
    expect(isWidgetAddUrl('reshape://log')).toBe(false);
    expect(isWidgetAddUrl('reshape://chat?mode=Search')).toBe(false);

    const floating = source('client/FloatingAdd.tsx');
    expect(floating).toContain('if (globalAddResetsToToday(pathname)) n.setSelectedDate(n.todayDate);');
    const screen = source('client/screens/LogScreen.tsx');
    expect(screen).toContain('isExternalAddParams(params.mode, params.t)');
    expect(screen).toContain('if (isWidgetAddUrl(event.url)) setSelectedDate(today);');
    expect(screen).toContain('a past day chosen');
  });

  it('weekly unknown averages stay Unknown in advice and share text', () => {
    expect(weeklyAverage(0, 0)).toBeNull();
    expect(weeklyAverage(14000, 7)).toBe(2000);
    expect(weeklyAverageLabel(null, 'kcal')).toBe('Unknown');
    expect(weeklyAverageLabel(2000, 'kcal')).toBe('2,000 kcal');
    const unknownAction = weeklyProteinAction(null, 120);
    expect(unknownAction).toContain('while logging builds the picture');
    expect(unknownAction).not.toContain('Add about');
    expect(weeklyProteinAction(80, 120)).toContain('Add about 40 g');
    expect(weeklyShareAverageLines({
      averageCalories: null,
      goalCalories: 2000,
      averageProtein: null,
      goalProtein: 120,
    })).toEqual([
      'Average calories Unknown vs goal 2000 kcal',
      'Average protein Unknown vs goal 120 g',
    ]);

    const weekly = source('client/screens/WeeklyReportScreen.tsx');
    expect(weekly).toContain('const avgCalories = weeklyAverage(totals.calories, loggedDays.length);');
    expect(weekly).toContain('const avgProtein = weeklyAverage(totals.protein, loggedDays.length);');
    expect(weekly).toContain('Average protein is Unknown');
    expect(weekly).toContain('weeklyProteinAction(avgProtein, loggedGoalProtein)');
    expect(weekly).toContain('weeklyShareAverageLines');
    expect(weekly).toContain("dailyFiber === null ? 'Unknown'");
    expect(weekly).not.toContain(': 0;\n  const fiberFloor');
  });

  it('micro words show true percent while the bar percent stays capped', () => {
    const summary = microSummary([log({ micronutrients: { vitamin_c_mg: 225 } })], []);
    const vitaminC = summary.rows.find(row => row.key === 'vitamin_c_mg')!;
    expect(vitaminC.exactPct).toBe(250);
    expect(vitaminC.pctLabel).toBe('250%');
    expect(vitaminC.pct).toBe(100);
    expect(summary.vitaminsPct).toBe(250);
    expect(summary.vitaminsPctLabel).toBe('250% partial 1 of 11 known');
    expect(microPercentSpokenLabel(250, false)).toBe('250 percent');
    expect(microPercentSpokenLabel(0.4, true)).toBe('at least less than 1 percent');
    expect(microPercentSpokenLabel(null, false)).toBe('percent unknown');
    expect(spokenMicroLabel('≥250%')).toBe('at least 250 percent');

    const partial = microSummary([
      log({ id: 'known', micronutrients: { vitamin_c_mg: 225 } }),
      log({ id: 'unknown', name: 'Mystery food' }),
    ], []);
    expect(partial.rows.find(row => row.key === 'vitamin_c_mg')?.pctLabel).toBe('≥250%');

    const ui = source('client/ui.tsx');
    expect(ui).toContain('The bar itself is capped at full');
    expect(ui).toContain("accessibilityRole={accessibilityLabel ? 'progressbar' : undefined}");
    expect(ui).toContain('now: Math.round(safeValue * 100)');
    expect(ui).toContain('text: accessibilityValueText');
  });

  it('low micro chips use a threshold and clear accessibility', () => {
    expect(LOW_MICRO_THRESHOLD_PCT).toBe(70);
    const atThreshold = microSummary([log({
      micronutrients: { vitamin_a_mcg: 630, calcium_mg: 700 },
    })], []);
    expect(atThreshold.low).toEqual([]);
    const below = microSummary([log({
      micronutrients: { vitamin_a_mcg: 621, calcium_mg: 690 },
    })], []);
    expect(below.low.map(row => row.label)).toEqual(['Vitamin A', 'Calcium']);
    expect(below.low.map(row => row.pctLabel)).toEqual(['69%', '69%']);

    const card = source('client/MicronutrientsCard.tsx');
    expect(card).toContain('minHeight: 44');
    expect(card).toContain('microPercentSpokenLabel(row.exactPct, row.coveragePct < 100)');
    expect(card).toContain('accessibilityHint="Opens the full vitamins and minerals list"');
    expect(card).toContain('if (!low.length) return null;');
    expect(card).toContain("accessibilityLabel={row.label + ' progress'}");
    const today = source('client/screens/TodayScreen.tsx');
    expect(today).toContain('microAccessibilityLabel');
    expect(today).toContain('<LowChips low={micros.low} />');
    expect(today).not.toContain('<LowChips low={micros.low} onPress=');
  });

  it('companion resets by owner and cloud seed earns no praise', () => {
    const counts = { logs: 10, water: 4, weights: 2 };
    expect(companionEventDecision({
      owner: 'b', ownerChanged: true, previous: counts,
      next: { logs: 30, water: 9, weights: 5 },
      syncStatus: 'synced', previousSyncStatus: 'synced',
    })).toEqual({ kind: 'seed' });
    expect(companionEventDecision({
      owner: 'a', ownerChanged: false, previous: null, next: counts,
      syncStatus: 'syncing', previousSyncStatus: 'syncing',
    })).toEqual({ kind: 'seed' });
    // Cloud data landing while sync was already running only reseeds.
    expect(companionEventDecision({
      owner: 'a', ownerChanged: false, previous: counts,
      next: { ...counts, logs: 14 },
      syncStatus: 'syncing', previousSyncStatus: 'syncing',
    })).toEqual({ kind: 'seed' });
    // A local add moves sync from resting to syncing and still speaks.
    expect(companionEventDecision({
      owner: 'a', ownerChanged: false, previous: counts,
      next: { ...counts, logs: 11 },
      syncStatus: 'syncing', previousSyncStatus: 'synced',
    })).toEqual({ kind: 'speak', category: 'foodLogged', eventKey: 'a:foodLogged:11' });
    expect(companionEventDecision({
      owner: 'guest', ownerChanged: false, previous: counts,
      next: { ...counts, water: 5 },
      syncStatus: 'local', previousSyncStatus: 'local',
    })).toEqual({ kind: 'speak', category: 'water', eventKey: 'guest:water:5' });
    expect(companionEventDecision({
      owner: 'a', ownerChanged: false, previous: counts,
      next: { ...counts, logs: 9 },
      syncStatus: 'synced', previousSyncStatus: 'syncing',
    })).toEqual({ kind: 'none' });
    expect(companionSeenKey('owner-a')).not.toBe(companionSeenKey('owner-b'));
    expect(companionSeenKey('owner-a')).not.toContain('owner-a');

    const companion = source('src/components/GlobalCompanion.tsx');
    expect(companion).toContain("'syncStatus'");
    expect(companion).toContain('Owner reset');
    expect(companion).toContain('countsRef.current = null;');
    expect(companion).toContain('seenRef.current = {};');
    expect(companion).toContain('companionSeenKey(speakOwner)');
    expect(companion).toContain('Seeded');
    expect(companion).not.toContain("const SEEN_KEY = 'reshape.companion.seen.v1'");
  });

  it('new words are plain English with no long dashes', () => {
    for (const path of [
      'shared/journeyMode.ts',
      'shared/addEntryDate.ts',
      'shared/weeklyAverage.ts',
      'shared/companionEvents.ts',
    ]) {
      expect(source(path), path).not.toContain('—');
      expect(source(path), path).not.toContain('–');
    }
  });
});
