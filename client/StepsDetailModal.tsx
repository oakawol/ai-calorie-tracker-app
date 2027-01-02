import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Footprints from 'lucide-react-native/icons/footprints';
import X from 'lucide-react-native/icons/x';
import {
  HEALTH_PROVIDER_NAME, readStepsDetail,
  type StepsDetail, type StepsRange, type WalkingSession,
} from '../src/services/healthKit';
import { localDate, shiftDate } from '../shared/dates';
import { hapticStrongSelection, hapticTabSelect } from '../src/utils/haptics';
import { Button, C, glassTokens, Progress, s } from './ui';
import GuardedBlurView from './GuardedBlurView';
import { useAppTheme } from '../src/theme/ThemeContext';
import { useNutritionPick } from '../src/store';
import { formatDistanceKm } from '../shared/appSettingsLogic';
import { FeedbackPressable } from './Motion';

// Keep one formatter per style, but do not freeze the device's zone when
// this module is imported. Shift each instant by its *own* local offset
// (including DST) and render that wall clock through a fixed UTC formatter.
const TIME_FORMAT = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
const DAY_FORMAT = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const WEEKDAY_FORMAT = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
function wallTime(date: Date) { return date.getTime() - date.getTimezoneOffset() * 60000; }
const NUMBER_FORMAT = new Intl.NumberFormat();

const RANGES: { id: StepsRange; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
];

