import { describe, expect, it } from 'vitest';
import {
  COMPANION_MEANINGFUL_COOLDOWN_MS,
  COMPANION_QUIET_COOLDOWN_MS,
  shouldCompanionSpeak,
} from '../shared/companionSpeech';

describe('companion speech cooldown', () => {
  it('does not repeat the same event during scrolling or rerenders', () => {
    expect(shouldCompanionSpeak({
      now: 100000,
      lastSpokeAt: 0,
      reason: 'meaningful',
      eventKey: 'step:3',
      lastEventKey: 'step:3',
    })).toBe(false);
  });

  it('keeps focus and route comments quiet for the full cooldown', () => {
    const base = { lastSpokeAt: 1000, eventKey: 'focus:weight', lastEventKey: 'step:2' };
    expect(shouldCompanionSpeak({ ...base, now: 1000 + COMPANION_QUIET_COOLDOWN_MS - 1, reason: 'focus' })).toBe(false);
    expect(shouldCompanionSpeak({ ...base, now: 1000 + COMPANION_QUIET_COOLDOWN_MS, reason: 'focus' })).toBe(true);
    expect(shouldCompanionSpeak({ ...base, now: 2000, reason: 'route', eventKey: 'route:/profile' })).toBe(false);
  });

  it('allows a new meaningful action after its shorter cooldown', () => {
    const base = { lastSpokeAt: 1000, eventKey: 'food:2', lastEventKey: 'food:1' };
    expect(shouldCompanionSpeak({ ...base, now: 1000 + COMPANION_MEANINGFUL_COOLDOWN_MS - 1, reason: 'meaningful' })).toBe(false);
    expect(shouldCompanionSpeak({ ...base, now: 1000 + COMPANION_MEANINGFUL_COOLDOWN_MS, reason: 'meaningful' })).toBe(true);
  });

  it('lets an important warning and an explicit tap through', () => {
    expect(shouldCompanionSpeak({
      now: 1100,
      lastSpokeAt: 1000,
      reason: 'important',
      eventKey: 'pace:hard',
      lastEventKey: 'focus:pace',
    })).toBe(true);
    expect(shouldCompanionSpeak({
      now: 1100,
      lastSpokeAt: 1000,
      reason: 'explicit',
      eventKey: 'tap',
      lastEventKey: 'tap',
    })).toBe(true);
  });
});
