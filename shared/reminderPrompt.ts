export interface ReminderPromptState {
  status: 'accepted' | 'declined' | 'done';
  promptsDeclined: number;
  declinedAt?: number;
}

export const REMINDER_PROMPT_RETRY_MS = 3 * 24 * 60 * 60 * 1000;

/** Clear schedule shown in the prompt. Every time carries AM or PM. */
export const REMINDER_SCHEDULE = [
  { group: 'Food', label: 'Breakfast', time: '8:00 AM', hour: 8 },
  { group: 'Food', label: 'Lunch', time: '1:00 PM', hour: 13 },
  { group: 'Food', label: 'Dinner', time: '8:00 PM', hour: 20 },
  { group: 'Water', label: 'Water', time: '10:00 AM', hour: 10 },
  { group: 'Water', label: 'Water', time: '3:00 PM', hour: 15 },
  { group: 'Water', label: 'Water', time: '6:00 PM', hour: 18 },
] as const;

export function shouldShowReminderPrompt(
  state: ReminderPromptState | null,
  remindersEnabled: boolean,
  now = Date.now(),
): boolean {
  if (remindersEnabled) return false;
  if (!state) return true;
  if (state.status !== 'declined') return false;
  if (state.promptsDeclined >= 2) return false;
  if (!state.declinedAt || !Number.isFinite(state.declinedAt)) return true;
  return now - state.declinedAt >= REMINDER_PROMPT_RETRY_MS;
}

export function declineReminderPrompt(
  state: ReminderPromptState | null,
  now = Date.now(),
): ReminderPromptState {
  const promptsDeclined = Math.min(2, (state?.promptsDeclined ?? 0) + 1);
  return {
    status: promptsDeclined >= 2 ? 'done' : 'declined',
    promptsDeclined,
    declinedAt: now,
  };
}

export function acceptReminderPrompt(
  state: ReminderPromptState | null,
): ReminderPromptState {
  return {
    status: 'accepted',
    promptsDeclined: state?.promptsDeclined ?? 0,
  };
}

export function parseReminderPromptState(raw: string | null): ReminderPromptState | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<ReminderPromptState>;
    if (value.status !== 'accepted' && value.status !== 'declined' && value.status !== 'done') return null;
    const promptsDeclined = Number.isInteger(value.promptsDeclined)
      ? Math.min(2, Math.max(0, value.promptsDeclined as number))
      : 0;
    const declinedAt = typeof value.declinedAt === 'number' && Number.isFinite(value.declinedAt)
      ? value.declinedAt
      : undefined;
    return { status: value.status, promptsDeclined, ...(declinedAt ? { declinedAt } : {}) };
  } catch {
    return null;
  }
}
