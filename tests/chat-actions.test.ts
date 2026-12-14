import { describe, expect, it } from 'vitest';
import { parseChatAction, scaleChatFood, waterTotalMlForDay } from '../shared/chatActions';
import type { Food, FoodLog, WaterLog } from '../shared/types';

describe('AI chat action parser', () => {
  it('parses water in English and Hindi units', () => {
    expect(parseChatAction('add 250 ml water')).toEqual({ kind: 'add_water', amountMl: 250 });
    expect(parseChatAction('pani add kardo 250 ml')).toEqual({ kind: 'add_water', amountMl: 250 });
    expect(parseChatAction('250 ml paani add karo')).toEqual({ kind: 'add_water', amountMl: 250 });
    expect(parseChatAction('maine ek glass paani piya', { glassSizeMl: 300 })).toEqual({ kind: 'add_water', amountMl: 300 });
    expect(parseChatAction('2 glass water add karo')).toEqual({ kind: 'add_water', amountMl: 500 });
    expect(parseChatAction('aadha litre paani add karo')).toEqual({ kind: 'add_water', amountMl: 500 });
    expect(parseChatAction('1.5 litre water log karo')).toEqual({ kind: 'add_water', amountMl: 1500 });
    expect(parseChatAction('add water')).toMatchObject({ kind: 'invalid_action' });
    expect(parseChatAction('paani kitna add karun')).toBeNull();
  });

  it('changes the exact water total including food water after adding 250 ml', () => {
    const date = '2026-12-15';
    const waterLogs: WaterLog[] = [
      { id: 'w1', date, amountMl: 1000, createdAt: '2026-12-15T06:00:00.000Z' },
    ];
    const foodLogs: FoodLog[] = [
      {
        id: 'f1', date, meal: 'lunch', name: 'Dal', serving: '1 bowl', source: 'manual',
        createdAt: '2026-12-15T08:00:00.000Z', waterMl: 300,
        macros: { calories: 220, protein: 12, carbs: 30, fat: 6 },
      },
      {
        id: 'f2', date: '2026-12-14', meal: 'lunch', name: 'Soup', serving: '1 bowl', source: 'manual',
        createdAt: '2026-12-14T08:00:00.000Z', waterMl: 999,
        macros: { calories: 100, protein: 4, carbs: 12, fat: 3 },
      },
    ];
    const before = waterTotalMlForDay(waterLogs, foodLogs, date);
    const action = parseChatAction('add 250 ml water');
    expect(action).toEqual({ kind: 'add_water', amountMl: 250 });
    const after = waterTotalMlForDay(
      [...waterLogs, { id: 'w2', date, amountMl: 250, createdAt: '2026-12-15T09:00:00.000Z' }],
      foodLogs,
      date,
    );
    expect(before).toBe(1300);
    expect(after).toBe(1550);
    expect(after - before).toBe(250);
  });

  it('adds 250 ml twice from zero to reach the 500 ml Home total', () => {
    const date = '2026-12-15';
    const logs: WaterLog[] = [];
    for (const [index, phrase] of ['add 250 ml water', 'pani add kardo 250 ml'].entries()) {
      const action = parseChatAction(phrase);
      expect(action).toEqual({ kind: 'add_water', amountMl: 250 });
      if (action?.kind === 'add_water') {
        logs.push({ id: `w${index}`, date, amountMl: action.amountMl, createdAt: '2026-12-15T09:00:00.000Z' });
      }
    }
    expect(waterTotalMlForDay(logs, [], date)).toBe(500);
  });

  it('parses food quantity meal and grams for confirmation', () => {
    expect(parseChatAction('add 2 roti lunch me', { hour: 9 })).toEqual({
      kind: 'add_food', query: 'roti', quantity: 2, meal: 'lunch',
    });
    expect(parseChatAction('paneer sabzi add karo dinner me', { hour: 9 })).toEqual({
      kind: 'add_food', query: 'paneer sabzi', quantity: 1, meal: 'dinner',
    });
    expect(parseChatAction('100 gram paneer add karo', { hour: 13 })).toEqual({
      kind: 'add_food', query: 'paneer', quantity: 1, grams: 100, meal: 'lunch',
    });
    expect(parseChatAction('maine 1 banana khaya', { hour: 16 })).toEqual({
      kind: 'add_food', query: 'banana', quantity: 1, meal: 'snack',
    });
    expect(parseChatAction('do roti add karo', { hour: 13 })).toEqual({
      kind: 'add_food', query: 'roti', quantity: 2, meal: 'lunch',
    });
    expect(parseChatAction('add 250 ml milk', { hour: 9 })).toEqual({
      kind: 'add_food', query: 'milk', quantity: 1, grams: 250, meal: 'breakfast',
    });
    expect(parseChatAction('add karo')).toMatchObject({ kind: 'invalid_action' });
  });

  it('parses weight and steps goal actions', () => {
    expect(parseChatAction('mera weight 68.5 kg hai log karo')).toEqual({ kind: 'log_weight', weightKg: 68.5 });
    expect(parseChatAction('wazan note karo 70 kilo')).toEqual({ kind: 'log_weight', weightKg: 70 });
    expect(parseChatAction('weight log karo')).toMatchObject({ kind: 'invalid_action' });
    expect(parseChatAction('steps goal 12000 set karo')).toEqual({ kind: 'set_steps_goal', stepsGoal: 12000 });
    expect(parseChatAction('set my steps goal to 10k')).toEqual({ kind: 'set_steps_goal', stepsGoal: 10000 });
    expect(parseChatAction('dus hazaar steps ka goal set karo')).toEqual({ kind: 'set_steps_goal', stepsGoal: 10000 });
  });

  it('leaves normal questions for the AI', () => {
    expect(parseChatAction('Aaj protein pura karne ke liye kya khaun?')).toBeNull();
    expect(parseChatAction('mera weight goal ke liye kya sudharun')).toBeNull();
    expect(parseChatAction('water goal kitna hona chahiye')).toBeNull();
  });

  it('scales exact food nutrition for the confirm card', () => {
    const food: Food = {
      id: 'paneer', foodId: 'paneer', name: 'Paneer', serving: '50 g', servingGrams: 50,
      source: 'search', fiber: 0, macros: { calories: 132, protein: 9, carbs: 2, fat: 10 },
    };
    const scaled = scaleChatFood(food, 1, 100);
    expect(scaled.serving).toBe('100 g (50 g)');
    expect(scaled.macros).toEqual({ calories: 264, protein: 18, carbs: 4, fat: 20 });
    expect(scaled.servingGrams).toBe(100);
  });
});
