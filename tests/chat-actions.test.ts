import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  mergeFoodLogUpdate, parseChatAction, scaleChatFood, updateFoodHistoryForEdit, waterTotalMlForDay,
} from '../shared/chatActions';
import type { Food, FoodHistoryEntry, FoodLog, WaterLog } from '../shared/types';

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
    expect(parseChatAction('saved dal roti add karun kya')).toBeNull();
    expect(parseChatAction('roti delete karun kya')).toBeNull();
    expect(parseChatAction('should I delete roti')).toBeNull();
    expect(parseChatAction('roti double karun kya')).toBeNull();
    expect(parseChatAction('kya yaad rakho main vegetarian hu')).toBeNull();
    expect(parseChatAction('weight delete karna chahiye kya')).toBeNull();
    expect(parseChatAction('last water delete karun kya')).toBeNull();
  });

  it('parses saved meal commands with an optional meal', () => {
    expect(parseChatAction('add my saved dal roti lunch me')).toEqual({
      kind: 'add_saved_meal', query: 'dal roti', meal: 'lunch',
    });
    expect(parseChatAction('meri saved paneer thali dinner me add karo')).toEqual({
      kind: 'add_saved_meal', query: 'paneer thali', meal: 'dinner',
    });
    expect(parseChatAction('saved routine protein breakfast add karo')).toEqual({
      kind: 'add_saved_meal', query: 'protein', meal: 'breakfast',
    });
    expect(parseChatAction('add my saved dal roti')).toEqual({
      kind: 'add_saved_meal', query: 'dal roti',
    });
    expect(parseChatAction('add saved meal')).toMatchObject({ kind: 'invalid_action' });
  });

  it('parses destructive commands for UI confirmation', () => {
    expect(parseChatAction('roti delete karo')).toEqual({
      kind: 'delete_food', query: 'roti', requiresConfirmation: true,
    });
    expect(parseChatAction('delete paneer from lunch')).toEqual({
      kind: 'delete_food', query: 'paneer', meal: 'lunch', requiresConfirmation: true,
    });
    expect(parseChatAction('aaj ki dal hata do')).toEqual({
      kind: 'delete_food', query: 'dal', requiresConfirmation: true,
    });
    expect(parseChatAction('last water entry delete karo')).toEqual({
      kind: 'delete_latest_water', requiresConfirmation: true,
    });
    expect(parseChatAction('paani ki last entry hata do')).toEqual({
      kind: 'delete_latest_water', requiresConfirmation: true,
    });
    expect(parseChatAction('delete all water')).toMatchObject({ kind: 'invalid_action' });
    expect(parseChatAction('aaj ka weight delete karo')).toEqual({
      kind: 'delete_weight', requiresConfirmation: true,
    });
    expect(parseChatAction('mera last weight hata do')).toEqual({
      kind: 'delete_weight', requiresConfirmation: true,
    });
    expect(parseChatAction('delete all weight history')).toMatchObject({ kind: 'invalid_action' });
  });

  it('parses food edits by multiplier or quantity', () => {
    expect(parseChatAction('roti double kar do')).toEqual({
      kind: 'edit_food', query: 'roti', multiplier: 2,
    });
    expect(parseChatAction('paneer aadha kar do')).toEqual({
      kind: 'edit_food', query: 'paneer', multiplier: 0.5,
    });
    expect(parseChatAction('roti 1.5 times kar do')).toEqual({
      kind: 'edit_food', query: 'roti', multiplier: 1.5,
    });
    expect(parseChatAction('roti ko 3 kar do')).toEqual({
      kind: 'edit_food', query: 'roti', quantity: 3,
    });
    expect(parseChatAction('change roti to 2 servings')).toEqual({
      kind: 'edit_food', query: 'roti', quantity: 2,
    });
    expect(parseChatAction('lunch wali dal ki quantity 2 karo')).toEqual({
      kind: 'edit_food', query: 'dal', meal: 'lunch', quantity: 2,
    });
    expect(parseChatAction('roti edit karo')).toMatchObject({ kind: 'invalid_action' });
  });

  it('parses remember and forget memory commands in the user wording', () => {
    expect(parseChatAction('Remember that I am Vegetarian')).toEqual({
      kind: 'remember_memory', text: 'I am Vegetarian',
    });
    expect(parseChatAction('yaad rakho ki main subah chai peeta hu')).toEqual({
      kind: 'remember_memory', text: 'main subah chai peeta hu',
    });
    expect(parseChatAction('mujhe paneer pasand hai yaad rakho')).toEqual({
      kind: 'remember_memory', text: 'mujhe paneer pasand hai',
    });
    expect(parseChatAction('forget that I am vegetarian')).toEqual({
      kind: 'forget_memory', text: 'I am vegetarian', requiresConfirmation: true,
    });
    expect(parseChatAction('paneer wali baat bhool jao')).toEqual({
      kind: 'forget_memory', text: 'paneer wali baat', requiresConfirmation: true,
    });
    expect(parseChatAction('remember')).toMatchObject({ kind: 'invalid_action' });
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

  it('merges a scaled food edit while preserving log identity', () => {
    const existing: FoodLog = {
      id: 'log-1', date: '2026-12-17', meal: 'lunch', name: 'Roti', serving: '1 piece',
      source: 'manual', createdAt: '2026-12-17T08:00:00.000Z', fiber: 2,
      macros: { calories: 105, protein: 3, carbs: 22, fat: 1 },
    };
    const scaled = scaleChatFood(existing, 2);
    const merged = mergeFoodLogUpdate(existing, {
      ...scaled, id: 'other-id', date: '2026-12-18', meal: 'dinner' as const, createdAt: '2026-12-18T00:00:00.000Z',
    });
    expect(merged.id).toBe('log-1');
    expect(merged.date).toBe('2026-12-17');
    expect(merged.meal).toBe('lunch');
    expect(merged.createdAt).toBe('2026-12-17T08:00:00.000Z');
    expect(merged.serving).toBe('2 × 1 piece');
    expect(merged.macros).toEqual({ calories: 210, protein: 6, carbs: 44, fat: 2 });
    expect(merged.fiber).toBe(4);

    const patched = mergeFoodLogUpdate(existing, { macros: { calories: 120 } });
    expect(patched.macros).toEqual({ calories: 120, protein: 3, carbs: 22, fat: 1 });
    expect(() => mergeFoodLogUpdate(existing, { name: '   ' })).toThrow('valid nutrition values');
  });

  it('preserves food history counts when a log is edited', () => {
    const existing: FoodLog = {
      id: 'log-1', date: '2026-12-17', meal: 'lunch', name: 'Roti', serving: '1 piece',
      source: 'manual', createdAt: '2026-12-17T08:00:00.000Z',
      macros: { calories: 105, protein: 3, carbs: 22, fat: 1 },
    };
    const history: FoodHistoryEntry[] = [{
      ...existing, id: 'history:old', lastLoggedAt: '2026-12-17T08:00:00.000Z', logCount: 4,
    }];
    const edited = mergeFoodLogUpdate(existing, scaleChatFood(existing, 2));
    const nextHistory = updateFoodHistoryForEdit(history, existing, edited, [edited]);
    expect(nextHistory).toHaveLength(1);
    expect(nextHistory[0]?.logCount).toBe(4);
    expect(nextHistory[0]?.lastLoggedAt).toBe('2026-12-17T08:00:00.000Z');
    expect(nextHistory[0]?.serving).toBe('2 × 1 piece');
    expect(nextHistory[0]?.macros.calories).toBe(210);

    const twin: FoodLog = { ...existing, id: 'log-2', createdAt: '2026-12-16T08:00:00.000Z' };
    const sharedHistory: FoodHistoryEntry[] = [{ ...history[0]!, logCount: 2 }];
    const sharedNext = updateFoodHistoryForEdit(sharedHistory, existing, edited, [edited, twin]);
    expect(sharedNext).toHaveLength(2);
    expect(sharedNext.reduce((sum, entry) => sum + entry.logCount, 0)).toBe(2);
    expect(sharedNext.some(entry => entry.serving === '1 piece' && entry.logCount === 1)).toBe(true);
    expect(sharedNext.some(entry => entry.serving === '2 × 1 piece' && entry.logCount === 1)).toBe(true);
  });

  it('wires saved meal and food edit support through the store', () => {
    const store = readFileSync('src/store.tsx', 'utf8');
    expect(store).toContain('addSavedFood(id: string, date?: string, options?: AddSavedFoodOptions): Promise<FoodLog>');
    expect(store).toContain('addSavedFood(id: string, options: AddSavedFoodOptions): Promise<FoodLog>');
    expect(store).toContain('const meal = options?.meal ?? routine.meal');
    expect(store).toContain('waitForSave: options?.waitForSave ?? true');
    expect(store).toContain('updateFoodLog(id: string, patch: FoodLogPatch | Food | FoodLog): Promise<FoodLog>');
    expect(store).toContain('updated = mergeFoodLogUpdate(existing, patch)');
    expect(store).toContain('foodHistory: updateFoodHistoryForEdit(current.foodHistory, existing, updated, logs)');
  });
});