export function friendlySourceName(source: string): string {
  const lower = source.toLowerCase();
  if (lower.includes('shealth') || lower.includes('samsung') || lower.includes('com.sec.')) return 'Samsung Health';
  if (lower.includes('fitness') || lower.includes('google')) return 'Google Fit';
  if (lower.includes('fitbit')) return 'Fitbit';
  if (lower.includes('garmin')) return 'Garmin Connect';
  if (/^[a-z0-9_]+(\.[a-z0-9_]+)+/i.test(source) || /^[a-f0-9]{16,}$/i.test(source)) return 'Connected app';
  return source;
}
function sourceLine(detail: StepsDetail): string {
  const names = [...new Set(detail.sources.map(friendlySourceName).filter(name => name !== HEALTH_PROVIDER_NAME))];
  return names.length ? `${names.join(', ')} via ${HEALTH_PROVIDER_NAME}` : HEALTH_PROVIDER_NAME;
}
function timeLabel(iso: string): string {
  return TIME_FORMAT.format(wallTime(new Date(iso)));
}
function dayLabel(iso: string): string {
  const t = new Date(iso);
  const date = localDate(t);
  if (date === localDate()) return 'Today';
  if (date === shiftDate(localDate(), -1)) return 'Yesterday';
  return DAY_FORMAT.format(wallTime(t));
}
function durationLabel(minutes: number): string {
  const total = Math.max(1, Math.round(minutes));
  return total < 60 ? `${total} min` : `${Math.floor(total / 60)}h ${String(total % 60).padStart(2, '0')}m`;
}
function distanceLabel(meters: number | null, unitSystem: 'metric' | 'imperial' = 'metric'): string | null {
  if (meters === null) return null;
  if (unitSystem === 'imperial') return formatDistanceKm(meters / 1000, unitSystem);
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(meters >= 10000 ? 1 : 2)} km`;
}
function paceLabel(pace: number | null, unitSystem: 'metric' | 'imperial' = 'metric'): string | null {
  if (pace === null || !Number.isFinite(pace)) return null;
  const value = unitSystem === 'imperial' ? pace * 1.609344 : pace;
  const minutes = Math.floor(value);
  const seconds = Math.round((value - minutes) * 60);
  const unit = unitSystem === 'imperial' ? '/mi' : '/km';
  return seconds === 60 ? `${minutes + 1}:00 ${unit}` : `${minutes}:${String(seconds).padStart(2, '0')} ${unit}`;
}
function bucketLabel(detail: StepsDetail, index: number): string {
  const bucket = detail.buckets[index];
  if (!bucket) return '';
  if (detail.range === 'day') {
    const hour = new Date(bucket.start).getHours();
    return hour === 0 ? '12 AM' : hour === 12 ? '12 PM' : hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
  }
  return dayLabel(bucket.start);
}
function axisLabel(detail: StepsDetail, index: number): string {
  if (detail.range === 'day') {
    if (index % 4 !== 0) return '';
    const hour = new Date(detail.buckets[index]?.start ?? '').getHours();
    return hour === 0 ? '12a' : hour === 12 ? '12p' : hour < 12 ? `${hour}a` : `${hour - 12}p`;
  }
  if (detail.range === 'week') {
    const bucket = detail.buckets[index];
    return bucket ? WEEKDAY_FORMAT.format(wallTime(new Date(bucket.start))).slice(0, 2) : '';
  }
  return index % 5 === 0 || index === detail.buckets.length - 1
    ? String(new Date(detail.buckets[index]?.start ?? '').getDate()) : '';
}

const SessionRow = React.memo(function SessionRow({ session, unitSystem }: { session: WalkingSession; unitSystem: 'metric' | 'imperial' }) {
  const parts = [
    durationLabel(session.durationMinutes),
    session.steps !== null ? `${NUMBER_FORMAT.format(session.steps)} steps` : null,
    distanceLabel(session.distanceMeters, unitSystem),
    paceLabel(session.paceMinPerKm, unitSystem),
    session.activeCalories !== null ? `${Math.round(session.activeCalories)} kcal` : null,
  ].filter(Boolean) as string[];
  return <View style={{ backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 16, padding: 13, gap: 4 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <Footprints color={C.green} size={16} />
      <Text style={{ color: C.text, fontSize: 14, fontWeight: '900', flexShrink: 1 }}>{session.label}</Text>
      {session.kind === 'derived' && <View style={{ backgroundColor: '#F5F5F5', borderColor: '#737373', borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
        <Text style={{ color: '#4A2E18', fontSize: 10, fontWeight: '900' }}>DERIVED</Text>
      </View>}
    </View>
    <Text style={[s.sub, { fontSize: 12 }]}>
      {dayLabel(session.start)} · {timeLabel(session.start)} to {timeLabel(session.end)}
      {session.source ? ` · ${friendlySourceName(session.source)}` : ''}
    </Text>
    <Text style={{ color: C.text, fontSize: 13, fontWeight: '700' }}>{parts.join(' · ')}</Text>
    {session.steps === null && session.distanceMeters === null && (
      <Text style={[s.sub, { fontSize: 12 }]}>Steps and distance unknown for this session.</Text>
    )}
    {session.steps !== null && session.distanceMeters === null && (
      <Text style={[s.sub, { fontSize: 12 }]}>Distance unknown for this session.</Text>
    )}
  </View>;
});

// Cache only the three range snapshots within this open sheet, never across
// accounts, closing/reopening, or calendar days. Short revisits need no new
// native provider query, and a cold range still gets a stable skeleton.
const RANGE_CACHE_MS = 30_000;
type DetailVisit = { owner?: string; day: string; visible: boolean };
type RangeSnapshot = {
  detail: StepsDetail | null;
  loading: boolean;
  error: string;
  loadedAt: number;
  request?: symbol;
};
type DetailCache = { visit: DetailVisit; ranges: Partial<Record<StepsRange, RangeSnapshot>> };

export default function StepsDetailModal({ visible, onClose, owner, stepsGoal }: {
  visible: boolean;
  onClose: () => void;
  owner?: string;
  stepsGoal: number;
}) {
  useAppTheme();
  const insets = useSafeAreaInsets();
  const n = useNutritionPick(['appSettings']);
  const unitSystem = n.appSettings.unitSystem;
  const [range, setRange] = useState<StepsRange>('day');
  const [selected, setSelected] = useState<number | null>(null);
  const [reload, setReload] = useState(0);
  const [sheetMounted, setSheetMounted] = useState(visible);
  useEffect(() => { if (visible) setSheetMounted(true); }, [visible]);
  const day = localDate();
  const visit = useMemo<DetailVisit>(() => ({ owner, day, visible }), [owner, day, visible]);
  const visitRef = useRef<DetailVisit | null>(visit);
  const [cache, setCache] = useState<DetailCache>(() => ({ visit, ranges: {} }));
  const cacheRef = useRef(cache);
  useLayoutEffect(() => {
    visitRef.current = visit;
    // Scope change invalidates even an A→B→A visit and any old read.
    if (cacheRef.current.visit !== visit) {
      const next = { visit, ranges: {} };
      cacheRef.current = next;
      setCache(next);
      setSelected(null);
    }
    return () => {
      if (visitRef.current === visit) visitRef.current = null;
    };
  }, [visit]);

  const load = useCallback(async () => {
    const isCurrent = () => visit.visible && visitRef.current === visit && localDate() === visit.day;
    if (!isCurrent()) return;
    const prior = cacheRef.current.ranges[range];
    if (prior?.loading) return; // rapid Day→Week→Day joins the same pending read
    if (prior?.detail && !prior.error && Date.now() - prior.loadedAt < RANGE_CACHE_MS) return;

    const request = Symbol('steps-range');
    const publish = (ranges: DetailCache['ranges']) => {
      if (!isCurrent()) return;
      const next = { visit, ranges };
      cacheRef.current = next;
      setCache(current => isCurrent() ? next : current);
    };
    publish({ ...cacheRef.current.ranges, [range]: {
      detail: prior?.detail ?? null, loading: true, error: '', loadedAt: prior?.loadedAt ?? 0, request,
    } });
    const ownsRequest = () => isCurrent() && cacheRef.current.ranges[range]?.request === request;
    try {
      const detail = await readStepsDetail(range, visit.owner);
      if (!ownsRequest()) return;
      if (detail && detail.range !== range) throw new Error('Steps range changed. Please try again.');
      const snapshot: RangeSnapshot = { detail, loading: false, error: '', loadedAt: Date.now() };
      if (!detail) {
        // Disconnection applies to all ranges. Drop the old snapshots and
        // pending request identities rather than displaying revoked data.
        publish({ day: snapshot, week: snapshot, month: snapshot });
      } else {
        publish({ ...cacheRef.current.ranges, [range]: snapshot });
      }
    } catch (e) {
      if (!ownsRequest()) return;
      publish({ ...cacheRef.current.ranges, [range]: {
        detail: prior?.detail ?? null, loading: false, loadedAt: prior?.loadedAt ?? 0,
        error: e instanceof Error ? e.message : `${HEALTH_PROVIDER_NAME} steps could not load.`,
      } });
    }
  }, [range, visit]);

  useEffect(() => {
    if (visible) void load();
  }, [visible, load, reload]);

  // A range's cached chart is painted immediately under its own label.
  // No old-range chart or account data can flash beneath a newly selected tab.
  const snapshot = cache.visit === visit ? cache.ranges[range] : undefined;
  const detail = snapshot?.detail?.range === range ? snapshot.detail : null;
  const loading = !snapshot || snapshot.loading;
  const visibleError = snapshot?.error ?? '';
  const visibleLoaded = Boolean(snapshot && !snapshot.loading);

  const maxBucket = useMemo(
    () => Math.max(1, ...(detail?.buckets.map(b => b.steps ?? 0) ?? [1])),
    [detail],
  );
  const selectedBucket = detail && selected !== null ? detail.buckets[selected] : undefined;
  // Read several times below; compute each once per render.
  const glass = glassTokens(C);
  const totalDistance = detail ? distanceLabel(detail.totalDistanceMeters, unitSystem) : null;
  const selectedDistance = selectedBucket ? distanceLabel(selectedBucket.distanceMeters, unitSystem) : null;
  const selectedLabel = selectedBucket ? bucketLabel(detail!, selected ?? 0) : '';
  const detailRange = detail?.range ?? range;
  const days = detailRange === 'day' ? 1 : detailRange === 'week' ? 7 : 30;

  return sheetMounted ? <Modal visible={visible} transparent statusBarTranslucent animationType="slide" onRequestClose={onClose}>
    <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.48)' }}>
      <FeedbackPressable feedback={false} accessibilityLabel="Close steps detail" onPress={onClose} style={StyleSheet.absoluteFill} />
      <View style={{ overflow: 'hidden', backgroundColor: glass.surfaceStrong, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: StyleSheet.hairlineWidth, borderColor: glass.border, height: '92%', maxHeight: '92%', paddingTop: 14 }}>
        <GuardedBlurView intensity={65} tint={glass.dark ? 'dark' : 'light'} fallbackColor={glass.surfaceStrong} />
        <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 999, backgroundColor: glass.border, marginBottom: 12 }} />
        <View style={[s.row, { paddingHorizontal: 22, paddingBottom: 12 }]}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={{ color: C.text, fontSize: 21, lineHeight: 27, fontWeight: '900', includeFontPadding: true }}>Steps detail</Text>
            <Text numberOfLines={2} style={[s.sub, { fontSize: 12, lineHeight: 18, minHeight: 36 }]}>
              {detail
                ? `${sourceLine(detail)} · synced ${dayLabel(detail.syncedAt).toLowerCase()} ${timeLabel(detail.syncedAt)}`
                : `Real data from ${HEALTH_PROVIDER_NAME} only`}
            </Text>
          </View>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Close steps detail" onPress={onClose}
            style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center' }}>
            <X color={C.muted} size={19} />
          </FeedbackPressable>
        </View>

        <View style={{ flexDirection: 'row', gap: 6, marginHorizontal: 22, backgroundColor: C.cardInner, borderRadius: 16, padding: 4, borderWidth: 1, borderColor: C.line }}>
          {RANGES.map(item => {
            const active = range === item.id;
            return <FeedbackPressable key={item.id} accessibilityRole="button" accessibilityLabel={`Show ${item.label.toLowerCase()} steps`}
              accessibilityState={{ selected: active }}
              onPress={() => { if (range !== item.id) { void hapticStrongSelection(); setSelected(null); setRange(item.id); } }}
              style={{ flex: 1, borderRadius: 12, paddingVertical: 10, alignItems: 'center', backgroundColor: active ? C.coral : 'transparent', borderWidth: 1, borderColor: active ? C.coral : 'transparent' }}>
              <Text style={{ color: active ? C.onAccent : C.muted, fontSize: 13, lineHeight: 18, fontWeight: '900', includeFontPadding: true }}>{item.label}</Text>
            </FeedbackPressable>;
          })}
        </View>

        <ScrollView style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ padding: 22, paddingTop: 16, gap: 14 }}>
          {!detail && (loading || !visibleLoaded) ? (
            <View style={{ gap: 12, paddingVertical: 14 }}>
              <View style={{ width: '44%', height: 30, borderRadius: 10, backgroundColor: C.cardInner }} />
              <View style={{ width: '68%', height: 14, borderRadius: 7, backgroundColor: C.cardInner }} />
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 120, marginTop: 8 }}>
                {[38, 64, 48, 86, 56, 72, 42, 60].map((pct, i) => (
                  <View key={i} style={{ flex: 1, height: `${pct}%`, borderRadius: 8, backgroundColor: C.line }} />
                ))}
              </View>
              <Text style={[s.sub, { textAlign: 'center', marginTop: 4 }]}>Loading steps from {HEALTH_PROVIDER_NAME}…</Text>
            </View>
          ) : visibleError && !detail ? (
            <View style={{ gap: 12 }}>
              <Text accessibilityRole="alert" style={[s.sub, { lineHeight: 20 }]}>{visibleError}</Text>
              <Button title="Try again" secondary onPress={() => setReload(v => v + 1)} />
            </View>
          ) : visibleLoaded && !detail ? (
            <Text style={[s.sub, { lineHeight: 20 }]}>
              {HEALTH_PROVIDER_NAME} is not connected yet. Connect it in Profile to see real hourly steps and walking sessions here. No numbers are invented.
            </Text>
          ) : detail ? <>
            {loading && <Text style={[s.sub, { fontSize: 12 }]}>Refreshing from {HEALTH_PROVIDER_NAME}…</Text>}
            {!!visibleError && <View style={{ gap: 6 }}><Text accessibilityRole="alert" style={[s.sub, { lineHeight: 18 }]}>Could not refresh. Showing last loaded data.</Text><Button title="Try again" secondary onPress={() => setReload(v => v + 1)} /></View>}
            <View style={{ gap: 6 }}>
              <Text style={{ color: C.text, fontSize: 34, fontWeight: '900' }}>
                {detail.totalSteps === null ? 'Unknown' : NUMBER_FORMAT.format(detail.totalSteps)}
                <Text style={{ color: C.muted, fontSize: 14, fontWeight: '700' }}>
                  {detailRange === 'day' ? ` / ${NUMBER_FORMAT.format(stepsGoal)} goal` : ` steps · ${detail.totalSteps === null ? 'Unknown' : NUMBER_FORMAT.format(Math.round(detail.totalSteps / days))} per day avg`}
                </Text>
              </Text>
              {detailRange === 'day' && detail.totalSteps !== null && <Progress value={detail.totalSteps / Math.max(1, stepsGoal)} color={C.green} />}
              <Text style={s.sub}>
                {[
                  totalDistance ? `Distance ${totalDistance}` : 'Distance unknown',
                  detail.totalActiveCalories !== null ? `Active burn ${NUMBER_FORMAT.format(Math.round(detail.totalActiveCalories))} kcal` : 'Active burn unknown',
                ].join(' · ')}
              </Text>
            </View>

            {detail.totalSteps === null ? (
              <Text style={[s.sub, { lineHeight: 20 }]}>
                {HEALTH_PROVIDER_NAME} returned no steps for this range. Check the permission in Profile and reconnect if needed.
              </Text>
            ) : !detail.buckets.some(bucket => bucket.steps !== null) ? (
              <Text style={[s.sub, { lineHeight: 20 }]}>
                {detailRange === 'day' ? 'Hourly' : 'Daily'} breakdown is unavailable. The total above is from {HEALTH_PROVIDER_NAME}.
              </Text>
            ) : (
              <View style={{ gap: 8, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.cardInner }}>
                <View accessibilityLabel={`${detailRange === 'day' ? 'Hourly' : 'Daily'} steps graph`}
                  style={{ flexDirection: 'row', alignItems: 'flex-end', gap: detailRange === 'month' ? 2 : 4, height: 118 }}>
                  {detail.buckets.map((bucket, index) => {
                    const value = bucket.steps ?? 0;
                    const isSelected = selected === index;
                    return <FeedbackPressable key={bucket.start} accessibilityRole="button"
                      accessibilityLabel={`${bucketLabel(detail, index)}: ${bucket.steps === null ? 'Steps unknown' : `${NUMBER_FORMAT.format(value)} steps`}`}
                      accessibilityState={{ selected: isSelected }}
                      onPress={() => { void hapticTabSelect(); setSelected(isSelected ? null : index); }}
                      style={{ flex: 1, height: 118, justifyContent: 'flex-end', alignItems: 'stretch' }}>
                      <View style={{
                        height: value === 0 ? 5 : Math.max(8, (value / maxBucket) * 112),
                        borderRadius: value === 0 ? 999 : 5,
                        backgroundColor: value === 0 ? C.line : isSelected ? C.coral : C.green,
                        opacity: selected === null || isSelected ? 1 : 0.45,
                      }} />
                    </FeedbackPressable>;
                  })}
                </View>
                <View style={{ flexDirection: 'row', gap: detailRange === 'month' ? 2 : 4 }}>
                  {detail.buckets.map((bucket, index) => (
                    <Text key={bucket.start} numberOfLines={1}
                      style={{ flex: 1, textAlign: 'center', color: C.muted, fontSize: detailRange === 'week' ? 11 : 9, fontWeight: '700' }}>
                      {axisLabel(detail, index)}
                    </Text>
                  ))}
                </View>
                <Text style={[s.sub, { fontSize: 12 }]}>
                  {selectedBucket
                    ? `${selectedLabel} · ${selectedBucket.steps === null ? 'Steps unknown' : `${NUMBER_FORMAT.format(selectedBucket.steps)} steps`} · ${selectedDistance ?? 'Distance unknown'}${selectedBucket.activeCalories !== null ? ` · ${Math.round(selectedBucket.activeCalories)} kcal` : ' · Active burn unknown'}`
                    : detailRange === 'day' ? 'Each bar is one hour. Tap a bar for detail.' : 'Each bar is one day. Tap a bar for detail.'}
                </Text>
              </View>
            )}

            <View style={{ gap: 9 }}>
              <Text style={{ color: C.text, fontSize: 16, fontWeight: '900' }}>Walking sessions</Text>
              {detail.sessions.length ? detail.sessions.map(session => <SessionRow key={session.id} session={session} unitSystem={unitSystem} />) : (
                <View style={{ alignItems: 'center', gap: 7, paddingVertical: 22, paddingHorizontal: 18, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.cardInner }}>
                  <View style={{ width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card, borderWidth: 1, borderColor: C.line }}>
                    <Footprints color={C.green} size={24} />
                  </View>
                  <Text style={{ color: C.text, fontSize: 14, lineHeight: 20, fontWeight: '900', textAlign: 'center', includeFontPadding: true }}>No walking sessions yet</Text>
                  <Text style={[s.sub, { fontSize: 12, lineHeight: 18, textAlign: 'center' }]}>Recorded walks in this range will appear here.</Text>
                </View>
              )}
              {!!detail.sessions.some(session => session.kind === 'derived') && (
                <Text style={[s.sub, { fontSize: 12, lineHeight: 17 }]}>
                  Derived sessions join real step records with gaps up to 5 minutes and walks of at least 3 minutes. They are labelled because they are not recorded workouts.
                </Text>
              )}
            </View>

            {detail.notes.map(note => (
              <Text key={note} style={[s.sub, { fontSize: 12, lineHeight: 17 }]}>{note}</Text>
            ))}
          </> : null}
          <View style={{ height: Math.max(14, insets.bottom + 8) }} />
        </ScrollView>
      </View>
    </View>
  </Modal> : null;
}
