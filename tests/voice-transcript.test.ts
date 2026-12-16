import { describe, expect, it } from 'vitest';
import { buildVoiceParsePrompt, cleanTranscript, ingredientEstimateMismatch, voiceEstimateMismatch, VOICE_TRANSCRIPT_PROMPT } from '../shared/voiceMeal';

const base = { confidence: 'high' as const, protein_g: 14, carbs_g: 80, fat_g: 10, estimated_calories: 470 };

describe('voice transcript accuracy', () => {
  it('keeps char roti and thoda chawal without inventing dal', () => {
    const transcript = 'char roti aur thoda sa chawal';
    expect(voiceEstimateMismatch(transcript, {
      ...base, food_name: '4 rotis and rice', serving_description: '4 roti, thoda sa chawal',
    })).toBeNull();
    expect(voiceEstimateMismatch(transcript, {
      ...base, food_name: '2 Rotis and 1 Katori Dal Tadka', serving_description: '2 rotis, 1 katori dal tadka',
    })).not.toBeNull();
    expect(buildVoiceParsePrompt(transcript)).toContain('It does not contain dal');
  });

  it('keeps do roti ek katori dal quantities', () => {
    const transcript = 'do roti ek katori dal';
    expect(voiceEstimateMismatch(transcript, {
      ...base, food_name: '2 rotis and dal', serving_description: '2 roti, 1 katori dal',
    })).toBeNull();
    expect(voiceEstimateMismatch(transcript, {
      ...base, food_name: '4 rotis and dal', serving_description: '4 roti, 1 katori dal',
    })).not.toBeNull();
  });

  it('checks paneer and three bananas by ingredient rows and total math', () => {
    const estimate = {
      food_name: 'Paneer and bananas',
      serving_description: '100 g paneer and 3 medium banana',
      estimated_calories: 580,
      protein_g: 22.2,
      carbs_g: 81.9,
      fat_g: 22,
      fiber_g: 9.3,
      sugar_g: 43.2,
      confidence: 'high' as const,
      ingredients: [
        {
          name: 'Paneer', quantity: '100 g', source: 'Whole milk estimate · label unknown',
          calories: 265, protein_g: 18.3, carbs_g: 1.2, fat_g: 20.8, fiber_g: 0, sugar_g: null,
        },
        {
          name: 'Banana', quantity: '3 medium', source: '354 g peeled · USDA',
          calories: 315, protein_g: 3.9, carbs_g: 80.7, fat_g: 1.2, fiber_g: 9.3, sugar_g: 43.2,
        },
      ],
    };
    expect(ingredientEstimateMismatch(estimate)).toBeNull();
    expect(voiceEstimateMismatch('100gm paneer and 3 banana', estimate)).toBeNull();
    expect(voiceEstimateMismatch('100gm paneer and 3 banana', {
      ...estimate,
      serving_description: '100 g paneer and 1 medium banana',
      estimated_calories: 394,
      protein_g: 21.5,
      carbs_g: 35.8,
      fat_g: 18,
      fiber_g: 8,
      sugar_g: 19.5,
      ingredients: [estimate.ingredients[0]!, {
        name: 'Banana', quantity: '1 medium', source: '118 g peeled · USDA',
        calories: 105, protein_g: 1.3, carbs_g: 26.9, fat_g: 0.4, fiber_g: 3.1, sugar_g: 14.4,
      }],
    })).not.toBeNull();
    expect(buildVoiceParsePrompt('100gm paneer and 3 banana')).toContain('one ingredients row for every distinct food');
    expect(buildVoiceParsePrompt('100gm paneer and 3 banana')).toContain('Whole milk paneer');
  });

  it('rejects null and zero answers', () => {
    expect(() => cleanTranscript({ transcript: 'null' })).toThrow('record again');
    expect(voiceEstimateMismatch('do roti', {
      ...base, food_name: 'null', serving_description: 'null', estimated_calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0,
    })).not.toBeNull();
    expect(VOICE_TRANSCRIPT_PROMPT).toContain('Preserve every number');
  });
});
