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
    expect(section).toContain('hapticTabSelect');
    expect(section).not.toContain('AsyncStorage');
  });
});
