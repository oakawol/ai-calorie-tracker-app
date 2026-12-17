import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const tabLayout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
const rootLayout = readFileSync('app/_layout.tsx', 'utf8');

describe('mounted frozen tabs', () => {
  it('keeps visited tab screens mounted and frozen while blurred', () => {
    expect(rootLayout).toContain('enableFreeze(true)');
    expect(tabLayout).toContain('freezeOnBlur: true');
    expect(tabLayout).toContain('lazy: true');
    expect(tabLayout).toContain('detachInactiveScreens');
    expect(tabLayout).toContain('tabBar={() => null}');
    expect(tabLayout).not.toContain('<Slot />');
  });

  it('declares every route in the tab group', () => {
    for (const name of ['index', 'log', 'chat', 'progress', 'profile', 'ai-chat']) {
      expect(tabLayout).toContain(`name="${name}"`);
    }
  });
});
