import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { validWaterMl, waterIsFloor } from '../shared/water';
export { hasKnownWater, waterIsFloor, weeklyWaterIsFloor } from '../shared/water';

export function waterTotalMl(
  waterLogs: readonly { date: string; amountMl: number }[],
  entries: readonly { name: string; waterMl?: number; macros: { calories: number } }[],
  date: string,
): number {
  const logged = waterLogs.reduce((sum, l) => sum + (l.date === date && validWaterMl(l.amountMl) ? l.amountMl : 0), 0);
  const fromFood = entries.reduce((sum, entry) => sum + (validWaterMl(entry.waterMl) ? entry.waterMl : 0), 0);
  return Math.round(logged + fromFood);
}
// Memoised: Home rerenders for clock and health steps must not repaint
// this card. Its own pick still rerenders it when water or food changes,
// and useAppTheme keeps its colours correct across a theme flip.
export default React.memo(function HydrationCard({ date }: { date?: string }) {
  useAppTheme();
  const n = useNutritionPick(['addWater', 'appSettings', 'baseGoals', 'deleteWater', 'logs', 'profile', 'selectedDate', 'user', 'waterLogs']);
  const focused = useIsFocused();
  const day = date ?? n.selectedDate;
  const scope = useMemo(() => ({ owner: n.user?.id, day }), [n.user?.id, day]);
  const current = useRef<typeof scope | null>(null);
  useLayoutEffect(() => {
    current.current = scope;
    return () => { current.current = null; };
  }, [scope]);
  const busyRef = useRef<typeof scope | null>(null);
  const [feedback, setFeedback] = useState<{ scope: typeof scope; busy: boolean; error: string } | null>(null);
  const busy = feedback?.scope === scope && feedback.busy;
  const error = feedback?.scope === scope ? feedback.error : '';
  const entries = useMemo(() => n.logs.filter(l => l.date === day), [day, n.logs]);
  const dayWaterLogs = useMemo(() => n.waterLogs.filter(l => l.date === day), [day, n.waterLogs]);
  const total = useMemo(() => waterTotalMl(dayWaterLogs, entries, day), [day, dayWaterLogs, entries]);
  const floor = useMemo(() => waterIsFloor(entries), [entries]);
  const goal = resolveWaterGoalMl(n.profile, n.baseGoals);
  const glass = n.appSettings.glassSizeMl > 0 ? Math.round(n.appSettings.glassSizeMl) : 250;
  const waterUnit = n.appSettings.waterUnit;
  const latest = useMemo(() => {
    let best: typeof dayWaterLogs[number] | undefined;
    let latestTime = -Infinity;
    for (const item of dayWaterLogs) {
      const time = Date.parse(item.createdAt);
      // Sync/import can preserve an ISO offset. Lexical order is not time order.
      if (!best || time > latestTime) {
        best = item;
        latestTime = Number.isFinite(time) ? time : -Infinity;
      }
    }
    return best;
  }, [dayWaterLogs]);
  const act = async (fn: () => Promise<unknown>, waterDrop = false) => {
    if (current.current !== scope || busyRef.current === scope) return;
    busyRef.current = scope;
    setFeedback({ scope, busy: true, error: '' });
    let message = '';
    try {
      await fn();
      if (current.current !== scope) return;
      void hapticStrongSelection();
      if (waterDrop) void hapticWaterDrop();
    } catch (e) {
      message = e instanceof Error ? e.message : 'Could not save water.';
    } finally {
      if (busyRef.current === scope) busyRef.current = null;
      if (current.current === scope) setFeedback({ scope, busy: false, error: message });
    }
  };
  return <Card>
    <View style={s.row}>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={s.label}>Water</Text>
        <Text style={s.sub}>{floor ? 'Some food water is unknown; total is at least this.' : 'Drinks and known food water.'}</Text>
      </View>
      <PhaseOneAnimation kind="waterDrop" size={28} active={focused} loop={false} fallback={<Droplets color={C.blue} size={22} />} />
    </View>
    <View style={[s.row, { alignItems: 'flex-end', flexWrap: 'wrap' }]}>
      <Text style={{ color: C.text, fontSize: 30, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{floor ? '≥' : ''}{formatWaterPairMl(total, goal, waterUnit)}</Text>
      <Text style={s.sub}>{floor ? '≥' : ''}{formatWaterMl(total, waterUnit)} · {goal > 0 ? `${floor ? '≥' : ''}${Math.round(total / goal * 100)}%` : 'Unknown percent'}</Text>
    </View>
    <HydrationLiquid active={focused} fraction={goal > 0 ? Math.min(1, total / goal) : 0} />
    <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel={'Add ' + formatWaterMl(glass, waterUnit) + ' water'} disabled={busy}
        onPress={() => void act(() => n.addWater(glass, day), true)}
        style={{ flex: 1, minWidth: 0, minHeight: 50, justifyContent: 'center', flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: C.text, borderRadius: 15, paddingHorizontal: 18, paddingVertical: 12, opacity: busy ? 0.55 : 1 }}>
        <Plus color={C.bg} size={17} strokeWidth={3} />
        <Text style={{ color: C.bg, fontSize: 14, fontWeight: '700' }}>{formatWaterMl(glass, waterUnit)}</Text>
      </FeedbackPressable>
      {!!latest && <FeedbackPressable accessibilityRole="button" accessibilityLabel="Undo last water" disabled={busy}
        onPress={() => void act(() => n.deleteWater(latest.id))}
        style={{ flex: 1, minWidth: 0, minHeight: 50, justifyContent: 'center', flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 15, paddingHorizontal: 16, paddingVertical: 12, opacity: busy ? 0.55 : 1 }}>
        <Undo2 color={C.muted} size={16} />
        <Text style={{ color: C.text, fontSize: 13, fontWeight: '600' }}>Undo</Text>
      </FeedbackPressable>}
    </View>
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
  </Card>;
});
