import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const tabLayout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
const rootLayout = readFileSync('app/_layout.tsx', 'utf8');

describe('mounted unfrozen tabs', () => {
  it('keeps visited tab screens mounted without freezing touches', () => {
    expect(rootLayout).toContain('enableFreeze(false)');
    expect(tabLayout).toContain('freezeOnBlur: false');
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
