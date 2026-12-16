import { describe, expect, it } from 'vitest';
import { buildVoiceParsePrompt, cleanTranscript, quantitiesForFood, referenceVoiceMeal, voiceEstimateMismatch, VOICE_TRANSCRIPT_PROMPT } from '../shared/voiceMeal';
import type { ScannerEstimate } from '../shared/types';

const ingredient = (name: string, quantity: string, calories = 100) => ({
  name,
  quantity,
  source: 'typical recipe estimate',
  estimated_calories: calories,
  protein_g: 5,
  carbs_g: 15,
  fat_g: 3,
  fiber_g: 2,
  sugar_g: 1,
});

const estimate = (ingredients: ScannerEstimate['ingredients']): ScannerEstimate => ({
  food_name: ingredients!.map(item => item.name).join(' and '),
  serving_description: ingredients!.map(item => `${item.quantity} ${item.name.toLowerCase()}`).join(', '),
  estimated_calories: ingredients!.reduce((sum, item) => sum + item.estimated_calories, 0),
  protein_g: ingredients!.reduce((sum, item) => sum + item.protein_g, 0),
  carbs_g: ingredients!.reduce((sum, item) => sum + item.carbs_g, 0),
  fat_g: ingredients!.reduce((sum, item) => sum + item.fat_g, 0),
  fiber_g: ingredients!.reduce((sum, item) => sum + (item.fiber_g ?? 0), 0),
  sugar_g: ingredients!.reduce((sum, item) => sum + (item.sugar_g ?? 0), 0),
  ingredients,
  confidence: 'high',
});

describe('voice transcript accuracy', () => {
  it('keeps char roti and thoda chawal without inventing dal', () => {
    const transcript = 'char roti aur thoda sa chawal';
    expect(voiceEstimateMismatch(transcript, estimate([
      ingredient('Roti', '4 roti'),
      ingredient('Rice', 'thoda sa chawal'),
    ]))).toBeNull();
    expect(voiceEstimateMismatch(transcript, estimate([
      ingredient('Roti', '2 roti'),
      ingredient('Dal', '1 katori dal'),
    ]))).not.toBeNull();
    expect(buildVoiceParsePrompt(transcript)).toContain('It does not contain dal');
  });

  it('keeps do roti ek katori dal quantities', () => {
    const transcript = 'do roti ek katori dal';
    expect(voiceEstimateMismatch(transcript, estimate([
      ingredient('Roti', '2 roti'),
      ingredient('Dal', '1 katori dal'),
    ]))).toBeNull();
    expect(voiceEstimateMismatch(transcript, estimate([
      ingredient('Roti', '4 roti'),
      ingredient('Dal', '1 katori dal'),
    ]))).not.toBeNull();
  });

  it('parses attached units, Hindi words, fractions and quantity after food', () => {
    expect(quantitiesForFood('100gm paneer and 3 banana', 'paneer')).toEqual([{ value: 100, unit: 'g' }]);
    expect(quantitiesForFood('100gm paneer and 3 banana', 'banana')).toEqual([{ value: 3, unit: 'count' }]);
    expect(quantitiesForFood('teen kele aur aadha kilo paneer', 'banana')).toEqual([{ value: 3, unit: 'count' }]);
    expect(quantitiesForFood('teen kele aur aadha kilo paneer', 'paneer')).toEqual([{ value: 500, unit: 'g' }]);
    expect(quantitiesForFood('paneer 100g, banana 3', 'paneer')).toEqual([{ value: 100, unit: 'g' }]);
    expect(quantitiesForFood('paneer 100g, banana 3', 'banana')).toEqual([{ value: 3, unit: 'count' }]);
    expect(quantitiesForFood('1/2 litre doodh', 'milk')).toEqual([{ value: 500, unit: 'ml' }]);
  });

  it('returns the exact approved paneer and banana breakdown', () => {
    const result = referenceVoiceMeal('100gm paneer and 3 banana');
    expect(result).toMatchObject({
      food_name: 'Paneer and Banana',
      serving_description: '100 g paneer and 3 medium banana',
      estimated_calories: 580,
      protein_g: 22.2,
      carbs_g: 81.9,
      fat_g: 22,
      fiber_g: 9.3,
      unknown_nutrients: ['sugar'],
    });
    expect(result?.sugar_g).toBeUndefined();
    expect(result?.ingredients).toEqual([
      {
        name: 'Paneer',
        quantity: '100 g',
        source: 'Whole milk estimate · label unknown',
        estimated_calories: 265,
        protein_g: 18.3,
        carbs_g: 1.2,
        fat_g: 20.8,
        fiber_g: 0,
      },
      {
        name: 'Banana',
        quantity: '3 medium',
        source: '354 g peeled · USDA',
        estimated_calories: 315,
        protein_g: 3.9,
        carbs_g: 80.7,
        fat_g: 1.2,
        fiber_g: 9.3,
        sugar_g: 43.2,
      },
    ]);
    expect(voiceEstimateMismatch('100gm paneer and 3 banana', result!)).toBeNull();
  });

  it('rejects a dropped banana and missing ingredient cards', () => {
    const dropped = estimate([ingredient('Paneer', '100 g', 265)]);
    expect(voiceEstimateMismatch('100gm paneer and 3 banana', dropped)).toBe('dropped banana');
    expect(voiceEstimateMismatch('do roti', {
      ...estimate([ingredient('Roti', '2 roti')]),
      ingredients: undefined,
    })).toBe('missing ingredients');
  });

  it('rejects null and zero answers', () => {
    expect(() => cleanTranscript({ transcript: 'null' })).toThrow('record again');
    expect(voiceEstimateMismatch('do roti', {
      food_name: 'null',
      serving_description: 'null',
      estimated_calories: 0,
      protein_g: 0,
      carbs_g: 0,
      fat_g: 0,
      ingredients: [ingredient('Roti', '2 roti')],
      confidence: 'high',
    })).not.toBeNull();
    expect(VOICE_TRANSCRIPT_PROMPT).toContain('Preserve every number');
  });
});
