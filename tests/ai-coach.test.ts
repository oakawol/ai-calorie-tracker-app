import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AI_COACH_QUICK_ACTIONS, buildAiCoachDaySummary } from '../shared/aiCoach';

const base = {
  calories: 1120,
  calorieGoal: 1778,
  protein: 72,
  proteinGoal: 110,
  fiber: 18,
  fiberGoal: 30,
  waterMl: 2100,
  waterGoalMl: 3500,
  steps: 6420,
  stepsGoal: 8000,
  weightKg: 67,
  goalWeightKg: 64,
  streakDays: 2,
};

describe('premium AI Coach', () => {
  it('builds the hero and insight from real logged numbers', () => {
    const summary = buildAiCoachDaySummary(base);
    expect(summary.caloriesLeft).toBe(658);
    expect(summary.proteinLeft).toBe(38);
    expect(summary.focusLabel).toBe('Protein is low today');
    expect(summary.insight).toContain('38 g');
    expect(summary.planSubtitle).toBe('Protein first, calories in control');
  });

  it('keeps missing steps honest and handles calories over target', () => {
    const summary = buildAiCoachDaySummary({ ...base, calories: 1900, protein: 115, steps: null });
    expect(summary.steps).toBeNull();
    expect(summary.stepsLeft).toBeNull();
    expect(summary.focusLabel).toBe('Calories are over today');
    expect(summary.insight).toContain('122 kcal over');
  });

  it('uses the approved quick actions', () => {
    expect(AI_COACH_QUICK_ACTIONS.map(action => action.label)).toEqual([
      'Plan my meals',
      'Protein ideas',
      'Why is weight stuck?',
      'Review my day',
    ]);
  });

  it('keeps old history and Fast Smart routing in the premium screen', () => {
    const screen = readFileSync('client/screens/AiChatScreen.tsx', 'utf8');
    const social = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
    expect(screen).toContain("Today&apos;s coach plan");
    expect(screen).toContain('Coach insight');
    expect(screen).toContain('Message your coach');
    expect(screen).not.toContain('Answers are based on your logged numbers');
    expect(screen).toContain('Math.max(14, insets.bottom + 8)');
    expect(screen).toContain('Your old AI Chat history');
    expect(screen).toContain('Coach memory');
    expect(screen).toContain('Shared across voice and text chats');
    expect(screen).toContain('add_saved_meal');
    expect(screen).toContain('Confirm add');
    expect(screen).toContain('handleVoiceTranscript');
    expect(screen).toContain("mode: chatMode");
    expect(screen).toContain('oracleChatConversations');
    expect(social).toContain('AI Coach');
    expect(social).toContain('Your personal nutrition coach');
    expect(social).toContain('Coach focus today');
  });
});
