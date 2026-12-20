import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
}));
vi.mock('../src/lib/oracleAuth', () => ({ oracleScannerRequest: vi.fn() }));

const notFood = {
  food_type: 'not_food',
  food_name: 'Not food',
  serving_description: 'none',
  estimated_calories: 0,
  protein_g: 0,
  carbs_g: 0,
  fat_g: 0,
  confidence: 'high',
};

describe('scanner not food guard', () => {
  it('rejects a person photo with a clear error and a terminal code', async () => {
    const { validateEstimate } = await import('../src/services/aiMealScanner');
    let caught: unknown;
    try {
      validateEstimate(notFood);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toContain('does not show food');
    expect((caught as { code?: string }).code).toBe('photo_not_food');
  });

  it('keeps low confidence not food as a retryable incomplete scan', async () => {
    const { validateEstimate } = await import('../src/services/aiMealScanner');
    let caught: unknown;
    try {
      validateEstimate({ ...notFood, confidence: 'low' });
    } catch (error) {
      caught = error;
    }
    expect((caught as Error).message).toContain('incomplete');
    expect((caught as { code?: string }).code).toBeUndefined();
  });

  it('prompts every photo route to refuse non food instead of inventing a dish', async () => {
    const { AI_MEAL_PROMPT, AI_LABEL_PROMPT, AI_PACKET_PROMPT } = await import('../src/services/aiMealScanner');
    for (const prompt of [AI_MEAL_PROMPT, AI_LABEL_PROMPT, AI_PACKET_PROMPT]) {
      expect(prompt).toContain('not_food');
      expect(prompt).toContain('Never guess a dish from colours');
      expect(prompt).toContain('person holding or sitting near visible food is still food');
    }
  });

  it('server schema allows not food and the chain stops on it', () => {
    const server = readFileSync('server/calorie-api/server.mjs', 'utf8');
    expect(server).toContain("'mixed', 'unclear', 'not_food'");
    expect(server).toContain("error?.code === 'photo_not_food'");
    expect(server).toContain('This photo does not show food');
    expect(server).toContain("logScannerAttempt('meal scan', attempt.provider, attempt.model, 'rejected', 'photo_not_food', `not_food_vote_${notFoodVotes}`)");
  });
});
