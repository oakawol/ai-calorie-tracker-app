import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { readableDiaryContainers } from '../shared/diaryReadShape';
import { normalizeCompletedDayData } from '../shared/diaryMerge';
import { buildFoodHistory } from '../shared/foodHistory';
import { normalizeAppSettings } from '../shared/appSettingsLogic';
import { sanitizeRestoredNutritionTargets } from '../shared/profileTargets';
import { normalizeGenderProfile } from '../shared/gender';
import { migrateProfileAvatar } from '../shared/profilePhoto';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import { DEFAULT_APP_SETTINGS, emptyExtras } from '../src/lib/accountData';

const source = readFileSync('src/store.tsx', 'utf8');
const js = ts.transpileModule(source.slice(source.indexOf('function normalizeDiaryData'), source.indexOf('function readData(')), {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;
const dependencies = { readableDiaryContainers, normalizeCompletedDayData, buildFoodHistory, normalizeAppSettings, sanitizeRestoredNutritionTargets, normalizeGenderProfile, migrateProfileAvatar, DEFAULT_APP_SETTINGS, emptyExtras };
const normalize = new Function(...Object.keys(dependencies), js + ';return normalizeDiaryData;')(...Object.values(dependencies));
const diary = () => ({ logs: [], weights: [], goals: { ...DEFAULT_GOALS }, profile: { ...DEFAULT_PROFILE } });
describe('diary restore container validation before normalization', () => {
  it.each([
    { goals: [] }, { goals: 'bad' }, { goals: { ...DEFAULT_GOALS, protein: '100' } },
    { profile: [] }, { weights: [null] }, { waterLogs: { lost: true } }, { savedFoods: [{ foods: null }] },
    { routines: [{ doneDates: null }] }, { milestones: [{ comments: null }] },
  ])('fails closed on corrupted sections %o rather than persisting a destructive migration', patch => {
    const input = { ...diary(), ...patch };
    const raw = JSON.stringify(input);
    expect(normalize(input)).toBeNull();
    expect(JSON.stringify(input)).toBe(raw);
  });
  it('supports missing and null legacy optional collections without changing valid data', () => {
    const input = { ...diary(), waterLogs: null, weights: [{ id: 'w', date: '2026-12-25', weight: 70 }] };
    expect(normalize(input)).toMatchObject({ weights: input.weights, waterLogs: [], goals: DEFAULT_GOALS, savedFoods: [] });
  });
});
