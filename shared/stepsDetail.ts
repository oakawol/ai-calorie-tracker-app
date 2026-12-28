/**
 * Shared shapes and pure helpers for the native steps detail sheet.
 *
 * Honesty rules enforced here:
 * - Buckets and totals only ever carry values returned by Apple Health or
 *   Health Connect. A metric the provider returned nothing for stays null
 *   (shown as unavailable), it is never filled with an estimate.
 * - Walking sessions are either real recorded workouts / exercise sessions,
 *   or clearly labelled "derived" sessions grouped from contiguous real step
 *   records. No session is invented from a daily total.
 */

export type StepsRange = 'day' | 'week' | 'month';

/** Use persisted or mounted state only for the requested account and local day. */
export function visibleStepsSnapshot<T extends { owner: string | undefined; date: string }>(
  snapshot: T | null, owner: string | undefined, date: string,
): T | null {
  return snapshot?.owner === owner && snapshot?.date === date ? snapshot : null;
}

export interface StepsBucket {
  /** ISO start of the bucket (local hour for day, local day otherwise). */
  start: string;
  end: string;
  steps: number | null;
  distanceMeters: number | null;
  activeCalories: number | null;
}

export interface WalkingSession {
  id: string;
  /** workout = Apple Health workout, exercise = Health Connect session,
   *  derived = grouped from contiguous step records (labelled in the UI). */
  kind: 'workout' | 'exercise' | 'derived';
  label: string;
  start: string;
  end: string;
  durationMinutes: number;
  steps: number | null;
  distanceMeters: number | null;
  activeCalories: number | null;
  /** Minutes per kilometre, only when real distance and duration exist. */
  paceMinPerKm: number | null;
  source: string | null;
}

export interface StepsDetail {
  range: StepsRange;
  start: string;
  end: string;
  buckets: StepsBucket[];
  sessions: WalkingSession[];
  totalSteps: number | null;
  totalDistanceMeters: number | null;
  totalActiveCalories: number | null;
  /** Real data origins reported by the provider (app/device names). */
  sources: string[];
  /** When this detail was read from the provider on this device. */
  syncedAt: string;
  /** Plain-language limits, e.g. a permission that is not granted yet. */
  notes: string[];
}

export interface StepsWindow {
  start: Date;
  end: Date;
  bucketUnit: 'hour' | 'day';
}

/** Day = today (hourly), week = last 7 days, month = last 30 days (daily). */
export function stepsRangeWindow(range: StepsRange, now: Date = new Date()): StepsWindow {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const end = new Date(today);
  end.setDate(end.getDate() + 1);
  if (range === 'day') return { start: today, end, bucketUnit: 'hour' };
  const start = new Date(today);
  start.setDate(start.getDate() - (range === 'week' ? 6 : 29));
  return { start, end, bucketUnit: 'day' };
}

/** Empty bucket skeleton covering the whole window, DST-safe. */
export function bucketSkeleton(window: StepsWindow): { start: Date; end: Date }[] {
  const buckets: { start: Date; end: Date }[] = [];
  let cursor = new Date(window.start);
  const windowEnd = window.end.getTime();
  while (cursor.getTime() < windowEnd) {
    const next = new Date(cursor);
    if (window.bucketUnit === 'hour') next.setTime(cursor.getTime() + 60 * 60 * 1000);
    else next.setDate(next.getDate() + 1);
    buckets.push({ start: new Date(cursor), end: next });
    cursor = next;
  }
  return buckets;
}

/**
 * Place provider bucket values onto the skeleton by containment (robust to
 * DST and provider bucket alignment). Missing buckets become 0 only when the
 * provider returned at least one value for the metric; when it returned
 * nothing at all every bucket stays null so the UI can say "unavailable"
 * instead of drawing a flat zero graph.
 */
function lowerBound(values: readonly number[], target: number): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (values[middle]! < target) low = middle + 1;
    else high = middle;
  }
  return low;
}

