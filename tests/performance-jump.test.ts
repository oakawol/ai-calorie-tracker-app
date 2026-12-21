import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mealExportFingerprint, trimHealthExportMap, weightExportFingerprint } from '../shared/healthExport';
import type { FoodLog } from '../shared/types';

const health = readFileSync('src/services/healthKit.ts', 'utf8');
const store = readFileSync('src/store.tsx', 'utf8');
const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
const roomChat = readFileSync('src/lib/roomChat.ts', 'utf8');
const aiChat = readFileSync('client/screens/AiChatScreen.tsx', 'utf8');
const widget = readFileSync('client/WidgetSync.tsx', 'utf8');
const rootLayout = readFileSync('app/_layout.tsx', 'utf8');

const meal = {
  id: 'meal-1', date: '2026-12-20', createdAt: '2026-12-20T08:00:00.000Z',
  name: 'Poha', macros: { calories: 300, protein: 6, carbs: 50, fat: 8 },
} as FoodLog;

describe('performance jump guards', () => {
  it('fingerprints only exported meal and weight values', () => {
    expect(mealExportFingerprint(meal)).toBe(mealExportFingerprint({ ...meal }));
    expect(mealExportFingerprint(meal)).not.toBe(
      mealExportFingerprint({ ...meal, macros: { ...meal.macros, calories: 301 } }),
    );
    expect(weightExportFingerprint({ id: 'w1', date: '2026-12-20', weight: 70 }))
      .toBe(weightExportFingerprint({ id: 'w2', date: '2026-12-20', weight: 70 }));
    expect(Object.keys(trimHealthExportMap({ a: '1', b: '2', c: '3' }, 2))).toEqual(['b', 'c']);
  });

  it('skips unchanged health writes and forces manual sync', () => {
    expect(health).toContain('if (!options?.force && map[key] === fingerprint) {');
    expect(health).toContain('Never mark a record exported while health sync is off');
    expect(store).toContain('writeMealToHealth(log, owner, { force: manual })');
    expect(store).toContain('writeWeightToHealth(weight, owner, { force: manual })');
  });

  it('polls the light unread total instead of full rooms', () => {
    expect(layout).toContain('getUnreadSummary()');
    expect(layout).not.toContain('listRooms()');
    expect(roomChat).toContain("call('/rooms/unread-total', {}, 0, token)");
  });

  it('stops hidden and per row orbit loops', () => {
    expect(aiChat).toContain('paused={!screenFocused || coachScrolling}');
    expect(aiChat).toContain('size={38} active={false}');
    expect(aiChat).toContain('active={screenFocused}');
  });

  it('drops the widget minute timer and shortens return splash', () => {
    expect(widget).not.toContain('setInterval');
    expect(rootLayout).toContain('if (ready) dismiss()');
    expect(rootLayout).not.toContain('firstLaunch ? 4000 : 950');
  });
});
