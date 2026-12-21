import React, { useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { FeedbackPressable } from './Motion';
import Droplets from 'lucide-react-native/icons/droplets';
import Plus from 'lucide-react-native/icons/plus';
import Undo2 from 'lucide-react-native/icons/undo-2';
import { resolveWaterGoalMl } from '../shared/nutrition';
import { useIsFocused } from 'expo-router';
import { useNutritionPick } from '../src/store';
import { hapticStrongSelection, hapticWaterDrop } from '../src/utils/haptics';
import HydrationLiquid from './HydrationLiquid';
import PhaseOneAnimation from './PhaseOneAnimation';
import { C, Card, s } from './ui';
import { useAppTheme } from '../src/theme/ThemeContext';
import { formatWaterMl, formatWaterPairMl } from '../shared/appSettingsLogic';
import { waterIsFloor } from '../shared/water';
export { waterIsFloor, weeklyWaterIsFloor } from '../shared/water';

const validWaterMl = (value: number | undefined): value is number =>
  value !== undefined && Number.isFinite(value) && value >= 0;
export function waterTotalMl(
  waterLogs: readonly { date: string; amountMl: number }[],
  entries: readonly { name: string; waterMl?: number; macros: { calories: number } }[],
  date: string,
): number {
  const logged = waterLogs.filter(l => l.date === date && validWaterMl(l.amountMl)).reduce((sum, l) => sum + l.amountMl, 0);
  const fromFood = entries.reduce((sum, entry) => sum + (validWaterMl(entry.waterMl) ? entry.waterMl : 0), 0);
  return Math.round(logged + fromFood);
}
export function hasKnownWater(
  waterLogs: readonly { date: string; amountMl: number }[],
  entries: readonly { date: string; waterMl?: number }[],
  dates: readonly string[],
): boolean {
  return waterLogs.some(log => dates.includes(log.date) && validWaterMl(log.amountMl) && log.amountMl > 0)
    || entries.some(entry => dates.includes(entry.date) && validWaterMl(entry.waterMl) && entry.waterMl > 0);
}

// Memoised: Home rerenders for clock and health steps must not repaint
// this card. Its own pick still rerenders it when water or food changes,
// and useAppTheme keeps its colours correct across a theme flip.
export default React.memo(function HydrationCard({ date }: { date?: string }) {
  useAppTheme();
  const n = useNutritionPick(['addWater', 'appSettings', 'baseGoals', 'deleteWater', 'logs', 'profile', 'selectedDate', 'waterLogs']);
  const focused = useIsFocused();
  const day = date ?? n.selectedDate;
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState('');
  const entries = useMemo(() => n.logs.filter(l => l.date === day), [day, n.logs]);
  const dayWaterLogs = useMemo(() => n.waterLogs.filter(l => l.date === day), [day, n.waterLogs]);
  const total = useMemo(() => waterTotalMl(dayWaterLogs, entries, day), [day, dayWaterLogs, entries]);
  const floor = useMemo(() => waterIsFloor(entries), [entries]);
  const goal = resolveWaterGoalMl(n.profile, n.baseGoals);
  const glass = n.appSettings.glassSizeMl > 0 ? Math.round(n.appSettings.glassSizeMl) : 250;
  const waterUnit = n.appSettings.waterUnit;
  const latest = dayWaterLogs.reduce<typeof dayWaterLogs[number] | undefined>((best, item) => (!best || item.createdAt.localeCompare(best.createdAt) > 0 ? item : best), undefined);
  const act = async (fn: () => Promise<void>) => {
    // The disabled state only lands after a rerender, so a rapid double
    // tap could add two glasses. The ref closes that window.
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save water.'); } finally { busyRef.current = false; setBusy(false); }
  };
  return <Card>
    <View style={s.row}>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={s.label}>Water</Text>
        <Text style={s.sub}>{floor ? 'Logged water plus known food water. Some food water is unknown so this total is a floor.' : 'Logged water and known food water count in this total.'}</Text>
      </View>
      <PhaseOneAnimation kind="waterDrop" size={38} active={focused} fallback={<Droplets color={C.blue} size={22} />} />
    </View>
    <View style={[s.row, { alignItems: 'flex-end', flexWrap: 'wrap' }]}>
      <Text style={{ color: C.blue, fontSize: 32, fontWeight: '900' }}>{floor ? '≥' : ''}{formatWaterPairMl(total, goal, waterUnit)}</Text>
      <Text style={s.sub}>{floor ? '≥' : ''}{formatWaterMl(total, waterUnit)} · {goal > 0 ? `${floor ? '≥' : ''}${Math.round(total / goal * 100)}%` : 'Unknown percent'}</Text>
    </View>
    <HydrationLiquid active={focused} fraction={goal > 0 ? Math.min(1, total / goal) : 0} />
    <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel={'Add ' + formatWaterMl(glass, waterUnit) + ' water'} disabled={busy}
        onPress={() => void act(async () => { await n.addWater(glass, day); void hapticStrongSelection(); void hapticWaterDrop(); })}
        style={{ flex: 1, minWidth: 0, minHeight: 50, justifyContent: 'center', flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: C.blue, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 12, opacity: busy ? 0.55 : 1 }}>
        <Plus color={C.onAccent} size={17} strokeWidth={3} />
        <Text style={{ color: C.onAccent, fontSize: 14, fontWeight: '900' }}>{formatWaterMl(glass, waterUnit)}</Text>
      </FeedbackPressable>
      {!!latest && <FeedbackPressable accessibilityRole="button" accessibilityLabel="Undo last water" disabled={busy}
        onPress={() => void act(async () => { await n.deleteWater(latest.id); void hapticStrongSelection(); })}
        style={{ flex: 1, minWidth: 0, minHeight: 50, justifyContent: 'center', flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 12, opacity: busy ? 0.55 : 1 }}>
        <Undo2 color={C.muted} size={16} />
        <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>Undo</Text>
      </FeedbackPressable>}
    </View>
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
  </Card>;
});