function upperBound(values: readonly number[], target: number): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (values[middle]! <= target) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function mergeBucketValues(
  skeleton: { start: Date; end: Date }[],
  values: { start: number; end?: number; value: number | null }[],
): (number | null)[] {
  const starts = new Array<number>(skeleton.length);
  const ends = new Array<number>(skeleton.length);
  const merged = new Array<number>(skeleton.length).fill(0);
  let ordered = true;
  for (let index = 0; index < skeleton.length; index += 1) {
    const bucket = skeleton[index]!;
    const start = bucket.start.getTime();
    const end = bucket.end.getTime();
    starts[index] = start;
    ends[index] = end;
    if (!(end > start) || (index > 0 && start < ends[index - 1]!)) ordered = false;
  }
  let anyUsable = false;
  let pointer = -1;
  let lastItemStart = Number.NEGATIVE_INFINITY;
  for (const item of values) {
    if (item.value === null || !(item.value >= 0) || item.value === Number.POSITIVE_INFINITY) continue;
    if (!skeleton.length || !Number.isFinite(item.start)) continue;
    let index = -1;
    if (ordered) {
      if (item.start >= lastItemStart) {
        while (pointer + 1 < starts.length && starts[pointer + 1]! <= item.start) pointer += 1;
      } else {
        let low = 0;
        let high = starts.length;
        while (low < high) {
          const middle = (low + high) >>> 1;
          if (starts[middle]! <= item.start) low = middle + 1;
          else high = middle;
        }
        pointer = low - 1;
      }
      lastItemStart = item.start;
      const candidate = pointer;
      if (candidate >= 0 && item.start < ends[candidate]!) {
        index = candidate;
      } else if (item.end && Number.isFinite(item.end) && item.end > item.start) {
        let bestOverlap = 0;
        for (
          let bucketIndex = candidate + 1;
          bucketIndex < skeleton.length && starts[bucketIndex]! < item.end;
          bucketIndex += 1
        ) {
          const overlap = Math.min(item.end, ends[bucketIndex]!)
            - Math.max(item.start, starts[bucketIndex]!);
          if (overlap > bestOverlap) {
            bestOverlap = overlap;
            index = bucketIndex;
          }
        }
      }
    } else {
      index = skeleton.findIndex((_bucket, bucketIndex) => (
        item.start >= (starts[bucketIndex] ?? Number.NaN)
        && item.start < (ends[bucketIndex] ?? Number.NaN)
      ));
      if (index < 0 && item.end && Number.isFinite(item.end) && item.end > item.start) {
        let bestOverlap = 0;
        skeleton.forEach((_bucket, bucketIndex) => {
          const overlap = Math.min(item.end as number, ends[bucketIndex] ?? Number.NaN)
            - Math.max(item.start, starts[bucketIndex] ?? Number.NaN);
          if (overlap > bestOverlap) {
            bestOverlap = overlap;
            index = bucketIndex;
          }
        });
      }
    }
    // A neighbouring/malformed row is not evidence of a measured zero
    // anywhere in the displayed window. An in-range measured zero still is.
    if (index >= 0) {
      anyUsable = true;
      merged[index] = (merged[index] ?? 0) + item.value;
    }
  }
  return anyUsable ? merged : new Array<number | null>(skeleton.length).fill(null);
}

export function sumNullable(values: (number | null)[]): number | null {
  let total = 0;
  let present = 0;
  for (const value of values) {
    if (value === null || !Number.isFinite(value)) continue;
    total += value;
    present += 1;
  }
  return present ? total : null;
}

export function paceMinPerKm(durationMinutes: number, distanceMeters: number | null): number | null {
  if (!distanceMeters || distanceMeters <= 0 || !(durationMinutes > 0)) return null;
  return durationMinutes / (distanceMeters / 1000);
}

export interface StepRecordInput {
  start: number;
  end: number;
  count: number;
  source?: string | null;
  origin?: string | null;
}

export interface IntervalValueInput {
  start: number;
  end: number;
  value: number;
  source?: string | null;
  origin?: string | null;
}

