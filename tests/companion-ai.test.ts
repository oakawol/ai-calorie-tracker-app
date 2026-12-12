import { describe, expect, it } from 'vitest';
import { getCompanionTimeState } from '../src/services/companionAI';

describe('Stardew AI Companion Circadian State', () => {
  it('wakes up in the morning (5am - 10:59am)', () => {
    expect(getCompanionTimeState(7).state).toBe('waking');
  });

  it('stays awake during the day (11am - 8:59pm)', () => {
    expect(getCompanionTimeState(14).state).toBe('awake');
  });

  it('gets sleepy at night (9pm - 4:59am)', () => {
    expect(getCompanionTimeState(23).state).toBe('sleepy');
    expect(getCompanionTimeState(2).state).toBe('sleepy');
  });
});
