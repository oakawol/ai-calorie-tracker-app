import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { baselineStepsForActivity, reminderPlan } from '../shared/appSettingsLogic';
import { calculateTdeeBreakdown, normalizeActivity } from '../shared/nutrition';
import { DEFAULT_PROFILE } from '../shared/seed';
import { crossedStepMilestones, highestFreshStepMilestone } from '../shared/stepMilestones';

const read = (path: string) => readFileSync(path, 'utf8');

describe('round37 main', () => {
  it('zero reminder plan never reads as on and cannot turn on', () => {
    // Wake 10:45 PM with the untouched 11:00 PM default rolls
    // to the next day in round38 so a night shift plan exists.
    expect(reminderPlan('10:45 PM', 3, '11:00 PM')).toHaveLength(3);
    expect(reminderPlan('8:00 AM', 3, '8:20 AM')).toEqual([]);
    expect(reminderPlan('8:00 AM', 3, '11:00 PM')).toHaveLength(3);

    const notifications = read('src/services/notifications.ts');
    expect(notifications).toContain('plan.length > 0 && matchesPlan(own, plan, accountId)');
    expect(notifications).toContain(
      "throw new Error('No reminder time fits in your day. Change your waking time first.')",
    );
    // The zero guard runs before any permission prompt.
    const guardAt = notifications.indexOf('planFor(settings).length === 0');
    const permissionAt = notifications.indexOf('requestPermissionsAsync', guardAt);
    expect(guardAt).toBeGreaterThan(-1);
    expect(permissionAt).toBeGreaterThan(guardAt);

    const card = read('client/NativeIntegrationsCard.tsx');
    expect(card).toContain('No reminder time fits in your day. Change your waking time in Settings first.');
    expect(card).toContain('plan.length ?');

    const prompt = read('client/ReminderPrompt.tsx');
    expect(prompt).toContain(
      'reminderPlan(n.appSettings.wakingTime, n.appSettings.reminderFrequency, n.appSettings.sleepingTime).length === 0) return;',
    );
    expect(prompt).toContain('disabled={busy || rows.length === 0}');
    expect(prompt).toContain('No reminder time fits in your day. Change your waking time in Settings first.');
  });

  it('step milestone rank uses the real threshold and goal percent wins ties', () => {
    // 75 percent of 10000 is 7500, above the 6000 step mark.
    expect(highestFreshStepMilestone(7600, 10000, [])).toBe('pct-75');
    // 50 percent of 4000 ties the 2000 step mark. Goal copy wins.
    expect(highestFreshStepMilestone(2000, 4000, [])).toBe('pct-50');
    // 100 percent of 8000 ties the 8000 step mark. Goal copy wins.
    expect(highestFreshStepMilestone(8000, 8000, [])).toBe('pct-100');
    // Past the goal the higher step mark wins again.
    expect(highestFreshStepMilestone(12000, 8000, [])).toBe('steps-12000');
    // A seen goal percent does not block the tied step mark.
    expect(highestFreshStepMilestone(8000, 8000, ['pct-100'])).toBe('steps-8000');
    expect(highestFreshStepMilestone(8000, 8000, crossedStepMilestones(8000, 8000))).toBeNull();
    // Odd goals keep the same ceil threshold the crossed list uses.
    expect(highestFreshStepMilestone(6001, 8001, [])).toBe('pct-75');
    // Unknown goal stays unknown. Only step marks rank.
    expect(highestFreshStepMilestone(4500, 0, [])).toBe('steps-4000');
    expect(highestFreshStepMilestone(0, 8000, [])).toBeNull();
  });

  it('profile activity 1.8 is selectable in the same row style and math supports it', () => {
    const profile = read('client/screens/ProfileScreen.tsx');
    expect(profile).toContain("[1.8, 'Dynamic movement', 'Moving all day with hard training', 'running']");
    // Same radio row as every other level. No new visual system.
    expect(profile).toContain('accessibilityState={{ checked: p.activity === activity }}');

    expect(normalizeActivity(1.8)).toBe(1.8);
    expect(baselineStepsForActivity(1.8)).toBe(12000);
    const breakdown = calculateTdeeBreakdown({ ...DEFAULT_PROFILE, activity: 1.8 as const });
    expect(breakdown.baselineSteps).toBe(12000);
    expect(breakdown.maintenance).toBe(Math.round(breakdown.bmr * 1.8));
  });

  it('goal celebration seen is removed when scope fails before showing', () => {
    const today = read('client/screens/TodayScreen.tsx');
    const writeAt = today.indexOf('seen.add(next);');
    const scopeAt = today.indexOf('!celebrationMountedRef.current', writeAt);
    const removeAt = today.indexOf('seen.delete(next);', writeAt);
    const showAt = today.indexOf('setCelebration(next);', writeAt);
    expect(writeAt).toBeGreaterThan(-1);
    expect(scopeAt).toBeGreaterThan(writeAt);
    expect(removeAt).toBeGreaterThan(scopeAt);
    expect(showAt).toBeGreaterThan(removeAt);
    // The removal is saved, not only held in memory.
    expect(today.slice(removeAt, showAt)).toContain(
      'await AsyncStorage.setItem(storageKey, JSON.stringify([...seen]));',
    );
  });
});
