import { readableDiaryContainers } from '../shared/diaryReadShape';
import { createActivationTracker } from '../shared/resumeWork';
import { createHealthSyncQueue } from './services/healthLifecycle';
import { createMicronutrientBackfill } from './services/micronutrientBackfill';
import { loadIndianFoods } from './services/indianFoods';
import { enrichmentIsFresh, enrichmentRequest } from '../shared/micronutrientEnrichment';
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';

import type { AppSettingsState, BiomarkerLog, BodyLog, Food, FoodHistoryEntry, FoodLog, Goals, MealType, Milestone, Profile, ProgressPhoto, SavedFood, SleepLog, Streak, WeightLog, CoachCheckin, WaterLog } from '../shared/types';
import { evaluateWeeklyCoach, sundayWeekStart } from '../shared/adaptiveCoach';
import { buildFoodHistory, combineFoods, foodHistoryKey, frequentFoods, recordFoodHistory, sameGeneratedFoodIdentity } from '../shared/foodHistory';
import { calculateDailyTargets, calculateStreak } from '../shared/algorithms';
import { customNutritionTargetError, sanitizeRestoredNutritionTargets } from '../shared/profileTargets';
import { checkedFoodNutrition, estimateCapsForGrams, fiberGoalG, proteinGoalG, resolveWaterGoalMl, sumMacros, waterGoalMl } from '../shared/nutrition';
import { hapticDelete, hapticFoodUploaded, hapticGoalCelebration, hapticRingTick, hapticStrongSelection } from './utils/haptics';
import { isDuplicateMealAdd, makeMealAddStatus, mealAddFingerprint, mealAddRetryDelayMs, type MealAddStatus, type RecentMealAdd } from '../shared/instantMealAdd';
import { activateReminderAccount, rescheduleReminders } from './services/notifications';
import { unregisterChatNotifications } from './services/chatNotifications';
import { clearHealthSyncCaches, flushHealthSyncPersists, getHealthStatus, flushHealthDeletes, HEALTH_PROVIDER_NAME, primeHealthSyncReads, readHealthStepsWindow, readHealthWeights, writeMealToHealth, removeMealFromHealth, removeWeightFromHealth, writeWeightToHealth } from './services/healthKit';
import { createDemoLogs, createDemoWeights, DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import { deviceCalendarTimeZone, localDate, parseLocalDate } from '../shared/dates';
import { currentHealthExportRecords } from '../shared/healthExport';
import { oracleCurrentUser, oracleDeleteAccount, oracleDeletePhoto, oracleFoodMicronutrients, oracleLoadDiary, oracleLogout, oracleSaveDiary, oracleSessionToken, oracleSetWeeklyReportPreference, oracleUploadPhoto, oracleUploadProfilePhoto, oracleWeeklyReportPreference, requestEmailOtp, verifyEmailOtp } from './lib/oracleAuth';
import { base64ToBytes, currentOrphanedPhotoIds, hasInlineMealPhoto, inlinePhotoBase64, stripJpegMetadataBase64 } from '../shared/mealPhoto';
import { migrateProfileAvatar } from '../shared/profilePhoto';
import { normalizeGenderProfile } from '../shared/gender';
import { DEFAULT_APP_SETTINGS, emptyExtras, foodSnapshot, type AccountData } from './lib/accountData';
import { adoptMigratedDiaryPhotos } from '../shared/diaryPhotoMigration';
import { clearAvatarCache, setActiveAvatarCacheAccount } from './lib/avatarCache';
import { clearChatMediaCache, setActiveChatMediaCacheAccount } from './lib/chatMediaCache';
import { clearPrivatePhotoCache, removeCachedPrivatePhoto, seedCachedPrivatePhoto, setActivePrivatePhotoCacheAccount } from './lib/privatePhotoCache';
import { clearRoomCache } from './lib/roomCache';
import { ageToSyncFromDob, diaryDateFor, diaryDayWindow, dynamicCalorieGoals, isValidWeightKg, latestPastWeight, mergeClaimedGuestPersonalInfo, mergeWeightsByHealthPriority, normalizeAppSettings, parsePersonalInfo, resolveDynamicCalories } from '../shared/appSettingsLogic';
import { sha256 } from '../shared/sha256';
import { shouldResetJourneyStart } from '../shared/journeyMode';
import { playCelebrationChime, playPopSound, setSoundSettings } from './utils/sounds';
import { mergeFoodLogUpdate, updateFoodHistoryForEdit, type FoodLogPatch } from '../shared/chatActions';
import { pickNutritionFields } from './lib/nutritionPick';
import { diaryValuesEqual, mergeDiaryData, normalizeCompletedDayData, withCompletedDayState, withoutFailedMeal, type DiarySectionEdits, type FailedMealRollback } from '../shared/diaryMerge';
import { CoalescingPersistQueue, readDiaryDirtyFlag } from '../shared/diaryPersist';
import { clearAllScannerSettings } from './lib/scannerSettings';
import { clearWidgetSnapshot } from './services/widgetSync';
import { companionSeenKey } from '../shared/companionEvents';
import { readGuestStartup, resolveStartupIdentity, verifiedStartupUser, type OracleAccountLoadOptions } from './lib/diaryStartup';
export { pickNutritionFields };

export interface AppUser { id: string; email?: string }
export interface AddSavedFoodOptions {
  /** Log the saved meal under this meal instead of its usual meal. */
  meal?: MealType;
  /** Wait for the local save to finish. Defaults to true. */
  waitForSave?: boolean;
}
export type { FoodLogPatch };
interface NutritionContext extends AccountData {
  ready: boolean; selectedDate: string; todayDate: string; calendarDate: string; calendarTimezoneOffset: number; calendarTimezoneId: string; dynamicExtraCalories: number; dynamicBaselineSteps: number; dynamicSteps: number | null; dynamicCaloriesEnabled: boolean; baseGoals: AccountData['goals']; goalsForDate(date: string): AccountData['goals']; setSelectedDate(date: string): void; user: AppUser | null;
  syncStatus: 'local' | 'syncing' | 'synced' | 'error'; error: string | null; dismissError(): void;
  mealAddStatus: MealAddStatus | null; dismissMealAddStatus(): void;
  addFood(food: Food, meal: MealType, date?: string, options?: { waitForSave?: boolean }): Promise<FoodLog>; deleteFood(id: string): Promise<void>;
  updateFoodLog(id: string, patch: FoodLogPatch | Food | FoodLog): Promise<FoodLog>;
  attachGeneratedFoodImage(logId: string, key: string | null): Promise<void>;
  addWeight(weight: number, date?: string): Promise<WeightLog>; deleteWeight(date?: string): Promise<void>; updateGoals(goals: Goals, profile?: Profile): Promise<void>;
  resetDemo(): Promise<void>;
  setDayComplete(date: string, complete: boolean): Promise<void>;
  signOut(): Promise<void>;
  requestOtp(email: string): Promise<void>; verifyOtp(email: string, code: string): Promise<void>;
  recentFoods: FoodHistoryEntry[]; frequentFoods: FoodHistoryEntry[]; streak: Streak;
  saveRoutine(name: string, foods: Food[], meal: MealType): Promise<void>;
  removeSavedFood(id: string): Promise<void>;
  addSavedFood(id: string, date?: string, options?: AddSavedFoodOptions): Promise<FoodLog>;
  addSavedFood(id: string, options: AddSavedFoodOptions): Promise<FoodLog>;
  completeOnboarding(profile: Profile, options?: { newJourney?: boolean }): Promise<void>;
  addWater(amountMl: number, date?: string): Promise<WaterLog>; deleteWater(id: string): Promise<void>;
  runWeeklyCoach(): Promise<CoachCheckin>;
  healthSyncMessage: string | null; syncHealth(): Promise<void>; refreshData(): Promise<void>;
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
  weeklyReportEmail(expectedOwner: string): Promise<boolean>;
  setWeeklyReportEmail(enabled: boolean, expectedOwner: string): Promise<boolean>;
}
const Context = createContext<NutritionContext | null>(null);
/**
 * Split contexts keep shell and bridge components from rerendering on every
 * diary change. Screens that need most fields keep useNutrition. Narrow
 * consumers subscribe only to the slice they read. Actions keep one stable
 * identity for the whole session and always call the latest implementation.
 */
export type NutritionData = Omit<AccountData, 'goals'> & Pick<NutritionContext,
  'goals' | 'baseGoals' | 'dynamicExtraCalories' | 'dynamicBaselineSteps' | 'dynamicSteps' |
  'dynamicCaloriesEnabled' | 'goalsForDate' | 'recentFoods' | 'frequentFoods' | 'streak'>;
export type NutritionSession = Pick<NutritionContext,
  'ready' | 'selectedDate' | 'todayDate' | 'calendarDate' | 'calendarTimezoneOffset' | 'calendarTimezoneId' | 'user' | 'syncStatus' | 'error' | 'healthSyncMessage' | 'authKind'>;
export type NutritionMealStatus = Pick<NutritionContext, 'mealAddStatus'>;
export type NutritionActions = Pick<NutritionContext,
  'setSelectedDate' | 'dismissError' | 'dismissMealAddStatus' | 'addFood' | 'deleteFood' |
  'updateFoodLog' | 'attachGeneratedFoodImage' | 'addWeight' | 'deleteWeight' | 'updateGoals' |
  'resetDemo' | 'setDayComplete' | 'signOut' | 'requestOtp' | 'verifyOtp' | 'saveRoutine' |
  'removeSavedFood' | 'addSavedFood' | 'completeOnboarding' | 'addWater' | 'deleteWater' |
  'runWeeklyCoach' | 'syncHealth' | 'refreshData' | 'uploadMealPhoto' | 'deleteAccount' |
  'addSleep' | 'addRoutine' | 'toggleRoutine' | 'deleteRoutine' | 'addMilestone' |
  'toggleMilestoneLike' | 'commentMilestone' | 'addBodyLog' | 'addBiomarker' |
  'addProgressPhoto' | 'updateAppSettings' | 'updateProfile' | 'weeklyReportEmail' |
  'setWeeklyReportEmail'>;
const ACTION_KEYS = [
  'setSelectedDate', 'dismissError', 'dismissMealAddStatus', 'addFood', 'deleteFood',
  'updateFoodLog', 'attachGeneratedFoodImage', 'addWeight', 'deleteWeight', 'updateGoals',
  'resetDemo', 'setDayComplete', 'signOut', 'requestOtp', 'verifyOtp', 'saveRoutine',
  'removeSavedFood', 'addSavedFood', 'completeOnboarding', 'addWater', 'deleteWater',
  'runWeeklyCoach', 'syncHealth', 'refreshData', 'uploadMealPhoto', 'deleteAccount',
  'addSleep', 'addRoutine', 'toggleRoutine', 'deleteRoutine', 'addMilestone',
  'toggleMilestoneLike', 'commentMilestone', 'addBodyLog', 'addBiomarker',
  'addProgressPhoto', 'updateAppSettings', 'updateProfile', 'weeklyReportEmail',
  'setWeeklyReportEmail',
] as const satisfies readonly (keyof NutritionActions)[];
const DataContext = createContext<NutritionData | null>(null);
const SessionContext = createContext<NutritionSession | null>(null);
const MealStatusContext = createContext<NutritionMealStatus | null>(null);
const ActionsContext = createContext<NutritionActions | null>(null);
/**
 * Selector store. The provider publishes each new context value here and
 * useNutritionPick subscribers rerender only when one of their picked
 * fields changes identity. Diary mutations spread the account object, so
 * untouched slices keep their identity and hidden tabs stay asleep.
 */
export interface NutritionStore {
  value: NutritionContext | null;
  listeners: Set<() => void>;
}
const StoreContext = createContext<NutritionStore | null>(null);
const GUEST_KEY = '@reshape/guest/v1';
const accountKey = (id: string) => `@reshape/account/${id}/v1`;
const LAST_ORACLE_USER_KEY = '@reshape/lastOracleUser/v1';
const GUEST_CLAIMED_KEY = '@reshape/guestClaimedBy/v1';
const dirtyKey = (id: string) => `@reshape/account/${id}/dirty/v1`;
// Last cloud diary version this device loaded or saved, per account. It is
// the three way merge ancestor: without it a dirty cache can only be
// unioned with the cloud copy, which resurrects deletions.
const ancestorKey = (id: string) => `@reshape/account/${id}/syncAncestor/v1`;
const ancestorMetaKey = (id: string) => `@reshape/account/${id}/syncAncestorMeta/v1`;
const corruptBackupKey = (key: string) => `${key}/corruptBackup/v1`;
const CORRUPT_DIARY_MESSAGE = 'Your saved diary on this device could not be read. It was not overwritten. The original copy was left untouched. Update the app and try again.';
export const onboardingDraftKey = (owner: string) => `oakawol.onboardingDraft.v1.${sha256(owner).slice(0, 24)}`;
const GUEST_DRAFT_KEY = onboardingDraftKey('guest');
const personalInfoKey = (owner?: string) => `oakawol.settings.local.v2.${sha256(owner || 'guest').slice(0, 24)}`;
async function migrateClaimedGuestPersonalInfo(owner: string, current: () => boolean): Promise<void> {
  try {
    const claimedBy = await AsyncStorage.getItem(GUEST_CLAIMED_KEY).catch(() => null);
    if (!current() || claimedBy !== owner) return;
    const guestRaw = await AsyncStorage.getItem(personalInfoKey()).catch(() => null);
    if (!current() || !guestRaw) return;
    const guest = parsePersonalInfo(guestRaw);
    if (!guest) return;
    // A read error is not an empty destination. Preserve both copies so a
    // retry can merge missing fields without overwriting the owner's values.
    const accountRaw = await AsyncStorage.getItem(personalInfoKey(owner));
    if (!current()) return;
    const account = parsePersonalInfo(accountRaw);
    if (accountRaw && !account) return;
    const merged = mergeClaimedGuestPersonalInfo(account, guest);
    if (!account || merged.phone !== account.phone || merged.dob !== account.dob) {
      await AsyncStorage.setItem(personalInfoKey(owner), JSON.stringify(merged));
    }
    if (current()) await AsyncStorage.removeItem(personalInfoKey());
  } catch { /* The guest copy stays for a later retry. */ }
}
function isSessionExpiredError(error: unknown): boolean {
  const status = (error as { status?: number })?.status;
  return status === 401 || (error instanceof Error && error.message === 'Sign in again.');
}
const createDemo = (): AccountData => { const logs = createDemoLogs(); return { logs, weights: createDemoWeights(), goals: { ...DEFAULT_GOALS }, profile: { ...DEFAULT_PROFILE, onboardingCompleted: true }, completedDays: [], completedDayStates: [], foodHistory: buildFoodHistory(logs), savedFoods: [], waterLogs: [], coachCheckins: [], ...emptyExtras() }; };
const emptyAccount = (): AccountData => ({ logs: [], weights: [], goals: { ...DEFAULT_GOALS }, profile: { ...DEFAULT_PROFILE, onboardingCompleted: false }, completedDays: [], completedDayStates: [], foodHistory: [], savedFoods: [], waterLogs: [], coachCheckins: [], ...emptyExtras() });
const id = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
function normalizeDiaryData(input: unknown): AccountData | null {
  try {
    const value = input as AccountData & Record<string, unknown> & { workouts?: unknown; savedSessions?: unknown; workoutPlan?: unknown };
    if (readableDiaryContainers(input)) {
      const completedDayData = normalizeCompletedDayData(value.completedDays, value.completedDayStates);
      value.completedDays = completedDayData.completedDays;
      value.completedDayStates = completedDayData.completedDayStates;
      value.foodHistory = buildFoodHistory(value.logs, Array.isArray(value.foodHistory) ? value.foodHistory : []);
      value.savedFoods = Array.isArray(value.savedFoods) ? value.savedFoods : [];
      value.waterLogs = Array.isArray(value.waterLogs) ? value.waterLogs : [];
      value.coachCheckins = Array.isArray(value.coachCheckins) ? value.coachCheckins : [];
      const extras = emptyExtras();
      for (const key of ['sleepLogs','routines','milestones','bodyLogs','biomarkers','progressPhotos'] as const) (value as Record<string, unknown>)[key] = Array.isArray(value[key]) ? value[key] : extras[key];
      delete value.workouts; delete value.savedSessions; delete value.workoutPlan;
      value.appSettings = normalizeAppSettings(value.appSettings, DEFAULT_APP_SETTINGS);
      // Existing installations keep their diary; new installs start with guided setup.
      value.profile.onboardingCompleted ??= true;
      value.profile = sanitizeRestoredNutritionTargets(normalizeGenderProfile(migrateProfileAvatar(value.profile)));
      return value;
    }
  } catch { /* Start from the bundled data if storage is damaged. */ }
  return null;
}
function readData(raw: string | null): AccountData | null {
  if (!raw) return null;
  try { return normalizeDiaryData(JSON.parse(raw)); } catch { return null; }
}

function goalsLookCustom(current: AccountData): boolean {
  if (current.goals.manualGoals) return true;
  try {
    const computed = calculateDailyTargets(current.profile);
    return Math.abs(computed.calories - current.goals.calories) > 0.5
      || Math.abs(computed.protein - current.goals.protein) > 0.5
      || Math.abs(computed.carbs - current.goals.carbs) > 0.5
      || Math.abs(computed.fat - current.goals.fat) > 0.5;
  } catch { return true; }
}
function targetedGoals(current: AccountData, profile: Profile, patch: Partial<Profile>): Goals {
  const goals: Goals = { ...current.goals, manualGoals: true };
  if ('proteinGoalG' in patch) {
    try {
      const protein = Math.min(proteinGoalG(profile), Math.round(goals.calories * 0.4 / 4));
      goals.carbs = Math.max(0, Math.round(goals.carbs + goals.protein - protein));
      goals.protein = protein;
    } catch { /* Keep the saved protein goal when the profile is incomplete. */ }
  }
  if ('fiberGoalG' in patch || 'age' in patch) {
    try { goals.fiber = fiberGoalG(profile); } catch { /* Keep the saved fiber goal. */ }
  }
  if ('waterGoalMl' in patch) {
    goals.waterMl = resolveWaterGoalMl(profile, goals);
  } else if ('weight' in patch && !current.goals.manualGoals && !profile.waterGoalMl) {
    try { goals.waterMl = waterGoalMl(profile); } catch { /* Keep the saved water goal. */ }
  }
  return goals;
}
const explicitGoalKeys = ['sex', 'calculationBasis', 'height', 'targetWeight', 'activity', 'goal', 'weeklyRateKg', 'trainingExperience'] as const;
function goalsForProfilePatch(current: AccountData, profile: Profile, patch: Partial<Profile>): Goals {
  const explicitChanged = explicitGoalKeys.some(key => key in patch && patch[key] !== current.profile[key]);
  if (explicitChanged) return calculateDailyTargets(profile);
  const relevantKeys = ['age', 'weight', 'bodyFatPct', 'proteinGoalG', 'fiberGoalG', 'waterGoalMl', 'dailyStepsGoal'] as const;
  if (!relevantKeys.some(key => key in patch)) return current.goals;
  return goalsLookCustom(current)
    ? targetedGoals(current, profile, patch)
    : calculateDailyTargets(profile);
}
function goalsForWeightChange(current: AccountData, profile: Profile): Goals {
  return goalsLookCustom(current)
    ? targetedGoals(current, profile, { weight: profile.weight })
    : calculateDailyTargets(profile);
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
  const setAuthKind = useCallback((kind: 'guest' | 'oracle') => { authKind.current = kind; setAuthKindState(kind); }, []);
  const oracleSyncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const oracleSyncSeq = useRef(0);
  const diaryLoadedRef = useRef(false);
  const diaryBlockedRef = useRef<string | null>(null);
  const diaryUpdatedAtRef = useRef<number | null>(null);
  // Upload gate: no cloud save until the initial cloud load for this
  // account finished and the base version is known. Cached diary still
  // opens instantly and local edits still apply and persist meanwhile.
  const diaryBaseKnownRef = useRef(false);
  const diaryRemoteExistsRef = useRef(false);
  const diaryAncestorRef = useRef<AccountData | null>(null);
  const sessionExpiredOwnerRef = useRef<string | null>(null);
  const diaryBaseLoadTurnRef = useRef<number | null>(null);
  const loadGenerationRef = useRef(0);
  const dataRevisionRef = useRef(0);
  const lastPersistedRef = useRef<{ owner: string | undefined; turn: number; data: AccountData } | null>(null);
  const loadOracleAccountRef = useRef<((user: AppUser, options?: OracleAccountLoadOptions) => Promise<void>) | null>(null);
  const [syncStatus, setSyncStatusState] = useState<NutritionContext['syncStatus']>('local');
  const syncStatusRef = useRef<NutritionContext['syncStatus']>('local');
  const setSyncStatus = useCallback((status: NutritionContext['syncStatus']) => { syncStatusRef.current = status; setSyncStatusState(status); }, []);
  const [mealAddStatus, setMealAddStatusState] = useState<MealAddStatus | null>(null);
  const mealAddStatusRef = useRef<MealAddStatus | null>(null);
  const recentMealAddsRef = useRef(new Map<string, RecentMealAdd & { log: FoodLog; pending: Promise<unknown> }>());
  const mealAddLocalSavedRef = useRef(new Set<string>());
  const failedMealRollbacksRef = useRef(new Map<string, { owner?: string; turn: number; rollback: FailedMealRollback }>());
  const setMealAddStatus = useCallback((status: MealAddStatus | null) => { mealAddStatusRef.current = status; setMealAddStatusState(status); }, []);
  const [error, setError] = useState<string | null>(null);
  const [healthSyncMessage, setHealthSyncMessage] = useState<string | null>(null);
  const [healthStepsState, setHealthStepsState] = useState<{ owner: string | null; date: string; steps: number | null } | null>(null);
  const [calendarDate, setCalendarDate] = useState(localDate());
  const [calendarTimezoneOffset, setCalendarTimezoneOffset] = useState(() => new Date().getTimezoneOffset());
  const [calendarTimezoneId, setCalendarTimezoneId] = useState(deviceCalendarTimeZone);
  const healthSteps = healthStepsState && healthStepsState.owner === (user?.id ?? null) && healthStepsState.date === today
    ? healthStepsState.steps : null;
  const coachPending = useRef(false);
  const healthSyncQueue = useRef<ReturnType<typeof createHealthSyncQueue> | null>(null);
  if (!healthSyncQueue.current) healthSyncQueue.current = createHealthSyncQueue();
  const [foregroundTick, setForegroundTick] = useState(0);
  const revision = useRef(0);
  // A secure token and the persisted last user live in separate stores.
  // Bind them only after /me confirms that credential's actual owner.
  const accountSessionRef = useRef<{ owner: string; token: string } | null>(null);
  // The secure token is published before its native write settles.
  // Keep local logout and destructive actions from confusing that
  // in-between credential with the previously displayed account.
  const authVerificationRef = useRef(false);
  const persistQueueRef = useRef<CoalescingPersistQueue | null>(null);
  if (!persistQueueRef.current) {
    persistQueueRef.current = new CoalescingPersistQueue((key, payload) => AsyncStorage.setItem(key, payload));
  }
  const persistQueue = persistQueueRef.current;
  const mutationQueue = useRef<Promise<unknown>>(Promise.resolve());
  const apply = useCallback((next: AccountData) => {
    if (dataRef.current !== next) dataRevisionRef.current += 1;
    dataRef.current = next; setData(next);
  }, []);
  const recordLastPersisted = useCallback((owner: string | undefined, turn: number, next: AccountData) => {
    if (turn === revision.current && owner === userRef.current?.id) {
      lastPersistedRef.current = { owner, turn, data: next };
    }
  }, []);
  // One entry identity cache. Cache write and cloud upload and ancestor
  // write for the same diary object share one stringify.
  const diaryJsonCache = useRef<{ data: AccountData; json: string } | null>(null);
  const diaryJson = useCallback((data: AccountData): string => {
    const cached = diaryJsonCache.current;
    if (cached && cached.data === data) return cached.json;
    const json = JSON.stringify(data);
    diaryJsonCache.current = { data, json };
    return json;
  }, []);
  // Superseded snapshots coalesce in the queue: rapid edits write only
  // the newest diary, and a superseded snapshot is never stringified.
  // The ready promise is the dirty flag write, so dirty still lands
  // before the cache for every coalesced edit.
  const persist = useCallback((next: AccountData, key = userRef.current ? accountKey(userRef.current.id) : GUEST_KEY, ready?: Promise<unknown>) => {
    return persistQueue.enqueue(key, () => diaryJson(next), ready);
  }, [diaryJson, persistQueue]);
  const preserveCorruptRaw = useCallback(async (key: string, raw: string | null, alreadyRead?: AccountData | null): Promise<boolean> => {
    // Callers that already read the diary pass that result in. Parsing
    // and normalizing the whole diary twice on every cold start (once
    // to prove it is not corrupt, once to use it) was pure waste, and
    // normalize mutates its input, so one read is also the safe read.
    if (!raw || (alreadyRead === undefined ? readData(raw) : alreadyRead)) return false;
    const backupKey = corruptBackupKey(key);
    // An unreadable backup is not an empty slot. Preserve any earlier
    // recovery copy when storage is temporarily unavailable.
    try {
      const existing = await AsyncStorage.getItem(backupKey);
      if (existing === null) await AsyncStorage.setItem(backupKey, raw);
    } catch { /* Leave the original diary untouched and retry later. */ }
    return true;
  }, []);
  const withoutFailedMeals = useCallback((data: AccountData, owner: string | undefined, turn: number): AccountData => {
    const currentOwner = userRef.current?.id;
    const currentTurn = revision.current;
    for (const [logId, info] of failedMealRollbacksRef.current) {
      if (info.owner !== currentOwner || info.turn !== currentTurn) {
        failedMealRollbacksRef.current.delete(logId);
      }
    }
    let next = data;
    for (const [logId, info] of failedMealRollbacksRef.current) {
      if (info.owner !== owner || info.turn !== turn || !next.logs.some(entry => entry.id === logId)) continue;
      // Other failed meals on the same day are removed too, so they
      // do not count as a later edit. Any surviving later edit to
      // the day keeps it open instead of marking it complete again.
      const otherFailedLogIds = [...failedMealRollbacksRef.current.values()]
        .filter(other => other.owner === owner && other.turn === turn
          && other.rollback.date === info.rollback.date && other.rollback.logId !== logId)
        .map(other => other.rollback.logId);
      next = withoutFailedMeal(next, info.rollback, otherFailedLogIds);
    }
    return next;
  }, []);
  const persistAncestor = useCallback(async (owner: string, data: AccountData, updatedAt: number | null) => {
    // Best effort: the in memory ancestor still protects this session, and
    // a stale stored ancestor only weakens the next merge to a union.
    // Queued with cache writes so an older ancestor cannot land last.
    // The small meta value lands after the ancestor itself so a clean cold
    // start can prove the version match without parsing the ancestor diary.
    await persistQueue.enqueueTask(ancestorKey(owner), async () => {
      const payload = `{"updatedAt":${JSON.stringify(updatedAt)},"data":${diaryJson(data)}}`;
      await AsyncStorage.setItem(ancestorKey(owner), payload);
      await AsyncStorage.setItem(ancestorMetaKey(owner), JSON.stringify({ updatedAt })).catch(() => undefined);
    }).catch(() => undefined);
  }, [diaryJson, persistQueue]);
  const readAncestor = useCallback(async (owner: string): Promise<{ rawData: unknown; updatedAt: number | null } | null> => {
    try {
      const raw = await AsyncStorage.getItem(ancestorKey(owner));
      if (!raw) return null;
      const envelope = JSON.parse(raw) as { updatedAt?: unknown; data?: unknown };
      if (!envelope.data) return null;
      return { rawData: envelope.data, updatedAt: typeof envelope.updatedAt === 'number' ? envelope.updatedAt : null };
    } catch { return null; }
  }, []);
  const readAncestorMeta = useCallback(async (owner: string): Promise<number | null> => {
    try {
      const raw = await AsyncStorage.getItem(ancestorMetaKey(owner));
      if (!raw) return null;
      const meta = JSON.parse(raw) as { updatedAt?: unknown };
      return typeof meta.updatedAt === 'number' ? meta.updatedAt : null;
    } catch { return null; }
  }, []);
  /**
   * Merge the latest local diary with a freshly loaded cloud diary and
   * adopt the result. Revision checked: an edit landing while the merged
   * copy persists triggers a re-merge of the newest local copy instead of
   * being overwritten by the older merged snapshot. The cloud base and
   * ancestor only move after the merged cache is safely persisted, so a
   * kill mid merge still merges correctly on the next open. Returns the
   * adopted diary, or null when the account changed or edits kept landing
   * faster than the merge could settle (caller retries the load).
   */
  const mergeAndAdoptDiary = useCallback(async (input: {
    owner: string; turn: number; loadGen?: number; remote: AccountData; remoteUpdatedAt: number;
    ancestor: AccountData | null; ancestorAlreadyStored?: boolean;
    localEdited: boolean | DiarySectionEdits | ((local: AccountData) => boolean | DiarySectionEdits);
  }): Promise<AccountData | null> => {
    const isCurrent = () => input.turn === revision.current
      && (input.loadGen === undefined || input.loadGen === loadGenerationRef.current)
      && userRef.current?.id === input.owner;
    const superseded = () => diaryUpdatedAtRef.current !== null
      && diaryUpdatedAtRef.current > input.remoteUpdatedAt;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      if (!isCurrent()) return null;
      if (superseded()) return dataRef.current;
      const local = dataRef.current;
      const localRevision = dataRevisionRef.current;
      const merged = mergeDiaryData(local, input.remote, {
        ancestor: input.ancestor,
        localEdited: typeof input.localEdited === 'function' ? input.localEdited(local) : input.localEdited,
      });
      // Dirty first: if the app dies after the merged cache lands but
      // before upload, the next open must merge again, not adopt cloud.
      await AsyncStorage.setItem(dirtyKey(input.owner), String(Date.now())).catch(() => undefined);
      // The dirty write crosses the native bridge. A newer local edit
      // may already have registered its snapshot, or deletion/switch
      // may have invalidated this owner. Do not enqueue a stale write
      // after that newer snapshot or the account cleanup barrier.
      if (!isCurrent()) return null;
      if (superseded()) return dataRef.current;
      if (dataRevisionRef.current !== localRevision || dataRef.current !== local) continue;
      await persist(merged, accountKey(input.owner));
      if (!isCurrent()) return null;
      if (superseded()) {
        // A newer shared base advanced during the native cache write.
        // Keep the newer in-memory diary and put it last on the same
        // persist queue, rather than leaving the older merge on disk.
        const latest = dataRef.current;
        await persist(latest, accountKey(input.owner));
        if (!isCurrent()) return null;
        if (dataRef.current === latest) recordLastPersisted(input.owner, input.turn, latest);
        return dataRef.current;
      }
      if (dataRevisionRef.current !== localRevision || dataRef.current !== local) continue;
      recordLastPersisted(input.owner, input.turn, merged);
      apply(merged);
      diaryUpdatedAtRef.current = input.remoteUpdatedAt;
      diaryAncestorRef.current = input.remote;
      diaryRemoteExistsRef.current = true;
      diaryBaseKnownRef.current = true;
      if (!input.ancestorAlreadyStored) await persistAncestor(input.owner, input.remote, input.remoteUpdatedAt);
      if (input.turn !== revision.current || (input.loadGen !== undefined && input.loadGen !== loadGenerationRef.current) || userRef.current?.id !== input.owner) return null;
      // An edit during the ancestor write sits on top of the merged diary
      // with a known base, so it is safe for the caller to upload it.
      return dataRef.current;
    }
    return null;
  }, [apply, persist, persistAncestor, recordLastPersisted]);
  /**
   * Adopt a cloud diary over a clean local copy. If the user edits while
   * it persists, fall back to merging that edit with the cloud copy.
   */
  const adoptRemoteDiary = useCallback(async (input: {
    owner: string; turn: number; loadGen?: number; remote: AccountData; remoteUpdatedAt: number;
    cleanLocal: AccountData; ancestor: AccountData | null; ancestorAlreadyStored?: boolean;
  }): Promise<{ data: AccountData; mergedLocalEdits: boolean } | null> => {
    const isCurrent = () => input.turn === revision.current
      && (input.loadGen === undefined || input.loadGen === loadGenerationRef.current)
      && userRef.current?.id === input.owner;
    const superseded = () => diaryUpdatedAtRef.current !== null
      && diaryUpdatedAtRef.current > input.remoteUpdatedAt;
    const currentResult = () => ({ data: dataRef.current, mergedLocalEdits: dataRef.current !== diaryAncestorRef.current });
    if (!isCurrent()) return null;
    if (superseded()) return currentResult();
    const localRevision = dataRevisionRef.current;
    await persist(input.remote, accountKey(input.owner));
    if (!isCurrent()) return null;
    if (superseded()) {
      const latest = dataRef.current;
      await persist(latest, accountKey(input.owner));
      if (!isCurrent()) return null;
      if (dataRef.current === latest) recordLastPersisted(input.owner, input.turn, latest);
      return currentResult();
    }
    if (dataRevisionRef.current !== localRevision || dataRef.current !== input.cleanLocal) {
      const merged = await mergeAndAdoptDiary({
        owner: input.owner, turn: input.turn, loadGen: input.loadGen, remote: input.remote,
        remoteUpdatedAt: input.remoteUpdatedAt,
        ancestor: input.ancestor ?? input.cleanLocal,
        ancestorAlreadyStored: input.ancestorAlreadyStored,
        localEdited: local => ({
          profile: !diaryValuesEqual(local.profile, input.cleanLocal.profile),
          goals: !diaryValuesEqual(local.goals, input.cleanLocal.goals),
          appSettings: !diaryValuesEqual(local.appSettings, input.cleanLocal.appSettings),
        }),
      });
      return merged ? { data: merged, mergedLocalEdits: true } : null;
    }
    recordLastPersisted(input.owner, input.turn, input.remote);
    apply(input.remote);
    diaryUpdatedAtRef.current = input.remoteUpdatedAt;
    diaryAncestorRef.current = input.remote;
    diaryRemoteExistsRef.current = true;
    diaryBaseKnownRef.current = true;
    if (!input.ancestorAlreadyStored) await persistAncestor(input.owner, input.remote, input.remoteUpdatedAt);
    if (input.turn !== revision.current || (input.loadGen !== undefined && input.loadGen !== loadGenerationRef.current) || userRef.current?.id !== input.owner) return null;
    return { data: dataRef.current, mergedLocalEdits: dataRef.current !== input.remote };
  }, [apply, mergeAndAdoptDiary, persist, persistAncestor, recordLastPersisted]);
  /**
   * Expired session path. Token and saved user are cleared and scanner
   * secrets go with them. The local diary stays on screen and on disk
   * under its account cache with its dirty flag so signing in again
   * merges it instead of losing it. Profile shows the sign in button
   * because the signed in user is cleared.
   */
  const handleSessionExpired = useCallback(async (owner: string) => {
    if (userRef.current?.id !== owner || sessionExpiredOwnerRef.current === owner) return;
    const turn = revision.current;
    sessionExpiredOwnerRef.current = owner;
    oracleSyncSeq.current += 1;
    if (oracleSyncTimer.current) clearTimeout(oracleSyncTimer.current);
    oracleSyncTimer.current = null;
    diaryBaseKnownRef.current = false;
    diaryBaseLoadTurnRef.current = null;
    // Unregister push before any session state is cleared, with the
    // expiring token captured first. Clearing first left no session
    // to delete the device token with on the server. The 401 hook
    // in oracleAuth usually beat us here; this is the second path
    // for expiry found outside that call helper.
    const expiringToken = accountSessionRef.current?.owner === owner ? accountSessionRef.current.token : null;
    accountSessionRef.current = null;
    if (turn !== revision.current || sessionExpiredOwnerRef.current !== owner || userRef.current?.id !== owner) return;
    if (expiringToken) await unregisterChatNotifications(expiringToken).catch(() => undefined);
    if (turn !== revision.current || sessionExpiredOwnerRef.current !== owner || userRef.current?.id !== owner) return;
    setAuthKind('guest');
    setUser(null);
    setSyncStatus('error');
    setError('Your session expired. Your diary is safe on this device. Sign in again from Profile to resume sync.');
    await AsyncStorage.removeItem(LAST_ORACLE_USER_KEY).catch(() => undefined);
    if (turn !== revision.current || sessionExpiredOwnerRef.current !== owner || userRef.current?.id !== owner) return;
    await clearAllScannerSettings().catch(() => undefined);
  }, [setAuthKind, setSyncStatus]);
  const oracleSyncRunning = useRef(false);
  const oracleSyncPending = useRef<{ owner: string; turn: number } | null>(null);
  const scheduleOracleSync = (_next: AccountData, delay = 800, attempt = 0, retry = false) => {
    if (authKind.current !== 'oracle' || !userRef.current) return;
    const owner = userRef.current.id;
    const turn = revision.current;
    const loadGen = loadGenerationRef.current;
    const isCurrent = () => authKind.current === 'oracle' && userRef.current?.id === owner
      && revision.current === turn && loadGenerationRef.current === loadGen;
    const pending = { owner, turn };
    const seq = ++oracleSyncSeq.current;
    if (!retry) setSyncStatus('syncing');
    void AsyncStorage.setItem(dirtyKey(owner), String(Date.now())).catch(() => undefined);
    if (oracleSyncTimer.current) clearTimeout(oracleSyncTimer.current);
    if (!diaryBaseKnownRef.current) {
      // Never upload before the initial cloud load establishes the base
      // version: a save with an unknown (null) base would overwrite
      // whatever another device put in the cloud. The edit is already
      // applied and persisted locally and marked dirty; the load merges
      // it with the cloud copy and then uploads. If that load already
      // failed, retry it with backoff instead of uploading blind.
      setSyncStatus('syncing');
      if (diaryBaseLoadTurnRef.current === null) {
        oracleSyncTimer.current = setTimeout(() => {
          if (seq !== oracleSyncSeq.current || !isCurrent() || diaryBaseKnownRef.current) return;
          const user = userRef.current;
          if (user) void loadOracleAccountRef.current?.(user, { preserveLocal: diaryLoadedRef.current, attempt });
        }, Math.max(delay, mealAddRetryDelayMs(attempt)));
      }
      return;
    }
    oracleSyncTimer.current = setTimeout(() => {
      void (async () => {
        if (seq !== oracleSyncSeq.current || !isCurrent()) return;
        if (!diaryBaseKnownRef.current) { scheduleOracleSync(dataRef.current, delay, attempt, true); return; }
        if (oracleSyncRunning.current) { oracleSyncPending.current = pending; return; }
        oracleSyncRunning.current = true;
        setSyncStatus('syncing');
        let token: string | null = null;
        try {
          token = accountSessionRef.current?.owner === owner ? accountSessionRef.current.token : null;
          if (!isCurrent()) return;
          if (!token) throw new Error('Your account could not be verified. Please try again.');
          const source = dataRef.current;
          const migrated = await migrateInlinePhotos(source, owner, turn, token);
          if (!isCurrent()) return;
          if (migrated.failures > 0) throw migrated.firstError ?? new Error('photo upload failed');
          let dataToSave = migrated.data;
          if (migrated.data !== source) {
            if (dataRef.current === source) {
              await persist(migrated.data, accountKey(owner));
              if (isCurrent()) recordLastPersisted(owner, turn, migrated.data);
              if (isCurrent() && dataRef.current === source) apply(migrated.data);
            } else {
              if (!isCurrent()) return;
              const beforePersist = dataRef.current;
              const merged = adoptMigratedDiaryPhotos(beforePersist, source, migrated.data);
              // Persist race guard: only write the merged snapshot while it
              // is still the newest local diary, otherwise its write could
              // land after a newer edit's write and stale the cache.
              if (dataRef.current === beforePersist) {
                await persist(merged, accountKey(owner));
                if (isCurrent()) recordLastPersisted(owner, turn, merged);
                if (isCurrent() && dataRef.current === beforePersist) apply(merged);
              }
              if (isCurrent()) oracleSyncPending.current = pending;
              return;
            }
          }
          if (!isCurrent()) return;
          if (dataRef.current !== source && dataRef.current !== dataToSave) {
            oracleSyncPending.current = pending;
            return;
          }
          if (diaryRemoteExistsRef.current && diaryUpdatedAtRef.current === null) {
            // A cloud diary exists but its base version is unknown. Saving
            // with a null base would overwrite it, so reload and merge.
            diaryBaseKnownRef.current = false;
            scheduleOracleSync(dataRef.current, 0, attempt, true);
            return;
          }
          const baseToSave = diaryUpdatedAtRef.current;
          const activeToken = await oracleSessionToken();
          if (!isCurrent() || activeToken !== token) return;
          // Token verification crosses the native bridge. A local edit
          // or newer cloud adoption can land meanwhile. Never attach
          // the newer base version to an older prepared diary snapshot.
          if (!diaryBaseKnownRef.current || dataRef.current !== dataToSave
              || diaryUpdatedAtRef.current !== baseToSave) {
            oracleSyncPending.current = pending;
            return;
          }
          const savedUpdatedAt = await oracleSaveDiary(dataToSave, baseToSave, diaryJson(dataToSave), token);
          if (!isCurrent()) return;
          if (savedUpdatedAt === null) throw new Error('The cloud diary save version could not be confirmed.');
          // A refresh may already have established a newer server
          // version while this successful PUT response was in flight.
          // Its old acknowledgement cannot move the shared base back.
          if (diaryUpdatedAtRef.current !== null && savedUpdatedAt < diaryUpdatedAtRef.current) {
            if (dataRef.current !== diaryAncestorRef.current) oracleSyncPending.current = pending;
            return;
          }
          diaryUpdatedAtRef.current = savedUpdatedAt;
          diaryAncestorRef.current = dataToSave;
          diaryRemoteExistsRef.current = true;
          await persistAncestor(owner, dataToSave, savedUpdatedAt);
          if (!isCurrent()) return;
          if (seq === oracleSyncSeq.current && dataRef.current === dataToSave) {
            await AsyncStorage.removeItem(dirtyKey(owner)).catch(() => undefined);
            if (!isCurrent()) return;
            if (seq !== oracleSyncSeq.current || dataRef.current !== dataToSave) {
              // An edit landed while the dirty flag was being cleared and
              // its own dirty write may have been removed after it.
              await AsyncStorage.setItem(dirtyKey(owner), String(Date.now())).catch(() => undefined);
              if (isCurrent()) oracleSyncPending.current = pending;
            } else { setSyncStatus('synced'); setError(null); }
          } else {
            oracleSyncPending.current = pending;
          }
        } catch (error) {
          if (seq === oracleSyncSeq.current && isCurrent()) {
            const status = (error as { status?: number })?.status;
            if (isSessionExpiredError(error)) { await handleSessionExpired(owner); return; }
            if (status === 409 && attempt < 5) {
              // Another device saved first. Load its diary, merge the
              // latest local edits into it, then retry on the new base
              // instead of overwriting or giving up.
              try {
                if (!token || await oracleSessionToken() !== token || !isCurrent()) return;
                const remoteResult = await oracleLoadDiary<AccountData>(token);
                if (!isCurrent()) return;
                const parsed = remoteResult.data ? normalizeDiaryData(remoteResult.data) : null;
                if (remoteResult.data && !parsed) throw new Error('The cloud diary format could not be read. It was not overwritten, so your data stays safe. Update the app and try again.');
                if (!parsed) {
                  diaryUpdatedAtRef.current = null;
                  diaryAncestorRef.current = null;
                  diaryRemoteExistsRef.current = false;
                  diaryBaseKnownRef.current = true;
                } else if (remoteResult.updatedAt === null) {
                  throw new Error('Cloud sync could not confirm the diary version. Your diary is safe on this device.');
                } else {
                  const merged = await mergeAndAdoptDiary({
                    owner, turn: revision.current, loadGen, remote: parsed,
                    remoteUpdatedAt: remoteResult.updatedAt,
                    ancestor: diaryAncestorRef.current, localEdited: true,
                  });
                  if (!merged) { if (isCurrent()) scheduleOracleSync(dataRef.current, mealAddRetryDelayMs(attempt), attempt + 1, true); return; }
                }
                if (!isCurrent()) return;
                setError(null);
                scheduleOracleSync(dataRef.current, 0, attempt + 1, true);
                return;
              } catch (mergeError) {
                if (!isCurrent()) return;
                if (isSessionExpiredError(mergeError)) { await handleSessionExpired(owner); return; }
                setSyncStatus('error');
                setError(mergeError instanceof Error && mergeError.message ? mergeError.message : 'Cloud sync failed.');
                return;
              }
            }
            setSyncStatus('error');
            const retryable = status === undefined || status === 408 || status === 429 || status >= 500;
            if (retryable) { setError(null); scheduleOracleSync(dataRef.current, mealAddRetryDelayMs(attempt), attempt + 1, true); }
            else {
              setError(error instanceof Error && error.message ? error.message : 'Cloud sync failed.');
              const activeStatus = mealAddStatusRef.current;
              if (activeStatus && (activeStatus.state === 'saving' || activeStatus.state === 'offline')) {
                setMealAddStatus(makeMealAddStatus('failed', activeStatus.logId, activeStatus.meal, activeStatus.date, activeStatus.foodName));
              }
            }
          }
        } finally {
          oracleSyncRunning.current = false;
          // The request that just completed might belong to another account.
          // Drain only the current account/turn's pending work, never the
          // old request's snapshot.
          const queued = oracleSyncPending.current;
          oracleSyncPending.current = null;
          if (queued && authKind.current === 'oracle' && userRef.current?.id === queued.owner && revision.current === queued.turn) {
            scheduleOracleSync(dataRef.current, 0);
          }
        }
      })();
    }, delay);
  };
  const scheduleOracleSyncRef = useRef(scheduleOracleSync);
  scheduleOracleSyncRef.current = scheduleOracleSync;
  const cancelOracleSync = useCallback(() => {
    oracleSyncSeq.current += 1;
    oracleSyncPending.current = null;
    if (oracleSyncTimer.current) clearTimeout(oracleSyncTimer.current);
    oracleSyncTimer.current = null;
  }, []);
  const migrateInlinePhotos = useCallback(async (data: AccountData, owner: string, turn: number, expectedToken?: string, expectedLoadGen?: number): Promise<{ data: AccountData; failures: number; firstError?: unknown }> => {
    if (!hasInlineMealPhoto(data) && !data.profile.profilePhotoDataUri) return { data, failures: 0 };
    const assertCurrent = () => {
      if (authKind.current !== 'oracle' || userRef.current?.id !== owner || revision.current !== turn || (expectedLoadGen !== undefined && loadGenerationRef.current !== expectedLoadGen)) throw new Error('Your account changed. Please try again.');
    };
    assertCurrent();
    const token = expectedToken ?? (accountSessionRef.current?.owner === owner ? accountSessionRef.current.token : null);
    assertCurrent();
    if (!token) throw new Error('Sign in again.');
    const cache = new Map<string, string>();
    let failures = 0;
    let firstError: unknown;
    let sessionExpired = false;
    const noteFailure = (error: unknown) => {
      failures += 1;
      if (isSessionExpiredError(error)) {
        firstError = error;
        sessionExpired = true;
      } else if (firstError === undefined) {
        firstError = error;
      }
    };
    const convert = async <T extends Food>(food: T): Promise<T> => {
      assertCurrent();
      if (sessionExpired) return food;
      const base64 = inlinePhotoBase64(food.image);
      if (!base64 || food.photoId) return food;
      try {
        let photoId = cache.get(base64);
        if (!photoId) { photoId = await oracleUploadPhoto(base64, token); assertCurrent(); cache.set(base64, photoId); }
        return { ...food, image: undefined, photoId };
      } catch (error) { assertCurrent(); noteFailure(error); return food; }
    };
    const logs: typeof data.logs = []; for (const log of data.logs) { logs.push(await convert(log)); if (sessionExpired) return { data, failures, firstError }; }
    const foodHistory: typeof data.foodHistory = []; for (const entry of data.foodHistory) { foodHistory.push(await convert(entry)); if (sessionExpired) return { data, failures, firstError }; }
    const savedFoods: typeof data.savedFoods = []; for (const routine of data.savedFoods) { const foods: typeof routine.foods = []; for (const food of routine.foods) { foods.push(await convert(food)); if (sessionExpired) return { data, failures, firstError }; } savedFoods.push({ ...routine, foods }); }
    const progressPhotos: NonNullable<typeof data.progressPhotos> = []; for (const photo of data.progressPhotos ?? []) { progressPhotos.push(await (async photo => {
      assertCurrent();
      const base64 = inlinePhotoBase64(photo.image);
      if (!base64 || photo.photoId) return photo;
      try {
        let photoId = cache.get(base64);
        if (!photoId) { photoId = await oracleUploadPhoto(base64, token); assertCurrent(); cache.set(base64, photoId); }
        return { ...photo, image: undefined, photoId };
      } catch (error) { assertCurrent(); noteFailure(error); return photo; }
    })(photo)); if (sessionExpired) return { data, failures, firstError }; }
    let profile = data.profile;
    const profileBase64 = inlinePhotoBase64(profile.profilePhotoDataUri);
    assertCurrent();
    if (profileBase64) {
      try {
        const profilePhotoUpdatedAt = await oracleUploadProfilePhoto(profileBase64, token);
        assertCurrent();
        profile = { ...profile, profilePhotoUpdatedAt, profilePhotoDataUri: undefined };
      } catch (error) { assertCurrent(); noteFailure(error); if (sessionExpired) return { data, failures, firstError }; }
    }
    assertCurrent();
    return { data: { ...data, profile, logs, foodHistory, savedFoods, progressPhotos }, failures, firstError };
  }, []);
  const loadOracleAccount = useCallback(async (oracleUser: AppUser, options?: OracleAccountLoadOptions) => {
    const preserveLocal = Boolean(options?.preserveLocal && userRef.current?.id === oracleUser.id && diaryLoadedRef.current);
    cancelOracleSync();
    if (!preserveLocal) {
      setMealAddStatus(null); recentMealAddsRef.current.clear(); mealAddLocalSavedRef.current.clear(); failedMealRollbacksRef.current.clear();
      if (userRef.current && userRef.current.id !== oracleUser.id) {
        clearAvatarCache(userRef.current.id);
        clearChatMediaCache(userRef.current.id);
        clearPrivatePhotoCache(userRef.current.id);
      }
      diaryLoadedRef.current = false;
      setHealthStepsState(null);
    }
    setActiveAvatarCacheAccount(oracleUser.id);
    setActiveChatMediaCacheAccount(oracleUser.id);
    setActivePrivatePhotoCacheAccount(oracleUser.id);
    diaryBlockedRef.current = null;
    diaryUpdatedAtRef.current = null;
    diaryBaseKnownRef.current = false;
    diaryRemoteExistsRef.current = false;
    diaryAncestorRef.current = null;
    // Preserve the account revision during same-owner base-load retries so
    // concurrent optimistic mutations keep their toast updates and rollbacks.
    const turn = preserveLocal ? revision.current : ++revision.current;
    if (!preserveLocal) lastPersistedRef.current = null;
    const loadGen = ++loadGenerationRef.current;
    const isCurrentLoad = () => turn === revision.current && loadGen === loadGenerationRef.current;
    diaryBaseLoadTurnRef.current = loadGen;
    if (!preserveLocal || accountSessionRef.current?.owner !== oracleUser.id) {
      accountSessionRef.current = null;
    }
    if (!isCurrentLoad()) return;
    setAuthKind('oracle');
    sessionExpiredOwnerRef.current = null;
    userRef.current = oracleUser; setUser(oracleUser);
    if (!preserveLocal) { setReady(false); setHealthSyncMessage(null); }
    setError(null);
    let pendingUpload = false;
    let settledRevision = dataRevisionRef.current;
    let retryLoad = false;
    try {
      const cachedRaw = await AsyncStorage.getItem(accountKey(oracleUser.id));
      if (!isCurrentLoad()) return;
      const cached = readData(cachedRaw);
      const corruptCached = await preserveCorruptRaw(accountKey(oracleUser.id), cachedRaw, cached);
      if (!isCurrentLoad()) return;
      if (cached) {
        if (!preserveLocal) {
          // Instant open: cached diary on screen and editable before the
          // cloud load finishes. Uploads stay blocked until the cloud
          // base is known, then local edits merge instead of overwriting.
          apply(cached);
          recordLastPersisted(oracleUser.id, turn, cached);
          diaryLoadedRef.current = true;
          const cachedToday = diaryDateFor(new Date(), cached.appSettings.dayCutoffHour);
          todayRef.current = cachedToday; setToday(cachedToday); setSelectedDate(cachedToday);
          setReady(true);
        }
      } else if (!preserveLocal) {
        // Never leave the previous account on screen for this account.
        apply(emptyAccount());
      }
      if (preserveLocal) { diaryLoadedRef.current = true; setReady(true); }
      const localBaseline: AccountData | null = preserveLocal ? dataRef.current : cached;
      const sessionToken = await oracleSessionToken();
      if (!isCurrentLoad()) return;
      if (!sessionToken) throw new Error('Sign in again.');
      const verifiedUser = verifiedStartupUser(options?.verifiedStartup, oracleUser.id, sessionToken)
        ?? await oracleCurrentUser(sessionToken);
      if (!isCurrentLoad()) return;
      if (!verifiedUser) { await handleSessionExpired(oracleUser.id); return; }
      if (verifiedUser.id !== oracleUser.id) {
        // The last-user cache may have been saved before a newer login
        // survived a process kill. Never use that owner's diary with
        // this session. Load the server-confirmed account instead.
        await loadOracleAccountRef.current?.(verifiedUser);
        return;
      }
      if (!preserveLocal) await migrateClaimedGuestPersonalInfo(oracleUser.id, isCurrentLoad);
      const activeToken = await oracleSessionToken();
      if (!isCurrentLoad()) return;
      if (activeToken !== sessionToken) { accountSessionRef.current = null; throw new Error('Your account changed. Please try again.'); }
      accountSessionRef.current = { owner: oracleUser.id, token: sessionToken };
      void AsyncStorage.setItem(LAST_ORACLE_USER_KEY, JSON.stringify(verifiedUser)).catch(() => undefined);
      setSyncStatus('syncing');
      const [remoteResult, dirty, ancestorMeta] = await Promise.all([
        oracleLoadDiary<AccountData>(sessionToken),
        readDiaryDirtyFlag(() => AsyncStorage.getItem(dirtyKey(oracleUser.id))),
        readAncestorMeta(oracleUser.id),
      ]);
      if (!isCurrentLoad()) return;
      const remote = remoteResult.data;
      const localDiffersFromCache = Boolean(preserveLocal && cached && localBaseline && !diaryValuesEqual(localBaseline, cached));
      const editedWhileSyncing = Boolean(localBaseline && (dataRef.current !== localBaseline || localDiffersFromCache));
      const metaMatchesRemote = Boolean(remote && remoteResult.updatedAt !== null && ancestorMeta !== null && ancestorMeta === remoteResult.updatedAt);
      const cleanSource = localBaseline && dataRef.current === localBaseline ? localBaseline : null;
      if (metaMatchesRemote && !dirty && !editedWhileSyncing && cleanSource) {
        // Clean cold start fast path. The ancestor version already equals
        // the cloud version and the cache is clean so the diary on screen
        // is the shared diary. Skip remote normalize and ancestor read
        // and ancestor rewrite entirely.
        diaryUpdatedAtRef.current = remoteResult.updatedAt;
        diaryAncestorRef.current = cleanSource;
        diaryRemoteExistsRef.current = true;
        diaryBaseKnownRef.current = true;
        diaryLoadedRef.current = true;
        settledRevision = dataRevisionRef.current;
        pendingUpload = hasInlineMealPhoto(dataRef.current) || Boolean(dataRef.current.profile.profilePhotoDataUri);
        void activateReminderAccount(oracleUser.id, dataRef.current.appSettings).catch(() => {});
      } else {
      const storedAncestor = remote ? await readAncestor(oracleUser.id) : null;
      if (!isCurrentLoad()) return;
      const parsed = remote ? normalizeDiaryData(remote) : null;
      if (remote && (!parsed || remoteResult.updatedAt === null)) {
        // Never let a later edit overwrite a cloud diary we could not
        // read or version. Local diary stays visible, uploads blocked.
        diaryLoadedRef.current = false;
        diaryBlockedRef.current = parsed
          ? 'Cloud sync could not confirm the diary version. It was not overwritten, so your data stays safe. Try again in a moment.'
          : 'The cloud diary format could not be read. It was not overwritten, so your data stays safe. Update the app and try again.';
        setSyncStatus('error');
        setError(diaryBlockedRef.current);
        return;
      }
      const ancestorAlreadyStored = Boolean(parsed && remoteResult.updatedAt !== null && storedAncestor?.updatedAt === remoteResult.updatedAt);
      if (ancestorAlreadyStored && ancestorMeta === null) {
        void AsyncStorage.setItem(ancestorMetaKey(oracleUser.id), JSON.stringify({ updatedAt: remoteResult.updatedAt })).catch(() => undefined);
      }
      // Merge ancestor: the stored last shared version when it is not
      // newer than the cloud copy. A clean cache is itself the previous
      // shared version, so edits made while syncing still merge three way
      // on installs that predate stored ancestors.
      let ancestor: AccountData | null = null;
      if (parsed && remoteResult.updatedAt !== null && storedAncestor?.updatedAt !== null && storedAncestor?.updatedAt !== undefined && storedAncestor.updatedAt <= remoteResult.updatedAt) {
        ancestor = storedAncestor.updatedAt === remoteResult.updatedAt ? parsed : normalizeDiaryData(storedAncestor.rawData);
      } else if (parsed && !dirty && cached) {
        ancestor = cached;
      }
      if (parsed && remoteResult.updatedAt !== null) {
        if (localBaseline && (dirty || editedWhileSyncing)) {
          // Dirty cached diary or edits made during the load: merge with
          // the cloud copy on its real base, never upload over it.
          const merged = await mergeAndAdoptDiary({
            owner: oracleUser.id, turn, loadGen, remote: parsed,
            remoteUpdatedAt: remoteResult.updatedAt, ancestor, ancestorAlreadyStored,
            localEdited: dirty ? true : (local: AccountData) => {
              const sectionBaseline = localDiffersFromCache && cached ? cached : localBaseline;
              return {
                profile: !diaryValuesEqual(local.profile, sectionBaseline.profile),
                goals: !diaryValuesEqual(local.goals, sectionBaseline.goals),
                appSettings: !diaryValuesEqual(local.appSettings, sectionBaseline.appSettings),
              };
            },
          });
          if (!merged) {
            if (isCurrentLoad()) { setSyncStatus('error'); setError('Your diary is on this device. Oakawol cloud sync could not finish merging right now.'); retryLoad = true; }
            return;
          }
          diaryLoadedRef.current = true;
          settledRevision = dataRevisionRef.current;
          pendingUpload = true;
          void activateReminderAccount(oracleUser.id, dataRef.current.appSettings).catch(() => {});
        } else {
          const adopted = await adoptRemoteDiary({
            owner: oracleUser.id, turn, loadGen, remote: parsed,
            remoteUpdatedAt: remoteResult.updatedAt,
            cleanLocal: localBaseline ?? dataRef.current, ancestor, ancestorAlreadyStored,
          });
          if (!adopted) {
            if (isCurrentLoad()) { setSyncStatus('error'); setError('Your diary is on this device. Oakawol cloud sync could not finish merging right now.'); retryLoad = true; }
            return;
          }
          diaryLoadedRef.current = true;
          settledRevision = dataRevisionRef.current;
          pendingUpload = adopted.mergedLocalEdits || dirty || hasInlineMealPhoto(adopted.data) || Boolean(adopted.data.profile.profilePhotoDataUri);
          void activateReminderAccount(oracleUser.id, dataRef.current.appSettings).catch(() => {});
        }
      } else {
        // Cloud load finished and there is no cloud diary: the base is
        // known empty, so uploading the local or guest diary is safe. A
        // diary created elsewhere in the meantime conflicts on the server
        // and merges through the 409 path instead of being overwritten.
        diaryUpdatedAtRef.current = null;
        diaryAncestorRef.current = null;
        diaryRemoteExistsRef.current = false;
        diaryBaseKnownRef.current = true;
        let guest: AccountData | null = null;
        let corruptGuest = false;
        if (!cached && !preserveLocal) {
          // An unreadable migration marker is not permission to adopt
          // a guest cache. Leave the diary in place for a later retry.
          const claimedBy = await AsyncStorage.getItem(GUEST_CLAIMED_KEY);
          if (!isCurrentLoad()) return;
          if (!claimedBy || claimedBy === oracleUser.id) {
            const guestRaw = await AsyncStorage.getItem(GUEST_KEY);
            if (!isCurrentLoad()) return;
            guest = readData(guestRaw);
            corruptGuest = await preserveCorruptRaw(GUEST_KEY, guestRaw, guest);
            if (!isCurrentLoad()) return;
          }
        }
        if ((corruptCached && !localBaseline) || corruptGuest) {
          diaryLoadedRef.current = false;
          diaryBlockedRef.current = CORRUPT_DIARY_MESSAGE;
          setSyncStatus('error');
          setError(CORRUPT_DIARY_MESSAGE);
          return;
        }
        const source = localBaseline ? dataRef.current : guest;
        if (source) {
          await AsyncStorage.setItem(dirtyKey(oracleUser.id), String(Date.now())).catch(() => undefined);
          // The owner may have changed while the native dirty marker was
          // being saved. Never cache the new owner’s diary under the old key.
          if (!isCurrentLoad()) return;
          for (let attempt = 0; attempt < 5; attempt += 1) {
            const local = localBaseline ? dataRef.current : source;
            const localRevision = dataRevisionRef.current;
            await persist(local, accountKey(oracleUser.id));
            if (!isCurrentLoad()) return;
            if (localBaseline && (dataRevisionRef.current !== localRevision || dataRef.current !== local)) continue;
            recordLastPersisted(oracleUser.id, turn, local);
            apply(local);
            break;
          }
          if (guest && source === guest) {
            await AsyncStorage.setItem(GUEST_CLAIMED_KEY, oracleUser.id).catch(() => undefined);
            if (!isCurrentLoad()) return;
            await AsyncStorage.removeItem(GUEST_KEY).catch(() => undefined);
            if (!isCurrentLoad()) return;
            await AsyncStorage.removeItem(GUEST_DRAFT_KEY).catch(() => undefined);
            if (!isCurrentLoad()) return;
            await migrateClaimedGuestPersonalInfo(oracleUser.id, isCurrentLoad);
            if (!isCurrentLoad()) return;
          }
          diaryLoadedRef.current = true;
          settledRevision = dataRevisionRef.current;
          pendingUpload = true;
          void activateReminderAccount(oracleUser.id, dataRef.current.appSettings).catch(() => {});
        } else {
          // Brand new account with no cloud, cached or claimable guest
          // diary: start empty with a known empty base.
          const fresh = emptyAccount();
          apply(fresh);
          const persistedFresh = await persist(fresh, accountKey(oracleUser.id)).then(() => true, () => false);
          if (!isCurrentLoad()) return;
          if (persistedFresh) recordLastPersisted(oracleUser.id, turn, fresh);
          diaryLoadedRef.current = true;
          settledRevision = dataRevisionRef.current;
          void activateReminderAccount(oracleUser.id, fresh.appSettings).catch(() => {});
        }
      }
      }
      if (!preserveLocal) {
        const diaryToday = diaryDateFor(new Date(), dataRef.current.appSettings.dayCutoffHour);
        todayRef.current = diaryToday; setToday(diaryToday); setSelectedDate(diaryToday);
      }
      if (pendingUpload) {
        if (hasInlineMealPhoto(dataRef.current) || dataRef.current.profile.profilePhotoDataUri) {
          const beforeMigration = dataRef.current;
          const migrated = await migrateInlinePhotos(beforeMigration, oracleUser.id, turn, sessionToken, loadGen);
          if (!isCurrentLoad()) return;
          if (migrated.failures > 0) {
            if (isSessionExpiredError(migrated.firstError)) {
              await handleSessionExpired(oracleUser.id);
              return;
            }
            diaryLoadedRef.current = true; setError(null); setSyncStatus('syncing');
            scheduleOracleSyncRef.current(migrated.data, 1500, 0, true);
            return;
          }
          if (migrated.data !== beforeMigration) {
            if (dataRef.current === beforeMigration) {
              await persist(migrated.data, accountKey(oracleUser.id));
              if (!isCurrentLoad()) return;
              recordLastPersisted(oracleUser.id, turn, migrated.data);
              if (dataRef.current === beforeMigration) apply(migrated.data);
            } else {
              const beforePersist = dataRef.current;
              const merged = adoptMigratedDiaryPhotos(beforePersist, beforeMigration, migrated.data);
              if (dataRef.current === beforePersist) {
                await persist(merged, accountKey(oracleUser.id));
                if (!isCurrentLoad()) return;
                recordLastPersisted(oracleUser.id, turn, merged);
                if (dataRef.current === beforePersist) apply(merged);
              }
            }
          }
        }
        scheduleOracleSyncRef.current(dataRef.current, 0);
      } else if (isCurrentLoad() && dataRevisionRef.current === settledRevision) {
        setSyncStatus('synced'); setError(null);
      }
    } catch (loadError) {
      if (isCurrentLoad() && isSessionExpiredError(loadError)) {
        await handleSessionExpired(oracleUser.id);
      } else if (isCurrentLoad()) { setSyncStatus('error'); setError('Your diary is on this device. Oakawol cloud sync could not load right now.'); retryLoad = diaryLoadedRef.current; }
    } finally {
      if (diaryBaseLoadTurnRef.current === loadGen) diaryBaseLoadTurnRef.current = null;
      if (isCurrentLoad()) setReady(true);
      const attempt = options?.attempt ?? 0;
      if (retryLoad && isCurrentLoad() && attempt < 5 && authKind.current === 'oracle' && userRef.current?.id === oracleUser.id && !diaryBaseKnownRef.current) {
        scheduleOracleSyncRef.current(dataRef.current, mealAddRetryDelayMs(attempt), attempt + 1, true);
      }
    }
  }, [adoptRemoteDiary, apply, cancelOracleSync, handleSessionExpired, mergeAndAdoptDiary, migrateInlinePhotos, persist, preserveCorruptRaw, readAncestor, readAncestorMeta, recordLastPersisted, setAuthKind, setMealAddStatus, setSyncStatus]);
  loadOracleAccountRef.current = loadOracleAccount;
  const loadGuestAccount = useCallback(async () => {
    cancelOracleSync();
    setMealAddStatus(null); recentMealAddsRef.current.clear(); mealAddLocalSavedRef.current.clear(); failedMealRollbacksRef.current.clear();
    if (userRef.current) {
      clearAvatarCache(userRef.current.id);
      clearChatMediaCache(userRef.current.id);
      clearPrivatePhotoCache(userRef.current.id);
    }
    setActiveAvatarCacheAccount(null);
    setActiveChatMediaCacheAccount(null);
    setActivePrivatePhotoCacheAccount(null);
    diaryBlockedRef.current = null;
    diaryUpdatedAtRef.current = null;
    diaryBaseKnownRef.current = false;
    diaryRemoteExistsRef.current = false;
    diaryAncestorRef.current = null;
    diaryBaseLoadTurnRef.current = null;
    diaryLoadedRef.current = false;
    setHealthStepsState(null);
    setHealthSyncMessage(null);
    const turn = ++revision.current;
    lastPersistedRef.current = null;
    accountSessionRef.current = null;
    setAuthKind('guest');
    sessionExpiredOwnerRef.current = null;
    userRef.current = null; setUser(null); setReady(false); setError(null);
    try {
      const { claimedBy, guestRaw } = await readGuestStartup(AsyncStorage, GUEST_CLAIMED_KEY, GUEST_KEY);
      if (turn !== revision.current) return;
      const guestData = readData(guestRaw);
      const corruptGuest = await preserveCorruptRaw(GUEST_KEY, guestRaw, guestData);
      if (turn !== revision.current) return;
      if (claimedBy) {
        await AsyncStorage.removeItem(GUEST_KEY).catch(() => undefined);
        if (turn !== revision.current) return;
        await AsyncStorage.removeItem(GUEST_DRAFT_KEY).catch(() => undefined);
      }
      const cached = claimedBy || corruptGuest ? null : guestData;
      if (turn !== revision.current) return;
      if (!claimedBy && corruptGuest) {
        apply(emptyAccount());
        diaryLoadedRef.current = false;
        diaryBlockedRef.current = CORRUPT_DIARY_MESSAGE;
        setError(CORRUPT_DIARY_MESSAGE);
        setSyncStatus('error');
        return;
      }
      if (cached) {
        apply(cached);
        recordLastPersisted(undefined, turn, cached);
      } else {
        const fresh = emptyAccount();
        apply(fresh);
        const persistedFresh = await persist(fresh, GUEST_KEY).then(() => true, () => false);
        if (turn !== revision.current) return;
        if (persistedFresh) recordLastPersisted(undefined, turn, fresh);
      }
      diaryLoadedRef.current = true;
      const diaryToday = diaryDateFor(new Date(), dataRef.current.appSettings.dayCutoffHour);
      todayRef.current = diaryToday; setToday(diaryToday); setSelectedDate(diaryToday);
      void activateReminderAccount(undefined, dataRef.current.appSettings).catch(() => {});
      setSyncStatus('local');
    } catch {
      if (turn !== revision.current) return;
      apply(emptyAccount());
      diaryLoadedRef.current = false;
      setError('Your local diary could not be loaded right now.');
      setSyncStatus('error');
    } finally { if (turn === revision.current) setReady(true); }
  }, [apply, cancelOracleSync, persist, preserveCorruptRaw, recordLastPersisted, setAuthKind, setMealAddStatus, setSyncStatus]);
  useEffect(() => {
    let active = true;
    const bootTurn = revision.current;
    void (async () => {
      const identity = await resolveStartupIdentity({
        readSaved: () => AsyncStorage.getItem(LAST_ORACLE_USER_KEY),
        readToken: oracleSessionToken,
        verify: oracleCurrentUser,
      });
      if (!active || bootTurn !== revision.current) return;
      if (identity.user) await loadOracleAccount(identity.user, { verifiedStartup: identity.verified });
      else await loadGuestAccount();
    })();
    const rollDate = () => {
      const now = new Date();
      const calendar = localDate(now);
      const offset = now.getTimezoneOffset();
      const zone = deviceCalendarTimeZone();
      setCalendarDate(current => current === calendar ? current : calendar);
      setCalendarTimezoneOffset(current => current === offset ? current : offset);
      setCalendarTimezoneId(current => current === zone ? current : zone);
      const next = diaryDateFor(now, dataRef.current.appSettings.dayCutoffHour);
      if (next !== todayRef.current) {
        // React may batch this updater until after todayRef is advanced.
        // Capture the old diary day instead of reading the mutable ref
        // when the updater eventually runs.
        const previousToday = todayRef.current;
        setSelectedDate(current => current === previousToday ? next : current);
        todayRef.current = next;
        setToday(next);
      }
    };
    let calendarTimer: ReturnType<typeof setInterval> | null = null;
    const stopCalendarTimer = () => {
      if (calendarTimer !== null) {
        clearInterval(calendarTimer);
        calendarTimer = null;
      }
    };
    const startCalendarTimer = () => {
      if (calendarTimer !== null) return;
      calendarTimer = setInterval(rollDate, 30000);
    };
    const activation = createActivationTracker(AppState.currentState);
    const listener = AppState.addEventListener('change', state => {
      if (activation.observe(state)) {
        rollDate();
        setForegroundTick(tick => tick + 1);
        startCalendarTimer();
      } else if (state !== 'active') {
        stopCalendarTimer();
      } else {
        startCalendarTimer();
      }
    });
    if (AppState.currentState === 'active') startCalendarTimer();
    return () => { active = false; listener.remove(); stopCalendarTimer(); };
  }, [loadGuestAccount, loadOracleAccount]);
  useEffect(() => {
    setSoundSettings(data.appSettings.soundEffects, data.appSettings.soundVolume);
  }, [data.appSettings.soundEffects, data.appSettings.soundVolume]);
  useEffect(() => {
    const next = diaryDateFor(new Date(), data.appSettings.dayCutoffHour);
    if (next !== todayRef.current) {
      const previousToday = todayRef.current;
      setSelectedDate(current => current === previousToday ? next : current);
      todayRef.current = next;
      setToday(next);
    }
  }, [data.appSettings.dayCutoffHour, foregroundTick]);
  useEffect(() => {
    const status = mealAddStatusRef.current;
    if (!status || !mealAddLocalSavedRef.current.has(status.logId)) return;
    if ((status.state === 'saving' || status.state === 'offline') && syncStatus === 'synced') {
      setMealAddStatus(makeMealAddStatus('saved', status.logId, status.meal, status.date, status.foodName));
    } else if (status.state === 'saving' && syncStatus === 'error') {
      setMealAddStatus(makeMealAddStatus('offline', status.logId, status.meal, status.date, status.foodName));
    }
  }, [syncStatus, mealAddStatus, setMealAddStatus]);
  useEffect(() => {
    if (!mealAddStatus || (mealAddStatus.state !== 'saved' && mealAddStatus.state !== 'failed')) return;
    const logId = mealAddStatus.logId;
    const timer = setTimeout(() => {
      if (mealAddStatusRef.current?.logId === logId) setMealAddStatus(null);
    }, mealAddStatus.state === 'saved' ? 4500 : 7000);
    return () => clearTimeout(timer);
  }, [mealAddStatus, setMealAddStatus]);
  useEffect(() => {
    if (!foregroundTick || authKind.current !== 'oracle' || !userRef.current || syncStatus !== 'error') return;
    // Without a known cloud base, retry the load and merge. Uploading
    // first would overwrite the cloud diary with an unknown base.
    if (!diaryBaseKnownRef.current) {
      if (diaryBaseLoadTurnRef.current === null) void loadOracleAccountRef.current?.(userRef.current, { preserveLocal: diaryLoadedRef.current });
    } else scheduleOracleSync(dataRef.current, 0);
  // Foreground return is a natural retry point for queued diary saving.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foregroundTick]);
  async function mutate(change: (current: AccountData) => AccountData, quiet = false) {
    if (diaryBlockedRef.current) throw new Error(diaryBlockedRef.current);
    if (!ready || !diaryLoadedRef.current) throw new Error('Your diary is still loading. Please try again in a moment.');
    const owner = userRef.current?.id; const turn = revision.current;
    const before = dataRef.current;
    const next = change(before);
    if (next === before) {
      const pending = mutationQueue.current.catch(() => {}).then(() => ({ before, next: before, owner, turn }));
      mutationQueue.current = pending;
      return await pending;
    }
    // Apply in the tap frame. Phone storage and cloud sync finish behind it.
    apply(next);
    if (!quiet) setError(null);
    setSyncStatus(owner && authKind.current === 'oracle' ? 'syncing' : 'local');
    // Register the persist synchronously, in apply order, so a rapid
    // next edit supersedes this snapshot in the queue instead of writing
    // every intermediate diary. The dirty write is the queue ready
    // promise: dirty lands before the cache, and a kill between the two
    // must not leave an edited cache that looks clean. The dirty flag is
    // never cleared here, so a failed coalesced write stays dirty and
    // the next sync or merge still uploads or merges the local diary.
    const dirtyWrite = owner
      ? AsyncStorage.setItem(dirtyKey(owner), String(Date.now())).catch(() => undefined)
      : undefined;
    const dataToPersist = withoutFailedMeals(next, owner, turn);
    const pending = persist(dataToPersist, owner ? accountKey(owner) : GUEST_KEY, dirtyWrite).then(() => {
      if (turn === revision.current && owner === userRef.current?.id) {
        recordLastPersisted(owner, turn, dataToPersist);
        if (owner) scheduleOracleSync(dataToPersist);
      }
      return { before, next: dataToPersist, owner, turn };
    }, (err: unknown) => {
      const message = err instanceof Error ? err.message : 'Could not save. Please try again.';
      if (turn === revision.current) {
        // Roll the optimistic change back when nothing newer replaced it,
        // so a failed save does not look saved until the next restart.
        // A newer edit stays applied with its dirty flag set. Prefer the
        // last persisted snapshot for this owner/turn so a failed
        // coalesced D0 -> D1 -> D2 write does not leave unpersisted D1.
        if (dataRef.current === next) {
          const lastPersisted = lastPersistedRef.current;
          const rollbackTarget = lastPersisted && lastPersisted.owner === userRef.current?.id && lastPersisted.turn === turn
            ? lastPersisted.data
            : before;
          apply(rollbackTarget);
        }
        if (!quiet) setError(message);
        setSyncStatus('error');
      }
      throw new Error(message);
    });
    mutationQueue.current = pending;
    return await pending;
  }
  function currentMutation(result: { owner: string | undefined; turn: number }): boolean {
    return result.turn === revision.current && result.owner === userRef.current?.id;
  }
  // Enrichment starts only once the account has a verified credential and
  // persisted logs. Never delay addFood, and never run on the backgrounded
  // device or against an old account/session. A fresh foreground activation
  // queues a bounded recent backfill again.
  const microBackfillRef = useRef<ReturnType<typeof createMicronutrientBackfill> | null>(null);
  useEffect(() => {
    const owner = user?.id;
    if (!ready || !owner || authKindState !== 'oracle') return;
    const turn = revision.current;
    let active = AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
    const current = () => active && currentMutation({ owner, turn })
      && authKind.current === 'oracle' && diaryLoadedRef.current && !diaryBlockedRef.current
      && accountSessionRef.current?.owner === owner;
    const worker = createMicronutrientBackfill({
      current,
      savedLogs: async () => {
        // No candidate from an optimistic tap before disk persistence.
        await mutationQueue.current.catch(() => undefined);
        const persisted = lastPersistedRef.current;
        return current() && persisted?.owner === owner && persisted.turn === turn
          ? persisted.data.logs : [];
      },
      catalogue: loadIndianFoods,
      fetchProfile: (identity, signal) => {
        const token = accountSessionRef.current?.owner === owner ? accountSessionRef.current.token : null;
        if (!current() || !token) return Promise.reject(new Error('Account changed.'));
        return oracleFoodMicronutrients(identity, token, signal);
      },
      commit: async entries => {
        if (!current()) return;
        const candidates = new Map(entries.map(entry => [entry.snapshot.id, entry]));
        await mutate(data => {
          if (!current()) return data;
          let changed = false;
          const logs = data.logs.map(log => {
            const candidate = candidates.get(log.id);
            // Skip every user edit, deletion or replaced row while the
            // background network call was pending. The new row can get
            // the cached composition in the next delayed pass instead.
            if (!candidate || log !== candidate.snapshot || enrichmentIsFresh(log)
              || enrichmentRequest(log)?.fingerprint !== candidate.enrichment.fingerprint) return log;
            changed = true;
            return { ...log, micronutrientEnrichment: candidate.enrichment };
          });
          return changed ? { ...data, logs } : data;
        }, true);
      },
    });
    microBackfillRef.current = worker;
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') { active = true; worker.schedule(); }
      else { active = false; worker.dispose(); }
    });
    worker.schedule();
    return () => {
      active = false; worker.dispose(); listener.remove();
      if (microBackfillRef.current === worker) microBackfillRef.current = null;
    };
  // Use refs for live diary/verified account; edits must not recreate or
  // interrupt active work. The second effect below merely schedules it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user?.id, authKindState, foregroundTick]);
  useEffect(() => { microBackfillRef.current?.schedule(); }, [data.logs, syncStatus]);

  async function weeklyReportSession(expectedOwner: string): Promise<string> {
    const turn = revision.current;
    const current = () => currentMutation({ owner: expectedOwner, turn }) && authKind.current === 'oracle';
    if (!current()) throw new Error('Your account changed. Please try again.');
    const verified = accountSessionRef.current;
    if (verified?.owner === expectedOwner) return verified.token;
    // A cached diary can render before startup verifies its account.
    // Verify this specific token against that displayed owner, rather
    // than using whichever credential happens to be in secure storage.
    const token = await oracleSessionToken();
    if (!token || !current() || (await oracleCurrentUser(token))?.id !== expectedOwner || !current()) {
      throw new Error('Your account could not be verified. Please try again.');
    }
    return token;
  }
  function cleanupOrphanPhotos(before: AccountData, after: AccountData, owner: string | undefined, turn: number) {
    if (authKind.current !== 'oracle' || !owner || !currentMutation({ owner, turn })) return;
    void (async () => {
      const token = accountSessionRef.current?.owner === owner ? accountSessionRef.current.token : null;
      if (!token || !currentMutation({ owner, turn })) return;
      const currentDiary = () => currentMutation({ owner, turn }) ? dataRef.current : null;
      for (const photoId of currentOrphanedPhotoIds(before, after, currentDiary)) {
        removeCachedPrivatePhoto(photoId, owner);
        await oracleDeletePhoto(photoId, token).catch(() => {
          if (currentMutation({ owner, turn })) setError('The meal was removed. Its private photo could not be deleted yet.');
        });
      }
    })().catch(() => undefined);
  }
  function uploadFeedback(before: AccountData, next: AccountData, date: string) {
    const now = diaryDateFor(new Date(), next.appSettings.dayCutoffHour);
    const oldTotal = sumMacros(before.logs.filter(log => log.date === date));
    const newTotal = sumMacros(next.logs.filter(log => log.date === date));
    const memo = streakMemoRef.current;
    const beforeStreak = memo && memo.logs === before.logs && memo.today === now && memo.cutoff === before.appSettings.dayCutoffHour
      ? memo.current
      : calculateStreak(before.logs, now, before.appSettings.dayCutoffHour).current;
    const extended = calculateStreak(next.logs, now, next.appSettings.dayCutoffHour).current > beforeStreak;
    const effectiveGoals = dynamicCalorieGoals({ enabled: resolveDynamicCalories(next.profile, next.appSettings), profile: next.profile, baseGoals: next.goals, steps: healthSteps }).goals;
    const reached = date === now && ((oldTotal.calories < effectiveGoals.calories && newTotal.calories >= effectiveGoals.calories) || (oldTotal.protein < effectiveGoals.protein && newTotal.protein >= effectiveGoals.protein));
    void playPopSound();
    void hapticFoodUploaded().then(() => { if (extended || reached) { void playCelebrationChime(); return hapticGoalCelebration(); } }).catch(() => {});
  }
  useEffect(() => {
    if (!ready || !diaryLoadedRef.current || !data.profile.onboardingCompleted) return;
    const owner = user?.id;
    const turn = revision.current;
    const currentAge = data.profile.age;
    let active = true;
    void AsyncStorage.getItem(personalInfoKey(owner))
      .then(async raw => {
        if (!active || !raw || turn !== revision.current || userRef.current?.id !== owner) return;
        let dob = '';
        try { dob = String((JSON.parse(raw) as { dob?: string }).dob ?? ''); } catch { return; }
        const nextAge = ageToSyncFromDob(dob.trim(), currentAge);
        if (nextAge === null || dataRef.current.profile.age !== currentAge) return;
        await mutate(current => {
          if (current.profile.age !== currentAge) return current;
          const profile = { ...current.profile, age: nextAge };
          return { ...current, profile, goals: goalsForProfilePatch(current, profile, { age: nextAge }) };
        });
      })
      .catch(() => undefined);
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, foregroundTick, calendarDate, user?.id, data.profile.age, data.profile.onboardingCompleted]);
  async function healthWrite(action: () => Promise<void>, owner = userRef.current?.id) {
    const turn = revision.current;
    try { await action(); } catch { if (turn === revision.current && owner === userRef.current?.id) setHealthSyncMessage(`Your diary is saved. ${HEALTH_PROVIDER_NAME} needs another sync; try Sync now in Settings.`); }
  }
  async function runWeeklyCoach(): Promise<CoachCheckin> {
    const date = diaryDateFor(new Date(), dataRef.current.appSettings.dayCutoffHour);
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
      return { ...current, goals: checkin.status === 'adjusted' && !goalsLookCustom(current) ? checkin.goals : current.goals, coachCheckins: [...current.coachCheckins, checkin] };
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
  // A failed network attempt is retried when relevant diary slices change or the app reopens.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, today, data.profile, data.goals, data.weights, data.logs, data.completedDays, data.coachCheckins]);
  async function refreshDataInternal(): Promise<void> {
    const diaryToday = diaryDateFor(new Date(), dataRef.current.appSettings.dayCutoffHour);
    const previousToday = todayRef.current;
    if (previousToday !== diaryToday) {
      setSelectedDate(current => current === previousToday ? diaryToday : current);
      todayRef.current = diaryToday;
      setToday(diaryToday);
    }
    const owner = userRef.current?.id;
    const turn = revision.current;
    const loadGen = loadGenerationRef.current;
    const isCurrentRefresh = () => turn === revision.current && loadGen === loadGenerationRef.current
      && userRef.current?.id === owner && authKind.current === 'oracle';
    if (authKind.current === 'oracle' && owner) {
      if (!diaryBaseKnownRef.current) {
        // No known cloud base yet: reload and merge local edits with the
        // cloud copy. Refresh must never push local over cloud blind, and
        // never pull cloud over local edits either.
        if (diaryBaseLoadTurnRef.current === null && userRef.current) {
          await loadOracleAccountRef.current?.(userRef.current, { preserveLocal: diaryLoadedRef.current });
        }
      } else {
        const localAtStart = dataRef.current;
        try {
          const sessionToken = accountSessionRef.current?.owner === owner ? accountSessionRef.current.token : null;
          if (!isCurrentRefresh()) return;
          if (!sessionToken) throw new Error('Sign in again.');
          const storedDirty = await readDiaryDirtyFlag(() => AsyncStorage.getItem(dirtyKey(owner)));
          if (!isCurrentRefresh()) return;
          // A tap is applied before its native dirty-marker write lands.
          // The known shared ancestor also detects a missing marker
          // after a native write failure, so a refresh cannot treat an
          // already-visible edit as a clean local snapshot.
          const ancestorAtRead = diaryAncestorRef.current;
          const dirty = storedDirty || (ancestorAtRead !== null
            && !diaryValuesEqual(localAtStart, ancestorAtRead));
          setSyncStatus('syncing');
          const baseAtRead = diaryUpdatedAtRef.current;
          const remoteResult = await oracleLoadDiary<AccountData>(sessionToken);
          if (!isCurrentRefresh()) return;
          // An earlier GET may return after a concurrent save or a more
          // recent refresh has already advanced our cloud base. Never
          // merge that stale response against the newer ancestor: the
          // merge would otherwise treat a saved local change as an
          // untouched field and restore the old remote value.
          const staleRemote = diaryUpdatedAtRef.current !== null
            && ((remoteResult.updatedAt !== null && remoteResult.updatedAt < diaryUpdatedAtRef.current)
              || (!remoteResult.data && baseAtRead !== diaryUpdatedAtRef.current));
          if (staleRemote) {
            // The current diary and its base stay intact. If this read
            // observed local edits, let the existing serialized save
            // path verify them against the newer base.
            if (dirty || dataRef.current !== localAtStart) scheduleOracleSync(dataRef.current, 0);
            else { setSyncStatus('synced'); setError(null); }
            await syncHealthInternal(false).catch(() => undefined);
            return;
          }
          // Version check before normalize. A clean local diary whose
          // known cloud base is already this version (or newer) has
          // nothing to adopt, so the common foreground refresh must not
          // normalize the whole cloud diary, food history rebuild and
          // all, just to throw it away. Dirty local, edits during the
          // load, a missing version or a newer cloud copy all fall
          // through to the full normalize and merge below.
          const unchanged = Boolean(remoteResult.data && !dirty && dataRef.current === localAtStart
            && diaryRemoteExistsRef.current && diaryUpdatedAtRef.current !== null
            && remoteResult.updatedAt !== null && remoteResult.updatedAt <= diaryUpdatedAtRef.current);
          const parsed = unchanged ? null : remoteResult.data ? normalizeDiaryData(remoteResult.data) : null;
          if (unchanged) {
            setSyncStatus('synced'); setError(null);
          } else if (remoteResult.data && (!parsed || remoteResult.updatedAt === null)) {
            diaryBlockedRef.current = parsed
              ? 'Cloud sync could not confirm the diary version. It was not overwritten, so your data stays safe. Try again in a moment.'
              : 'The cloud diary format could not be read. It was not overwritten, so your data stays safe. Update the app and try again.';
            diaryBaseKnownRef.current = false;
            setSyncStatus('error'); setError(diaryBlockedRef.current);
          } else if (!parsed) {
            // Cloud diary is gone: local copy is the truth on a known
            // empty base, upload recreates it.
            diaryUpdatedAtRef.current = null;
            diaryAncestorRef.current = null;
            diaryRemoteExistsRef.current = false;
            diaryBaseKnownRef.current = true;
            scheduleOracleSync(dataRef.current, 0);
          } else if (!dirty && dataRef.current === localAtStart && remoteResult.updatedAt !== null && remoteResult.updatedAt <= (diaryUpdatedAtRef.current ?? 0)) {
            setSyncStatus('synced'); setError(null);
          } else if (!dirty && dataRef.current === localAtStart && remoteResult.updatedAt !== null) {
            // Clean local, newer cloud: adopt, revision guarded so an
            // edit landing mid persist merges instead of being replaced.
            const adopted = await adoptRemoteDiary({
              owner, turn, loadGen, remote: parsed, remoteUpdatedAt: remoteResult.updatedAt,
              cleanLocal: localAtStart, ancestor: diaryAncestorRef.current,
            });
            if (!isCurrentRefresh()) return;
            if (!adopted) { setSyncStatus('error'); setError('Your diary is on this device. Oakawol cloud sync could not finish merging right now.'); }
            else if (adopted.mergedLocalEdits) scheduleOracleSync(dataRef.current, 0);
            else { setSyncStatus('synced'); setError(null); }
          } else if (remoteResult.updatedAt !== null) {
            // Dirty local or edits during refresh: merge latest local
            // with the cloud copy, then upload on the cloud base.
            const merged = await mergeAndAdoptDiary({
              owner, turn, loadGen, remote: parsed, remoteUpdatedAt: remoteResult.updatedAt,
              ancestor: diaryAncestorRef.current ?? (dirty ? null : localAtStart),
              localEdited: dirty ? true : (local: AccountData) => ({
                profile: !diaryValuesEqual(local.profile, localAtStart.profile),
                goals: !diaryValuesEqual(local.goals, localAtStart.goals),
                appSettings: !diaryValuesEqual(local.appSettings, localAtStart.appSettings),
              }),
            });
            if (!isCurrentRefresh()) return;
            if (!merged) { setSyncStatus('error'); setError('Your diary is on this device. Oakawol cloud sync could not finish merging right now.'); }
            else scheduleOracleSync(dataRef.current, 0);
          }
        } catch (refreshError) {
          if (isCurrentRefresh() && isSessionExpiredError(refreshError)) await handleSessionExpired(owner);
          else if (isCurrentRefresh()) setSyncStatus('error');
        }
      }
    }
    if (turn !== revision.current) return;
    await syncHealthInternal(false).catch(() => undefined);
  }
  function syncHealthInternal(manual = true): Promise<void> {
    const owner = userRef.current?.id;
    const turn = revision.current;
    return healthSyncQueue.current!(turn, manual,
      () => turn === revision.current && owner === userRef.current?.id,
      force => runHealthSync(force, owner, turn));
  }
  async function runHealthSync(manual: boolean, owner: string | undefined, turn: number): Promise<void> {
    try {
      if (diaryBlockedRef.current === 'This account has been deleted.') {
        if (manual) throw new Error(diaryBlockedRef.current);
        return;
      }
      if (sessionExpiredOwnerRef.current) {
        if (manual) throw new Error('Your session expired. Sign in again from Profile to resume sync.');
        return;
      }
      const status = await getHealthStatus(owner).catch(() => null);
      if (turn !== revision.current) return;
      if (!status?.available || !status.enabled) {
        setHealthStepsState({ owner: owner ?? null, date: diaryDateFor(new Date(), dataRef.current.appSettings.dayCutoffHour), steps: null });
        if (manual) throw new Error(status?.message ?? `${HEALTH_PROVIDER_NAME} is unavailable.`);
        return;
      }
      setHealthSyncMessage(`Syncing ${HEALTH_PROVIDER_NAME}…`);
      // One batch read primes opt in, tombstones, pending deletes and
      // export fingerprints before the ninety day export loop.
      await primeHealthSyncReads(owner).catch(() => undefined);
      if (turn !== revision.current) return;
      try {
        await flushHealthDeletes(owner);
      } catch (error) {
        // Partial permission keeps pending deletes for the missing
        // part and still syncs every allowed part below.
        if (!status.partial) throw error;
      }
      if (turn !== revision.current) return;
      const cutoffHour = dataRef.current.appSettings.dayCutoffHour;
      const stepsDate = diaryDateFor(new Date(), cutoffHour);
      const stepsWindow = diaryDayWindow(stepsDate, cutoffHour);
      const [imported, diarySteps] = await Promise.all([
        readHealthWeights(90, owner),
        readHealthStepsWindow(stepsWindow.start, stepsWindow.end, owner, { fresh: manual }).catch(() => null),
      ]);
      if (turn !== revision.current) return;
      setHealthStepsState({ owner: owner ?? null, date: stepsDate, steps: diarySteps });
      const mergedWeights = mergeWeightsByHealthPriority(dataRef.current.weights, imported, dataRef.current.appSettings.healthSourcePriority, Platform.OS);
      const prevWeights = dataRef.current.weights;
      const weightsChanged = mergedWeights.length !== prevWeights.length || mergedWeights.some((item, index) => {
        const old = prevWeights[index];
        return !old || item.id !== old.id || item.date !== old.date || item.weight !== old.weight;
      });
      if (weightsChanged) {
        await mutate(current => {
          const weights = mergeWeightsByHealthPriority(current.weights, imported, current.appSettings.healthSourcePriority, Platform.OS);
          const latest = latestPastWeight(weights, localDate());
          const profile = latest ? { ...current.profile, weight: latest.weight } : current.profile;
          return { ...current, weights, profile, goals: latest ? goalsForWeightChange(current, profile) : current.goals };
        });
      }
      const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 90); const first = localDate(cutoff);
      // Automatic sync skips unchanged records by fingerprint. A manual
      // sync forces the full ninety day export as the recovery path.
      const writePart = async (write: () => Promise<void>): Promise<boolean> => {
        try { await write(); return true; } catch (error) {
          const message = error instanceof Error ? error.message : '';
          // A missing write part stops only its own export kind.
          // The other kind and the imports above still finish, and
          // the final message names the missing part.
          if (status.partial && /to write|partly connected|Review permissions/.test(message)) return false;
          throw error;
        }
      };
      // Revalidate the record against the current diary at enqueue time.
      // A deletion/edit after an earlier slow export must not resurrect the old sample.
      for (const log of currentHealthExportRecords(() => dataRef.current.logs, first)) {
        if (turn !== revision.current) return;
        if (!await writePart(() => writeMealToHealth(log, owner, { force: manual }))) break;
      }
      for (const weight of currentHealthExportRecords(() => dataRef.current.weights, first)) {
        if (turn !== revision.current) return;
        if (!await writePart(() => writeWeightToHealth(weight, owner, { force: manual }))) break;
      }
      if (turn === revision.current) {
        setHealthSyncMessage(status.partial
          ? `${manual ? 'Health sync finished for allowed parts. ' : 'Health sync finished automatically for allowed parts. '}${status.message}`
          : manual
            ? `Health sync finished. ${HEALTH_PROVIDER_NAME} controls which health data is shared; missing readings can mean no data or restricted access.`
            : `Health sync finished automatically. ${HEALTH_PROVIDER_NAME} controls which health data is shared; missing readings can mean no data or restricted access.`);
      }
    } catch (err) {
      if (turn === revision.current) setHealthSyncMessage(err instanceof Error ? err.message : `${HEALTH_PROVIDER_NAME} sync could not finish. Try again.`);
      if (manual) throw err;
    }
  }
  useEffect(() => {
    if (!ready || !dataRef.current.profile.onboardingCompleted) return;
    void syncHealthInternal(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, foregroundTick, user?.id, calendarDate, today, data.appSettings.dayCutoffHour]);
  const frequent = useMemo(() => frequentFoods(data.foodHistory), [data.foodHistory]);
  const streak = useMemo(() => calculateStreak(data.logs, today, data.appSettings.dayCutoffHour), [data.logs, today, data.appSettings.dayCutoffHour]);
  const streakMemoRef = useRef<{ logs: AccountData['logs']; today: string; cutoff: number; current: number } | null>(null);
  streakMemoRef.current = { logs: data.logs, today, cutoff: data.appSettings.dayCutoffHour, current: streak.current };
  const dynamicCaloriesEnabled = resolveDynamicCalories(data.profile, data.appSettings);
  const dynamic = useMemo(
    () => dynamicCalorieGoals({ enabled: dynamicCaloriesEnabled, profile: data.profile, baseGoals: data.goals, steps: healthSteps }),
    [dynamicCaloriesEnabled, data.profile, data.goals, healthSteps],
  );
  const goalsForDate = useCallback(
    (date: string) => date === today ? dynamic.goals : data.goals,
    [today, dynamic, data.goals],
  );
  const rawValue: NutritionContext = { ...data, goals: dynamic.goals, baseGoals: data.goals, dynamicExtraCalories: dynamic.extraCalories, dynamicBaselineSteps: dynamic.baselineSteps, dynamicSteps: healthSteps, dynamicCaloriesEnabled, goalsForDate, ready, user, selectedDate, todayDate: today, calendarDate, calendarTimezoneOffset, calendarTimezoneId, authKind: authKindState,
    async addSleep(log) {
      await mutate(current => {
        const sameDay = current.sleepLogs.filter(x => x.date === log.date);
        if (sameDay.length === 1 && diaryValuesEqual({ ...log, id: sameDay[0]!.id }, sameDay[0])) return current;
        return { ...current, sleepLogs: [...current.sleepLogs.filter(x => x.date !== log.date), { ...log, id: sameDay[0]?.id ?? id() }] };
      });
    },
    async addRoutine(name, time) {
      const clean = name.trim();
      if (!clean) throw new Error('Name your routine first.');
      let duplicate = false;
      await mutate(current => {
        duplicate = current.routines.some(routine =>
          routine.name.trim().toLowerCase() === clean.toLowerCase() && (routine.time ?? '') === (time ?? ''));
        return duplicate
          ? current
          : ({ ...current, routines: [...current.routines, { id: id(), name: clean, time, doneDates: [], createdDate: diaryDateFor(new Date(), current.appSettings.dayCutoffHour) }] });
      });
      if (duplicate) throw new Error('That routine is already saved.');
    },
    async toggleRoutine(routineId, date) { await mutate(current => current.routines.some(r => r.id === routineId) ? ({ ...current, routines: current.routines.map(r => r.id === routineId ? { ...r, doneDates: r.doneDates.includes(date) ? r.doneDates.filter(d => d !== date) : [...r.doneDates, date] } : r) }) : current); },
    async deleteRoutine(routineId) { await mutate(current => current.routines.some(r => r.id === routineId) ? ({ ...current, routines: current.routines.filter(r => r.id !== routineId) }) : current); },
    async addMilestone(milestone) { await mutate(current => ({ ...current, milestones: [{ ...milestone, id: id(), likes: 0, comments: [] }, ...current.milestones] })); },
    async toggleMilestoneLike(milestoneId) { await mutate(current => current.milestones.some(m => m.id === milestoneId) ? ({ ...current, milestones: current.milestones.map(m => m.id === milestoneId ? { ...m, liked: !m.liked, likes: Math.max(0, m.likes + (m.liked ? -1 : 1)) } : m) }) : current); },
    async commentMilestone(milestoneId, text) { await mutate(current => current.milestones.some(m => m.id === milestoneId) ? ({ ...current, milestones: current.milestones.map(m => m.id === milestoneId ? { ...m, comments: [...m.comments, text] } : m) }) : current); },
    async addBodyLog(log) {
      parseLocalDate(log.date);
      const fields = [log.bodyFatPct, log.waistCm, log.chestCm, log.armCm, log.thighCm];
      if (fields.every(value => value === undefined)) throw new Error('Add at least one body measurement.');
      if (fields.some(value => value !== undefined && (!Number.isFinite(value) || value <= 0 || value > 300))) throw new Error('Enter measurements as valid numbers.');
      if (log.bodyFatPct !== undefined && (log.bodyFatPct < 5 || log.bodyFatPct > 60)) throw new Error('Body fat should be between 5 and 60 percent.');
      await mutate(current => {
        const sameDay = current.bodyLogs.filter(entry => entry.date === log.date);
        const merged: BodyLog = { id: sameDay[0]?.id ?? id(), date: log.date };
        for (const entry of sameDay) {
          if (entry.bodyFatPct !== undefined) merged.bodyFatPct = entry.bodyFatPct;
          if (entry.waistCm !== undefined) merged.waistCm = entry.waistCm;
          if (entry.chestCm !== undefined) merged.chestCm = entry.chestCm;
          if (entry.armCm !== undefined) merged.armCm = entry.armCm;
          if (entry.thighCm !== undefined) merged.thighCm = entry.thighCm;
        }
        if (log.bodyFatPct !== undefined) merged.bodyFatPct = log.bodyFatPct;
        if (log.waistCm !== undefined) merged.waistCm = log.waistCm;
        if (log.chestCm !== undefined) merged.chestCm = log.chestCm;
        if (log.armCm !== undefined) merged.armCm = log.armCm;
        if (log.thighCm !== undefined) merged.thighCm = log.thighCm;
        // A new body-fat reading also updates the active calculation
        // profile. Persist both in the same optimistic mutation; a
        // delayed second update from Progress used to overwrite a newer
        // setting after the first body log save finally completed.
        const profile = log.bodyFatPct !== undefined && log.bodyFatPct !== current.profile.bodyFatPct
          ? { ...current.profile, bodyFatPct: log.bodyFatPct } : current.profile;
        const goals = profile === current.profile
          ? current.goals : goalsForProfilePatch(current, profile, { bodyFatPct: log.bodyFatPct });
        if (sameDay.length === 1 && diaryValuesEqual(merged, sameDay[0])) {
          return profile === current.profile ? current : { ...current, profile, goals };
        }
        let placed = false;
        const bodyLogs = current.bodyLogs.flatMap(entry => {
          if (entry.date !== log.date) return [entry];
          if (placed) return [];
          placed = true;
          return [merged];
        });
        return { ...current, bodyLogs: placed ? bodyLogs : [...bodyLogs, merged], profile, goals };
      });
    },
    async addBiomarker(log) { await mutate(current => ({ ...current, biomarkers: [...current.biomarkers, { ...log, id: id() }] })); },
    async addProgressPhoto(photo) { await mutate(current => ({ ...current, progressPhotos: [...current.progressPhotos, { ...photo, id: id() }] })); },
    async updateAppSettings(patch) {
      if (ready && diaryLoadedRef.current && !diaryBlockedRef.current
        && Object.entries(patch).every(([key, value]) => diaryValuesEqual(dataRef.current.appSettings[key as keyof AppSettingsState], value))) return;
      const result = await mutate(current => Object.entries(patch).every(([key, value]) => diaryValuesEqual(current.appSettings[key as keyof AppSettingsState], value))
        ? current
        : ({ ...current, appSettings: { ...current.appSettings, ...patch } }));
      // A delayed write by A must not reconfigure the device for B.
      if (!currentMutation(result)) return;
      const settings = dataRef.current.appSettings;
      setSoundSettings(settings.soundEffects, settings.soundVolume);
      if ('wakingTime' in patch || 'sleepingTime' in patch || 'reminderFrequency' in patch) {
        // Reschedule from the device opt-in, not the saved flag: the two can
        // disagree after a permission change, and the old times must not
        // survive a waking time or frequency change.
        await rescheduleReminders(userRef.current?.id, settings).catch(() => undefined);
      }
    },
    async updateProfile(patch) { await mutate(current => { const profile = normalizeGenderProfile(migrateProfileAvatar({ ...current.profile, ...patch })); const invalidTarget = customNutritionTargetError(profile); if (invalidTarget) throw new RangeError(invalidTarget); const goals = goalsForProfilePatch(current, profile, patch); const appSettings = patch.dynamicCalories !== undefined && current.appSettings.dynamicCalories !== patch.dynamicCalories ? { ...current.appSettings, dynamicCalories: patch.dynamicCalories } : current.appSettings; return diaryValuesEqual(profile, current.profile) && diaryValuesEqual(goals, current.goals) && appSettings === current.appSettings ? current : { ...current, profile, goals, appSettings }; }); },
    async uploadMealPhoto(imageBase64) {
      if (authKind.current !== 'oracle') return null;
      const owner = userRef.current?.id;
      const turn = revision.current;
      const assertCurrent = () => {
        if (!owner || authKind.current !== 'oracle' || userRef.current?.id !== owner || revision.current !== turn) throw new Error('Your account changed. Please try again.');
      };
      assertCurrent();
      const token = owner && accountSessionRef.current?.owner === owner ? accountSessionRef.current.token : null;
      assertCurrent();
      if (!token) throw new Error('Your account could not be verified. Please try again.');
      const photoId = await oracleUploadPhoto(imageBase64, token);
      assertCurrent();
      // The phone already has these bytes. Seed the disk cache so the
      // meal or progress photo never downloads straight back.
      try {
        seedCachedPrivatePhoto(photoId, { bytes: base64ToBytes(stripJpegMetadataBase64(imageBase64)), mimeType: 'image/jpeg' }, owner);
      } catch { /* The photo still downloads once on first open. */ }
      return photoId;
    },
    async weeklyReportEmail(expectedOwner) {
      const token = await weeklyReportSession(expectedOwner);
      return oracleWeeklyReportPreference(token);
    },
    async setWeeklyReportEmail(enabled, expectedOwner) {
      const token = await weeklyReportSession(expectedOwner);
      return oracleSetWeeklyReportPreference(enabled, token);
    },
    async deleteAccount() {
      if (authVerificationRef.current) throw new Error('Sign in is still finishing. Please try again.');
      if (authKind.current !== 'oracle' || !userRef.current) throw new Error('Account deletion is available for your Oakawol email account.');
      const owner = userRef.current.id;
      const turn = revision.current;
      const token = accountSessionRef.current?.owner === owner ? accountSessionRef.current.token : null;
      const current = () => currentMutation({ owner, turn });
      if (!token) throw new Error('Your account could not be verified. Please try again.');
      cancelOracleSync();
      await unregisterChatNotifications(token).catch(() => undefined);
      if (!current() || await oracleSessionToken() !== token || !current() || authVerificationRef.current) throw new Error('Your account changed. Please try again.');
      await oracleDeleteAccount(token);
      // The remote account deletion affected only this pinned session.
      // Do not clear global state or transition a newer account to guest.
      const deleteTurn = current() ? ++revision.current : null;
      if (deleteTurn !== null) {
        lastPersistedRef.current = null;
        accountSessionRef.current = null;
        diaryBaseKnownRef.current = false;
        diaryBlockedRef.current = 'This account has been deleted.';
        cancelOracleSync();
      }
      const matchesDeletion = () => deleteTurn !== null && revision.current === deleteTurn && userRef.current?.id === owner && !authVerificationRef.current;
      const stillSignedOutAccount = async () => matchesDeletion() && await oracleSessionToken() === null && matchesDeletion();
      // These caches are strictly owner-scoped and must be cleared even
      // when a different account signed in during the confirmed deletion.
      clearAvatarCache(owner);
      clearHealthSyncCaches(owner);
      await flushHealthSyncPersists().catch(() => undefined);
      clearChatMediaCache(owner);
      clearPrivatePhotoCache(owner);
      // The room cache holds secret rooms and their messages.
      // Account deletion clears it for this account only, so no
      // secret chat stays on the phone after the account is gone.
      await clearRoomCache(owner).catch(() => undefined);
      // Queued secret messages and pending unsends and video
      // uploads live outside the room cache with their files.
      // Corrected barcode entries are this account food data
      // inside a shared cache. All of them clear here too.
      await import('./lib/roomOfflineQueue').then(module => module.clearRoomQueueForAccount(owner)).catch(() => undefined);
      await import('./lib/videoUploadQueue').then(module => module.clearVideoUploadsForAccount(owner)).catch(() => undefined);
      await import('./services/openFoodFacts').then(module => module.clearCorrectedBarcodeFoods(owner)).catch(() => undefined);
      void import('./services/homeGreetingSession').then(module => module.clearHomeGreetingAccount(owner)).catch(() => undefined);
      // Remove this account device only records too. Phone and
      // date of birth and reminder and health opt ins and coach
      // voice and chat wallpaper and health export fingerprints
      // and weekly report feedback and companion seen lines and
      // the coach chat theme all belong to this account alone.
      const scope = sha256(owner).slice(0, 24);
      if (await stillSignedOutAccount()) await clearAllScannerSettings().catch(() => undefined);
      await import('./services/backgroundSteps').then(module => module.deleteBackgroundStepsData(owner)).catch(() => undefined);
      // Goal celebration seen days and step milestone seen days
      // carry the account id in a key prefix with one key per
      // day. Scan for that exact prefix so every day goes and
      // no other account day is touched.
      const storedKeys = await AsyncStorage.getAllKeys().catch(() => [] as string[]);
      const dayKeys = storedKeys.filter(key =>
        key.startsWith(`oakawol.phase1.goalCelebrations.${owner}.`)
        || key.startsWith(`@oakawol/step-milestones/${owner}/`));
      // Barrier on the coalescing persist queue so any pending diary or
      // ancestor writes (and their ready dirty-flag writes) settle or are
      // superseded before deleting the account's storage keys.
      await Promise.allSettled([
        persistQueue.enqueueTask(accountKey(owner), async () => {}),
        persistQueue.enqueueTask(ancestorKey(owner), async () => {}),
      ]);
      // A new login can finish while waiting for those writes. Resolve the
      // guest claim and recheck the signed-out session after the barrier,
      // with a synchronous owner/turn check at the destructive boundary.
      const claimedBy = await AsyncStorage.getItem(GUEST_CLAIMED_KEY).catch(() => null);
      const guestBelongsToOwner = claimedBy === owner;
      const stillCurrent = await stillSignedOutAccount() && matchesDeletion();
      await AsyncStorage.multiRemove([
        accountKey(owner), dirtyKey(owner), ancestorKey(owner), ancestorMetaKey(owner), corruptBackupKey(accountKey(owner)),
        ...(stillCurrent ? [LAST_ORACLE_USER_KEY] : []),
        onboardingDraftKey(owner),
        ...(stillCurrent && guestBelongsToOwner ? [corruptBackupKey(GUEST_KEY), GUEST_KEY, GUEST_DRAFT_KEY, personalInfoKey()] : []),
        personalInfoKey(owner),
        `@reshape/reminders/${scope}/v1`, `@oakawol/reminder-prompt/${scope}/v1`,
        `@reshape/apple-health/${scope}/v1`, `@reshape/apple-health/${scope}/pending-meal-deletes/v1`,
        `@reshape/health-connect/${scope}/v1`, `@reshape/health-connect/${scope}/pending-meal-deletes/v1`,
        `@reshape/health-weight-tombstones/${scope}/v1`,
        `@reshape/health-exported/${scope}/v1`,
        `oakawol.weeklyReport.feedback.v2.${scope}`, ...(stillCurrent ? ['oakawol.weeklyReport.feedback.v1'] : []),
        companionSeenKey(owner),
        `oakawol.aiChatTheme.${owner}`,
        `oakawol.coachVoice.v1.${scope}`, `reshape.chatWallpaper.${owner}`,
        ...dayKeys,
      ]).catch(() => undefined);
      if (guestBelongsToOwner && await stillSignedOutAccount()) await AsyncStorage.removeItem(GUEST_CLAIMED_KEY).catch(() => undefined);
      if (await stillSignedOutAccount()) {
        clearWidgetSnapshot();
        await loadGuestAccount();
      }
    },
    healthSyncMessage, runWeeklyCoach,
    async addWater(amountMl, date = selectedDate) {
      parseLocalDate(date);
      if (!Number.isInteger(amountMl) || amountMl < 1 || amountMl > 5000) throw new Error('Enter between 1 and 5,000 ml.');
      const entry: WaterLog = { id: id(), date, amountMl, createdAt: new Date().toISOString() };
      const result = await mutate(current => ({ ...current, waterLogs: [...current.waterLogs, entry] }));
      if (!result) throw new Error('Your water could not be saved. Please try again.');
      void hapticRingTick();
      void playPopSound();
      return entry;
    },
    async deleteWater(entryId) {
      const result = await mutate(current => current.waterLogs.some(entry => entry.id === entryId)
        ? ({ ...current, waterLogs: current.waterLogs.filter(entry => entry.id !== entryId) })
        : current);
      if (result && result.before !== result.next) void hapticRingTick();
    },
    async syncHealth() { await syncHealthInternal(true); },
    async refreshData() { await refreshDataInternal(); },
    recentFoods: data.foodHistory, frequentFoods: frequent, streak,
    setSelectedDate: date => { parseLocalDate(date); setSelectedDate(date); }, syncStatus, error, dismissError: () => setError(null), mealAddStatus, dismissMealAddStatus: () => setMealAddStatus(null),
    async addFood(rawFood, meal, date = selectedDate, options) {
      parseLocalDate(date);
      // Direct adds and voice cards bypass the confirm preview, so the
      // store runs the same physical check. Impossible optional
      // nutrients become unknown and impossible core macros throw.
      const food = checkedFoodNutrition(rawFood);
      // Caps scale with the known serving weight, so an honest 5 kg
      // pack can be logged. Unknown weight keeps the old caps.
      const caps = estimateCapsForGrams(food.servingGrams);
      if (!food.name.trim() || food.name.length > 300 || !food.serving.trim() || food.serving.length > 500 || !Object.values(food.macros).every(v => Number.isFinite(v) && v >= 0) || food.macros.calories > caps.calories || Math.max(food.macros.protein,food.macros.carbs,food.macros.fat) > caps.macro ||
          !['breakfast','lunch','dinner','snack'].includes(meal)) throw new Error('Enter a food name and valid nutrition values.');
      const now = Date.now();
      const fingerprint = mealAddFingerprint(food, meal, date);
      const recent = recentMealAddsRef.current.get(fingerprint);
      if (recent && isDuplicateMealAdd(recent, fingerprint, now)) {
        void hapticStrongSelection();
        if (options?.waitForSave) await recent.pending;
        return recent.log;
      }
      const snapshot = foodSnapshot(food);
      const log: FoodLog = { ...snapshot, id: id(), date, meal, createdAt: new Date(now).toISOString() };
      const owner = userRef.current?.id;
      const turn = revision.current;
      const wasCompletedDay = dataRef.current.completedDays.includes(date);
      // Snapshot the day before the optimistic add. If the save
      // fails, the rollback compares against this exact food list
      // and the reopen version below, so only a day nobody touched
      // after this add is marked complete again.
      const dayLogsBefore: FoodLog[] = [];
      if (wasCompletedDay) {
        for (const entry of dataRef.current.logs) {
          if (entry.date !== date) continue;
          dayLogsBefore.push({
            ...entry,
            macros: { ...entry.macros },
            ...(entry.micronutrients ? { micronutrients: { ...entry.micronutrients } } : {}),
            ...(entry.ingredients ? { ingredients: entry.ingredients.map(item => ({ ...item })) } : {}),
          });
        }
      }
      void hapticStrongSelection();
      setMealAddStatus(makeMealAddStatus('saving', log.id, meal, date, log.name, now));
      // mutate applies the next diary synchronously. Only storage waits here.
      const pending = mutate(current => ({ ...current, logs: [...current.logs, log], foodHistory: recordFoodHistory(current.foodHistory, log, log.createdAt), ...withCompletedDayState(current, date, false) }));
      // mutate applies in the tap frame, so the reopen version this
      // add wrote is already the current state here.
      const reopenedVersion = wasCompletedDay
        ? dataRef.current.completedDayStates?.find(entry => entry.date === date)?.version ?? null
        : null;
      recentMealAddsRef.current.set(fingerprint, { fingerprint, logId: log.id, log, at: now, pending });
      for (const [key, entry] of recentMealAddsRef.current) {
        if (now - entry.at > 10_000) recentMealAddsRef.current.delete(key);
      }
      const backgroundSave = pending.then(result => {
        if (!result) throw new Error('Your food could not be saved. Please try again.');
        if (!currentMutation(result)) return result;
        mealAddLocalSavedRef.current.add(log.id);
        uploadFeedback(result.before, result.next, date);
        void healthWrite(() => writeMealToHealth(log, owner), owner);
        if (turn === revision.current && mealAddStatusRef.current?.logId === log.id) {
          if (!owner || syncStatusRef.current === 'synced') {
            setMealAddStatus(makeMealAddStatus('saved', log.id, meal, date, log.name));
          } else if (syncStatusRef.current === 'error') {
            setMealAddStatus(makeMealAddStatus('offline', log.id, meal, date, log.name));
          }
        }
        return result;
      }).catch(async () => {
        // A rejected device write may settle after sign-out or after a
        // newer add reused the same food/meal/date deduplication key.
        if (!currentMutation({ owner, turn })) throw new Error('Could not save food in the previous session.');
        if (recentMealAddsRef.current.get(fingerprint)?.logId === log.id) {
          recentMealAddsRef.current.delete(fingerprint);
        }
        mealAddLocalSavedRef.current.delete(log.id);
        failedMealRollbacksRef.current.set(log.id, { owner, turn, rollback: { logId: log.id, historyKey: snapshot.id, date, wasCompletedDay, dayLogsBefore, reopenedVersion } });
        const rollback = mutationQueue.current.catch(() => undefined).then(async () => {
          if (turn !== revision.current) return;
          const rolledBack = withoutFailedMeals(dataRef.current, owner, turn);
          if (rolledBack === dataRef.current) return;
          apply(rolledBack);
          // Register the rollback in the same turn as its optimistic
          // apply, just like mutate(). Waiting for the dirty-marker
          // write first lets a newer edit (or account-deletion barrier)
          // enqueue ahead of this older snapshot and then be overwritten.
          const dirtyWrite = owner
            ? AsyncStorage.setItem(dirtyKey(owner), String(Date.now())).catch(() => undefined)
            : undefined;
          const persistedRollback = await persist(rolledBack, owner ? accountKey(owner) : GUEST_KEY, dirtyWrite).then(() => true, () => false);
          if (persistedRollback) recordLastPersisted(owner, turn, rolledBack);
          if (owner && turn === revision.current) scheduleOracleSync(rolledBack);
        });
        mutationQueue.current = rollback;
        await rollback.catch(() => undefined);
        if (turn !== revision.current) throw new Error('Could not save. Food removed. Totals restored.');
        if (mealAddStatusRef.current?.logId === log.id) {
          setMealAddStatus(makeMealAddStatus('failed', log.id, meal, date, log.name));
        }
        setError('Could not save. Food removed. Totals restored.');
        setSyncStatus('error');
        throw new Error('Could not save. Food removed. Totals restored.');
      });
      recentMealAddsRef.current.set(fingerprint, { fingerprint, logId: log.id, log, at: now, pending: backgroundSave });
      if (options?.waitForSave) await backgroundSave;
      else void backgroundSave.catch(() => undefined);
      return log;
    },
    async attachGeneratedFoodImage(logId, key) {
      const target = dataRef.current.logs.find(log => log.id === logId);
      if (!target || target.photoId || target.image) return;
      if (!target.generatedImagePending && (key === null || target.generatedSpriteKey === key)) return;
      await mutate(current => {
        let logsChanged = false;
        let historyChanged = false;
        let savedChanged = false;
        const logs = current.logs.map(log => {
          if (log.id !== logId || log.photoId || log.image) return log;
          const generatedSpriteKey = key ?? log.generatedSpriteKey;
          if (log.generatedSpriteKey === generatedSpriteKey && !log.generatedImagePending) return log;
          logsChanged = true;
          return { ...log, generatedSpriteKey, generatedImagePending: false };
        });
        const historyId = foodSnapshot(target).id;
        const foodHistory = current.foodHistory.map(entry => {
          if (entry.id !== historyId || entry.photoId || entry.image || !sameGeneratedFoodIdentity(entry, target)) return entry;
          const generatedSpriteKey = key ?? entry.generatedSpriteKey;
          if (entry.generatedSpriteKey === generatedSpriteKey && !entry.generatedImagePending) return entry;
          historyChanged = true;
          return { ...entry, generatedSpriteKey, generatedImagePending: false };
        });
        const savedFoods = current.savedFoods.map(routine => {
          let routineChanged = false;
          const foods = routine.foods.map(food => {
            if (!sameGeneratedFoodIdentity(food, target) || food.photoId || food.image) return food;
            const generatedSpriteKey = key ?? food.generatedSpriteKey;
            if (food.generatedSpriteKey === generatedSpriteKey && !food.generatedImagePending) return food;
            routineChanged = true;
            savedChanged = true;
            return { ...food, generatedSpriteKey, generatedImagePending: false };
          });
          return routineChanged ? { ...routine, foods } : routine;
        });
        return logsChanged || historyChanged || savedChanged
          ? { ...current, logs: logsChanged ? logs : current.logs, foodHistory: historyChanged ? foodHistory : current.foodHistory, savedFoods: savedChanged ? savedFoods : current.savedFoods }
          : current;
      });
    },
    async deleteFood(logId) {
      const deleteSession = { owner: userRef.current?.id, turn: revision.current };
      const pending = mutate(current => {
        const deleted = current.logs.find(log => log.id === logId);
        if (!deleted) return current;
        const logs = current.logs.filter(log => log.id !== logId);
        const used = new Set<string>();
        logs.forEach(log => { if (log.photoId) used.add(log.photoId); });
        current.savedFoods.forEach(r => r.foods.forEach(f => { if (f.photoId) used.add(f.photoId); }));
        let historyChanged = false;
        const foodHistory = current.foodHistory.map(entry => {
          if (!entry.photoId || used.has(entry.photoId)) return entry;
          historyChanged = true;
          return { ...entry, photoId: undefined };
        });
        return {
          ...current,
          logs,
          foodHistory: historyChanged ? foodHistory : current.foodHistory,
          ...withCompletedDayState(current, deleted.date, false),
        };
      });
      const clearedAdds = [...recentMealAddsRef.current.entries()].filter(([, entry]) => entry.logId === logId);
      clearedAdds.forEach(([fingerprint]) => recentMealAddsRef.current.delete(fingerprint));
      const wasLocalSaved = mealAddLocalSavedRef.current.delete(logId);
      const clearedStatus = mealAddStatusRef.current?.logId === logId ? mealAddStatusRef.current : null;
      if (clearedStatus) setMealAddStatus(null);
      let result;
      try {
        result = await pending;
      } catch (error) {
        if (currentMutation(deleteSession) && dataRef.current.logs.some(log => log.id === logId)) {
          clearedAdds.forEach(([fingerprint, entry]) => {
            if (!recentMealAddsRef.current.has(fingerprint)) recentMealAddsRef.current.set(fingerprint, entry);
          });
          if (wasLocalSaved) mealAddLocalSavedRef.current.add(logId);
          if (clearedStatus && !mealAddStatusRef.current) setMealAddStatus(clearedStatus);
        }
        throw error;
      }
      if (result && currentMutation(result) && result.before !== result.next) {
        cleanupOrphanPhotos(result.before, result.next, result.owner, result.turn);
        void hapticDelete();
        const owner = result.owner;
        void healthWrite(() => removeMealFromHealth(logId, owner), owner);
      }
    },
    async saveRoutine(name, rawFoods, meal) {
      if (rawFoods.length > 30 || !['breakfast','lunch','dinner','snack'].includes(meal)) throw new Error('Choose a meal and include up to 30 foods.');
      const foods = rawFoods.map(food => checkedFoodNutrition(food));
      combineFoods(name, foods);
      const stamp = new Date().toISOString();
      const snapshots = foods.map(foodSnapshot);
      const identity = snapshots.map(food => food.id).join('|');
      await mutate(current => {
        // Saving the same meal again refreshes the one Saved entry instead
        // of stacking duplicates that unlike and remove cannot fully clear.
        const existing = current.savedFoods.find(routine =>
          routine.name === name.trim() && routine.foods.length === snapshots.length &&
          routine.foods.every((food, index) => {
            try { return foodHistoryKey(food) === snapshots[index]!.id; } catch { return false; }
          }) && identity.length > 0);
        if (existing && existing === current.savedFoods[0] && existing.meal === meal && diaryValuesEqual(existing.foods, snapshots)) return current;
        const routine: SavedFood = {
          id: existing?.id ?? id(), name: name.trim(), foods: snapshots, meal,
          createdAt: existing?.createdAt ?? stamp, updatedAt: stamp,
        };
        return { ...current, savedFoods: [routine, ...current.savedFoods.filter(item => item.id !== routine.id)] };
      });
    },
    async removeSavedFood(routineId) {
      const result = await mutate(current => current.savedFoods.some(food => food.id === routineId)
        ? ({ ...current, savedFoods: current.savedFoods.filter(food => food.id !== routineId) })
        : current);
      if (result && currentMutation(result) && result.before !== result.next) { cleanupOrphanPhotos(result.before, result.next, result.owner, result.turn); void hapticDelete(); }
    },
    async addSavedFood(routineId: string, dateOrOptions: string | AddSavedFoodOptions = selectedDate, maybeOptions?: AddSavedFoodOptions) {
      const date = typeof dateOrOptions === 'string' ? dateOrOptions : selectedDate;
      const options = typeof dateOrOptions === 'string' ? maybeOptions : dateOrOptions;
      const routine = dataRef.current.savedFoods.find(food => food.id === routineId);
      if (!routine) throw new Error('This routine is no longer saved.');
      if (routine.foods.some(food => food.needsPackWeight)) throw new Error('Check the pack weight from the back label before adding this routine.');
      const meal = options?.meal ?? routine.meal;
      if (!['breakfast','lunch','dinner','snack'].includes(meal)) throw new Error('Choose a meal for this saved food.');
      return rawValue.addFood(combineFoods(routine.name, routine.foods.map(food => checkedFoodNutrition(food))), meal, date, { waitForSave: options?.waitForSave ?? true });
    },
    async updateFoodLog(logId, patch) {
      let updated: FoodLog | undefined;
      const result = await mutate(current => {
        const existing = current.logs.find(log => log.id === logId);
        if (!existing) throw new Error('This food entry is no longer in your diary.');
        const merged = mergeFoodLogUpdate(existing, patch);
        // An edit that changes nutrition runs the physical check. A
        // photo or name only edit of an older entry is not blocked by
        // numbers it did not touch.
        const nutritionChanged = merged.macros.calories !== existing.macros.calories
          || merged.macros.protein !== existing.macros.protein
          || merged.macros.carbs !== existing.macros.carbs
          || merged.macros.fat !== existing.macros.fat
          || merged.fiber !== existing.fiber || merged.sugar !== existing.sugar
          || merged.saturatedFat !== existing.saturatedFat
          || merged.sodiumMg !== existing.sodiumMg
          || merged.transFat !== existing.transFat || merged.addedSugar !== existing.addedSugar
          || merged.servingGrams !== existing.servingGrams
          || merged.micronutrients?.fiber_g !== existing.micronutrients?.fiber_g
          || merged.micronutrients?.sugar_g !== existing.micronutrients?.sugar_g
          || merged.micronutrients?.saturated_fat_g !== existing.micronutrients?.saturated_fat_g
          || merged.micronutrients?.sodium_mg !== existing.micronutrients?.sodium_mg
          || merged.micronutrients?.trans_fat_g !== existing.micronutrients?.trans_fat_g
          || merged.micronutrients?.added_sugar_g !== existing.micronutrients?.added_sugar_g;
        updated = nutritionChanged ? checkedFoodNutrition(merged) : merged;
        // A no change edit is not a diary change, so a completed day
        // stays completed. Only a real edit reopens the day below.
        if (diaryValuesEqual(updated, existing)) return current;
        const logs = current.logs.map(log => log.id === logId ? updated! : log);
        return {
          ...current,
          logs,
          foodHistory: updateFoodHistoryForEdit(current.foodHistory, existing, updated, logs),
          ...withCompletedDayState(current, existing.date, false),
        };
      });
      if (!result || !updated) throw new Error('Your food could not be updated. Please try again.');
      if (currentMutation(result) && result.before !== result.next) {
        cleanupOrphanPhotos(result.before, result.next, result.owner, result.turn);
        const owner = result.owner;
        void healthWrite(() => writeMealToHealth(updated!, owner), owner);
      }
      return updated;
    },
    async completeOnboarding(profile, options) {
      // Reviewing onboarding must not wipe custom protein, fiber and water
      // goals or the journey start weight that the form never shows.
      // Only the explicit new journey mode, or finishing setup for the
      // first time, resets start weight and journey start date to today.
      // A simple review after setup keeps the old journey values.
      const defined = Object.fromEntries(Object.entries(profile).filter(([, value]) => value !== undefined));
      const diaryToday = diaryDateFor(new Date(), dataRef.current.appSettings.dayCutoffHour);
      const explicitStart = shouldResetJourneyStart(options?.newJourney ? 'new' : 'review', dataRef.current.profile.onboardingCompleted ?? false);
      const nextProfile = migrateProfileAvatar({ ...dataRef.current.profile, ...defined,
        startWeight: explicitStart ? profile.weight : dataRef.current.profile.startWeight ?? profile.weight,
        journeyStartDate: explicitStart ? diaryToday : dataRef.current.profile.journeyStartDate ?? diaryToday,
        profilePhotoUpdatedAt: dataRef.current.profile.profilePhotoUpdatedAt, profilePhotoDataUri: dataRef.current.profile.profilePhotoDataUri, displayName: profile.displayName.trim() || 'You', onboardingCompleted: true });
      const goals = calculateDailyTargets(nextProfile);
      const weight: WeightLog = { id: dataRef.current.weights.find(entry => entry.date === diaryToday)?.id ?? id(), date: diaryToday, weight: profile.weight };
      await mutate(current => {
        const weights = [...current.weights.filter(entry => entry.date !== diaryToday), weight].sort((a, b) => a.date.localeCompare(b.date));
        return diaryValuesEqual(nextProfile, current.profile) && diaryValuesEqual(goals, current.goals) && diaryValuesEqual(weights, current.weights)
          ? current
          : { ...current, profile: nextProfile, goals, weights };
      });
    },
    async setDayComplete(date, complete) {
      parseLocalDate(date);
      if (date >= diaryDateFor(new Date(), dataRef.current.appSettings.dayCutoffHour)) throw new Error('Only past days can be confirmed complete.');
      if (complete && !dataRef.current.logs.some(log => log.date === date)) throw new Error('Log your full day of food before confirming it.');
      await mutate(current => current.completedDays.includes(date) === complete ? current : ({ ...current, ...withCompletedDayState(current, date, complete) }));
    },
    async addWeight(weight, date = today) {
      parseLocalDate(date);
      if (date > localDate()) throw new Error('Weight cannot be logged for a future day.');
      if (!Number.isFinite(weight) || weight < 30 || weight > 400) throw new Error('Enter a weight between 30 and 400 kg.');
      const log: WeightLog = { id: dataRef.current.weights.find(w => w.date === date)?.id ?? id(), date, weight };
      const result = await mutate(current => { const weights = [...current.weights.filter(w => w.date !== date), log].sort((a,b) => a.date.localeCompare(b.date)); const latest = latestPastWeight(weights, localDate()); const profile = latest ? { ...current.profile, weight: latest.weight } : current.profile; const goals = latest ? goalsForWeightChange(current, profile) : current.goals; return diaryValuesEqual(weights, current.weights) && diaryValuesEqual(profile, current.profile) && diaryValuesEqual(goals, current.goals) ? current : { ...current, weights, profile, goals }; });
      if (!result) throw new Error('Your weight could not be saved. Please try again.');
      if (currentMutation(result) && result.before !== result.next) { const owner = result.owner; void healthWrite(() => writeWeightToHealth(log, owner), owner); }
      return log;
    },
    async deleteWeight(date = today) {
      parseLocalDate(date);
      const deleted = dataRef.current.weights.find(w => w.date === date);
      if (!deleted) return;
      const result = await mutate(current => {
        if (!current.weights.some(w => w.date === date)) return current;
        const weights = current.weights.filter(w => w.date !== date);
        const latest = latestPastWeight(weights, localDate());
        const restored = latest?.weight ?? (isValidWeightKg(current.profile.startWeight) ? current.profile.startWeight : undefined);
        const profile = restored !== undefined ? { ...current.profile, weight: restored } : current.profile;
        const goals = restored !== undefined ? goalsForWeightChange(current, profile) : current.goals;
        return diaryValuesEqual(weights, current.weights) && diaryValuesEqual(profile, current.profile) && diaryValuesEqual(goals, current.goals) ? current : { ...current, weights, profile, goals };
      });
      if (result && currentMutation(result) && result.before !== result.next) {
        const owner = result.owner;
        void healthWrite(() => removeWeightFromHealth(date, deleted.weight, owner), owner);
      }
    },
    async updateGoals(goals, profile?: Profile) {
      const numeric = [goals.calories, goals.protein, goals.carbs, goals.fat, goals.fiber, goals.waterMl]
        .filter(value => value !== undefined);
      if (!numeric.every(v => Number.isFinite(v) && (v as number) > 0)) throw new Error('Daily goals must be positive numbers.');
      await mutate(current => {
        let nextGoals: Goals;
        let nextProfile = current.profile;
        if (!profile) {
          nextGoals = { ...goals, manualGoals: true };
        } else if (goalsLookCustom(current)) {
          const patch: Partial<Profile> = {};
          for (const key of Object.keys(profile) as (keyof Profile)[]) {
            if (profile[key] !== current.profile[key]) {
              (patch as Record<string, unknown>)[key] = profile[key];
            }
          }
          const explicitChanged = explicitGoalKeys.some(key => key in patch);
          nextProfile = profile;
          nextGoals = explicitChanged ? { ...goals, manualGoals: undefined } : goalsForProfilePatch(current, profile, patch);
        } else {
          nextProfile = profile;
          nextGoals = { ...goals, manualGoals: undefined };
        }
        return diaryValuesEqual(nextGoals, current.goals) && diaryValuesEqual(nextProfile, current.profile)
          ? current
          : { ...current, goals: nextGoals, profile: nextProfile };
      });
    },
    async resetDemo() { if (userRef.current) throw new Error('Sign out to reset the sample diary.'); await mutate(() => createDemo()); },
    async requestOtp(email) { await requestEmailOtp(email); },
    async verifyOtp(email, code) {
      if (authVerificationRef.current) throw new Error('Sign in is already finishing. Please wait.');
      authVerificationRef.current = true;
      try {
        const previousOwner = userRef.current?.id ?? null;
        const oracleUser = await verifyEmailOtp(email, code);
        revision.current += 1;
        accountSessionRef.current = null;
        cancelOracleSync();
        if (previousOwner !== oracleUser.id) {
          await clearAllScannerSettings().catch(() => undefined);
          // Account switch clears the previous account room cache,
          // secret rooms included, even when Social never mounted
          // under the old account in this process.
          if (previousOwner) await clearRoomCache(previousOwner).catch(() => undefined);
        }
        await loadOracleAccount(oracleUser);
      } finally {
        authVerificationRef.current = false;
      }
    },
    async signOut() {
      if (authVerificationRef.current) throw new Error('Sign in is still finishing. Please try again.');
      const owner = userRef.current?.id;
      const turn = revision.current;
      const kind = authKind.current;
      const current = () => currentMutation({ owner, turn });
      const verified = accountSessionRef.current;
      const token = kind === 'oracle' ? await oracleSessionToken() : null;
      if (!current() || authVerificationRef.current) return;
      // A cached offline account may not have a verified token yet.
      // Allow local sign-out, but do not send logout or unregister to
      // an unverified server account.
      const verifiedToken = verified && verified.owner === owner ? verified.token : null;
      if (verifiedToken && token !== verifiedToken) throw new Error('Your account changed. Please try again.');
      cancelOracleSync();
      if (kind === 'oracle') {
        if (verifiedToken) await unregisterChatNotifications(verifiedToken).catch(() => undefined);
        if (!current() || authVerificationRef.current) return;
        await oracleLogout(token, !verifiedToken);
      }
      const stillSignedOutAccount = async () => current() && !authVerificationRef.current && (kind !== 'oracle' || await oracleSessionToken() === null) && current() && !authVerificationRef.current;
      if (!await stillSignedOutAccount()) return;
      // Widget nutrition clears before the guest account loads.
      clearWidgetSnapshot();
      await clearAllScannerSettings().catch(() => undefined);
      if (!await stillSignedOutAccount()) return;
      if (owner) {
        clearAvatarCache(owner);
        clearChatMediaCache(owner);
        clearPrivatePhotoCache(owner);
        // Logout clears this account room cache, secret rooms
        // and messages included. Other accounts keep theirs.
        await clearRoomCache(owner).catch(() => undefined);
      }
      if (!await stillSignedOutAccount()) return;
      await AsyncStorage.removeItem(LAST_ORACLE_USER_KEY).catch(() => undefined);
      if (await stillSignedOutAccount()) await loadGuestAccount();
    },
  };
  const dataValue = useMemo<NutritionData>(() => ({
    ...data,
    goals: dynamic.goals,
    baseGoals: data.goals,
    dynamicExtraCalories: dynamic.extraCalories,
    dynamicBaselineSteps: dynamic.baselineSteps,
    dynamicSteps: healthSteps,
    dynamicCaloriesEnabled,
    goalsForDate,
    recentFoods: data.foodHistory,
    frequentFoods: frequent,
    streak,
  }), [data, dynamic, healthSteps, dynamicCaloriesEnabled, goalsForDate, frequent, streak]);
  const sessionValue = useMemo<NutritionSession>(() => ({
    ready, selectedDate, todayDate: today, calendarDate, calendarTimezoneOffset, calendarTimezoneId, user, syncStatus, error, healthSyncMessage, authKind: authKindState,
  }), [ready, selectedDate, today, calendarDate, calendarTimezoneOffset, calendarTimezoneId, user, syncStatus, error, healthSyncMessage, authKindState]);
  const mealStatusValue = useMemo<NutritionMealStatus>(() => ({ mealAddStatus }), [mealAddStatus]);
  const actionsRef = useRef<NutritionActions | null>(null);
  actionsRef.current = Object.fromEntries(
    ACTION_KEYS.map(key => [key, rawValue[key]]),
  ) as NutritionActions;
  const stableActions = useMemo<NutritionActions>(() => Object.fromEntries(
    ACTION_KEYS.map(key => [key, (...args: unknown[]) =>
      (actionsRef.current![key] as (...inner: unknown[]) => unknown)(...args)]),
  ) as NutritionActions, []);
  const value = useMemo<NutritionContext>(() => ({
    ...dataValue, ...sessionValue, ...mealStatusValue, ...stableActions,
  }), [dataValue, sessionValue, mealStatusValue, stableActions]);
  const storeRef = useRef<NutritionStore | null>(null);
  if (!storeRef.current) storeRef.current = { value: null, listeners: new Set() };
  const store = storeRef.current;
  useLayoutEffect(() => {
    if (store.value === value) return;
    store.value = value;
    for (const listener of [...store.listeners]) listener();
  }, [store, value]);
  if (!store.value) store.value = value;
  return (
    <DataContext.Provider value={dataValue}>
      <SessionContext.Provider value={sessionValue}>
        <MealStatusContext.Provider value={mealStatusValue}>
          <ActionsContext.Provider value={stableActions}>
            <Context.Provider value={value}>
              <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
            </Context.Provider>
          </ActionsContext.Provider>
        </MealStatusContext.Provider>
      </SessionContext.Provider>
    </DataContext.Provider>
  );
}
export function useNutrition(): NutritionContext {
  const value = useContext(Context); if (!value) throw new Error('useNutrition must be used inside NutritionProvider'); return value;
}
export function useNutritionData(): NutritionData {
  const value = useContext(DataContext); if (!value) throw new Error('useNutritionData must be used inside NutritionProvider'); return value;
}
export function useNutritionSession(): NutritionSession {
  const value = useContext(SessionContext); if (!value) throw new Error('useNutritionSession must be used inside NutritionProvider'); return value;
}
export function useNutritionMealStatus(): NutritionMealStatus {
  const value = useContext(MealStatusContext); if (!value) throw new Error('useNutritionMealStatus must be used inside NutritionProvider'); return value;
}
export function useNutritionActions(): NutritionActions {
  const value = useContext(ActionsContext); if (!value) throw new Error('useNutritionActions must be used inside NutritionProvider'); return value;
}

/**
 * Subscribe to only the named fields. The returned object keeps its
 * identity until one of those fields changes, so a diary change does not
 * rerender screens that read profile or settings only, and typing state
 * elsewhere never touches these subscribers.
 */
export function useNutritionPick<K extends keyof NutritionContext>(keys: readonly K[]): Pick<NutritionContext, K> {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useNutritionPick must be used inside NutritionProvider');
  const keysRef = useRef(keys);
  // A caller that changes its picked fields must not keep reading the first
  // list it ever passed.
  keysRef.current = keys;
  const pickedRef = useRef<Pick<NutritionContext, K> | null>(null);
  const subscribe = useCallback((listener: () => void) => {
    store.listeners.add(listener);
    return () => { store.listeners.delete(listener); };
  }, [store]);
  const getSnapshot = useCallback(() => {
    const current = store.value;
    if (!current) throw new Error('Nutrition store is not ready');
    pickedRef.current = pickNutritionFields(current, keysRef.current, pickedRef.current);
    return pickedRef.current;
  }, [store]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Non-subscribing getter so screens can read infrequently-displayed slices on
 * demand inside callbacks without subscribing to re-renders.
 */
export function useNutritionStoreValue(): () => NutritionContext {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useNutritionStoreValue must be used inside NutritionProvider');
  return useCallback(() => {
    const current = store.value;
    if (!current) throw new Error('Nutrition store is not ready');
    return current;
  }, [store]);
}
