import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';

import type { AppSettingsState, BiomarkerLog, BodyLog, Food, FoodHistoryEntry, FoodLog, Goals, MealType, Milestone, Profile, ProgressPhoto, Routine, SavedFood, SavedSession, SleepLog, Streak, WeightLog, CoachCheckin, WaterLog, WorkoutLog, WorkoutPlan } from '../shared/types';
import { evaluateWeeklyCoach, sundayWeekStart } from '../shared/adaptiveCoach';
import { buildFoodHistory, combineFoods, frequentFoods, recordFoodHistory } from '../shared/foodHistory';
import { calculateDailyTargets, calculateStreak } from '../shared/algorithms';
import { sumMacros } from '../shared/nutrition';
import { hapticDelete, hapticFoodUploaded, hapticGoalCelebration, hapticRingTick } from './utils/haptics';
import { activateReminderAccount } from './services/notifications';
import { getHealthStatus, flushHealthDeletes, readHealthWeights, writeMealToHealth, removeMealFromHealth, writeWeightToHealth } from './services/healthKit';
import { createDemoLogs, createDemoWeights, DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import { localDate, parseLocalDate } from '../shared/dates';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import { oracleCurrentUser, oracleDeleteAccount, oracleDeletePhoto, oracleLoadDiary, oracleLogout, oracleSaveDiary, oracleSetWeeklyReportPreference, oracleUploadPhoto, oracleWeeklyReportPreference, requestEmailOtp, verifyEmailOtp } from './lib/oracleAuth';
import { hasInlineMealPhoto, inlinePhotoBase64, orphanedPhotoIds } from '../shared/mealPhoto';
import { DEFAULT_APP_SETTINGS, emptyExtras, loadAccount, removeFood, saveFood, saveGoals, saveWeight, saveDayComplete, saveRoutine as saveCloudRoutine, removeRoutine, foodSnapshot, saveWater, removeWater, saveCoachCheckin, type AccountData } from './lib/database';

export interface AppUser { id: string; email?: string }
interface NutritionContext extends AccountData {
  ready: boolean; selectedDate: string; setSelectedDate(date: string): void; user: AppUser | null; configured: boolean;
  syncStatus: 'local' | 'syncing' | 'synced' | 'error'; error: string | null; dismissError(): void;
  addFood(food: Food, meal: MealType, date?: string): Promise<void>; deleteFood(id: string): Promise<void>;
  addWeight(weight: number, date?: string): Promise<void>; updateGoals(goals: Goals, profile?: Profile): Promise<void>;
  resetDemo(): Promise<void>; signIn(email: string, password: string): Promise<void>;
  setDayComplete(date: string, complete: boolean): Promise<void>;
  signUp(email: string, password: string): Promise<string | undefined>; signOut(): Promise<void>;
  requestOtp(email: string): Promise<void>; verifyOtp(email: string, code: string): Promise<void>;
  recentFoods: FoodHistoryEntry[]; frequentFoods: FoodHistoryEntry[]; streak: Streak;
  saveRoutine(name: string, foods: Food[], meal: MealType): Promise<void>;
  removeSavedFood(id: string): Promise<void>; addSavedFood(id: string, date?: string): Promise<void>;
  completeOnboarding(profile: Profile): Promise<void>;
  addWater(amountMl: number, date?: string): Promise<void>; deleteWater(id: string): Promise<void>;
  runWeeklyCoach(): Promise<CoachCheckin>;
  healthSyncMessage: string | null; syncHealth(): Promise<void>;
  authKind: 'guest' | 'supabase' | 'oracle';
  uploadMealPhoto(imageBase64: string): Promise<string | null>;
  deleteAccount(): Promise<void>;
  addWorkout(workout: Omit<WorkoutLog, 'id' | 'createdAt'>): Promise<void>; deleteWorkout(id: string): Promise<void>;
  saveSession(session: Omit<SavedSession, 'id'>): Promise<void>; deleteSession(id: string): Promise<void>;
  setWorkoutPlan(plan: WorkoutPlan | null): Promise<void>;
  addSleep(log: Omit<SleepLog, 'id'>): Promise<void>;
  addRoutine(name: string, time?: string): Promise<void>; toggleRoutine(id: string, date: string): Promise<void>; deleteRoutine(id: string): Promise<void>;
  addMilestone(milestone: Omit<Milestone, 'id' | 'likes' | 'comments'>): Promise<void>;
  toggleMilestoneLike(id: string): Promise<void>; commentMilestone(id: string, text: string): Promise<void>;
  addBodyLog(log: Omit<BodyLog, 'id'>): Promise<void>; addBiomarker(log: Omit<BiomarkerLog, 'id'>): Promise<void>;
  addProgressPhoto(photo: Omit<ProgressPhoto, 'id'>): Promise<void>;
  updateAppSettings(patch: Partial<AppSettingsState>): Promise<void>;
  updateProfile(patch: Partial<Profile>): Promise<void>;
  weeklyReportEmail(): Promise<boolean>;
  setWeeklyReportEmail(enabled: boolean): Promise<boolean>;
}
const Context = createContext<NutritionContext | null>(null);
const GUEST_KEY = '@reshape/guest/v1';
const accountKey = (id: string) => `@reshape/account/${id}/v1`;
const createDemo = (): AccountData => { const logs = createDemoLogs(); return { logs, weights: createDemoWeights(), goals: { ...DEFAULT_GOALS }, profile: { ...DEFAULT_PROFILE, onboardingCompleted: true }, completedDays: [], foodHistory: buildFoodHistory(logs), savedFoods: [], waterLogs: [], coachCheckins: [], ...emptyExtras() }; };
const emptyAccount = (): AccountData => ({ logs: [], weights: [], goals: { ...DEFAULT_GOALS }, profile: { ...DEFAULT_PROFILE, onboardingCompleted: false }, completedDays: [], foodHistory: [], savedFoods: [], waterLogs: [], coachCheckins: [], ...emptyExtras() });
const id = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
function readData(raw: string | null): AccountData | null {
  if (!raw) return null;
  try { const value = JSON.parse(raw);
    if (Array.isArray(value.logs) && Array.isArray(value.weights) && value.goals && value.profile) {
      value.completedDays = Array.isArray(value.completedDays) ? value.completedDays.filter((date: unknown) => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) : [];
      value.foodHistory = buildFoodHistory(value.logs, Array.isArray(value.foodHistory) ? value.foodHistory : []);
      value.savedFoods = Array.isArray(value.savedFoods) ? value.savedFoods : [];
      value.waterLogs = Array.isArray(value.waterLogs) ? value.waterLogs : [];
      value.coachCheckins = Array.isArray(value.coachCheckins) ? value.coachCheckins : [];
      const extras = emptyExtras();
      for (const key of ['workouts','savedSessions','sleepLogs','routines','milestones','bodyLogs','biomarkers','progressPhotos'] as const) value[key] = Array.isArray(value[key]) ? value[key] : extras[key];
      value.workoutPlan = value.workoutPlan ?? null;
      value.appSettings = { ...DEFAULT_APP_SETTINGS, ...(value.appSettings ?? {}) };
      // Existing installations keep their diary; new installs start with guided setup.
      value.profile.onboardingCompleted ??= true;
      return value;
    }
  } catch { /* Start from the bundled data if storage is damaged. */ }
  return null;
}
export function NutritionProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<AccountData>(emptyAccount);
  const dataRef = useRef(data);
  const [ready, setReady] = useState(false);
  const [selectedDate, setSelectedDate] = useState(localDate());
  const [today, setToday] = useState(localDate());
  const [user, setUser] = useState<AppUser | null>(null);
  const userRef = useRef<AppUser | null>(null);
  const authKind = useRef<'guest' | 'supabase' | 'oracle'>('guest');
  const [authKindState, setAuthKindState] = useState<'guest' | 'supabase' | 'oracle'>('guest');
  const setAuthKind = (kind: 'guest' | 'supabase' | 'oracle') => { authKind.current = kind; setAuthKindState(kind); };
  const oracleSyncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [syncStatus, setSyncStatus] = useState<NutritionContext['syncStatus']>('local');
  const [error, setError] = useState<string | null>(null);
  const [healthSyncMessage, setHealthSyncMessage] = useState<string | null>(null);
  const coachPending = useRef(false);
  const healthSyncing = useRef(false);
  const [foregroundTick, setForegroundTick] = useState(0);
  const revision = useRef(0);
  const persistQueue = useRef(Promise.resolve());
  const mutationQueue = useRef<Promise<unknown>>(Promise.resolve());
  const apply = (next: AccountData) => { dataRef.current = next; setData(next); };
  const persist = async (next: AccountData, key = userRef.current ? accountKey(userRef.current.id) : GUEST_KEY) => {
    const payload = JSON.stringify(next);
    const pending = persistQueue.current.catch(() => {}).then(() => AsyncStorage.setItem(key, payload));
    persistQueue.current = pending; await pending;
  };
  const scheduleOracleSync = (next: AccountData) => {
    if (authKind.current !== 'oracle') return;
    if (oracleSyncTimer.current) clearTimeout(oracleSyncTimer.current);
    oracleSyncTimer.current = setTimeout(() => {
      void (async () => {
        const migrated = await migrateInlinePhotos(next);
        if (migrated.failures > 0) throw new Error('photo upload failed');
        if (migrated.data !== next) { await persist(migrated.data, userRef.current ? accountKey(userRef.current.id) : GUEST_KEY); apply(migrated.data); }
        await oracleSaveDiary(migrated.data);
      })().then(() => setSyncStatus('synced')).catch(() => setSyncStatus('error'));
    }, 800);
  };
  async function migrateInlinePhotos(data: AccountData): Promise<{ data: AccountData; failures: number }> {
    if (!hasInlineMealPhoto(data)) return { data, failures: 0 };
    const cache = new Map<string, string>();
    let failures = 0;
    const convert = async <T extends Food>(food: T): Promise<T> => {
      const base64 = inlinePhotoBase64(food.image);
      if (!base64 || food.photoId) return food;
      try {
        let photoId = cache.get(base64);
        if (!photoId) { photoId = await oracleUploadPhoto(base64); cache.set(base64, photoId); }
        return { ...food, image: undefined, photoId };
      } catch { failures += 1; return food; }
    };
    const logs = await Promise.all(data.logs.map(convert));
    const foodHistory = await Promise.all(data.foodHistory.map(convert));
    const savedFoods = await Promise.all(data.savedFoods.map(async routine => ({ ...routine, foods: await Promise.all(routine.foods.map(convert)) })));
    return { data: { ...data, logs, foodHistory, savedFoods }, failures };
  }
  async function loadOracleAccount(oracleUser: AppUser) {
    const turn = ++revision.current;
    setAuthKind('oracle');
    userRef.current = oracleUser; setUser(oracleUser); setReady(false); setError(null); setHealthSyncMessage(null);
    void activateReminderAccount(oracleUser.id).catch(() => {});
    try {
      const cached = readData(await AsyncStorage.getItem(accountKey(oracleUser.id)));
      if (cached) apply(cached);
      setSyncStatus('syncing');
      const remote = await oracleLoadDiary<AccountData>();
      if (turn !== revision.current) return;
      const parsed = remote ? readData(JSON.stringify(remote)) : null;
      const source = parsed ?? cached ?? readData(await AsyncStorage.getItem(GUEST_KEY));
      if (source) {
        const migrated = await migrateInlinePhotos(source);
        if (turn !== revision.current) return;
        await persist(migrated.data, accountKey(oracleUser.id));
        if (turn !== revision.current) return;
        apply(migrated.data);
        if (migrated.failures > 0) { setSyncStatus('error'); setError('Your diary is on this device. A meal photo could not upload to your private Oakawol storage yet.'); return; }
        await oracleSaveDiary(migrated.data);
      }
      if (turn === revision.current) setSyncStatus('synced');
    } catch {
      if (turn === revision.current) { setSyncStatus('error'); setError('Your diary is on this device. Oakawol cloud sync could not load right now.'); }
    } finally { if (turn === revision.current) setReady(true); }
  }
  async function loadGuestAccount() {
    const turn = ++revision.current;
    setAuthKind('guest');
    userRef.current = null; setUser(null); setReady(false); setError(null);
    try {
      const cached = readData(await AsyncStorage.getItem(GUEST_KEY));
      if (turn !== revision.current) return;
      if (cached) apply(cached); else { apply(emptyAccount()); await persist(dataRef.current, GUEST_KEY); }
      setSyncStatus('local');
    } finally { if (turn === revision.current) setReady(true); }
  }
  useEffect(() => {
    let active = true;
    const switchAccount = async (nextUser: AppUser | null) => {
      if (!nextUser && authKind.current === 'oracle') return;
      setAuthKind(nextUser ? 'supabase' : 'guest');
      const turn = ++revision.current;
      userRef.current = nextUser; setUser(nextUser); setReady(false); setError(null); setHealthSyncMessage(null);
      void activateReminderAccount(nextUser?.id).catch(() => {});
      apply(emptyAccount());
      try {
        const cached = readData(await AsyncStorage.getItem(nextUser ? accountKey(nextUser.id) : GUEST_KEY));
        if (!active || turn !== revision.current) return;
        if (cached) apply(cached);
        if (nextUser) {
          setSyncStatus('syncing');
          const cloud = await loadAccount(nextUser.id);
          if (!active || turn !== revision.current) return;
          await persist(cloud, accountKey(nextUser.id));
          if (!active || turn !== revision.current) return;
          apply(cloud); setSyncStatus('synced');
        } else {
          setSyncStatus('local');
          if (!cached) await persist(dataRef.current, GUEST_KEY);
        }
      } catch (err) {
        if (active && turn === revision.current) { setError(err instanceof Error ? err.message : 'Could not load your data.'); setSyncStatus('error'); }
      } finally { if (active && turn === revision.current) setReady(true); }
    };
    void (async () => { const oracleUser = await oracleCurrentUser(); if (!active) return; if (oracleUser) await loadOracleAccount(oracleUser); else await switchAccount(null); })();
    let authSubscription: { unsubscribe(): void } | undefined;
    if (supabase) {
      const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') { userRef.current = session?.user ?? null; setUser(session?.user ?? null); return; }
        if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
          // Defer database calls until Supabase releases its auth lock.
          setTimeout(() => { if (active) void switchAccount(session?.user ?? null); }, 0);
        }
      });
      authSubscription = subscription;
    }
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') { setToday(localDate()); setForegroundTick(tick => tick + 1); }
      if (!supabase || Platform.OS === 'web') return;
      if (state === 'active') supabase.auth.startAutoRefresh(); else supabase.auth.stopAutoRefresh();
    });
    const calendarTimer = setInterval(() => setToday(localDate()), 30000);
    return () => { active = false; authSubscription?.unsubscribe(); listener.remove(); clearInterval(calendarTimer); };
  }, []);

  async function mutate(change: (current: AccountData) => AccountData, cloud?: (userId: string) => Promise<void>) {
    if (!ready) throw new Error('Your diary is still loading. Please try again in a moment.');
    const owner = userRef.current?.id; const turn = revision.current;
    const pending = mutationQueue.current.catch(() => {}).then(async () => {
      try {
        if (turn !== revision.current) throw new Error('Your account changed. Please try again.');
        if (owner && cloud && authKind.current === 'supabase') { setSyncStatus('syncing'); await cloud(owner); }
        if (turn !== revision.current) throw new Error('Your account changed. Please try again.');
        const before = dataRef.current; const next = change(before);
        await persist(next, owner ? accountKey(owner) : GUEST_KEY);
        if (turn !== revision.current) return;
        apply(next); setError(null); setSyncStatus(owner ? 'synced' : 'local'); scheduleOracleSync(next);
        return { before, next };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not save. Please try again.';
        if (turn === revision.current) { setError(message); setSyncStatus('error'); }
        throw new Error(message);
      }
    });
    mutationQueue.current = pending;
    return await pending;
  }
  function cleanupOrphanPhotos(before: AccountData, after: AccountData) {
    if (authKind.current !== 'oracle') return;
    for (const photoId of orphanedPhotoIds(before, after)) {
      void oracleDeletePhoto(photoId).catch(() => setError('The meal was removed. Its private photo could not be deleted yet.'));
    }
  }
  function uploadFeedback(before: AccountData, next: AccountData, date: string) {
    const now = localDate();
    const oldTotal = sumMacros(before.logs.filter(log => log.date === date));
    const newTotal = sumMacros(next.logs.filter(log => log.date === date));
    const extended = calculateStreak(next.logs, now).current > calculateStreak(before.logs, now).current;
    const reached = date === now && ((oldTotal.calories < next.goals.calories && newTotal.calories >= next.goals.calories) || (oldTotal.protein < next.goals.protein && newTotal.protein >= next.goals.protein));
    void hapticFoodUploaded().then(() => { if (extended || reached) return hapticGoalCelebration(); }).catch(() => {});
  }
  async function healthWrite(action: () => Promise<void>, owner = userRef.current?.id) {
    try { await action(); } catch { if (owner === userRef.current?.id) setHealthSyncMessage('Your diary is saved. Apple Health needs another sync; try Sync now in Profile.'); }
  }
  async function runWeeklyCoach(): Promise<CoachCheckin> {
    const date = localDate();
    if (parseLocalDate(date).getDay() !== 0) throw new Error('Your weekly check-in opens on Sunday.');
    const week = sundayWeekStart(date);
    const existing = dataRef.current.coachCheckins.find(entry => entry.weekStart === week);
    if (existing) return existing;
    let checkin: CoachCheckin | undefined;
    const evaluate = (current: AccountData) => evaluateWeeklyCoach({ ...current, asOfDate: date });
    const result = await mutate(current => {
      const old = current.coachCheckins.find(entry => entry.weekStart === week);
      if (old) { checkin = old; return current; }
      const estimate = evaluate(current);
      checkin ??= estimate;
      if (!estimate.ready && checkin.status === 'insufficient_data') return current;
      return { ...current, goals: checkin.status === 'adjusted' ? checkin.goals : current.goals, coachCheckins: [...current.coachCheckins, checkin] };
    }, async () => {
      const old = dataRef.current.coachCheckins.find(entry => entry.weekStart === week);
      if (old) { checkin = old; return; }
      const estimate = evaluate(dataRef.current);
      checkin = estimate.ready ? await saveCoachCheckin(estimate) : estimate;
    });
    if (result && checkin?.status !== 'insufficient_data' && result.next.coachCheckins.length > result.before.coachCheckins.length) void hapticGoalCelebration();
    if (!checkin) throw new Error('Your account changed. Please check in again.');
    return checkin;
  }
  useEffect(() => {
    if (!ready || !data.profile.onboardingCompleted || parseLocalDate(today).getDay() !== 0 || coachPending.current || data.coachCheckins.some(entry => entry.weekStart === sundayWeekStart(today))) return;
    if (!evaluateWeeklyCoach({ ...data, asOfDate: today }).ready) return;
    coachPending.current = true;
    void runWeeklyCoach().catch(() => {}).finally(() => { coachPending.current = false; });
  // A failed network attempt is retried when diary data changes or the app reopens.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, today, data]);
  async function syncHealthInternal(manual = true): Promise<void> {
    if (healthSyncing.current) return;
    const owner = userRef.current?.id; const turn = revision.current;
    const status = await getHealthStatus(owner).catch(() => null);
    if (!status?.available || !status.enabled) {
      if (manual) throw new Error(status?.message ?? 'Apple Health is unavailable.');
      return;
    }
    healthSyncing.current = true;
    setHealthSyncMessage('Syncing Apple Health…');
    try {
      await flushHealthDeletes(owner);
      const imported = await readHealthWeights(90, owner);
      if (turn !== revision.current) return;
      const fresh = imported.filter(entry => !dataRef.current.weights.some(weight => weight.date === entry.date));
      if (fresh.length) await mutate(current => ({ ...current, weights: [...current.weights, ...fresh.filter(entry => !current.weights.some(weight => weight.date === entry.date))].sort((a,b) => a.date.localeCompare(b.date)) }), async account => { for (const entry of fresh) await saveWeight(account, entry); });
      const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 90); const first = localDate(cutoff);
      for (const log of dataRef.current.logs.filter(entry => entry.date >= first)) { if (turn !== revision.current) return; await writeMealToHealth(log, owner); }
      for (const weight of dataRef.current.weights.filter(entry => entry.date >= first)) { if (turn !== revision.current) return; await writeWeightToHealth(weight, owner); }
      if (turn === revision.current) setHealthSyncMessage('Health sync finished automatically. Apple controls which health data is shared; missing readings can mean no data or restricted access.');
    } catch (err) {
      if (turn === revision.current) setHealthSyncMessage(err instanceof Error ? err.message : 'Apple Health sync could not finish. Try again.');
      if (manual) throw err;
    } finally { healthSyncing.current = false; }
  }
  useEffect(() => {
    if (!ready || !dataRef.current.profile.onboardingCompleted) return;
    void syncHealthInternal(false);
  // Runs on first ready load and every foreground return.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, foregroundTick, user?.id]);
  const value: NutritionContext = { ...data, ready, user, configured: isSupabaseConfigured, selectedDate, authKind: authKindState,
    async addWorkout(workout) { await mutate(current => ({ ...current, workouts: [...current.workouts, { ...workout, id: id(), createdAt: new Date().toISOString() }] })); void hapticGoalCelebration(); },
    async deleteWorkout(workoutId) { await mutate(current => ({ ...current, workouts: current.workouts.filter(w => w.id !== workoutId) })); },
    async saveSession(session) { await mutate(current => ({ ...current, savedSessions: [...current.savedSessions, { ...session, id: id() }] })); },
    async deleteSession(sessionId) { await mutate(current => ({ ...current, savedSessions: current.savedSessions.filter(x => x.id !== sessionId) })); },
    async setWorkoutPlan(plan) { await mutate(current => ({ ...current, workoutPlan: plan })); },
    async addSleep(log) { await mutate(current => ({ ...current, sleepLogs: [...current.sleepLogs.filter(x => x.date !== log.date), { ...log, id: id() }] })); },
    async addRoutine(name, time) { await mutate(current => ({ ...current, routines: [...current.routines, { id: id(), name, time, doneDates: [] }] })); },
    async toggleRoutine(routineId, date) { await mutate(current => ({ ...current, routines: current.routines.map(r => r.id === routineId ? { ...r, doneDates: r.doneDates.includes(date) ? r.doneDates.filter(d => d !== date) : [...r.doneDates, date] } : r) })); },
    async deleteRoutine(routineId) { await mutate(current => ({ ...current, routines: current.routines.filter(r => r.id !== routineId) })); },
    async addMilestone(milestone) { await mutate(current => ({ ...current, milestones: [{ ...milestone, id: id(), likes: 0, comments: [] }, ...current.milestones] })); },
    async toggleMilestoneLike(milestoneId) { await mutate(current => ({ ...current, milestones: current.milestones.map(m => m.id === milestoneId ? { ...m, liked: !m.liked, likes: Math.max(0, m.likes + (m.liked ? -1 : 1)) } : m) })); },
    async commentMilestone(milestoneId, text) { await mutate(current => ({ ...current, milestones: current.milestones.map(m => m.id === milestoneId ? { ...m, comments: [...m.comments, text] } : m) })); },
    async addBodyLog(log) { await mutate(current => ({ ...current, bodyLogs: [...current.bodyLogs, { ...log, id: id() }] })); },
    async addBiomarker(log) { await mutate(current => ({ ...current, biomarkers: [...current.biomarkers, { ...log, id: id() }] })); },
    async addProgressPhoto(photo) { await mutate(current => ({ ...current, progressPhotos: [...current.progressPhotos, { ...photo, id: id() }] })); },
    async updateAppSettings(patch) { await mutate(current => ({ ...current, appSettings: { ...current.appSettings, ...patch } })); },
    async updateProfile(patch) { await mutate(current => { const profile = { ...current.profile, ...patch }; return { ...current, profile, goals: calculateDailyTargets(profile) }; }); },
    async uploadMealPhoto(imageBase64) { if (authKind.current !== 'oracle') return null; return oracleUploadPhoto(imageBase64); },
    async weeklyReportEmail() { if (authKind.current !== 'oracle') return false; return oracleWeeklyReportPreference(); },
    async setWeeklyReportEmail(enabled) { if (authKind.current !== 'oracle') throw new Error('Sign in with your Oakawol email account first.'); return oracleSetWeeklyReportPreference(enabled); },
    async deleteAccount() { if (authKind.current !== 'oracle' || !userRef.current) throw new Error('Account deletion is available for your Oakawol email account.'); const owner = userRef.current.id; await oracleDeleteAccount(); await AsyncStorage.removeItem(accountKey(owner)); await loadGuestAccount(); },
    healthSyncMessage, runWeeklyCoach,
    async addWater(amountMl, date = selectedDate) {
      parseLocalDate(date);
      if (!Number.isInteger(amountMl) || amountMl < 1 || amountMl > 5000) throw new Error('Enter between 1 and 5,000 ml.');
      const entry: WaterLog = { id: id(), date, amountMl, createdAt: new Date().toISOString() };
      const result = await mutate(current => ({ ...current, waterLogs: [...current.waterLogs, entry] }), owner => saveWater(owner, entry));
      if (result) void hapticRingTick();
    },
    async deleteWater(entryId) {
      const result = await mutate(current => ({ ...current, waterLogs: current.waterLogs.filter(entry => entry.id !== entryId) }), owner => removeWater(owner, entryId));
      if (result) void hapticRingTick();
    },
    async syncHealth() { await syncHealthInternal(true); },
    recentFoods: data.foodHistory, frequentFoods: frequentFoods(data.foodHistory), streak: calculateStreak(data.logs, today),
    setSelectedDate: date => { parseLocalDate(date); setSelectedDate(date); }, syncStatus, error, dismissError: () => setError(null),
    async addFood(food, meal, date = selectedDate) {
      parseLocalDate(date);
      if (!food.name.trim() || food.name.length > 300 || !food.serving.trim() || food.serving.length > 500 || !Object.values(food.macros).every(v => Number.isFinite(v) && v >= 0) || food.macros.calories > 20000 || Math.max(food.macros.protein,food.macros.carbs,food.macros.fat) > 3000 ||
          !['breakfast','lunch','dinner','snack'].includes(meal)) throw new Error('Enter a food name and valid nutrition values.');
      const log: FoodLog = { ...foodSnapshot(food), id: id(), date, meal, createdAt: new Date().toISOString() };
      const result = await mutate(current => ({ ...current, logs: [...current.logs, log], foodHistory: recordFoodHistory(current.foodHistory, log, log.createdAt), completedDays: current.completedDays.filter(day => day !== date) }), owner => saveFood(owner, log));
      if (result) uploadFeedback(result.before, result.next, date);
      if (result) { const owner = userRef.current?.id; void healthWrite(() => writeMealToHealth(log, owner), owner); }
    },
    async deleteFood(logId) { const result = await mutate(current => { const logs = current.logs.filter(log => log.id !== logId); const used = new Set<string>(); logs.forEach(log => { if (log.photoId) used.add(log.photoId); }); current.savedFoods.forEach(r => r.foods.forEach(f => { if (f.photoId) used.add(f.photoId); })); return { ...current, logs, foodHistory: current.foodHistory.map(entry => entry.photoId && !used.has(entry.photoId) ? { ...entry, photoId: undefined } : entry), completedDays: current.completedDays.filter(day => day !== current.logs.find(log => log.id === logId)?.date) }; }, owner => removeFood(owner, logId)); if (result) { cleanupOrphanPhotos(result.before, result.next); void hapticDelete(); const owner = userRef.current?.id; void healthWrite(() => removeMealFromHealth(logId, owner), owner); } },
    async saveRoutine(name, foods, meal) {
      if (foods.length > 30 || !['breakfast','lunch','dinner','snack'].includes(meal)) throw new Error('Choose a meal and include up to 30 foods.');
      combineFoods(name, foods);
      const stamp = new Date().toISOString();
      const routine: SavedFood = { id: id(), name: name.trim(), foods: foods.map(foodSnapshot), meal, createdAt: stamp, updatedAt: stamp };
      await mutate(current => ({ ...current, savedFoods: [routine, ...current.savedFoods] }), owner => saveCloudRoutine(owner, routine));
    },
    async removeSavedFood(routineId) {
      const result = await mutate(current => ({ ...current, savedFoods: current.savedFoods.filter(food => food.id !== routineId) }), owner => removeRoutine(owner, routineId));
      if (result) { cleanupOrphanPhotos(result.before, result.next); void hapticDelete(); }
    },
    async addSavedFood(routineId, date = localDate()) {
      const routine = dataRef.current.savedFoods.find(food => food.id === routineId);
      if (!routine) throw new Error('This routine is no longer saved.');
      await value.addFood(combineFoods(routine.name, routine.foods), routine.meal, date);
    },
    async completeOnboarding(profile) {
      const nextProfile = { ...profile, displayName: profile.displayName.trim() || 'You', onboardingCompleted: true };
      const goals = calculateDailyTargets(nextProfile);
      const weight: WeightLog = { id: dataRef.current.weights.find(entry => entry.date === localDate())?.id ?? id(), date: localDate(), weight: profile.weight };
      await mutate(current => ({ ...current, profile: nextProfile, goals, weights: current.weights.length ? current.weights : [weight] }), async owner => {
        if (!dataRef.current.weights.length) await saveWeight(owner, weight);
        await saveGoals(owner, goals, nextProfile);
      });
    },
    async setDayComplete(date, complete) {
      parseLocalDate(date);
      if (date >= localDate()) throw new Error('Only past days can be confirmed complete.');
      if (complete && !dataRef.current.logs.some(log => log.date === date)) throw new Error('Log your full day of food before confirming it.');
      await mutate(current => ({ ...current, completedDays: complete ? [...new Set([...current.completedDays, date])].sort() : current.completedDays.filter(day => day !== date) }), owner => saveDayComplete(owner, date, complete));
    },
    async addWeight(weight, date = localDate()) {
      parseLocalDate(date);
      if (!Number.isFinite(weight) || weight < 30 || weight > 400) throw new Error('Enter a weight between 30 and 400 kg.');
      const log: WeightLog = { id: dataRef.current.weights.find(w => w.date === date)?.id ?? id(), date, weight };
      const result = await mutate(current => ({ ...current, weights: [...current.weights.filter(w => w.date !== date), log].sort((a,b) => a.date.localeCompare(b.date)) }), owner => saveWeight(owner, log));
      if (result) { const owner = userRef.current?.id; void healthWrite(() => writeWeightToHealth(log, owner), owner); }
    },
    async updateGoals(goals, profile = dataRef.current.profile) {
      if (!Object.values(goals).every(v => Number.isFinite(v) && v > 0)) throw new Error('Daily goals must be positive numbers.');
      await mutate(current => ({ ...current, goals, profile }), owner => saveGoals(owner, goals, profile));
    },
    async resetDemo() { if (userRef.current) throw new Error('Sign out to reset the sample diary.'); await mutate(() => createDemo()); },
    async signIn(email, password) {
      if (!supabase) throw new Error('Add Supabase environment variables to connect your account.');
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password }); if (error) throw new Error(error.message);
    },
    async signUp(email, password) {
      if (!supabase) throw new Error('Add Supabase environment variables to create an account.');
      const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
      if (error) throw new Error(error.message);
      if (!data.session) return 'Check your email to confirm your account, then sign in here.';
    },
    async requestOtp(email) { await requestEmailOtp(email); },
    async verifyOtp(email, code) { const oracleUser = await verifyEmailOtp(email, code); await loadOracleAccount(oracleUser); },
    async signOut() {
      if (authKind.current === 'oracle') { await oracleLogout(); await loadGuestAccount(); return; }
      if (supabase) { const { error } = await supabase.auth.signOut(); if (error) throw new Error(error.message); }
      else await loadGuestAccount();
    },
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useNutrition(): NutritionContext {
  const value = useContext(Context); if (!value) throw new Error('useNutrition must be used inside NutritionProvider'); return value;
}