function proratedBySource(
  records: IntervalValueInput[],
  start: number,
  end: number,
): Map<string, number> {
  const totals = new Map<string, number>();
  let lastKey: string | null = null;
  let lastTotal = 0;
  for (const record of records) {
    if (!(record.value > 0) || !(record.end > record.start)) continue;
    const overlap = Math.min(end, record.end) - Math.max(start, record.start);
    if (overlap <= 0) continue;
    const share = record.value * (overlap / (record.end - record.start));
    const key = record.origin ?? record.source ?? '';
    if (key === lastKey) {
      lastTotal += share;
    } else {
      if (lastKey !== null) totals.set(lastKey, lastTotal);
      lastKey = key;
      lastTotal = (totals.get(key) ?? 0) + share;
    }
  }
  if (lastKey !== null) totals.set(lastKey, lastTotal);
  return totals;
}

interface PreparedIntervalEntry {
  record: IntervalValueInput;
  index: number;
  key: string;
  start: number;
  end: number;
}

interface PreparedInterval {
  records: IntervalValueInput[];
  length: number;
  first: IntervalValueInput | undefined;
  middle: IntervalValueInput | undefined;
  last: IntervalValueInput | undefined;
  entries: PreparedIntervalEntry[];
  indexOrdered: boolean;
  starts: number[];
  maxEndTree: Float64Array;
  treeSize: number;
  originsBySource: Map<string, Set<string>> | null;
}

const preparedIntervals = new WeakMap<IntervalValueInput[], PreparedInterval>();

function prepareInterval(records: IntervalValueInput[]): PreparedInterval {
  const entries: PreparedIntervalEntry[] = [];
  let ascending = true;
  let descending = true;
  let previousStart = Number.NaN;
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index]!;
    if (record.value > 0 && record.end > record.start) {
      if (record.start < previousStart) ascending = false;
      if (record.start > previousStart) descending = false;
      previousStart = record.start;
      entries.push({
        record,
        index,
        key: record.origin ?? record.source ?? '',
        start: record.start,
        end: record.end,
      });
    }
  }
  if (descending && !ascending) entries.reverse();
  else if (!ascending) entries.sort((a, b) => (a.start - b.start) || (a.index - b.index));
  const starts = new Array<number>(entries.length);
  let indexOrdered = true;
  let treeSize = 1;
  while (treeSize < entries.length) treeSize *= 2;
  const maxEndTree = new Float64Array(treeSize * 2).fill(Number.NEGATIVE_INFINITY);
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!;
    if (index > 0 && entry.index < entries[index - 1]!.index) indexOrdered = false;
    starts[index] = entry.start;
    maxEndTree[treeSize + index] = entry.end;
  }
  for (let index = treeSize - 1; index >= 1; index -= 1) {
    maxEndTree[index] = Math.max(maxEndTree[index * 2]!, maxEndTree[index * 2 + 1]!);
  }
  return {
    records,
    length: records.length,
    first: records[0],
    middle: records[Math.floor(records.length / 2)],
    last: records[records.length - 1],
    entries,
    indexOrdered,
    starts,
    maxEndTree,
    treeSize,
    originsBySource: null,
  };
}

function preparedInterval(records: IntervalValueInput[]): PreparedInterval {
  const cached = preparedIntervals.get(records);
  if (
    cached
    && cached.length === records.length
    && cached.first === records[0]
    && cached.middle === records[Math.floor(records.length / 2)]
    && cached.last === records[records.length - 1]
  ) return cached;
  const prepared = prepareInterval(records);
  preparedIntervals.set(records, prepared);
  return prepared;
}

