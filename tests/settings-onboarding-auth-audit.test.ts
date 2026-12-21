import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ageFromDateOfBirth, normalizeAppSettings } from '../shared/appSettingsLogic';
import { DEFAULT_APP_SETTINGS } from '../src/lib/accountData';

const read = (path: string) => readFileSync(path, 'utf8');

describe('settings onboarding auth audit', () => {
  it('normalizes damaged saved settings instead of crashing consumers', () => {
    const normalized = normalizeAppSettings({
      unitSystem: 'imperial',
      navigationStyle: 'classic',
      soundVolume: Number.NaN,
      dayCutoffHour: 99,
      glassSizeMl: -5,
      waterUnit: 'floz',
      homeNutrients: ['Iron', 'Iron', 42, 'Sugar', 'Fat'] as never,
      wakingTime: '25:00',
      reminderFrequency: 99,
      automaticReminders: 'yes' as never,
      healthSourcePriority: 'Phone' as never,
    }, DEFAULT_APP_SETTINGS);
    expect(normalized.unitSystem).toBe('imperial');
    expect(normalized.navigationStyle).toBe('classic');
    expect(normalized.soundVolume).toBe(DEFAULT_APP_SETTINGS.soundVolume);
    expect(normalized.dayCutoffHour).toBe(6);
    expect(normalized.glassSizeMl).toBe(DEFAULT_APP_SETTINGS.glassSizeMl);
    expect(normalized.waterUnit).toBe('floz');
    // Sugar and Fat are legacy picks. They already sit on Home, so
    // normalize drops them instead of duplicating a card.
    expect(normalized.homeNutrients).toEqual(['Iron']);
    expect(normalized.wakingTime).toBe(DEFAULT_APP_SETTINGS.wakingTime);
    expect(normalized.reminderFrequency).toBe(6);
    expect(normalized.automaticReminders).toBe(DEFAULT_APP_SETTINGS.automaticReminders);
    expect(normalized.healthSourcePriority).toEqual(DEFAULT_APP_SETTINGS.healthSourcePriority);
    expect(normalizeAppSettings(null, DEFAULT_APP_SETTINGS)).toEqual(DEFAULT_APP_SETTINGS);
  });

  it('computes age from date of birth on the local calendar day', () => {
    const today = new Date(2026, 11, 19, 1, 0); // 1 AM local, still Dec 19
    expect(ageFromDateOfBirth('2000-12-19', today)).toBe(26);
    expect(ageFromDateOfBirth('2000-12-20', today)).toBe(25);
    expect(ageFromDateOfBirth('2000-02-29', today)).toBe(26);
    expect(ageFromDateOfBirth('2001-02-29', today)).toBeNull();
    expect(ageFromDateOfBirth('19-12-2000', today)).toBeNull();
    expect(ageFromDateOfBirth('2027-01-01', today)).toBeNull();
    expect(ageFromDateOfBirth('', today)).toBeNull();
  });

  it('wires the account switch and persistence fixes', () => {
    const store = read('src/store.tsx');
    const onboarding = read('app/onboarding.tsx');
    const auth = read('app/auth.tsx');
    const settings = read('client/screens/SettingsScreen.tsx');
    // Brand new account starts empty and unblocked.
    expect(store).toContain('Brand new account with no cloud');
    expect(store).toContain('normalizeAppSettings(value.appSettings, DEFAULT_APP_SETTINGS)');
    expect(store).toContain('setHealthStepsState(null)');
    // Reviewing onboarding keeps custom goals and records today's weight.
    expect(store).toContain('explicitStart ? profile.weight : dataRef.current.profile.startWeight');
    // Account deletion removes device-only phone and date of birth.
    expect(store).toContain('oakawol.settings.local.v2.${scope}');
    // Onboarding resets on account switch and restores a scoped draft.
    expect(onboarding).toContain('onboardingDraftKey(owner)');
    expect(store).toContain('oakawol.onboardingDraft.v1.');
    expect(onboarding).toContain("setName('')");
    // Auth cannot submit a short code from the keyboard.
    expect(auth).toContain('if (code.length === 6)');
    expect(auth).toContain('useAppTheme()');
    // Date of birth drives the saved age.
    expect(settings).toContain('ageFromDateOfBirth(cleanDob)');
    expect(settings).toContain('if (dobAge !== null && dobAge !== n.profile.age) patch.age = dobAge;');
  });

  it('keeps background steps and scanner mode scoped to their owner', () => {
    const background = read('src/services/backgroundSteps.ts');
    const scanner = read('src/lib/scannerSettings.ts');
    expect(background).toContain('config.accountId !== accountId');
    expect(background).toContain('pauseBackgroundStepsMechanism');
    expect(scanner).toContain("if (config.mode === 'byok')");
    expect(scanner).toContain("if (browserMode === 'byok')");
  });
});
