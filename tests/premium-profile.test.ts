import React from 'react';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({
  Text: 'span',
  View: 'div',
  StyleSheet: { hairlineWidth: 1 },
  useWindowDimensions: () => ({ width: 320, height: 720 }),
}));
vi.mock('react-native-reanimated', () => ({
  default: { View: 'div' },
  cancelAnimation: () => {},
  Easing: { cubic: 0, inOut: () => 0 },
  interpolate: () => 0,
  useAnimatedStyle: () => ({}),
  useSharedValue: (value: number) => ({ value }),
  withTiming: (value: number) => value,
}));
vi.mock('lucide-react-native/icons/chevron-down', () => ({ default: () => null }));
vi.mock('../client/ui', () => ({
  Card: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children),
}));
vi.mock('../client/Motion', () => ({
  FeedbackPressable: ({ children, accessibilityState }: { children: React.ReactNode; accessibilityState: { expanded: boolean } }) =>
    React.createElement('button', { 'aria-expanded': accessibilityState.expanded }, children),
}));
vi.mock('../client/motionEnvironment', () => ({ useReducedMotion: () => true }));
vi.mock('../src/utils/haptics', () => ({ hapticStrongSelection: () => Promise.resolve() }));
vi.mock('../src/theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: {
    orange: '#FF8800', blue: '#4477FF', purple: '#AA77FF', green: '#22AA66',
    pink: '#FF7799', periwinkle: '#9999FF', peach: '#FFAA88', lavender: '#BB99FF',
    danger: '#FF3333', dangerSurface: '#330000', dangerSurfaceInner: '#550000',
    text: '#FFFFFF', muted: '#AAAAAA', line: '#666666',
  } }),
}));

import ProfileSection from '../client/ProfileSection';

const { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server') as {
  renderToStaticMarkup: (node: React.ReactNode) => string;
};
const read = (path: string) => readFileSync(path, 'utf8');

describe('premium Profile and Settings', () => {
  it('does not render an unopened expensive profile body; expanded mount still renders it', () => {
    const build = (expanded: boolean, body: () => React.ReactNode) => renderToStaticMarkup(
      React.createElement(ProfileSection, {
        id: 'premium-test', title: 'Integrations', summary: 'Health and reminders', icon: null,
        expanded, children: React.createElement(body),
      }),
    );
    const body = vi.fn(() => React.createElement('span', null, 'Integration body'));
    expect(build(false, body)).toContain('Health and reminders');
    expect(body).not.toHaveBeenCalled();
    expect(build(true, body)).toContain('Integration body');
    expect(body).toHaveBeenCalledTimes(1);
  });

  it('retains visited forms and uses shared, bounded motion', () => {
    const section = read('client/ProfileSection.tsx');
    expect(section).toContain('(expanded || hasOpened) && children');
    expect(section).toContain('const reducedMotion = useReducedMotion()');
    expect(section).not.toContain('AccessibilityInfo.addEventListener');
    expect(section).toContain('duration = reducedMotion ? 0');
    expect(section).toContain('cancelAnimation(animatedHeight)');
    expect(section).toContain('accessibilityState={{ expanded }}');
  });

  it('shows explicit metric labels and defers all-time stats until the stats body mounts', () => {
    const profile = read('client/screens/ProfileScreen.tsx');
    expect(profile).toContain("['Weight', formatWeightKg(latestWeight, unitSystem)]");
    expect(profile).toContain("['Height', formatHeightCm(n.profile.height, unitSystem)]");
    expect(profile).toContain("['Resting burn (BMR)', bmr !== null");
    expect(profile).toContain('<YourStatsContent />');
    expect(profile.indexOf('const YourStatsContent =')).toBeLessThan(profile.indexOf('for (const log of d.logs)'));
    expect(profile).toContain('const goalsLookCustom = useMemo');
  });

  it('does not replace a matching selected section when search narrows, and exposes clear search', () => {
    const settings = read('client/screens/SettingsScreen.tsx');
    expect(settings).toContain('visibleSections.includes(current) ? current : visibleSections[0]!');
    expect(settings).toContain('accessibilityLabel="Clear settings search"');
    expect(settings).toContain('accessibilityState={{ expanded: openSection === title }}');
    expect(settings).toContain('accessibilityState={{ checked: value === option }}');
    expect(settings).toContain('if (value === option) return;');
    expect(settings).toContain('Could not check cloud storage. Reopen Chat Media to retry.');
    expect(settings).toContain("if (!n.user?.id) return;\n    let alive = true;");
  });
});

describe('grouped minimalist Profile and Settings', () => {
  it('uses grouped divider rows without remounting visited profile forms', () => {
    const profile = read('client/screens/ProfileScreen.tsx');
    const section = read('client/ProfileSection.tsx');
    expect(profile).toContain('sectionGroupOffset.current = event.nativeEvent.layout.y');
    expect(profile).toContain('const y = sectionGroupOffset.current + sectionY');
    expect(profile).toContain('sectionGroupOffset.current + y - 12');
    expect(section).toContain('borderBottomWidth: StyleSheet.hairlineWidth');
    expect(section).toContain('(expanded || hasOpened) && children');
    expect(section).not.toContain('<Card');
  });

  it('keeps every settings section in one searchable group, separated by hairlines', () => {
    const settings = read('client/screens/SettingsScreen.tsx');
    expect(settings).toContain('borderBottomWidth: visibleSections.at(-1) === title ? 0 : StyleSheet.hairlineWidth');
    expect(settings).toContain('visibleSections.length > 0 && (');
    const rows = [...settings.matchAll(/sectionRowStyle\('([^']+)'\)/g)].map(match => match[1]);
    expect(rows).toEqual(['Personal Info', 'App Settings', 'Chat Media', 'App Updates', 'Body Fat Precision', 'AI Scanner and Provider', 'Reset Password', 'Manage Subscription', 'Help and Support', 'Refer a Friend', 'Sources', 'About', 'Log Out']);
  });

  it('keeps journey goal states and nutrient semantics without decorative gradients', () => {
    const journey = read('client/CurrentJourneyCard.tsx');
    expect(journey).not.toContain('LinearGradient');
    expect(journey).toContain('backgroundColor: colors.cardInner');
    for (const marker of ['Goal reached', 'No weight yet', 'Stay in your healthy range', 'Your path', 'to go', 'Goal by', 'LOST SO FAR', 'GAINED SO FAR']) {
      expect(journey).toContain(marker);
    }
    for (const color of ['colors.orange', 'colors.pink', 'colors.blue', 'colors.yellow']) expect(journey).toContain(color);
    expect(journey).toContain('duration: reducedMotion ? 0 : 320');
    expect(journey).toContain('return () => cancelAnimation(animated)');
  });
});
