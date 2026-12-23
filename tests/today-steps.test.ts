import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveTodaySteps, showHealthConnectLine } from '../shared/todaySteps';

const today = readFileSync('client/screens/TodayScreen.tsx', 'utf8');

describe('today steps after midnight', () => {
  it('shows zero when health is connected and no sample exists yet today', () => {
    expect(resolveTodaySteps({ connected: true, summaryLoaded: true, summarySteps: null })).toBe(0);
    expect(resolveTodaySteps({ connected: true, summaryLoaded: true, summarySteps: 0 })).toBe(0);
    expect(resolveTodaySteps({ connected: true, summaryLoaded: true, summarySteps: 1234 })).toBe(1234);
  });

  it('keeps unknown when not connected or the read failed', () => {
    expect(resolveTodaySteps({ connected: false, summaryLoaded: false, summarySteps: null })).toBeNull();
    expect(resolveTodaySteps({ connected: null, summaryLoaded: false, summarySteps: null })).toBeNull();
    expect(resolveTodaySteps({ connected: true, summaryLoaded: false, summarySteps: null })).toBeNull();
  });

  it('shows the connect line only when truly not connected', () => {
    expect(showHealthConnectLine(false)).toBe(true);
    expect(showHealthConnectLine(true)).toBe(false);
    expect(showHealthConnectLine(null)).toBe(false);
    expect(today).toContain('showConnect={showHealthConnectLine(healthConnected)}');
    expect(today).toContain('steps === null && showConnect');
  });

  it('keeps the greeting on one clean full width line', () => {
    expect(today).not.toContain("replace(', ', ',\\n')");
    expect(today).toContain('const greeting = homeGreeting(hour, firstName);');
    expect(today).toContain('<Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[s.sub, { color: C.muted, fontSize: 14, lineHeight: 20 }]}>{greeting}</Text>');
  });
});
