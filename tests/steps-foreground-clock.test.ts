import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createStepsRefreshClock } from '../shared/stepsDetail';

describe('foreground step refresh',()=>{
  it('refreshes each minute while checking for a new local date each half minute',()=>{
    const tick=createStepsRefreshClock('2026-12-24');
    expect(tick('2026-12-24')).toBeNull();
    expect(tick('2026-12-24')).toBe('interval');
    expect(tick('2026-12-24')).toBeNull();
    expect(tick('2026-12-25')).toBe('day');
    expect(tick('2026-12-25')).toBeNull();
    expect(tick('2026-12-25')).toBe('interval');
  });
  it('new focus starts its own timer phase and previous day reads fail both screens guards',()=>{
    const tick=createStepsRefreshClock('2026-12-25');
    expect(tick('2026-12-25')).toBeNull();
    const progress=readFileSync('client/screens/ProgressScreen.tsx','utf8');
    const today=readFileSync('client/screens/TodayScreen.tsx','utf8');
    expect(progress).toContain('stepsVisibleRef.current && localDate() === date');
    expect(today).toContain('&& healthScopeRef.current.focused');
    expect(today).toContain('&& localDate() === clock.date');
  });
});
