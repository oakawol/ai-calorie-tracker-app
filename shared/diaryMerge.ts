import { sortRecentFoodHistory } from './foodHistory';
import { validLogEnrichment, withoutLogEnrichment } from './micronutrientEnrichment';
import type {
  AppSettingsState,
  BiomarkerLog,
  BodyLog,
  CoachCheckin,
  FoodHistoryEntry,
  FoodLog,
  Goals,
  Milestone,
  Profile,
  ProgressPhoto,
  Routine,
  SavedFood,
  SleepLog,
  WaterLog,
  WeightLog,
} from './types';

/**
 * The full diary document that is cached on the device and stored as one
 * JSON document in the cloud. Kept in shared/ so the merge below stays pure
 * and unit testable without React Native imports.
 */
/**
 * Versioned complete state for one diary day. A false state is a
 * tombstone: the day was reopened by an edit or an explicit unconfirm,
 * so a stale diary copy that still lists the day complete cannot union
 * it back. Confirming the day again writes a higher version, so an old
 * tombstone cannot block a later completion either. Legacy diaries have
 * no states and their completedDays read as version 0 completions.
 */
export interface CompletedDayState {
  date: string;
  completed: boolean;
  version: number;
}

export interface DiaryData {
  logs: FoodLog[];
  weights: WeightLog[];
  goals: Goals;
  profile: Profile;
  completedDays: string[];
  completedDayStates?: CompletedDayState[];
  foodHistory: FoodHistoryEntry[];
  savedFoods: SavedFood[];
  waterLogs: WaterLog[];
  coachCheckins: CoachCheckin[];
  sleepLogs: SleepLog[];
  routines: Routine[];
  milestones: Milestone[];
  bodyLogs: BodyLog[];
  biomarkers: BiomarkerLog[];
  progressPhotos: ProgressPhoto[];
  appSettings: AppSettingsState;
}

export interface DiarySectionEdits {
  profile?: boolean;
  goals?: boolean;
  appSettings?: boolean;
}

export interface MergeDiaryOptions {
  /**
   * Last diary version both sides are known to share (the last synced or
   * last loaded cloud version). When present the merge is three way, so a
   * deletion on one side is honoured when the other side did not touch the
   * entry. When absent (legacy cache with no stored ancestor) collections
   * are unioned by id and the local copy wins a same id conflict, which can
   * resurrect an entry deleted on the other side but never loses one.
   */
  ancestor?: DiaryData | null;
  /**
   * Which scalar sections the local side edited. Only used without an
   * ancestor, where "edited" cannot be derived: an edited section keeps the
   * local value, an untouched section takes the remote value. A plain
   * boolean applies to all three sections. Defaults to edited, because the
   * caller only merges when the local side is dirty.
   */
  localEdited?: boolean | DiarySectionEdits;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'undefined';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`).join(',')}}`;
}

function fastValuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const aArray = Array.isArray(a);
  const bArray = Array.isArray(b);
  if (aArray || bArray) {
    if (!aArray || !bArray) return false;
    const left = a as unknown[];
    const right = b as unknown[];
    if (left.length !== right.length) return false;
    for (let index = 0; index < left.length; index++) {
      // A hole and an explicit undefined differ in the stable text form
      if ((index in left) !== (index in right)) return false;
      if (!fastValuesEqual(left[index], right[index])) return false;
    }
    return true;
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  for (let index = 0; index < leftKeys.length; index++) {
    const key = leftKeys[index]!;
    if (key !== rightKeys[index]) return false;
    if (!fastValuesEqual(left[key], right[key])) return false;
  }
  return true;
}

export function diaryValuesEqual(a: unknown, b: unknown): boolean {
  // Plain diary data in the same field order compares without building
  // any text. Anything the fast path cannot prove equal falls back to
  // the stable text compare so the meaning never changes.
  return fastValuesEqual(a, b) || stableStringify(a) === stableStringify(b);
}

