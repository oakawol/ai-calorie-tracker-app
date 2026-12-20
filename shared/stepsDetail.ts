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
  while (cursor.getTime() < window.end.getTime()) {
    const next = window.bucketUnit === 'hour'
      ? new Date(cursor.getTime() + 60 * 60 * 1000)
      : (() => { const d = new Date(cursor); d.setDate(d.getDate() + 1); return d; })();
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
export function mergeBucketValues(
  skeleton: { start: Date; end: Date }[],
  values: { start: number; end?: number; value: number | null }[],
): (number | null)[] {
  const usable = values.filter(v => v.value !== null && Number.isFinite(v.value) && v.value >= 0);
  if (!usable.length) return skeleton.map(() => null);
  const merged = skeleton.map(() => 0);
  for (const item of usable) {
    // Provider period buckets can start before the requested window when
    // they align to a calendar boundary. Place each value in the skeleton
    // bucket it overlaps most instead of dropping it on a start mismatch.
    const itemEnd = (item as { end?: number }).end;
    let index = skeleton.findIndex(b => item.start >= b.start.getTime() && item.start < b.end.getTime());
    if (index < 0 && itemEnd && itemEnd > item.start) {
      let bestOverlap = 0;
      skeleton.forEach((b, i) => {
        const overlap = Math.min(itemEnd, b.end.getTime()) - Math.max(item.start, b.start.getTime());
        if (overlap > bestOverlap) { bestOverlap = overlap; index = i; }
      });
    }
    if (index >= 0) merged[index] = (merged[index] ?? 0) + (item.value as number);
  }
  return merged;
}

export function sumNullable(values: (number | null)[]): number | null {
  const present = values.filter((v): v is number => v !== null && Number.isFinite(v));
  return present.length ? present.reduce((a, b) => a + b, 0) : null;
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

/** Prorated sum of interval values overlapping a window, per source. */
function proratedBySource(
  records: IntervalValueInput[],
  start: number,
  end: number,
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const record of records) {
    if (!(record.value > 0) || !(record.end > record.start)) continue;
    const overlap = Math.min(end, record.end) - Math.max(start, record.start);
    if (overlap <= 0) continue;
    const share = record.value * (overlap / (record.end - record.start));
    const key = record.origin ?? record.source ?? '';
    totals.set(key, (totals.get(key) ?? 0) + share);
  }
  return totals;
}

/**
 * Distance/energy for a session from real overlapping records. Same-source
 * records win; otherwise the richest single source is used so overlapping
 * phone + watch records are never double counted. Null when nothing real
 * overlaps the session.
 */
export function intervalValueForWindow(
  records: IntervalValueInput[],
  start: number,
  end: number,
  preferredSource?: string | null,
): number | null {
  const totals = proratedBySource(records, start, end);
  if (!totals.size) return null;
  let preferred = preferredSource ? totals.get(preferredSource) : undefined;
  if (preferred === undefined && preferredSource) {
    const matchingOrigins = new Set(records.filter(r => r.source === preferredSource).map(r => r.origin ?? r.source ?? ''));
    const values = [...matchingOrigins].map(key => totals.get(key)).filter((v): v is number => v !== undefined);
    if (values.length) preferred = Math.max(...values);
  }
  const value = preferred !== undefined ? preferred : Math.max(...totals.values());
  return value > 0 ? value : null;
}


export function fillZeroStepBuckets(
  stepBuckets: (number | null)[],
  skeleton: { start: Date; end: Date }[],
  records: StepRecordInput[],
): (number | null)[] {
  return stepBuckets.map((aggregate, index) => {
    if (aggregate !== 0) return aggregate;
    const bucket = skeleton[index];
    if (!bucket) return aggregate;
    const byOrigin = new Map<string, number>();
    for (const record of records) {
      if (!(record.count > 0) || !(record.end > record.start)) continue;
      const overlap = Math.min(bucket.end.getTime(), record.end) - Math.max(bucket.start.getTime(), record.start);
      if (overlap <= 0) continue;
      const share = record.count * (overlap / (record.end - record.start));
      const key = record.origin ?? record.source ?? '';
      byOrigin.set(key, (byOrigin.get(key) ?? 0) + share);
    }
    return byOrigin.size ? Math.round(Math.max(...byOrigin.values())) : aggregate;
  });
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
  for (const record of stepRecords) {
    if (!(record.count > 0) || !(record.end > record.start)) continue;
    const key = record.origin ?? record.source ?? '';
    const list = bySource.get(key) ?? [];
    list.push(record);
    bySource.set(key, list);
  }

  const candidates: DerivedCandidate[] = [];
  for (const [, records] of bySource) {
    const source = records[0]?.source ?? null;
    const sorted = [...records].sort((a, b) => a.start - b.start);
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

  const walks = candidates.filter(candidate => {
    const minutes = (candidate.end - candidate.start) / 60000;
    return minutes >= DERIVED_MIN_MINUTES
      && candidate.steps >= DERIVED_MIN_STEPS
      && candidate.steps / minutes >= DERIVED_MIN_CADENCE
      && !(options.excludeWindows ?? []).some(w => overlapFraction(candidate.start, candidate.end, w.start, w.end) >= 0.5);
  });

  // The same walk recorded by two sources: keep the richer one only.
  const kept: DerivedCandidate[] = [];
  for (const candidate of [...walks].sort((a, b) => b.steps - a.steps)) {
    if (kept.some(k => overlapFraction(candidate.start, candidate.end, k.start, k.end) >= 0.5)) continue;
    kept.push(candidate);
  }

  return kept
    .sort((a, b) => b.start - a.start)
    .slice(0, options.limit ?? 30)
    .map(candidate => {
      const durationMinutes = (candidate.end - candidate.start) / 60000;
      const distanceMeters = intervalValueForWindow(options.distanceRecords ?? [], candidate.start, candidate.end, candidate.source);
      return {
        id: `derived-${candidate.start}-${candidate.end}`,
        kind: 'derived' as const,
        label: 'Walk (derived from step records)',
        start: new Date(candidate.start).toISOString(),
        end: new Date(candidate.end).toISOString(),
        durationMinutes,
        steps: Math.round(candidate.steps),
        distanceMeters,
        activeCalories: intervalValueForWindow(options.energyRecords ?? [], candidate.start, candidate.end, candidate.source),
        paceMinPerKm: paceMinPerKm(durationMinutes, distanceMeters),
        source: candidate.source,
      };
    });
}
