import { describe, expect, it } from 'vitest';
import { DAILY_QUOTES, dailyQuote } from '../shared/quotes';
import { shiftDate } from '../shared/dates';

describe('daily motivational quote', () => {
  it('has a unique quote pool', () => {
    expect(DAILY_QUOTES.length).toBeGreaterThanOrEqual(60);
    expect(new Set(DAILY_QUOTES).size).toBe(DAILY_QUOTES.length);
  });

  it('rotates daily without repeating until the cycle ends', () => {
    const quotes = Array.from({ length: DAILY_QUOTES.length }, (_, i) => dailyQuote(shiftDate('2026-12-13', i)));
    expect(new Set(quotes).size).toBe(DAILY_QUOTES.length);
    expect(dailyQuote(shiftDate('2026-12-13', DAILY_QUOTES.length))).toBe(quotes[0]);
  });
});