const MAX_COMPLETED_DAY_VERSION = 1000000000;

function isCompletedDayDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function cleanCompletedDayState(value: unknown): CompletedDayState | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const state = value as Record<string, unknown>;
  if (!isCompletedDayDate(state.date) || typeof state.completed !== 'boolean') return null;
  if (typeof state.version !== 'number' || !Number.isInteger(state.version)
    || state.version < 0 || state.version > MAX_COMPLETED_DAY_VERSION) return null;
  return { date: state.date, completed: state.completed, version: state.version };
}

/**
 * Reconcile the visible completedDays list with the versioned states.
 * The list stays the readable copy for older builds and the server
 * report. When the two disagree, an older build edited only the list,
 * so the list wins and the state version moves one step past the stale
 * state it contradicts. A missing list derives from the states alone.
 */
export function normalizeCompletedDayData(
  completedDays: unknown,
  completedDayStates: unknown,
): { completedDays: string[]; completedDayStates: CompletedDayState[] } {
  const byDate = new Map<string, CompletedDayState>();
  if (Array.isArray(completedDayStates)) {
    for (const raw of completedDayStates) {
      const state = cleanCompletedDayState(raw);
      if (!state) continue;
      const existing = byDate.get(state.date);
      if (!existing || state.version > existing.version
        || (state.version === existing.version && !state.completed && existing.completed)) {
        byDate.set(state.date, state);
      }
    }
  }
  if (Array.isArray(completedDays)) {
    const listed = new Set(completedDays.filter(isCompletedDayDate));
    for (const date of listed) {
      const state = byDate.get(date);
      if (!state) byDate.set(date, { date, completed: true, version: 0 });
      else if (!state.completed) {
        byDate.set(date, { date, completed: true, version: Math.min(MAX_COMPLETED_DAY_VERSION, state.version + 1) });
      }
    }
    for (const [date, state] of byDate) {
      if (state.completed && !listed.has(date)) {
        byDate.set(date, { date, completed: false, version: Math.min(MAX_COMPLETED_DAY_VERSION, state.version + 1) });
      }
    }
  }
  const states = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  return {
    completedDays: states.filter(state => state.completed).map(state => state.date),
    completedDayStates: states,
  };
}

/**
 * Apply one complete or reopen change with a version bump. A change
 * that matches the current visible state keeps both slice identities,
 * so a no change edit never rewrites the diary.
 */
export function withCompletedDayState(
  current: { completedDays: readonly string[]; completedDayStates?: readonly CompletedDayState[] },
  date: string,
  completed: boolean,
): { completedDays: string[]; completedDayStates: CompletedDayState[] } {
  // A log/edit normally reopens an already-open day. The visible list
  // is authoritative for a valid requested date, and the existing
  // state array is returned verbatim on no-op; don't rebuild or sort
  // the whole completion-history index just to discard it.
  const validDate = isCompletedDayDate(date);
  if (Array.isArray(current.completedDays) && current.completedDayStates != null
    && (!validDate || current.completedDays.includes(date) === completed)) {
    return {
      completedDays: current.completedDays as string[],
      completedDayStates: current.completedDayStates as CompletedDayState[],
    };
  }
  const normalized = normalizeCompletedDayData(current.completedDays, current.completedDayStates);
  if (!validDate || normalized.completedDays.includes(date) === completed) {
    return {
      completedDays: current.completedDays as string[],
      completedDayStates: (current.completedDayStates as CompletedDayState[] | undefined)
        ?? normalized.completedDayStates,
    };
  }
  const existing = normalized.completedDayStates.find(state => state.date === date);
  const next: CompletedDayState = {
    date,
    completed,
    version: existing
      ? Math.min(MAX_COMPLETED_DAY_VERSION, existing.version + 1)
      : 1,
  };
  const states = [
    ...normalized.completedDayStates.filter(state => state.date !== date),
    next,
  ].sort((a, b) => a.date.localeCompare(b.date));
  return {
    completedDays: states.filter(state => state.completed).map(state => state.date),
    completedDayStates: states,
  };
}

