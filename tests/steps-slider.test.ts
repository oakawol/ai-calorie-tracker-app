import { describe, expect, it } from 'vitest';
import { snapSteps, stepsDifficulty } from '../shared/steps';

describe('daily steps slider', () => {
  it('snaps to five hundred step ticks', () => {
    expect(snapSteps(8240)).toBe(8000);
    expect(snapSteps(8260)).toBe(8500);
    expect(snapSteps(99999)).toBe(16000);
  });
  it('labels difficulty', () => {
    expect(stepsDifficulty(6000)).toBe('Gentle');
    expect(stepsDifficulty(8000)).toBe('Steady');
    expect(stepsDifficulty(12000)).toBe('Active');
    expect(stepsDifficulty(14000)).toBe('Very Active');
  });
});
