import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Home cards', () => {
  it('does not show Coach or Pixel Garden', () => {
    const today = readFileSync('client/screens/TodayScreen.tsx', 'utf8');
    expect(today).not.toContain('WeeklyCoachCard');
    expect(today).not.toContain('PixelGardenCard');
    expect(today).toContain('Today food');
  });
});
