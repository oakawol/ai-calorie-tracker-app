import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Activity, ChevronDown, ChevronUp, Footprints, Leaf, MoonStar } from 'lucide-react-native';
import catalogue from '../data/indian-foods.json';
import { activityBurnBreakdown, balanceScores, MICRO_GROUPS, nutrientOverview, stepsDistanceKm } from '../shared/insights';
import { localDate, shiftDate } from '../shared/dates';
import type { FoodLog, IndianFood } from '../shared/types';
import { useNutrition } from '../src/store';
import { getHealthStatus, readHealthSummary, type HealthSummary } from '../src/services/healthKit';
import { hapticTabSelect } from '../src/utils/haptics';
import { C, Card, Progress, s } from './ui';

const FOODS_BY_NAME = new Map<string, IndianFood>((catalogue as IndianFood[]).map(f => [f.name.toLowerCase(), f]));
const microOf = (entry: FoodLog) => FOODS_BY_NAME.get(entry.name.toLowerCase())?.micronutrients;

function ScoreDial({ label, score, target, color, icon }: { label: string; score: number; target: string; color: string; icon: React.ReactNode }) {
  return <View style={{ flex: 1, minWidth: 96, gap: 7, backgroundColor: C.cardInner, borderRadius: 16, padding: 13 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>{icon}<Text style={{ color: C.text, fontSize: 12, fontWeight: '800' }}>{label}</Text></View>
    <Text style={{ color, fontSize: 30, fontWeight: '800' }}>{score}<Text style={{ color: C.muted, fontSize: 12, fontWeight: '600' }}> / 100</Text></Text>
    <Progress value={score / 100} color={color} />
    <Text style={[s.sub, { fontSize: 11, lineHeight: 15 }]}>{target}</Text>
  </View>;
}

export default function BalanceBoard() {
  const n = useNutrition();
  const owner = n.user?.id;
  const [week, setWeek] = useState<HealthSummary[]>([]);
  const [openGroup, setOpenGroup] = useState<string | null>('Energy and blood');
  const entries = useMemo(() => n.logs.filter(l => l.date === n.selectedDate), [n.logs, n.selectedDate]);
  const waterMl = n.waterLogs.filter(l => l.date === n.selectedDate).reduce((sum, l) => sum + l.amountMl, 0);
  const waterTargetMl = Math.round(n.profile.weight * 35 / 50) * 50;
  const stepsGoal = n.profile.dailyStepsGoal ?? 8000;

  useEffect(() => {
    let active = true;
    void getHealthStatus(owner).then(async status => {
      if (!active || !status.enabled) { if (active) setWeek([]); return; }
      const days = Array.from({ length: 7 }, (_, i) => shiftDate(localDate(), i - 6));
      const summaries = await Promise.all(days.map(day => readHealthSummary(day, owner).catch(() => null)));
      if (active) setWeek(summaries.filter((x): x is HealthSummary => x !== null));
    }).catch(() => { if (active) setWeek([]); });
    return () => { active = false; };
  }, [owner, n.healthSyncMessage]);

  const todayHealth = week.find(day => day.date === n.selectedDate) ?? null;
  const burn = useMemo(() => { try { return activityBurnBreakdown(n.profile); } catch { return null; } }, [n.profile]);
  const nutrients = useMemo(() => nutrientOverview(entries, n.goals, waterMl, waterTargetMl, microOf), [entries, n.goals, waterMl, waterTargetMl]);
  const fiberG = entries.reduce((sum, entry) => sum + (microOf(entry)?.fiber_g ?? 0), 0);
  const scores = balanceScores({
    entries, goals: n.goals, waterMl, waterTargetMl, fiberG,
    steps: todayHealth?.steps ?? null, stepsGoal,
    sleepMinutes: todayHealth?.sleepMinutes ?? null, workouts: todayHealth?.workouts ?? null,
  });
  const burnColors = [C.coral, C.blue, C.green, C.yellow, C.coral, C.muted];
  const todaySteps = todayHealth?.steps ?? null;
  const chartDays = Array.from({ length: 7 }, (_, i) => {
    const date = shiftDate(localDate(), i - 6);
    const summary = week.find(day => day.date === date);
    return { date, steps: summary?.steps ?? null, isToday: date === localDate() };
  });
  const chartMax = Math.max(stepsGoal, ...chartDays.map(day => day.steps ?? 0));

  return <>
    <Card>
      <Text style={s.eyebrow}>OAKAWOL BALANCE BOARD</Text>
      <Text style={s.label}>Nutrition, activity and recovery</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <ScoreDial label="Nutrition" score={scores.nutrition} color={C.green} icon={<Leaf color={C.green} size={15} />}
          target={`Target: ${n.goals.calories.toLocaleString()} kcal and ${n.goals.protein} g protein`} />
        <ScoreDial label="Activity" score={scores.activity} color={C.blue} icon={<Activity color={C.blue} size={15} />}
          target={todaySteps === null ? `Target: ${stepsGoal.toLocaleString()} steps. Connect Apple Health for live steps.` : `Target: ${stepsGoal.toLocaleString()} steps a day`} />
        <ScoreDial label="Recovery" score={scores.recovery} color={C.yellow} icon={<MoonStar color={C.yellow} size={15} />}
          target={scores.recoveryPartial ? `Water so far. Sleep target 7 to 9 hours when Apple Health is connected.` : 'Target: 7 to 9 hours sleep and steady water'} />
      </View>
      <Text style={[s.sub, { fontSize: 11 }]}>Scores use your logged food, water and connected health readings. They are guidance, not medical advice.</Text>
    </Card>

    {burn && <Card>
      <View style={s.row}><Text style={s.label}>Activity burn breakdown</Text><Text style={{ color: C.coral, fontSize: 18, fontWeight: '800' }}>{burn.total.toLocaleString()} kcal</Text></View>
      <Text style={s.sub}>Where your maintenance energy goes in a day. Cardio and strength are estimated from your activity level.</Text>
      <View style={{ flexDirection: 'row', height: 14, borderRadius: 999, overflow: 'hidden', backgroundColor: C.cardInner }}>
        {burn.slices.map((slice, i) => slice.kcal > 0 && <View key={slice.key} style={{ flex: slice.kcal, backgroundColor: burnColors[i] }} />)}
      </View>
      {burn.slices.map((slice, i) => <View key={slice.key} style={s.row}>
        <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 9 }}>
          <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: burnColors[i] }} />
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
            <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>{slice.label}</Text>
            <Text style={[s.sub, { fontSize: 11 }]}>{slice.note}</Text>
          </View>
        </View>
        <Text style={{ color: C.text, fontSize: 13, fontWeight: '700' }}>{slice.kcal.toLocaleString()} kcal · {Math.round(slice.share * 100)}%</Text>
      </View>)}
    </Card>}

    <Card>
      <View style={s.row}>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={s.label}>Steps and distance</Text>
          <Text style={s.sub}>{todaySteps === null ? 'Live steps appear after Apple Health connects. Bars show your goal.' : 'From Apple Health for the last 7 days.'}</Text>
        </View>
        <Footprints color={C.green} size={22} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 18 }}>
        <View style={{ gap: 3 }}><Text style={{ color: C.green, fontSize: 28, fontWeight: '800' }}>{todaySteps === null ? stepsGoal.toLocaleString() : todaySteps.toLocaleString()}</Text><Text style={s.sub}>{todaySteps === null ? 'steps goal today' : 'steps today'}</Text></View>
        <View style={{ gap: 3 }}><Text style={{ color: C.blue, fontSize: 28, fontWeight: '800' }}>{stepsDistanceKm(todaySteps ?? stepsGoal, n.profile.height).toFixed(2)} km</Text><Text style={s.sub}>{todaySteps === null ? 'distance at goal' : 'distance today'}</Text></View>
        <View style={{ gap: 3 }}><Text style={{ color: C.coral, fontSize: 28, fontWeight: '800' }}>{stepsGoal.toLocaleString()}</Text><Text style={s.sub}>daily target</Text></View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 104 }}>
        {chartDays.map(day => {
          const value = day.steps ?? stepsGoal;
          const height = Math.max(8, value / chartMax * 78);
          return <View key={day.date} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
            <Text style={{ color: day.isToday ? C.green : C.muted, fontSize: 10, fontWeight: '700' }}>{day.steps === null ? 'goal' : Math.round(day.steps / 100) / 10 + 'k'}</Text>
            <View style={{ width: '100%', maxWidth: 34, height, borderRadius: 8, backgroundColor: day.isToday ? C.green : C.cardInner, borderWidth: day.steps === null ? 1 : 0, borderColor: C.line }} />
            <Text style={{ color: C.muted, fontSize: 10 }}>{day.date.slice(8)}</Text>
          </View>;
        })}
      </View>
    </Card>

    <Card>
      <Text style={s.label}>Nutrient overview</Text>
      <Text style={s.sub}>Today against a healthy range, with the food contributing most.</Text>
      {nutrients.map(row => <View key={row.key} style={{ gap: 6 }}>
        <View style={s.row}>
          <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>{row.label}</Text>
          <Text style={[s.sub, { fontSize: 12 }]}>{row.value.toLocaleString()} {row.unit} · <Text style={{ color: row.status === 'in range' ? C.green : row.status === 'high' ? C.danger : C.yellow, fontWeight: '800' }}>{row.status}</Text></Text>
        </View>
        <Progress value={row.fill} color={row.status === 'in range' ? C.green : row.status === 'high' ? C.danger : C.yellow} />
        <Text style={[s.sub, { fontSize: 11 }]}>Range: {row.rangeLabel}{row.topFood ? ` · Top: ${row.topFood} (${row.topShare}%)` : ''}</Text>
      </View>)}
    </Card>

    <Card>
      <Text style={s.label}>Vitamins and minerals</Text>
      <Text style={s.sub}>Grouped by what they do. Values come from matched foods in the Indian food catalogue.</Text>
      {MICRO_GROUPS.map(group => {
        const open = openGroup === group.title;
        return <View key={group.title} style={{ gap: 8, borderTopWidth: 1, borderColor: C.line, paddingTop: 12 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={'Toggle ' + group.title} onPress={() => { void hapticTabSelect(); setOpenGroup(open ? null : group.title); }} style={s.row}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={{ color: C.text, fontSize: 14, fontWeight: '800' }}>{group.title}</Text>
              <Text style={[s.sub, { fontSize: 11 }]}>{group.note}</Text>
            </View>
            {open ? <ChevronUp color={C.muted} size={19} /> : <ChevronDown color={C.muted} size={19} />}
          </Pressable>
          {open && group.items.map(item => {
            const value = entries.reduce((sum, entry) => sum + (microOf(entry)?.[item.key] ?? 0), 0);
            const pct = Math.min(100, Math.round(value / item.rda * 100));
            const top = entries.reduce<{ name: string; value: number } | null>((best, entry) => {
              const v = microOf(entry)?.[item.key] ?? 0;
              return v > 0 && (!best || v > best.value) ? { name: entry.name, value: v } : best;
            }, null);
            return <View key={item.key} style={{ gap: 5 }}>
              <View style={s.row}>
                <Text style={[s.sub, { fontSize: 12 }]}>{item.label}</Text>
                <Text style={[s.sub, { fontSize: 12, color: C.text }]}>{Math.round(value * 10) / 10} / {item.rda} {item.unit} ({pct}%)</Text>
              </View>
              <Progress value={value / item.rda} color={pct >= 70 ? C.green : pct >= 35 ? C.yellow : C.coral} />
              {top && <Text style={[s.sub, { fontSize: 11 }]}>Top food: {top.name}</Text>}
            </View>;
          })}
        </View>;
      })}
    </Card>
  </>;
}
