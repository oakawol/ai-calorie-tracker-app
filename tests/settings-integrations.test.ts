import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Settings integrations layout', () => {
  it('uses concise premium status cards', () => {
    const source = readFileSync('client/NativeIntegrationsCard.tsx', 'utf8');
    for (const label of ['Background Steps', 'Last check', 'Turn off', 'Send test', 'NtfyAlertsCard']) {
      expect(source).toContain(label);
    }
    expect(source).not.toContain('app band ho tab bhi');
    expect(source).not.toContain('background task registered');
    expect(source).not.toContain('EAS project id');
  });

  it('keeps standalone Settings inside safe areas', () => {
    const settings = readFileSync('client/screens/SettingsScreen.tsx', 'utf8');
    const ui = readFileSync('client/ui.tsx', 'utf8');
    expect(settings).toContain('<Page safeArea automaticallyAdjustKeyboardInsets={false} refreshing={pullRefresh.refreshing} onRefresh={pullRefresh.onRefresh}');
    expect(ui).toContain('paddingTop: safeArea ? insets.top : 0');
    expect(ui).toContain('Math.max(156, insets.bottom + 132)');
  });
});