function proratedBySourcePrepared(
  prepared: PreparedInterval,
  start: number,
  end: number,
): Map<string, number> {
  const totals = new Map<string, number>();
  if (!(end > start) || !prepared.entries.length) return totals;
  const startLimit = lowerBound(prepared.starts, end);
  if (!startLimit) return totals;
  if (startLimit - lowerBound(prepared.starts, start) > 1024) {
    return proratedBySource(prepared.records, start, end);
  }
  const overlapping: PreparedIntervalEntry[] = [];
  const visit = (node: number, left: number, right: number): void => {
    if (left >= startLimit || (prepared.maxEndTree[node] ?? Number.NEGATIVE_INFINITY) <= start) return;
    if (right - left === 1) {
      const entry = prepared.entries[left];
      if (entry) overlapping.push(entry);
      return;
    }
    const middle = Math.floor((left + right) / 2);
    visit(node * 2, left, middle);
    visit(node * 2 + 1, middle, right);
  };
  visit(1, 0, prepared.treeSize);
  if (overlapping.length > 1024) return proratedBySource(prepared.records, start, end);
  if (!prepared.indexOrdered) overlapping.sort((a, b) => a.index - b.index);
  let lastKey: string | null = null;
  let lastTotal = 0;
  for (const entry of overlapping) {
    const overlap = Math.min(end, entry.end) - Math.max(start, entry.start);
    if (overlap <= 0) continue;
    const share = entry.record.value * (overlap / (entry.end - entry.start));
    if (entry.key === lastKey) {
      lastTotal += share;
    } else {
      if (lastKey !== null) totals.set(lastKey, lastTotal);
      lastKey = entry.key;
      lastTotal = (totals.get(entry.key) ?? 0) + share;
    }
  }
  if (lastKey !== null) totals.set(lastKey, lastTotal);
  return totals;
}

export function intervalValueForWindow(
  records: IntervalValueInput[],
  start: number,
  end: number,
  preferredSource?: string | null,
): number | null {
  const prepared = records.length >= 64 ? preparedInterval(records) : null;
  const totals = prepared
    ? proratedBySourcePrepared(prepared, start, end)
    : proratedBySource(records, start, end);
  if (!totals.size) return null;
  let preferred = preferredSource ? totals.get(preferredSource) : undefined;
  if (preferred === undefined && preferredSource) {
    if (prepared && !prepared.originsBySource) {
      const originsBySource = new Map<string, Set<string>>();
      for (const record of records) {
        if (!record.source) continue;
        const key = record.origin ?? record.source ?? '';
        const origins = originsBySource.get(record.source);
        if (origins) origins.add(key);
        else originsBySource.set(record.source, new Set([key]));
      }
      prepared.originsBySource = originsBySource;
    }
    const matchingOrigins = prepared
      ? prepared.originsBySource?.get(preferredSource)
      : new Set(records.filter(r => r.source === preferredSource).map(r => r.origin ?? r.source ?? ''));
    if (matchingOrigins) {
      for (const key of matchingOrigins) {
        const candidate = totals.get(key);
        if (candidate !== undefined && (preferred === undefined || candidate > preferred)) {
          preferred = candidate;
        }
      }
    }
  }
  let value = preferred;
  if (value === undefined) {
    value = Number.NEGATIVE_INFINITY;
    for (const candidate of totals.values()) {
      if (candidate > value) value = candidate;
    }
  }
  return value > 0 ? value : null;
}


