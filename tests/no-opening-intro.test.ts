import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('app opening', () => {
  it('opens straight to Home without sprite intro or welcome line', () => {
    const today = readFileSync('client/screens/TodayScreen.tsx', 'utf8');
    const root = readFileSync('app/_layout.tsx', 'utf8');
    expect(today).not.toContain('CompanionIntro');
    expect(today).not.toContain('WelcomeLine');
    expect(root).not.toContain('CompanionIntro');
    expect(existsSync('src/components/CompanionIntro.tsx')).toBe(false);
    expect(existsSync('src/components/WelcomeLine.tsx')).toBe(false);
    expect(existsSync('shared/companionIntro.ts')).toBe(false);
    expect(existsSync('shared/welcomeLine.ts')).toBe(false);
  });
});