export interface FailedMealRollback {
  logId: string;
  historyKey: string;
  date: string;
  wasCompletedDay: boolean;
  /** Food logs on the date before the failed add, as a snapshot. */
  dayLogsBefore: readonly FoodLog[];
  /** Version the failed add wrote when it reopened the day. */
  reopenedVersion: number | null;
}

/**
 * Remove one meal whose save failed and restore its history count.
 * The day is marked complete again only when the failed add is the
 * whole story: the day was complete before it, the food on the day
 * is back to exactly what it was before it once failed meals are
 * removed, and the complete state is still the reopen the failed
 * add wrote. Any later edit to that day, from this device or a
 * merge, keeps the day open for the user to confirm again. A later
 * edit to another day does not block the restore. Other failed
 * meals on the same day are not later edits because they are being
 * removed too.
 */
export function withoutFailedMeal<
  T extends Pick<DiaryData, 'logs' | 'foodHistory' | 'completedDays' | 'completedDayStates'>,
>(data: T, info: FailedMealRollback, otherFailedLogIds: readonly string[] = []): T {
  if (!data.logs.some(entry => entry.id === info.logId)) return data;
  const logs = data.logs.filter(entry => entry.id !== info.logId);
  const foodHistory = data.foodHistory.flatMap(entry => {
    if (entry.id !== info.historyKey) return [entry];
    if (entry.logCount <= 1) return [];
    return [{ ...entry, logCount: entry.logCount - 1 }];
  });
  // Most failed adds were made on open days. Only inspect other logs
  // and completion history when there is a completion to restore.
  if (!info.wasCompletedDay || info.reopenedVersion === null || data.completedDays.includes(info.date)) {
    return { ...data, logs, foodHistory };
  }
  const failedIds = new Set([info.logId, ...otherFailedLogIds]);
  const dayLogsNow = logs.filter(entry => entry.date === info.date && !failedIds.has(entry.id));
  const dayLogsBefore = info.dayLogsBefore.filter(entry => !failedIds.has(entry.id));
  const state = normalizeCompletedDayData(data.completedDays, data.completedDayStates)
    .completedDayStates.find(entry => entry.date === info.date);
  const noLaterEdit = diaryValuesEqual(dayLogsNow.map(withoutLogEnrichment), dayLogsBefore.map(withoutLogEnrichment))
    && state !== undefined
    && !state.completed
    && state.version === info.reopenedVersion;
  const completedDayData = noLaterEdit
    ? withCompletedDayState(data, info.date, true)
    : { completedDays: data.completedDays, completedDayStates: data.completedDayStates };
  return { ...data, logs, foodHistory, ...completedDayData };
}

