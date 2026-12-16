import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';

import type { AppSettingsState, BiomarkerLog, BodyLog, Food, FoodHistoryEntry, FoodLog, Goals, MealType, Milestone, Profile, ProgressPhoto, SavedFood, SleepLog, Streak, WeightLog, CoachCheckin, WaterLog } from '../shared/types';
import { evaluateWeeklyCoach, sundayWeekStart } from '../shared/adaptiveCoach';
import { buildFoodHistory, combineFoods, frequentFoods, recordFoodHistory } from '../shared/foodHistory';
import { calculateDailyTargets, calculateStreak } from '../shared/algorithms';
import { sumMacros } from '../shared/nutrition';
import { hapticDelete, hapticFoodUploaded, hapticGoalCelebration, hapticRingTick } from './utils/haptics';
import { activateReminderAccount } from './services/notifications';
import { unregisterChatNotifications } from './services/chatNotifications';
import { getHealthStatus, flushHealthDeletes, HEALTH_PROVIDER_NAME, readHealthWeights, writeMealToHealth, removeMealFromHealth, writeWeightToHealth } from './services/healthKit';
import { createDemoLogs, createDemoWeights, DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import { localDate, parseLocalDate } from '../shared/dates';
import { oracleCurrentUser, oracleDeleteAccount, oracleDeletePhoto, oracleLoadDiary, oracleLogout, oracleSaveDiary, oracleSetWeeklyReportPreference, oracleUploadPhoto, oracleUploadProfilePhoto, oracleWeeklyReportPreference, requestEmailOtp, verifyEmailOtp } from './lib/oracleAuth';
import { hasInlineMealPhoto, inlinePhotoBase64, orphanedPhotoIds } from '../shared/mealPhoto';
import { migrateProfileAvatar } from '../shared/profilePhoto';
import { normalizeGenderProfile } from '../shared/gender';
import { DEFAULT_APP_SETTINGS, emptyExtras, foodSnapshot, type AccountData } from './lib/accountData';
import { clearAvatarCache, setActiveAvatarCacheAccount } from './lib/avatarCache';
import { clearChatMediaCache, setActiveChatMediaCacheAccount } from './lib/chatMediaCache';

export interface AppUser { id: string; email?: string }
interface NutritionContext extends AccountData {
  ready: boolean; selectedDate: string; setSelectedDate(date: string): void; user: AppUser | null;
  syncStatus: 'local' | 'syncing' | 'synced' | 'error'; error: string | null; dismissError(): void;
  addFood(food: Food, meal: MealType, date?: string): Promise<FoodLog>; deleteFood(id: string): Promise<void>;
  addWeight(weight: number, date?: string): Promise<WeightLog>; deleteWeight(date?: string): Promise<void>; updateGoals(goals: Goals, profile?: Profile): Promise<void>;
  resetDemo(): Promise<void>;
  setDayComplete(date: string, complete: boolean): Promise<void>;
  signOut(): Promise<void>;
  requestOtp(email: string): Promise<void>; verifyOtp(email: string, code: string): Promise<void>;
  recentFoods: FoodHistoryEntry[]; frequentFoods: FoodHistoryEntry[]; streak: Streak;
  saveRoutine(name: string, foods: Food[], meal: MealType): Promise<void>;
  removeSavedFood(id: string): Promise<void>; addSavedFood(id: string, date?: string): Promise<void>;
  completeOnboarding(profile: Profile): Promise<void>;
  addWater(amountMl: number, date?: string): Promise<WaterLog>; deleteWater(id: string): Promise<void>;
  runWeeklyCoach(): Promise<CoachCheckin>;
  healthSyncMessage: string | null; syncHealth(): Promise<void>;
  authKind: 'guest' | 'oracle';
  uploadMealPhoto(imageBase64: string): Promise<string | null>;
  deleteAccount(): Promise<void>;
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
const LAST_ORACLE_USER_KEY = '@reshape/lastOracleUser/v1';
const GUEST_CLAIMED_KEY = '@reshape/guestClaimedBy/v1';
const dirtyKey = (id: string) => `@reshape/account/${id}/dirty/v1`;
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
      for (const key of ['sleepLogs','routines','milestones','bodyLogs','biomarkers','progressPhotos'] as const) value[key] = Array.isArray(value[key]) ? value[key] : extras[key];
      delete value.workouts; delete value.savedSessions; delete value.workoutPlan;
      value.appSettings = { ...DEFAULT_APP_SETTINGS, ...(value.appSettings ?? {}) };
      // Existing installations keep their diary; new installs start with guided setup.
      value.profile.onboardingCompleted ??= true;
      value.profile = normalizeGenderProfile(migrateProfileAvatar(value.profile));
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
  const todayRef = useRef(today);
  const [user, setUser] = useState<AppUser | null>(null);
  const userRef = useRef<AppUser | null>(null);
  const authKind = useRef<'guest' | 'oracle'>('guest');
  const [authKindState, setAuthKindState] = useState<'guest' | 'oracle'>('guest');
  const setAuthKind = (kind: 'guest' | 'oracle') => { authKind.current = kind; setAuthKindState(kind); };
  const oracleSyncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const oracleSyncSeq = useRef(0);
  const diaryLoadedRef = useRef(false);
  const diaryUpdatedAtRef = useRef<number | null>(null);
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
    if (authKind.current !== 'oracle' || !userRef.current) return;
    const owner = userRef.current.id;
    const seq = ++oracleSyncSeq.current;
    setSyncStatus('syncing');
    void AsyncStorage.setItem(dirtyKey(owner), String(Date.now())).catch(() => undefined);
    if (oracleSyncTimer.current) clearTimeout(oracleSyncTimer.current);
    oracleSyncTimer.current = setTimeout(() => {
      void (async () => {
        if (seq !== oracleSyncSeq.current || userRef.current?.id !== owner) return;
        const migrated = await migrateInlinePhotos(next);
        if (migrated.failures > 0) throw new Error('photo upload failed');
        if (seq !== oracleSyncSeq.current || userRef.current?.id !== owner) return;
        if (migrated.data !== next) { await persist(migrated.data, accountKey(owner)); if (userRef.current?.id === owner) apply(migrated.data); }
        diaryUpdatedAtRef.current = await oracleSaveDiary(migrated.data, diaryUpdatedAtRef.current);
        if (seq === oracleSyncSeq.current && userRef.current?.id === owner) {
          await AsyncStorage.removeItem(dirtyKey(owner)).catch(() => undefined);
          setSyncStatus('synced');
        }
      })().catch(() => { if (seq === oracleSyncSeq.current && userRef.current?.id === owner) setSyncStatus('error'); });
    }, 800);
  };
  const cancelOracleSync = () => {
    oracleSyncSeq.current += 1;
    if (oracleSyncTimer.current) clearTimeout(oracleSyncTimer.current);
    oracleSyncTimer.current = null;
  };
  async function migrateInlinePhotos(data: AccountData): Promise<{ data: AccountData; failures: number }> {
    if (!hasInlineMealPhoto(data) && !data.profile.profilePhotoDataUri) return { data, failures: 0 };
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
    const progressPhotos = await Promise.all((data.progressPhotos ?? []).map(async photo => {
      const base64 = inlinePhotoBase64(photo.image);
      if (!base64 || photo.photoId) return photo;
      try {
        let photoId = cache.get(base64);
        if (!photoId) { photoId = await oracleUploadPhoto(base64); cache.set(base64, photoId); }
        return { ...photo, image: undefined, photoId };
      } catch { failures += 1; return photo; }
    }));
    let profile = data.profile;
    const profileBase64 = inlinePhotoBase64(profile.profilePhotoDataUri);
    if (profileBase64) {
      try {
        const profilePhotoUpdatedAt = await oracleUploadProfilePhoto(profileBase64);
        profile = { ...profile, profilePhotoUpdatedAt, profilePhotoDataUri: undefined };
      } catch { failures += 1; }
    }
    return { data: { ...data, profile, logs, foodHistory, savedFoods, progressPhotos }, failures };
  }
  async function loadOracleAccount(oracleUser: AppUser) {
    cancelOracleSync();
    if (userRef.current && userRef.current.id !== oracleUser.id) {
      clearAvatarCache(userRef.current.id);
      clearChatMediaCache(userRef.current.id);
    }
    setActiveAvatarCacheAccount(oracleUser.id);
    setActiveChatMediaCacheAccount(oracleUser.id);
    diaryLoadedRef.current = false;
    const turn = ++revision.current;
    void AsyncStorage.setItem(LAST_ORACLE_USER_KEY, JSON.stringify(oracleUser)).catch(() => undefined);
    setAuthKind('oracle');
    userRef.current = oracleUser; setUser(oracleUser); setReady(false); setError(null); setHealthSyncMessage(null);
    void activateReminderAccount(oracleUser.id).catch(() => {});
    try {
      const cached = readData(await AsyncStorage.getItem(accountKey(oracleUser.id)));
      if (cached) { apply(cached); diaryLoadedRef.current = true; }
      setSyncStatus('syncing');
      const remoteResult = await oracleLoadDiary<AccountData>();
      const remote = remoteResult.data;
      diaryUpdatedAtRef.current = remoteResult.updatedAt;
      if (turn !== revision.current) return;
      const parsed = remote ? readData(JSON.stringify(remote)) : null;
      if (remote && !parsed) {
        setSyncStatus('error');
        setError('The cloud diary format could not be read. It was not overwritten, so your data stays safe. Update the app and try again.');
        return;
      }
      const dirty = Boolean(await AsyncStorage.getItem(dirtyKey(oracleUser.id)).catch(() => null));
      let guest: AccountData | null = null;
      if (!parsed && !cached) {
        const claimedBy = await AsyncStorage.getItem(GUEST_CLAIMED_KEY).catch(() => null);
        if (!claimedBy || claimedBy === oracleUser.id) guest = readData(await AsyncStorage.getItem(GUEST_KEY));
      }
      const source = dirty && cached ? cached : parsed ?? cached ?? guest;
      if (source && guest && source === guest) void AsyncStorage.setItem(GUEST_CLAIMED_KEY, oracleUser.id).catch(() => undefined);
      if (source) {
        const migrated = await migrateInlinePhotos(source);
        if (turn !== revision.current) return;
        await persist(migrated.data, accountKey(oracleUser.id));
        if (turn !== revision.current) return;
        apply(migrated.data);
        if (migrated.failures > 0) { setSyncStatus('error'); setError('Your diary is on this device. A meal photo could not upload to your private Oakawol storage yet.'); return; }
        diaryUpdatedAtRef.current = await oracleSaveDiary(migrated.data, dirty && cached ? null : diaryUpdatedAtRef.current);
        await AsyncStorage.removeItem(dirtyKey(oracleUser.id)).catch(() => undefined);
        diaryLoadedRef.current = true;
      }
      if (turn === revision.current) setSyncStatus('synced');
    } catch {
      if (turn === revision.current) { setSyncStatus('error'); setError('Your diary is on this device. Oakawol cloud sync could not load right now.'); }
    } finally { if (turn === revision.current) setReady(true); }
  }
  async function loadGuestAccount() {
    cancelOracleSync();
    if (userRef.current) {
      clearAvatarCache(userRef.current.id);
      clearChatMediaCache(userRef.current.id);
    }
    setActiveAvatarCacheAccount(null);
    setActiveChatMediaCacheAccount(null);
    const turn = ++revision.current;
    setAuthKind('guest');
    userRef.current = null; setUser(null); setReady(false); setError(null);
    try {
      const cached = readData(await AsyncStorage.getItem(GUEST_KEY));
      if (turn !== revision.current) return;
      if (cached) apply(cached); else { apply(emptyAccount()); await persist(dataRef.current, GUEST_KEY); }
      diaryLoadedRef.current = true;
      setSyncStatus('local');
    } finally { if (turn === revision.current) setReady(true); }
  }
  useEffect(() => {
    let active = true;
    void (async () => {
      let oracleUser: AppUser | null = null;
      try { oracleUser = await oracleCurrentUser(); }
      catch {
        const saved = await AsyncStorage.getItem(LAST_ORACLE_USER_KEY).catch(() => null);
        try { oracleUser = saved ? JSON.parse(saved) as AppUser : null; } catch { oracleUser = null; }
      }
      if (!active) return;
      if (oracleUser?.id) await loadOracleAccount(oracleUser);
      else await loadGuestAccount();
    })();
    const rollDate = () => {
      const next = localDate();
      if (next !== todayRef.current) {
        setSelectedDate(current => current === todayRef.current ? next : current);
        todayRef.current = next;
        setToday(next);
      }
    };
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') { rollDate(); setForegroundTick(tick => tick + 1); }
    });
    const calendarTimer = setInterval(rollDate, 30000);
    return () => { active = false; listener.remove(); clearInterval(calendarTimer); };
  }, []);
  async function mutate(change: (current: AccountData) => AccountData) {
    if (!ready || !diaryLoadedRef.current) throw new Error('Your diary is still loading. Please try again in a moment.');
    const owner = userRef.current?.id; const turn = revision.current;
    const pending = mutationQueue.current.catch(() => {}).then(async () => {
      try {
        if (turn !== revision.current) throw new Error('Your account changed. Please try again.');
        if (turn !== revision.current) throw new Error('Your account changed. Please try again.');
        const before = dataRef.current; const next = change(before);
        await persist(next, owner ? accountKey(owner) : GUEST_KEY);
        if (turn !== revision.current) return;
        apply(next); setError(null); setSyncStatus(owner ? 'syncing' : 'local'); scheduleOracleSync(next);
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
    try { await action(); } catch { if (owner === userRef.current?.id) setHealthSyncMessage(`Your diary is saved. ${HEALTH_PROVIDER_NAME} needs another sync; try Sync now in Settings.`); }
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
      if (manual) throw new Error(status?.message ?? `${HEALTH_PROVIDER_NAME} is unavailable.`);
      return;
    }
    healthSyncing.current = true;
    setHealthSyncMessage(`Syncing ${HEALTH_PROVIDER_NAME}…`);
    try {
      await flushHealthDeletes(owner);
      const imported = await readHealthWeights(90, owner);
      if (turn !== revision.current) return;
      const fresh = imported.filter(entry => !dataRef.current.weights.some(weight => weight.date === entry.date));
      if (fresh.length) await mutate(current => ({ ...current, weights: [...current.weights, ...fresh.filter(entry => !current.weights.some(weight => weight.date === entry.date))].sort((a,b) => a.date.localeCompare(b.date)) }));
      const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 90); const first = localDate(cutoff);
      for (const log of dataRef.current.logs.filter(entry => entry.date >= first)) { if (turn !== revision.current) return; await writeMealToHealth(log, owner); }
      for (const weight of dataRef.current.weights.filter(entry => entry.date >= first)) { if (turn !== revision.current) return; await writeWeightToHealth(weight, owner); }
      if (turn === revision.current) setHealthSyncMessage(`Health sync finished automatically. ${HEALTH_PROVIDER_NAME} controls which health data is shared; missing readings can mean no data or restricted access.`);
    } catch (err) {
      if (turn === revision.current) setHealthSyncMessage(err instanceof Error ? err.message : `${HEALTH_PROVIDER_NAME} sync could not finish. Try again.`);
      if (manual) throw err;
    } finally { healthSyncing.current = false; }
  }
  useEffect(() => {
    if (!ready || !dataRef.current.profile.onboardingCompleted) return;
    void syncHealthInternal(false);
  // Runs on first ready load and every foreground return.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, foregroundTick, user?.id]);
  const value: NutritionContext = { ...data, ready, user, selectedDate, authKind: authKindState,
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
    async updateProfile(patch) { await mutate(current => { const profile = normalizeGenderProfile(migrateProfileAvatar({ ...current.profile, ...patch })); const relevant = ['sex','calculationBasis','age','height','weight','targetWeight','activity','goal','weeklyRateKg','trainingExperience','bodyFatPct','proteinGoalG','fiberGoalG','waterGoalMl','dailyStepsGoal'].some(key => key in patch); return { ...current, profile, goals: relevant ? calculateDailyTargets(profile) : current.goals }; }); },
    async uploadMealPhoto(imageBase64) { if (authKind.current !== 'oracle') return null; return oracleUploadPhoto(imageBase64); },
    async weeklyReportEmail() { if (authKind.current !== 'oracle') return false; return oracleWeeklyReportPreference(); },
    async setWeeklyReportEmail(enabled) { if (authKind.current !== 'oracle') throw new Error('Sign in with your Oakawol email account first.'); return oracleSetWeeklyReportPreference(enabled); },
    async deleteAccount() { if (authKind.current !== 'oracle' || !userRef.current) throw new Error('Account deletion is available for your Oakawol email account.'); const owner = userRef.current.id; await oracleDeleteAccount(); clearAvatarCache(owner); clearChatMediaCache(owner); await AsyncStorage.removeItem(accountKey(owner)); await loadGuestAccount(); },
    healthSyncMessage, runWeeklyCoach,
    async addWater(amountMl, date = selectedDate) {
      parseLocalDate(date);
      if (!Number.isInteger(amountMl) || amountMl < 1 || amountMl > 5000) throw new Error('Enter between 1 and 5,000 ml.');
      const entry: WaterLog = { id: id(), date, amountMl, createdAt: new Date().toISOString() };
      const result = await mutate(current => ({ ...current, waterLogs: [...current.waterLogs, entry] }));
      if (!result) throw new Error('Your water could not be saved. Please try again.');
      void hapticRingTick();
      return entry;
    },
    async deleteWater(entryId) {
      const result = await mutate(current => ({ ...current, waterLogs: current.waterLogs.filter(entry => entry.id !== entryId) }));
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
      const result = await mutate(current => ({ ...current, logs: [...current.logs, log], foodHistory: recordFoodHistory(current.foodHistory, log, log.createdAt), completedDays: current.completedDays.filter(day => day !== date) }));
      if (!result) throw new Error('Your food could not be saved. Please try again.');
      uploadFeedback(result.before, result.next, date);
      { const owner = userRef.current?.id; void healthWrite(() => writeMealToHealth(log, owner), owner); }
      return log;
    },
    async deleteFood(logId) { const result = await mutate(current => { const logs = current.logs.filter(log => log.id !== logId); const used = new Set<string>(); logs.forEach(log => { if (log.photoId) used.add(log.photoId); }); current.savedFoods.forEach(r => r.foods.forEach(f => { if (f.photoId) used.add(f.photoId); })); return { ...current, logs, foodHistory: current.foodHistory.map(entry => entry.photoId && !used.has(entry.photoId) ? { ...entry, photoId: undefined } : entry), completedDays: current.completedDays.filter(day => day !== current.logs.find(log => log.id === logId)?.date) }; }); if (result) { cleanupOrphanPhotos(result.before, result.next); void hapticDelete(); const owner = userRef.current?.id; void healthWrite(() => removeMealFromHealth(logId, owner), owner); } },
    async saveRoutine(name, foods, meal) {
      if (foods.length > 30 || !['breakfast','lunch','dinner','snack'].includes(meal)) throw new Error('Choose a meal and include up to 30 foods.');
      combineFoods(name, foods);
      const stamp = new Date().toISOString();
      const routine: SavedFood = { id: id(), name: name.trim(), foods: foods.map(foodSnapshot), meal, createdAt: stamp, updatedAt: stamp };
      await mutate(current => ({ ...current, savedFoods: [routine, ...current.savedFoods] }));
    },
    async removeSavedFood(routineId) {
      const result = await mutate(current => ({ ...current, savedFoods: current.savedFoods.filter(food => food.id !== routineId) }));
      if (result) { cleanupOrphanPhotos(result.before, result.next); void hapticDelete(); }
    },
    async addSavedFood(routineId, date = selectedDate) {
      const routine = dataRef.current.savedFoods.find(food => food.id === routineId);
      if (!routine) throw new Error('This routine is no longer saved.');
      await value.addFood(combineFoods(routine.name, routine.foods), routine.meal, date);
    },
    async completeOnboarding(profile) {
      const nextProfile = migrateProfileAvatar({ ...profile, profilePhotoUpdatedAt: dataRef.current.profile.profilePhotoUpdatedAt, profilePhotoDataUri: dataRef.current.profile.profilePhotoDataUri, displayName: profile.displayName.trim() || 'You', onboardingCompleted: true });
      const goals = calculateDailyTargets(nextProfile);
      const weight: WeightLog = { id: dataRef.current.weights.find(entry => entry.date === localDate())?.id ?? id(), date: localDate(), weight: profile.weight };
      await mutate(current => ({ ...current, profile: nextProfile, goals, weights: current.weights.length ? current.weights : [weight] }));
    },
    async setDayComplete(date, complete) {
      parseLocalDate(date);
      if (date >= localDate()) throw new Error('Only past days can be confirmed complete.');
      if (complete && !dataRef.current.logs.some(log => log.date === date)) throw new Error('Log your full day of food before confirming it.');
      await mutate(current => ({ ...current, completedDays: complete ? [...new Set([...current.completedDays, date])].sort() : current.completedDays.filter(day => day !== date) }));
    },
    async addWeight(weight, date = localDate()) {
      parseLocalDate(date);
      if (!Number.isFinite(weight) || weight < 30 || weight > 400) throw new Error('Enter a weight between 30 and 400 kg.');
      const log: WeightLog = { id: dataRef.current.weights.find(w => w.date === date)?.id ?? id(), date, weight };
      const result = await mutate(current => { const weights = [...current.weights.filter(w => w.date !== date), log].sort((a,b) => a.date.localeCompare(b.date)); const latest = weights[weights.length - 1]; const profile = latest ? { ...current.profile, weight: latest.weight } : current.profile; return { ...current, weights, profile, goals: latest ? calculateDailyTargets(profile) : current.goals }; });
      if (!result) throw new Error('Your weight could not be saved. Please try again.');
      { const owner = userRef.current?.id; void healthWrite(() => writeWeightToHealth(log, owner), owner); }
      return log;
    },
    async deleteWeight(date = localDate()) {
      parseLocalDate(date);
      await mutate(current => ({ ...current, weights: current.weights.filter(w => w.date !== date) }));
    },
    async updateGoals(goals, profile = dataRef.current.profile) {
      if (!Object.values(goals).every(v => Number.isFinite(v) && v > 0)) throw new Error('Daily goals must be positive numbers.');
      await mutate(current => ({ ...current, goals, profile }));
    },
    async resetDemo() { if (userRef.current) throw new Error('Sign out to reset the sample diary.'); await mutate(() => createDemo()); },
    async requestOtp(email) { await requestEmailOtp(email); },
    async verifyOtp(email, code) { const oracleUser = await verifyEmailOtp(email, code); await loadOracleAccount(oracleUser); },
    async signOut() {
      cancelOracleSync();
      if (userRef.current) {
        clearAvatarCache(userRef.current.id);
        clearChatMediaCache(userRef.current.id);
      }
      if (authKind.current === 'oracle') await unregisterChatNotifications().catch(() => undefined);
      if (authKind.current === 'oracle') await oracleLogout();
      await loadGuestAccount();
    },
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useNutrition(): NutritionContext {
  const value = useContext(Context); if (!value) throw new Error('useNutrition must be used inside NutritionProvider'); return value;
}