export function fillZeroStepBuckets(
  stepBuckets: (number | null)[],
  skeleton: { start: Date; end: Date }[],
  records: StepRecordInput[],
): (number | null)[] {
  const result = stepBuckets.slice();
  const zeroBuckets: {
    index: number;
    start: number;
    end: number;
    byOrigin: Map<string, number>;
    lastKey: string | null;
    lastTotal: number;
  }[] = [];
  for (let index = 0; index < stepBuckets.length; index += 1) {
    if (stepBuckets[index] !== 0) continue;
    const bucket = skeleton[index];
    if (!bucket) continue;
    const start = bucket.start.getTime();
    const end = bucket.end.getTime();
    if (end > start) zeroBuckets.push({ index, start, end, byOrigin: new Map(), lastKey: null, lastTotal: 0 });
  }
  if (!zeroBuckets.length) return result;
  const addShare = (bucket: (typeof zeroBuckets)[number], key: string, share: number) => {
    if (key === bucket.lastKey) {
      bucket.lastTotal += share;
    } else {
      if (bucket.lastKey !== null) bucket.byOrigin.set(bucket.lastKey, bucket.lastTotal);
      bucket.lastKey = key;
      bucket.lastTotal = (bucket.byOrigin.get(key) ?? 0) + share;
    }
  };
  let ordered = true;
  for (let index = 1; index < zeroBuckets.length; index += 1) {
    const previous = zeroBuckets[index - 1]!;
    const current = zeroBuckets[index]!;
    if (current.start < previous.start || current.end < previous.end) {
      ordered = false;
      break;
    }
  }
  if (!ordered) {
    for (const bucket of zeroBuckets) {
      for (const record of records) {
        if (!(record.count > 0) || !(record.end > record.start)) continue;
        const overlap = Math.min(bucket.end, record.end) - Math.max(bucket.start, record.start);
        if (overlap <= 0) continue;
        const share = record.count * (overlap / (record.end - record.start));
        addShare(bucket, record.origin ?? record.source ?? '', share);
      }
    }
  } else {
    let pointer = 0;
    let previousStart = Number.NEGATIVE_INFINITY;
    let sweepFailed = false;
    for (const record of records) {
      if (!(record.count > 0) || !(record.end > record.start)) continue;
      if (record.start < previousStart) {
        sweepFailed = true;
        break;
      }
      previousStart = record.start;
      while (pointer < zeroBuckets.length && zeroBuckets[pointer]!.end <= record.start) pointer += 1;
      const key = record.origin ?? record.source ?? '';
      for (let bucketIndex = pointer; bucketIndex < zeroBuckets.length; bucketIndex += 1) {
        const bucket = zeroBuckets[bucketIndex]!;
        if (bucket.start >= record.end) break;
        const overlap = Math.min(bucket.end, record.end) - Math.max(bucket.start, record.start);
        if (overlap <= 0) continue;
        addShare(bucket, key, record.count * (overlap / (record.end - record.start)));
      }
    }
    if (sweepFailed) {
      for (const bucket of zeroBuckets) {
        bucket.byOrigin.clear();
        bucket.lastKey = null;
        bucket.lastTotal = 0;
      }
      const zeroEnds = zeroBuckets.map(bucket => bucket.end);
      for (const record of records) {
        if (!(record.count > 0) || !(record.end > record.start)) continue;
        const key = record.origin ?? record.source ?? '';
        let low = 0;
        let high = zeroEnds.length;
        while (low < high) {
          const middle = (low + high) >>> 1;
          if (zeroEnds[middle]! <= record.start) low = middle + 1;
          else high = middle;
        }
        for (let bucketIndex = low; bucketIndex < zeroBuckets.length; bucketIndex += 1) {
          const bucket = zeroBuckets[bucketIndex]!;
          if (bucket.start >= record.end) break;
          const overlap = Math.min(bucket.end, record.end) - Math.max(bucket.start, record.start);
          if (overlap <= 0) continue;
          addShare(bucket, key, record.count * (overlap / (record.end - record.start)));
        }
      }
    }
  }
  for (const bucket of zeroBuckets) {
    if (bucket.lastKey !== null) bucket.byOrigin.set(bucket.lastKey, bucket.lastTotal);
    if (!bucket.byOrigin.size) continue;
    let best = Number.NEGATIVE_INFINITY;
    for (const candidate of bucket.byOrigin.values()) {
      if (candidate > best) best = candidate;
    }
    result[bucket.index] = Math.round(best);
  }
  return result;
}

const DERIVED_GAP_MS = 5 * 60 * 1000;
const DERIVED_MIN_MINUTES = 3;
const DERIVED_MIN_STEPS = 150;
const DERIVED_MIN_CADENCE = 50; // steps per minute, a slow stroll

interface DerivedCandidate {
  start: number;
  end: number;
  steps: number;
  source: string | null;
  seenMark?: number;
}

function overlapFraction(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  const overlap = Math.min(aEnd, bEnd) - Math.max(aStart, bStart);
  if (overlap <= 0) return 0;
  return overlap / Math.max(1, aEnd - aStart);
}