function mergeCompletedDayData(
  local: DiaryData,
  remote: DiaryData,
  ancestor: DiaryData | undefined,
): { completedDays: string[]; completedDayStates: CompletedDayState[] } {
  const toMap = (data: DiaryData | undefined) => new Map(
    normalizeCompletedDayData(data?.completedDays, data?.completedDayStates)
      .completedDayStates.map(state => [state.date, state]),
  );
  const localByDate = toMap(local);
  const remoteByDate = toMap(remote);
  const ancestorByDate = toMap(ancestor);
  const dates = new Set([
    ...localByDate.keys(), ...remoteByDate.keys(), ...ancestorByDate.keys(),
  ]);
  const states: CompletedDayState[] = [];
  for (const date of dates) {
    const localState = localByDate.get(date);
    const remoteState = remoteByDate.get(date);
    const ancestorState = ancestorByDate.get(date);
    if (localState && remoteState) {
      if (localState.version !== remoteState.version) {
        states.push(localState.version > remoteState.version ? localState : remoteState);
      } else if (localState.completed === remoteState.completed) {
        states.push(localState);
      } else if (ancestorState && localState.completed === ancestorState.completed) {
        // Only the remote side changed since the shared version.
        states.push(remoteState);
      } else if (ancestorState && remoteState.completed === ancestorState.completed) {
        states.push(localState);
      } else {
        // Same version, opposite answers, no shared base to judge by.
        // Reopened wins: an edited diary must not read as confirmed
        // complete, and the user can confirm the day again.
        states.push({ date, completed: false, version: localState.version });
      }
      continue;
    }
    const candidate = localState ?? remoteState;
    if (!candidate) {
      // Both sides dropped the state. Keep a tombstone so a third stale
      // copy cannot bring a completed day back.
      if (ancestorState) {
        states.push(ancestorState.completed
          ? { date, completed: false, version: Math.min(MAX_COMPLETED_DAY_VERSION, ancestorState.version + 1) }
          : ancestorState);
      }
      continue;
    }
    if (ancestorState?.completed && candidate.completed
      && candidate.version === ancestorState.version) {
      // One side still holds the shared completion untouched and the
      // other side removed it, which is a reopen by a build with no
      // tombstone of its own. Honour the reopen and record it.
      states.push({ date, completed: false, version: Math.min(MAX_COMPLETED_DAY_VERSION, ancestorState.version + 1) });
    } else {
      states.push(candidate);
    }
  }
  states.sort((a, b) => a.date.localeCompare(b.date));
  return {
    completedDays: states.filter(state => state.completed).map(state => state.date),
    completedDayStates: states,
  };
}

function indexBy<T>(items: readonly T[] | undefined, keyOf: (item: T) => string): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of items ?? []) {
    if (!item || typeof item !== 'object') continue;
    const key = keyOf(item);
    if (typeof key === 'string' && key) map.set(key, item);
  }
  return map;
}

/**
 * Three way merge of one collection. Order follows the remote side first,
 * then local only entries in local order, so adopting a merge does not
 * reshuffle what the other device already showed.
 */
function mergeCollection<T>(
  local: readonly T[] | undefined,
  remote: readonly T[] | undefined,
  ancestor: readonly T[] | undefined,
  keyOf: (item: T) => string,
  mergeSame: (localItem: T, remoteItem: T, ancestorItem: T | undefined) => T = localItem => localItem,
): T[] {
  const localByKey = indexBy(local, keyOf);
  const remoteByKey = indexBy(remote, keyOf);
  const ancestorByKey = indexBy(ancestor, keyOf);
  // Map preserves the first position of a repeated key and its last
  // value. Walk the indexes directly: no repeat scans of raw diary
  // rows, ordered-key array, or extra seen-key set during offline sync.
  const merged: T[] = [];
  for (const [key, remoteItem] of remoteByKey) {
    const localItem = localByKey.get(key);
    const ancestorItem = ancestorByKey.get(key);
    if (localItem) {
      if (diaryValuesEqual(localItem, remoteItem)) merged.push(localItem);
      else if (ancestorItem && diaryValuesEqual(localItem, ancestorItem)) merged.push(remoteItem);
      else if (ancestorItem && diaryValuesEqual(remoteItem, ancestorItem)) merged.push(localItem);
      else merged.push(mergeSame(localItem, remoteItem, ancestorItem));
    } else if (!ancestorItem || !diaryValuesEqual(remoteItem, ancestorItem)) {
      merged.push(remoteItem);
    }
  }
  for (const [key, localItem] of localByKey) {
    if (remoteByKey.has(key)) continue;
    // Keep a new or edited local row; honour a remote deletion when
    // the local row is untouched since the common ancestor.
    const ancestorItem = ancestorByKey.get(key);
    if (!ancestorItem || !diaryValuesEqual(localItem, ancestorItem)) merged.push(localItem);
  }
  return merged;
}

