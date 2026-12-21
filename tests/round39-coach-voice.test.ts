import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  parseChatAction, sameCoachSavedMeal, sameFoodLogEntry,
} from '../shared/chatActions';
import {
  buildVoiceParsePrompt, quantitiesForFood, referenceVoiceMeal, voiceEstimateMismatch,
} from '../shared/voiceMeal';
import type { FoodLog, SavedFood, ScannerEstimate } from '../shared/types';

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
  serving_description: ingredients!.map(item => `${item.quantity} ${item.name.toLowerCase()}`).join(' and '),
  estimated_calories: ingredients!.reduce((sum, item) => sum + item.estimated_calories, 0),
  protein_g: ingredients!.reduce((sum, item) => sum + item.protein_g, 0),
  carbs_g: ingredients!.reduce((sum, item) => sum + item.carbs_g, 0),
  fat_g: ingredients!.reduce((sum, item) => sum + item.fat_g, 0),
  fiber_g: ingredients!.reduce((sum, item) => sum + (item.fiber_g ?? 0), 0),
  sugar_g: ingredients!.reduce((sum, item) => sum + (item.sugar_g ?? 0), 0),
  ingredients,
  confidence: 'high',
});

describe('round39 coach question word safety', () => {
  it('keeps negation safety for every action kind', () => {
    for (const text of [
      'kya paani mat add karo 250 ml',
      'what do not add 250 ml water',
      'kya weight mat log karo 70 kg',
      'what never log weight 70 kg',
      'kya steps goal mat set karo 10000',
      'what do not set steps goal 10000',
      'kya roti mat add karo',
      'what do not add 2 roti',
      'how roti delete nahi karo',
      'what do not delete roti',
      'how roti double mat karo',
      'what do not change roti to 2',
    ]) {
      expect(parseChatAction(text, { hour: 13 }), text).toMatchObject({ kind: 'invalid_action' });
    }
  });

  it('keeps non today safety for every action kind', () => {
    for (const text of [
      'batao kal 250 ml water add karo',
      'how add 250 ml water tomorrow',
      'batao parso weight 70 kg log karo',
      'what log weight 70 kg yesterday',
      'batao next week steps goal 10000 set karo',
      'kya steps goal 10000 kal',
      'batao kal 2 roti add karo',
      'how add 2 roti yesterday',
      'how delete roti yesterday',
      'kya kal roti delete karo',
      'how change roti to 2 yesterday',
      'batao kal roti double kar do',
    ]) {
      expect(parseChatAction(text, { hour: 13 }), text).toMatchObject({ kind: 'invalid_action' });
    }
  });

  it('still leaves real advice questions for the coach model', () => {
    expect(parseChatAction('should I not add roti')).toBeNull();
    expect(parseChatAction('how much water should I add tomorrow')).toBeNull();
    expect(parseChatAction('kal kya khaun')).toBeNull();
    expect(parseChatAction('paani kitna add karun')).toBeNull();
    expect(parseChatAction('roti delete karun kya')).toBeNull();
    expect(parseChatAction('can I add 250 ml water')).toBeNull();
    expect(parseChatAction('can I delete roti yesterday')).toBeNull();
    expect(parseChatAction('how to set steps goal 10000')).toBeNull();
    expect(parseChatAction('kya main 2 roti add kar sakta hu')).toBeNull();
    expect(parseChatAction('what if I log weight 70 kg')).toBeNull();
    expect(parseChatAction('add 250 ml water')).toEqual({ kind: 'add_water', amountMl: 250 });
    expect(parseChatAction('steps goal nahi 10000')).toMatchObject({ kind: 'invalid_action' });
    expect(parseChatAction('add no roti', { hour: 13 })).toMatchObject({ kind: 'invalid_action' });
  });

  it('asks one at a time when kg gram weight carries a second command', () => {
    for (const text of [
      'log weight 68 kg 500 gram and add 2 roti',
      'add 2 roti and log weight 68 kg 500 gram',
      'log weight 68 kg 500 gram and delete roti',
      'log weight 68 kg 500 gram. Add 2 roti',
      'log weight 68 kg and 500 gram and add 250 ml water',
      'log weight 68 kg 500 gram add 2 roti',
    ]) {
      const action = parseChatAction(text, { hour: 13 });
      expect(action, text).toMatchObject({ kind: 'invalid_action' });
      expect(action?.kind === 'invalid_action' ? action.message : '').toContain('one command at a time');
    }
    expect(parseChatAction('log weight 68 kg 500 gram')).toEqual({ kind: 'log_weight', weightKg: 68.5 });
    expect(parseChatAction('log weight 68 kg and 500 gram')).toEqual({ kind: 'log_weight', weightKg: 68.5 });
    expect(parseChatAction('weight 68 kilo aur 250 gram note karo')).toEqual({ kind: 'log_weight', weightKg: 68.25 });
    expect(parseChatAction('mera weight 68 kg and 500 gram hai log karo')).toEqual({ kind: 'log_weight', weightKg: 68.5 });
    expect(parseChatAction('log weight 68 kg 500 gram morning')).toEqual({ kind: 'log_weight', weightKg: 68.5 });
    expect(parseChatAction('change my weight to 68 kg 500 gram')).toEqual({ kind: 'log_weight', weightKg: 68.5 });
  });
});

