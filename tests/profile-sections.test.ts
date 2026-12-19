import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Profile collapsed sections', () => {
  it('keeps basic profile visible and collapses the large sections', () => {
    const profile = readFileSync('client/screens/ProfileScreen.tsx', 'utf8');
    expect(profile).toContain('<ProfileAvatar');
    for (const id of [
      'weekly-report',
      'current-journey',
      'your-stats',
      'edit-journey',
      'daily-target',
      'profile-photo',
      'ai-scanner',
      'reminders-health',
      'settings',
      'account',
      'privacy-reports',
      'danger-zone',
    ]) {
      expect(profile).toContain(`id="${id}"`);
    }
    expect(profile).not.toContain('id="appearance"');
    expect(profile).toContain('<View style={{ height: 64 }} />');
  });

  it('remembers expanded sections only for the app session', () => {
    const section = readFileSync('client/ProfileSection.tsx', 'utf8');
    expect(section).toContain('const expandedThisSession = new Set<string>()');
    expect(section).toContain('expandedThisSession.has(id)');
    expect(section).toContain('accessibilityState={{ expanded }}');
    expect(section).toContain('ChevronDown');
    expect(section).toContain('hapticStrongSelection');
    expect(section).toContain("position: 'absolute'");
    expect(section).toContain('animatedHeight');
    expect(section).toContain('reduceMotionChanged');
    expect(section).not.toContain('AsyncStorage');
  });
});

describe('Profile buttons in black and white themes', () => {
  it('uses theme aware danger and selected states', () => {
    const profile = readFileSync('client/screens/ProfileScreen.tsx', 'utf8');
    const section = readFileSync('client/ProfileSection.tsx', 'utf8');
    const ui = readFileSync('client/ui.tsx', 'utf8');
    expect(section).toContain('colors.dangerSurface');
    expect(section).not.toContain('#2A1116');
    expect(profile).toContain('C.dangerSurfaceInner');
    expect(profile).toContain('C.onDanger');
    expect(profile).not.toContain('#FFD7D7');
    expect(profile).not.toContain('#1A0B0F');
    expect(ui).toContain('disabled ? colors.muted');
    expect(ui).toContain('borderColor: disabled ? colors.line');
  });
});


describe('Approved Profile order and Current Journey', () => {
  it('keeps Profile photo above Weekly Report and approved section order', () => {
    const profile = readFileSync('client/screens/ProfileScreen.tsx', 'utf8');
    const ids = ['profile-photo', 'weekly-report', 'current-journey', 'your-stats', 'reminders-health', 'edit-journey', 'daily-target', 'account', 'privacy-reports', 'danger-zone'];
    // Your stats is a granular memoised section now; its render position
    // is where the screen mounts it, not where the component is defined.
    const positions = ids.map((id) => id === 'your-stats' ? profile.indexOf('<YourStatsSection') : profile.indexOf(`id="${id}"`));
    expect(profile).toContain('id="your-stats"');
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(profile).toContain('scrollSectionIntoView');
    expect(profile).toContain('CurrentJourneyCollapsed');
  });

  it('renders premium journey states with real values', () => {
    const journey = readFileSync('client/CurrentJourneyCard.tsx', 'utf8');
    for (const text of ['LOST SO FAR', 'GAINED SO FAR', 'Your path', 'Daily targets', 'Edit journey', 'No weight yet', 'Goal reached', 'Stay in your healthy range', 'friendlyJourneyDate']) {
      expect(journey).toContain(text);
    }
    expect(journey).not.toContain('Preview sample');
  });

  it('renders approved profile photo editor', () => {
    const editor = readFileSync('client/ProfilePhotoEditor.tsx', 'utf8');
    for (const text of ['Shows in header, chat and reports', 'Take photo', 'Gallery', 'Change photo', 'Remove', 'Square crop preview']) {
      expect(editor).toContain(text);
    }
  });
});
