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
export interface DiaryData {
  logs: FoodLog[];
  weights: WeightLog[];
  goals: Goals;
  profile: Profile;
  completedDays: string[];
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
  const orderedKeys: string[] = [];
  const seenKeys = new Set<string>();
  const addKeys = (items: readonly T[] | undefined, byKey: Map<string, T>): void => {
    for (const item of items ?? []) {
      const key = item && typeof item === 'object' ? keyOf(item) : '';
      if (key && byKey.has(key) && !seenKeys.has(key)) {
        seenKeys.add(key);
        orderedKeys.push(key);
      }
    }
  };
  addKeys(remote, remoteByKey);
  addKeys(local, localByKey);

  const merged: T[] = [];
  for (const key of orderedKeys) {
    const localItem = localByKey.get(key);
    const remoteItem = remoteByKey.get(key);
    const ancestorItem = ancestorByKey.get(key);
    if (localItem && remoteItem) {
      if (diaryValuesEqual(localItem, remoteItem)) merged.push(localItem);
      else if (ancestorItem && diaryValuesEqual(localItem, ancestorItem)) merged.push(remoteItem);
      else if (ancestorItem && diaryValuesEqual(remoteItem, ancestorItem)) merged.push(localItem);
      else merged.push(mergeSame(localItem, remoteItem, ancestorItem));
    } else if (localItem) {
      // Missing remotely: a local addition, or a remote deletion. Honour
      // the deletion only when the local copy is untouched since ancestor;
      // a local edit against a remote deletion is kept, never lost.
      if (!ancestorItem || !diaryValuesEqual(localItem, ancestorItem)) merged.push(localItem);
    } else if (remoteItem) {
      if (!ancestorItem || !diaryValuesEqual(remoteItem, ancestorItem)) merged.push(remoteItem);
    }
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

function mergeRoutine(local: Routine, remote: Routine): Routine {
  // Same routine edited on both sides: local fields win, done days union so
  // a tick on either device survives.
  const createdDates = [local.createdDate, remote.createdDate].filter((date): date is string => Boolean(date)).sort();
  return { ...local, ...(createdDates[0] ? { createdDate: createdDates[0] } : {}), doneDates: [...new Set([...remote.doneDates, ...local.doneDates])].sort() };
}

function mergeFoodHistory(local: FoodHistoryEntry, remote: FoodHistoryEntry): FoodHistoryEntry {
  return {
    ...local,
    logCount: Math.max(local.logCount ?? 0, remote.logCount ?? 0),
    lastLoggedAt: (local.lastLoggedAt ?? '') >= (remote.lastLoggedAt ?? '') ? local.lastLoggedAt : remote.lastLoggedAt,
  };
}

function mergeMilestone(local: Milestone, remote: Milestone): Milestone {
  const comments = [...remote.comments];
  const seen = new Set(comments);
  for (const comment of local.comments) {
    if (!seen.has(comment)) { seen.add(comment); comments.push(comment); }
  }
  return { ...local, comments };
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
    logs: mergeCollection(local.logs, remote.logs, ancestor?.logs, byId),
    weights,
    goals: mergeSection(local.goals, remote.goals, ancestor?.goals, sectionEdited('goals')),
    profile: mergeSection(local.profile, remote.profile, ancestor?.profile, sectionEdited('profile')),
    // Completed days only ever union: confirming a day on either device
    // must not be undone by a stale copy. Unconfirming a day therefore does
    // not propagate over a copy that still has it.
    completedDays: [...new Set([...(remote.completedDays ?? []), ...(local.completedDays ?? [])])].sort(),
    foodHistory: mergeCollection(local.foodHistory, remote.foodHistory, ancestor?.foodHistory, byId, mergeFoodHistory),
    savedFoods: mergeCollection(local.savedFoods, remote.savedFoods, ancestor?.savedFoods, byId),
    waterLogs: mergeCollection(local.waterLogs, remote.waterLogs, ancestor?.waterLogs, byId),
    coachCheckins: mergeCollection(local.coachCheckins, remote.coachCheckins, ancestor?.coachCheckins, item => item.weekStart),
    // One sleep entry per date in the app, so date is the identity even
    // though each replacement gets a fresh id.
    sleepLogs: mergeCollection(local.sleepLogs, remote.sleepLogs, ancestor?.sleepLogs, item => item.date),
    routines: mergeCollection(local.routines, remote.routines, ancestor?.routines, byId, mergeRoutine),
    milestones: mergeCollection(local.milestones, remote.milestones, ancestor?.milestones, byId, mergeMilestone),
    bodyLogs: mergeCollection(local.bodyLogs, remote.bodyLogs, ancestor?.bodyLogs, byId),
    biomarkers: mergeCollection(local.biomarkers, remote.biomarkers, ancestor?.biomarkers, byId),
    progressPhotos: mergeCollection(local.progressPhotos, remote.progressPhotos, ancestor?.progressPhotos, byId),
    appSettings: mergeSection(local.appSettings, remote.appSettings, ancestor?.appSettings, sectionEdited('appSettings')),
  } as DiaryData;
}