function mergeSection<T extends object>(
  local: T,
  remote: T,
  ancestor: T | undefined,
  localEdited: boolean,
): T {
  if (!ancestor) return localEdited ? local : remote;
  const result: Record<string, unknown> = {};
  const keys = new Set([
    ...Object.keys(ancestor),
    ...Object.keys(local),
    ...Object.keys(remote),
  ]);
  for (const key of keys) {
    const localValue = (local as Record<string, unknown>)[key];
    const remoteValue = (remote as Record<string, unknown>)[key];
    const ancestorValue = (ancestor as Record<string, unknown>)[key];
    // Field level three way: the side that changed the field wins, and a
    // field both sides changed keeps the local value.
    const chosen = diaryValuesEqual(localValue, ancestorValue) ? remoteValue : localValue;
    if (chosen !== undefined) result[key] = chosen;
  }
  return result as T;
}

function mergeRoutine(local: Routine, remote: Routine, ancestor?: Routine): Routine {
  // A previously checked day removed on either device stays unchecked.
  // Without a shared version we can only preserve the union.
  const previous = new Set(ancestor?.doneDates);
  const localDays = new Set(local.doneDates);
  const remoteDays = new Set(remote.doneDates);
  const doneDates = [...new Set([...remoteDays, ...localDays])]
    .filter(date => !previous.has(date) || (localDays.has(date) && remoteDays.has(date)))
    .sort();
  const createdDates = [local.createdDate, remote.createdDate].filter((date): date is string => Boolean(date)).sort();
  return { ...local, ...(createdDates[0] ? { createdDate: createdDates[0] } : {}), doneDates };
}

function mergeFoodHistory(local: FoodHistoryEntry, remote: FoodHistoryEntry): FoodHistoryEntry {
  // Offset timestamps and differing fractional-second precision cannot be
  // compared as text. Other history readers already rank by instant.
  const newer = Date.parse(remote.lastLoggedAt) > Date.parse(local.lastLoggedAt) ? remote : local;
  return { ...newer, logCount: Math.max(local.logCount ?? 0, remote.logCount ?? 0) };
}

function mergeMilestone(local: Milestone, remote: Milestone, ancestor?: Milestone): Milestone {
  const comments = [...remote.comments];
  const seen = new Set(comments);
  for (const comment of local.comments) {
    if (!seen.has(comment)) { seen.add(comment); comments.push(comment); }
  }
  // A comment-only edit should not overwrite a like or unlike from another device.
  // Select the flag and its count together, treating an absent flag as false.
  const reaction = ancestor && !!local.liked === !!ancestor.liked && local.likes === ancestor.likes
    ? { liked: remote.liked, likes: remote.likes }
    : {};
  return { ...local, ...reaction, comments };
}

/** Background micronutrients are metadata, not a user edit. Merge food
 * business fields exactly as before; enrich only the surviving matching
 * identity. A remote deletion is never resurrected by metadata alone. */
function mergeFoodLogs(local: FoodLog[], remote: FoodLog[], ancestor?: FoodLog[]): FoodLog[] {
  const hasEnrichment = local.some(row => row.micronutrientEnrichment) || remote.some(row => row.micronutrientEnrichment) || ancestor?.some(row => row.micronutrientEnrichment);
  const key = (item: FoodLog) => item.id;
  if (!hasEnrichment) return mergeCollection(local, remote, ancestor, key);
  const enriched = new Map<string, FoodLog[]>();
  for (const rows of [local, remote]) for (const log of rows) {
    if (!log.micronutrientEnrichment) continue;
    const group = enriched.get(log.id) ?? [];
    group.push(log); enriched.set(log.id, group);
  }
  return mergeCollection(local.map(withoutLogEnrichment), remote.map(withoutLogEnrichment), ancestor?.map(withoutLogEnrichment), key)
    .map(log => {
      let best: FoodLog['micronutrientEnrichment'];
      for (const candidate of enriched.get(log.id) ?? []) {
        const value = validLogEnrichment({ ...log, micronutrientEnrichment: candidate.micronutrientEnrichment });
        if (!value) continue;
        if (!best || Object.keys(value.values).length > Object.keys(best.values).length ||
          (Object.keys(value.values).length === Object.keys(best.values).length && value.checkedAt > best.checkedAt)) best = value;
      }
      return best ? { ...log, micronutrientEnrichment: best } : log;
    });
}

