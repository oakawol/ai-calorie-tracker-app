import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  REMINDER_PROMPT_RETRY_MS,
  REMINDER_SCHEDULE,
  acceptReminderPrompt,
  declineReminderPrompt,
  parseReminderPromptState,
  shouldShowReminderPrompt,
} from '../shared/reminderPrompt';

describe('clear reminder schedule', () => {
  it('shows the real waking time and frequency plan with AM or PM', () => {
    expect(REMINDER_SCHEDULE).toHaveLength(6);
    const source = readFileSync('client/ReminderPrompt.tsx', 'utf8');
    expect(source).toContain('reminderPlan(n.appSettings.wakingTime, n.appSettings.reminderFrequency, n.appSettings.sleepingTime)');
    expect(source).not.toContain('REMINDER_SCHEDULE');
    expect(source).toContain('automaticReminders: settings.enabled');
    expect(source).toContain('Yes, remind me');
    expect(source).toContain('>Not now</Text>');
    expect(source).toContain('hapticStrongSelection');
    expect(source).not.toContain('Food at 8, 1 and 8');
  });
});

describe('reminder prompt timing', () => {
  it('shows first time and hides when reminders are already on', () => {
    expect(shouldShowReminderPrompt(null, false, 1000)).toBe(true);
    expect(shouldShowReminderPrompt(null, true, 1000)).toBe(false);
  });

  it('asks once more after three days and then never again', () => {
    const firstDecline = declineReminderPrompt(null, 1000);
    expect(firstDecline).toEqual({ status: 'declined', promptsDeclined: 1, declinedAt: 1000 });
    expect(shouldShowReminderPrompt(firstDecline, false, 1000 + REMINDER_PROMPT_RETRY_MS - 1)).toBe(false);
    expect(shouldShowReminderPrompt(firstDecline, false, 1000 + REMINDER_PROMPT_RETRY_MS)).toBe(true);

    const secondDecline = declineReminderPrompt(firstDecline, 2000);
    expect(secondDecline.status).toBe('done');
    expect(shouldShowReminderPrompt(secondDecline, false, 2000 + REMINDER_PROMPT_RETRY_MS * 10)).toBe(false);
  });

  it('never asks again after acceptance and parses saved state safely', () => {
    const accepted = acceptReminderPrompt(declineReminderPrompt(null, 1000));
    expect(shouldShowReminderPrompt(accepted, false, Number.MAX_SAFE_INTEGER)).toBe(false);
    expect(parseReminderPromptState(JSON.stringify(accepted))).toEqual(accepted);
    expect(parseReminderPromptState('not json')).toBeNull();
    expect(parseReminderPromptState('{"status":"unknown"}')).toBeNull();
  });
});