describe('round39 negated food in voice and text', () => {
  it('never requires a negated egg', () => {
    const rotiOnly = estimate([ingredient('Roti', '2 roti', 210)]);
    for (const transcript of [
      'egg nahi khaya sirf 2 roti khayi',
      'no egg only 2 roti',
      '2 roti without egg',
      'bina anda 2 roti khayi',
      'ande ke bina 2 roti khayi',
      'egg free 2 roti khayi',
      'egg aur paneer nahi khaya sirf 2 roti khayi',
      'no egg and paneer only 2 roti',
      'egg not eaten only 2 roti',
      'did not eat egg only 2 roti',
    ]) {
      expect(voiceEstimateMismatch(transcript, rotiOnly), transcript).toBeNull();
    }
    const withEgg = estimate([ingredient('Egg', '1 egg', 78), ingredient('Roti', '2 roti', 210)]);
    expect(voiceEstimateMismatch('egg nahi khaya sirf 2 roti khayi', withEgg)).toBe('invented egg');
    expect(buildVoiceParsePrompt('egg nahi sirf roti')).toContain('never include a negated food');
    expect(referenceVoiceMeal('100 gram paneer nahi 2 banana khaye')?.food_name).toBe('Banana');
    expect(referenceVoiceMeal('no paneer 2 banana')?.food_name).toBe('Banana');
  });

  it('keeps a positive egg beside a negated egg quantity', () => {
    const transcript = '2 egg nahi khaye 1 egg aur 2 roti khayi';
    expect(quantitiesForFood(transcript, 'egg')).toEqual([{ value: 1, unit: 'count' }]);
    expect(voiceEstimateMismatch(transcript, estimate([
      ingredient('Egg', '1 egg', 78),
      ingredient('Roti', '2 roti', 210),
    ]))).toBeNull();
  });
});

describe('round39 coach stale entry compare', () => {
  const log: FoodLog = {
    id: 'log1', date: '2026-12-21', meal: 'lunch', name: 'Roti', serving: '2 pieces',
    quantity: '2 roti', servingGrams: 60, source: 'manual',
    createdAt: '2026-12-21T08:00:00.000Z', fiber: 4, sugar: 1, sodiumMg: 20,
    saturatedFat: 0.5, transFat: 0, addedSugar: 0, waterMl: 30,
    micronutrients: { iron_mg: 2, calcium_mg: 30 },
    macros: { calories: 210, protein: 6, carbs: 44, fat: 2 },
  };

  it('compares the full food entry before confirm and undo', () => {
    expect(sameFoodLogEntry(log, { ...log })).toBe(true);
    expect(sameFoodLogEntry(log, { ...log, macros: { ...log.macros, protein: 7 } })).toBe(false);
    expect(sameFoodLogEntry(log, { ...log, serving: '3 pieces' })).toBe(false);
    expect(sameFoodLogEntry(log, { ...log, quantity: '3 roti' })).toBe(false);
    expect(sameFoodLogEntry(log, { ...log, name: 'Chapati' })).toBe(false);
    expect(sameFoodLogEntry(log, { ...log, fiber: 5 })).toBe(false);
    expect(sameFoodLogEntry(log, { ...log, sodiumMg: 21 })).toBe(false);
    expect(sameFoodLogEntry(log, { ...log, micronutrients: { iron_mg: 3, calcium_mg: 30 } })).toBe(false);
    const revised = { ...log, revision: 2 } as FoodLog;
    expect(sameFoodLogEntry({ ...log, revision: 1 } as FoodLog, revised)).toBe(false);
    expect(sameFoodLogEntry(log, { ...log, generatedSpriteKey: 'sprite1', generatedImagePending: false })).toBe(true);
    expect(sameFoodLogEntry(log, undefined)).toBe(false);
  });

  it('compares the full saved meal revision', () => {
    const saved: SavedFood = {
      id: 'saved1', name: 'Dal roti', meal: 'lunch',
      createdAt: '2026-12-20T08:00:00.000Z', updatedAt: '2026-12-20T09:00:00.000Z',
      foods: [{ ...log }],
    };
    expect(sameCoachSavedMeal(saved, { ...saved })).toBe(true);
    expect(sameCoachSavedMeal(saved, { ...saved, updatedAt: '2026-12-21T09:00:00.000Z' })).toBe(false);
    expect(sameCoachSavedMeal(saved, {
      ...saved,
      foods: [{ ...log, macros: { ...log.macros, fat: 3 } }],
    })).toBe(false);
  });

  it('wires full entry checks into confirm and undo', () => {
    const screen = readFileSync('client/screens/AiChatScreen.tsx', 'utf8');
    expect(screen).toContain('sameFoodLogEntry(current, card.log)');
    expect(screen).toContain('sameFoodLogEntry(current, card.addedLog');
    expect(screen).toContain('sameFoodLogEntry(current, card.editedLog');
    expect(screen).toContain('sameCoachSavedMeal(currentSaved, card.savedMeal)');
    expect(screen).toContain('addedLog: log');
    expect(screen).toContain('editedLog');
  });
});
