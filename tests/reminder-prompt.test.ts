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
  it('shows every food and water time with AM or PM', () => {
    expect(REMINDER_SCHEDULE.map(row => `${row.label} ${row.time}`)).toEqual([
      'Breakfast 8:00 AM',
      'Lunch 1:00 PM',
      'Dinner 8:00 PM',
      'Water 10:00 AM',
      'Water 3:00 PM',
      'Water 6:00 PM',
    ]);
    expect(REMINDER_SCHEDULE.map(row => row.hour)).toEqual([8, 13, 20, 10, 15, 18]);
    const source = readFileSync('client/ReminderPrompt.tsx', 'utf8');
    expect(source).toContain('REMINDER_SCHEDULE');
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
