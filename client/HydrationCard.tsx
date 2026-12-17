import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { FeedbackPressable } from './Motion';
import { Droplets, Plus, Undo2 } from 'lucide-react-native';
import { foodWaterEstimateMl, waterGoalMl } from '../shared/nutrition';
import { useIsFocused } from 'expo-router';
import { useNutritionActions, useNutritionData, useNutritionSession } from '../src/store';
import { hapticStrongSelection, hapticWaterDrop } from '../src/utils/haptics';
import HydrationLiquid from './HydrationLiquid';
import PhaseOneAnimation from './PhaseOneAnimation';
import { C, Card, s } from './ui';
import { formatWaterMl, formatWaterPairMl } from '../shared/appSettingsLogic';

export function waterTotalMl(
  waterLogs: readonly { date: string; amountMl: number }[],
  entries: readonly { name: string; waterMl?: number; macros: { calories: number } }[],
  date: string,
): number {
  const logged = waterLogs.filter(l => l.date === date).reduce((sum, l) => sum + l.amountMl, 0);
  const fromFood = entries.reduce((sum, entry) => sum + (entry.waterMl ?? foodWaterEstimateMl(entry.name, entry.macros.calories)), 0);
  return Math.round(logged + fromFood);
}

export default function HydrationCard({ date }: { date?: string }) {
  const data = useNutritionData(); const session = useNutritionSession(); const actions = useNutritionActions(); const n = { ...data, ...session, ...actions };
  const focused = useIsFocused();
  const day = date ?? n.selectedDate;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const entries = n.logs.filter(l => l.date === day);
  const total = waterTotalMl(n.waterLogs, entries, day);
  let goal = n.goals.waterMl ?? 0;
  if (!goal) { try { goal = waterGoalMl(n.profile); } catch { goal = 2500; } }
  const glass = n.appSettings.glassSizeMl > 0 ? Math.round(n.appSettings.glassSizeMl) : 250;
  const waterUnit = n.appSettings.waterUnit;
  const logs = n.waterLogs.filter(l => l.date === day);
  const latest = [...logs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save water.'); } finally { setBusy(false); }
  };
  return <Card>
    <View style={s.row}>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={s.label}>Water</Text>
        <Text style={s.sub}>Food water counts in this total.</Text>
      </View>
      <PhaseOneAnimation kind="waterDrop" size={38} active={focused} fallback={<Droplets color={C.blue} size={22} />} />
    </View>
    <View style={[s.row, { alignItems: 'flex-end', flexWrap: 'wrap' }]}>
      <Text style={{ color: C.blue, fontSize: 32, fontWeight: '900' }}>{formatWaterPairMl(total, goal, waterUnit)}</Text>
      <Text style={s.sub}>{formatWaterMl(total, waterUnit)} · {goal > 0 ? Math.round(total / goal * 100) : 0}%</Text>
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
}
