import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(`${process.cwd()}/${path}`, 'utf8');

describe('sleep section removal', () => {
  it('removes visible sleep cards fields and entries while keeping Recovery', () => {
    const home = read('client/screens/TodayScreen.tsx');
    const profile = read('client/screens/ProfileScreen.tsx');
    const weekly = read('client/screens/WeeklyReportScreen.tsx');
    const onboarding = read('app/onboarding.tsx');
    const settings = read('client/screens/SettingsScreen.tsx');
    const report = read('server/calorie-api/report.mjs');

    expect(home).not.toContain('>Sleep</Text>');
    expect(home).not.toContain('Save sleep');
    expect(home).not.toContain('Sleep is training');
    expect(home).toContain('label="Recovery"');
    expect(home).toContain('sleepMinutes:');

    expect(profile).not.toContain('Sleep start');
    expect(profile).not.toContain('Sleep end');
    expect(profile).not.toContain('Sleep goal hours');
    expect(profile).not.toContain('sleep ${sleepHours} hours');

    expect(weekly).not.toContain('>Sleep</Text>');
    expect(weekly).not.toContain('Log sleep for last night');
    expect(weekly).not.toContain('protect sleep');

    expect(onboarding).not.toContain('weight and sleep');
    expect(settings).not.toContain('Sleeping time');

    expect(report).not.toContain('Activity and Sleep');
    expect(report).not.toContain('Sleep nights');
    expect(report).not.toContain('Average sleep');
    expect(report).not.toContain("['SLEEP'");
    expect(report).toContain('sleepLogs');
  });
});
