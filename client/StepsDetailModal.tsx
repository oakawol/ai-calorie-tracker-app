import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { Footprints, X } from 'lucide-react-native';
import {
  HEALTH_PROVIDER_NAME, readStepsDetail,
  type StepsDetail, type StepsRange, type WalkingSession,
} from '../src/services/healthKit';
import { localDate, shiftDate } from '../shared/dates';
import { hapticTabSelect } from '../src/utils/haptics';
import { Button, C, Progress, s } from './ui';

const RANGES: { id: StepsRange; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
];

function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}
function dayLabel(iso: string): string {
  const date = localDate(new Date(iso));
  if (date === localDate()) return 'Today';
  if (date === shiftDate(localDate(), -1)) return 'Yesterday';
  return new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
function durationLabel(minutes: number): string {
  const total = Math.max(1, Math.round(minutes));
  return total < 60 ? `${total} min` : `${Math.floor(total / 60)}h ${String(total % 60).padStart(2, '0')}m`;
}
function distanceLabel(meters: number | null): string | null {
  if (meters === null) return null;
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(meters >= 10000 ? 1 : 2)} km`;
}
function paceLabel(pace: number | null): string | null {
  if (pace === null || !Number.isFinite(pace)) return null;
  const minutes = Math.floor(pace);
  const seconds = Math.round((pace - minutes) * 60);
  return seconds === 60 ? `${minutes + 1}:00 /km` : `${minutes}:${String(seconds).padStart(2, '0')} /km`;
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
  if (detail.range === 'day') return index % 6 === 0 ? bucketLabel(detail, index).replace(' ', '') : '';
  if (detail.range === 'week') {
    return new Date(detail.buckets[index]?.start ?? '').toLocaleDateString('en-US', { weekday: 'narrow' });
  }
  return index % 7 === 0 || index === detail.buckets.length - 1
    ? String(new Date(detail.buckets[index]?.start ?? '').getDate()) : '';
}

function SessionRow({ session }: { session: WalkingSession }) {
  const parts = [
    durationLabel(session.durationMinutes),
    session.steps !== null ? `${session.steps.toLocaleString()} steps` : null,
    distanceLabel(session.distanceMeters),
    paceLabel(session.paceMinPerKm),
    session.activeCalories !== null ? `${Math.round(session.activeCalories)} kcal` : null,
  ].filter(Boolean) as string[];
  return <View style={{ backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 16, padding: 13, gap: 4 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <Footprints color={C.blue} size={16} />
      <Text style={{ color: C.text, fontSize: 14, fontWeight: '900', flexShrink: 1 }}>{session.label}</Text>
      {session.kind === 'derived' && <View style={{ backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
        <Text style={{ color: '#4A2E18', fontSize: 10, fontWeight: '900' }}>DERIVED</Text>
      </View>}
    </View>
    <Text style={[s.sub, { fontSize: 12 }]}>
      {dayLabel(session.start)} · {timeLabel(session.start)} – {timeLabel(session.end)}
      {session.source ? ` · ${session.source}` : ''}
    </Text>
    <Text style={{ color: C.text, fontSize: 13, fontWeight: '700' }}>{parts.join(' · ')}</Text>
    {session.steps === null && session.distanceMeters === null && (
      <Text style={[s.sub, { fontSize: 12 }]}>Steps and distance were not recorded for this session.</Text>
    )}
  </View>;
}

export default function StepsDetailModal({ visible, onClose, owner, stepsGoal }: {
  visible: boolean;
  onClose: () => void;
  owner?: string;
  stepsGoal: number;
}) {
  const [range, setRange] = useState<StepsRange>('day');
  const [detail, setDetail] = useState<StepsDetail | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [reload, setReload] = useState(0);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const result = await readStepsDetail(range, owner);
      setDetail(result);
      setSelected(null);
    } catch (e) {
      setDetail(null);
      setError(e instanceof Error ? e.message : `${HEALTH_PROVIDER_NAME} steps could not load.`);
    } finally {
      setLoaded(true);
      setLoading(false);
    }
  }, [range, owner]);

  useEffect(() => {
    if (visible) void load();
  }, [visible, load, reload]);

  const maxBucket = useMemo(
    () => Math.max(1, ...(detail?.buckets.map(b => b.steps ?? 0) ?? [1])),
    [detail],
  );
  const selectedBucket = detail && selected !== null ? detail.buckets[selected] : undefined;
  const days = range === 'day' ? 1 : range === 'week' ? 7 : 30;

  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
    <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' }}>
      <View style={{ backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: '92%', paddingTop: 20 }}>
        <View style={[s.row, { paddingHorizontal: 22, paddingBottom: 12 }]}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={{ color: C.text, fontSize: 20, fontWeight: '900' }}>Steps detail</Text>
            <Text style={[s.sub, { fontSize: 12 }]}>
              {detail
                ? `Source ${HEALTH_PROVIDER_NAME}${detail.sources.length ? ` · ${detail.sources.join(', ')}` : ''} · synced ${dayLabel(detail.syncedAt).toLowerCase()} ${timeLabel(detail.syncedAt)}`
                : `Real data from ${HEALTH_PROVIDER_NAME} only`}
            </Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close steps detail" onPress={onClose}
            style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center' }}>
            <X color={C.muted} size={19} />
          </Pressable>
        </View>

        <View style={{ flexDirection: 'row', gap: 6, marginHorizontal: 22, backgroundColor: C.cardInner, borderRadius: 14, padding: 4 }}>
          {RANGES.map(item => {
            const active = range === item.id;
            return <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`Show ${item.label.toLowerCase()} steps`}
              accessibilityState={{ selected: active }}
              onPress={() => { void hapticTabSelect(); setRange(item.id); }}
              style={{ flex: 1, borderRadius: 10, paddingVertical: 9, alignItems: 'center', backgroundColor: active ? C.blue : 'transparent' }}>
              <Text style={{ color: active ? '#FFFFFF' : C.muted, fontSize: 13, fontWeight: '900' }}>{item.label}</Text>
            </Pressable>;
          })}
        </View>

        <ScrollView contentContainerStyle={{ padding: 22, paddingTop: 16, gap: 14 }}>
          {loading && !detail ? (
            <View style={{ alignItems: 'center', gap: 10, paddingVertical: 28 }}>
              <ActivityIndicator color={C.blue} />
              <Text style={s.sub}>{HEALTH_PROVIDER_NAME} se steps la rahe hain…</Text>
            </View>
          ) : error ? (
            <View style={{ gap: 12 }}>
              <Text accessibilityRole="alert" style={[s.sub, { lineHeight: 20 }]}>{error}</Text>
              <Button title="Try again" secondary onPress={() => setReload(v => v + 1)} />
            </View>
          ) : loaded && !detail ? (
            <Text style={[s.sub, { lineHeight: 20 }]}>
              {HEALTH_PROVIDER_NAME} connected nahi hai, isliye steps detail nahi dikh raha. Profile me health connect karo, phir real hourly steps aur walking sessions yaha aayenge. Koi number invent nahi hoga.
            </Text>
          ) : detail ? <>
            {loading && <Text style={[s.sub, { fontSize: 12 }]}>Refreshing from {HEALTH_PROVIDER_NAME}…</Text>}
            <View style={{ gap: 6 }}>
              <Text style={{ color: C.text, fontSize: 34, fontWeight: '900' }}>
                {detail.totalSteps === null ? '—' : detail.totalSteps.toLocaleString()}
                <Text style={{ color: C.muted, fontSize: 14, fontWeight: '700' }}>
                  {range === 'day' ? ` / ${stepsGoal.toLocaleString()} goal` : ` steps · ${detail.totalSteps === null ? '—' : Math.round(detail.totalSteps / days).toLocaleString()} per day avg`}
                </Text>
              </Text>
              {range === 'day' && detail.totalSteps !== null && <Progress value={detail.totalSteps / Math.max(1, stepsGoal)} color={C.blue} />}
              <Text style={s.sub}>
                {[
                  distanceLabel(detail.totalDistanceMeters) ? `Distance ${distanceLabel(detail.totalDistanceMeters)}` : 'Distance unavailable',
                  detail.totalActiveCalories !== null ? `Active burn ${Math.round(detail.totalActiveCalories).toLocaleString()} kcal` : 'Active burn unavailable',
                ].join(' · ')}
              </Text>
            </View>

            {detail.totalSteps === null ? (
              <Text style={[s.sub, { lineHeight: 20 }]}>
                {HEALTH_PROVIDER_NAME} returned no steps for this range. Yeh permission band hone se bhi ho sakta hai. Profile me health reconnect karke dekho.
              </Text>
            ) : (
              <View style={{ gap: 6 }}>
                <View accessibilityLabel={`${range === 'day' ? 'Hourly' : 'Daily'} steps graph`}
                  style={{ flexDirection: 'row', alignItems: 'flex-end', gap: range === 'month' ? 2 : 4, height: 118 }}>
                  {detail.buckets.map((bucket, index) => {
                    const value = bucket.steps ?? 0;
                    const isSelected = selected === index;
                    return <Pressable key={bucket.start} accessibilityRole="button"
                      accessibilityLabel={`${bucketLabel(detail, index)}: ${value.toLocaleString()} steps`}
                      onPress={() => setSelected(isSelected ? null : index)}
                      style={{ flex: 1, height: 118, justifyContent: 'flex-end', alignItems: 'stretch' }}>
                      <View style={{
                        height: Math.max(3, (value / maxBucket) * 112),
                        borderRadius: 4,
                        backgroundColor: value === 0 ? C.line : isSelected ? C.coral : C.blue,
                        opacity: selected === null || isSelected ? 1 : 0.45,
                      }} />
                    </Pressable>;
                  })}
                </View>
                <View style={{ flexDirection: 'row', gap: range === 'month' ? 2 : 4 }}>
                  {detail.buckets.map((bucket, index) => (
                    <Text key={bucket.start} numberOfLines={1}
                      style={{ flex: 1, textAlign: 'center', color: C.muted, fontSize: range === 'week' ? 11 : 9, fontWeight: '700' }}>
                      {axisLabel(detail, index)}
                    </Text>
                  ))}
                </View>
                <Text style={[s.sub, { fontSize: 12 }]}>
                  {selectedBucket
                    ? `${bucketLabel(detail, selected ?? 0)} · ${(selectedBucket.steps ?? 0).toLocaleString()} steps${distanceLabel(selectedBucket.distanceMeters) ? ` · ${distanceLabel(selectedBucket.distanceMeters)}` : ''}${selectedBucket.activeCalories !== null ? ` · ${Math.round(selectedBucket.activeCalories)} kcal` : ''}`
                    : range === 'day' ? 'Har bar ek ghanta hai. Bar tap karo detail ke liye.' : 'Har bar ek din hai. Bar tap karo detail ke liye.'}
                </Text>
              </View>
            )}

            <View style={{ gap: 9 }}>
              <Text style={{ color: C.text, fontSize: 16, fontWeight: '900' }}>Walking sessions</Text>
              {detail.sessions.length ? detail.sessions.map(session => <SessionRow key={session.id} session={session} />) : (
                <Text style={[s.sub, { lineHeight: 19 }]}>Is range me koi walking session record nahi hua.</Text>
              )}
              {!!detail.sessions.some(session => session.kind === 'derived') && (
                <Text style={[s.sub, { fontSize: 12, lineHeight: 17 }]}>
                  Derived sessions real step records ko jod kar bane hain (5 minute tak ka gap, kam se kam 3 minute ki walk). Yeh recorded workout nahi hai, isliye label laga hai.
                </Text>
              )}
            </View>

            {detail.notes.map(note => (
              <Text key={note} style={[s.sub, { fontSize: 12, lineHeight: 17 }]}>{note}</Text>
            ))}
          </> : null}
          <View style={{ height: 8 }} />
        </ScrollView>
      </View>
    </View>
  </Modal>;
}
