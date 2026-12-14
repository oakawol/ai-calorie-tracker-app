import { describe, expect, it } from 'vitest';
import { buildVoiceParsePrompt, cleanTranscript, voiceEstimateMismatch, VOICE_TRANSCRIPT_PROMPT } from '../shared/voiceMeal';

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

  it('rejects null and zero answers', () => {
    expect(() => cleanTranscript({ transcript: 'null' })).toThrow('record again');
    expect(voiceEstimateMismatch('do roti', {
      ...base, food_name: 'null', serving_description: 'null', estimated_calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0,
    })).not.toBeNull();
    expect(VOICE_TRANSCRIPT_PROMPT).toContain('Preserve every number');
  });
});