/**
 * Merge a dirty local diary with the cloud diary instead of letting either
 * side overwrite the other. Pure: inputs are not mutated.
 */
export function mergeDiaryData(local: DiaryData, remote: DiaryData, options: MergeDiaryOptions = {}): DiaryData {
  const ancestor = options.ancestor ?? undefined;
  const edited = options.localEdited ?? true;
  const sectionEdited = (section: keyof DiarySectionEdits): boolean =>
    typeof edited === 'boolean' ? edited : edited[section] ?? true;
  const byId = (item: { id: string }) => item.id;

  const weights = mergeCollection(local.weights, remote.weights, ancestor?.weights, item => item.date)
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    // Unknown future fields: keep both sides, local wins, rather than
    // dropping a field this build does not know about yet.
    ...(remote as unknown as Record<string, unknown>),
    ...(local as unknown as Record<string, unknown>),
    logs: mergeFoodLogs(local.logs, remote.logs, ancestor?.logs),
    weights,
    goals: mergeSection(local.goals, remote.goals, ancestor?.goals, sectionEdited('goals')),
    profile: mergeSection(local.profile, remote.profile, ancestor?.profile, sectionEdited('profile')),
    // Completed days merge by versioned state, never by plain union.
    // Editing a completed day reopens it with a tombstone version, so a
    // stale copy still listing the day complete cannot union it back.
    // Confirming again writes a higher version and wins over the old
    // tombstone. Legacy copies without states still union, and an
    // ancestor proves a reopen even when that side has no tombstone.
    ...mergeCompletedDayData(local, remote, ancestor),
    // Unlike the other collections, the Recent meals list relies on
    // chronological order. A local-only meal appended after older cloud
    // rows otherwise disappears from the top of the list after sync.
    foodHistory: sortRecentFoodHistory(mergeCollection(local.foodHistory, remote.foodHistory, ancestor?.foodHistory, byId, mergeFoodHistory)),
    savedFoods: mergeCollection(local.savedFoods, remote.savedFoods, ancestor?.savedFoods, byId),
    waterLogs: mergeCollection(local.waterLogs, remote.waterLogs, ancestor?.waterLogs, byId),
    coachCheckins: mergeCollection(local.coachCheckins, remote.coachCheckins, ancestor?.coachCheckins, item => item.weekStart),
    // One sleep entry per date in the app, so date is the identity even
    // though each replacement gets a fresh id.
    sleepLogs: mergeCollection(local.sleepLogs, remote.sleepLogs, ancestor?.sleepLogs, item => item.date),
    routines: mergeCollection(local.routines, remote.routines, ancestor?.routines, byId, mergeRoutine),
    milestones: mergeCollection(local.milestones, remote.milestones, ancestor?.milestones, byId, mergeMilestone),
    bodyLogs: mergeCollection(local.bodyLogs, remote.bodyLogs, ancestor?.bodyLogs, byId,
      (left, right, base) => mergeSection(left, right, base, true)),
    biomarkers: mergeCollection(local.biomarkers, remote.biomarkers, ancestor?.biomarkers, byId),
    progressPhotos: mergeCollection(local.progressPhotos, remote.progressPhotos, ancestor?.progressPhotos, byId),
    appSettings: mergeSection(local.appSettings, remote.appSettings, ancestor?.appSettings, sectionEdited('appSettings')),
  } as DiaryData;
}