/**
 * Group contiguous real step records into walking sessions. Records are
 * grouped per source first (phone and watch never double count), merged
 * across gaps of up to 5 minutes, and only kept when they look like an
 * actual walk: at least 3 minutes, 150 steps and a 50+ steps/min cadence.
 * Candidates overlapping a real workout/exercise window are dropped because
 * the recorded session already describes that walk.
 */
export function deriveWalkingSessions(
  stepRecords: StepRecordInput[],
  options: {
    distanceRecords?: IntervalValueInput[];
    energyRecords?: IntervalValueInput[];
    excludeWindows?: { start: number; end: number }[];
    limit?: number;
  } = {},
): WalkingSession[] {
  const bySource = new Map<string, StepRecordInput[]>();
  let lastGroupKey: string | null = null;
  let lastGroupList: StepRecordInput[] | null = null;
  for (const record of stepRecords) {
    if (!(record.count > 0) || !(record.end > record.start)) continue;
    const key = record.origin ?? record.source ?? '';
    if (key === lastGroupKey && lastGroupList) {
      lastGroupList.push(record);
      continue;
    }
    const list = bySource.get(key);
    if (list) {
      list.push(record);
      lastGroupList = list;
    } else {
      lastGroupList = [record];
      bySource.set(key, lastGroupList);
    }
    lastGroupKey = key;
  }

  const candidates: DerivedCandidate[] = [];
  for (const [, records] of bySource) {
    const source = records[0]?.source ?? null;
    let recordsOrdered = true;
    for (let index = 1; index < records.length; index += 1) {
      if (records[index]!.start < records[index - 1]!.start) {
        recordsOrdered = false;
        break;
      }
    }
    const sorted = recordsOrdered ? records : records.sort((a, b) => a.start - b.start);
    let current: DerivedCandidate | null = null;
    let coveredUntil = 0;
    const flush = () => { if (current) candidates.push(current); current = null; };
    for (const record of sorted) {
      if (!current || record.start - current.end > DERIVED_GAP_MS) {
        flush();
        current = { start: record.start, end: record.end, steps: record.count, source };
        coveredUntil = record.end;
        continue;
      }
      // Overlapping records from the same source: count only the new slice.
      const freshMs = Math.max(0, record.end - Math.max(record.start, coveredUntil));
      const share = freshMs / (record.end - record.start);
      current.steps += record.count * share;
      current.end = Math.max(current.end, record.end);
      coveredUntil = Math.max(coveredUntil, record.end);
    }
    flush();
  }

  let plausibleWrite = 0;
  for (let read = 0; read < candidates.length; read += 1) {
    const candidate = candidates[read]!;
    const minutes = (candidate.end - candidate.start) / 60000;
    if (minutes >= DERIVED_MIN_MINUTES
      && candidate.steps >= DERIVED_MIN_STEPS
      && candidate.steps / minutes >= DERIVED_MIN_CADENCE) {
      candidates[plausibleWrite] = candidate;
      plausibleWrite += 1;
    }
  }
  candidates.length = plausibleWrite;
  const plausible = candidates;
  const excludeWindows = options.excludeWindows ?? [];
  let walks = plausible;
  if (excludeWindows.length && plausible.length) {
    let orderedWindows = true;
    let windowsSorted = true;
    for (let index = 0; index < excludeWindows.length; index += 1) {
      const window = excludeWindows[index]!;
      if (!Number.isFinite(window.start) || !Number.isFinite(window.end) || window.end <= window.start) {
        orderedWindows = false;
        break;
      }
      if (index > 0 && window.start < excludeWindows[index - 1]!.start) windowsSorted = false;
    }
    if (orderedWindows) {
      const sortedWindows = windowsSorted ? excludeWindows : [...excludeWindows].sort((a, b) => a.start - b.start);
      const windowStarts = sortedWindows.map(window => window.start);
      const prefixMaxEnd: number[] = [];
      let maxEnd = Number.NEGATIVE_INFINITY;
      for (const window of sortedWindows) {
        maxEnd = Math.max(maxEnd, window.end);
        prefixMaxEnd.push(maxEnd);
      }
      walks = plausible.filter(candidate => {
        const first = upperBound(prefixMaxEnd, candidate.start);
        const last = lowerBound(windowStarts, candidate.end);
        for (let index = first; index < last; index += 1) {
          const window = sortedWindows[index];
          if (window && overlapFraction(candidate.start, candidate.end, window.start, window.end) >= 0.5) {
            return false;
          }
        }
        return true;
      });
    } else {
      walks = plausible.filter(candidate => (
        !excludeWindows.some(window => overlapFraction(candidate.start, candidate.end, window.start, window.end) >= 0.5)
      ));
    }
  }

  // The same walk recorded by two sources: keep the richer one only.
  const kept: DerivedCandidate[] = [];
  const keptByHour = new Map<number, DerivedCandidate[]>();
  const longKept: DerivedCandidate[] = [];
  let seenMark = 0;
  for (const candidate of walks.sort((a, b) => b.steps - a.steps)) {
    const firstHour = Math.floor(candidate.start / 3600000);
    const lastHour = Math.floor((candidate.end - 1) / 3600000);
    let blocked: boolean;
    if (lastHour - firstHour > 64) {
      blocked = kept.some(k => overlapFraction(candidate.start, candidate.end, k.start, k.end) >= 0.5);
    } else {
      blocked = longKept.some(k => overlapFraction(candidate.start, candidate.end, k.start, k.end) >= 0.5);
      if (!blocked) {
        seenMark += 1;
        for (let hour = firstHour; hour <= lastHour && !blocked; hour += 1) {
          const bucket = keptByHour.get(hour);
          if (!bucket) continue;
          for (const k of bucket) {
            if (k.seenMark === seenMark) continue;
            k.seenMark = seenMark;
            if (overlapFraction(candidate.start, candidate.end, k.start, k.end) >= 0.5) {
              blocked = true;
              break;
            }
          }
        }
      }
    }
    if (blocked) continue;
    kept.push(candidate);
    if (lastHour - firstHour > 64) {
      longKept.push(candidate);
    } else {
      for (let hour = firstHour; hour <= lastHour; hour += 1) {
        const bucket = keptByHour.get(hour);
        if (bucket) bucket.push(candidate);
        else keptByHour.set(hour, [candidate]);
      }
    }
  }

  const distanceRecords = options.distanceRecords ?? [];
  const energyRecords = options.energyRecords ?? [];
  return kept
    .sort((a, b) => b.start - a.start)
    .slice(0, options.limit ?? 30)
    .map(candidate => {
      const durationMinutes = (candidate.end - candidate.start) / 60000;
      const distanceMeters = intervalValueForWindow(distanceRecords, candidate.start, candidate.end, candidate.source);
      return {
        id: `derived-${candidate.start}-${candidate.end}`,
        kind: 'derived' as const,
        label: 'Walk (derived from step records)',
        start: new Date(candidate.start).toISOString(),
        end: new Date(candidate.end).toISOString(),
        durationMinutes,
        steps: Math.round(candidate.steps),
        distanceMeters,
        activeCalories: intervalValueForWindow(energyRecords, candidate.start, candidate.end, candidate.source),
        paceMinPerKm: paceMinPerKm(durationMinutes, distanceMeters),
        source: candidate.source,
      };
    });
}

/** Check every 30 seconds for a new local day, and only refresh the
 * same day's native reading every 60 seconds. The caller owns the
 * focus/foreground lifetime and creates a new clock on re-entry. */
export function createStepsRefreshClock(dayAtStart: string): (day: string) => 'day' | 'interval' | null {
  let day = dayAtStart;
  let ticks = 0;
  return nextDay => {
    if (nextDay !== day) { day = nextDay; ticks = 0; return 'day'; }
    ticks += 1;
    if (ticks < 2) return null;
    ticks = 0;
    return 'interval';
  };
}
