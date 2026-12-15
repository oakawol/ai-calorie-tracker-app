import React, { useEffect, useState } from 'react';
import { Modal, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Sprout } from 'lucide-react-native';
import { evaluateWeeklyCoach, sundayWeekStart } from '../shared/adaptiveCoach';
import { rebalanceRemainingMacros } from '../shared/algorithms';
import { localDate, parseLocalDate, shiftDate } from '../shared/dates';
import { calculateWeeklySummary, sumMacros } from '../shared/nutrition';
import { useNutrition } from '../src/store';
import { Button, C, Card, s } from './ui';

export default function WeeklyCoachCard() {
  const n = useNutrition();
  const today = localDate();
  const yesterday = shiftDate(today, -1);
  const week = sundayWeekStart(today);
  const checkin = n.coachCheckins.find(c => c.weekStart === week);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ackKey = '@oakawol/coach-ack/' + (n.user?.id ?? 'guest') + '/' + week;
  const result = evaluateWeeklyCoach({ profile: n.profile, goals: n.goals, weights: n.weights, logs: n.logs, completedDays: n.completedDays, asOfDate: today });
  const todayTotal = sumMacros(n.logs.filter(l => l.date === today));
  const remaining = rebalanceRemainingMacros(n.goals, todayTotal);
  const weekSummary = calculateWeeklySummary(n.logs, n.goals, today);
  const yesterdayLogged = n.logs.some(l => l.date === yesterday);
  const yesterdayComplete = n.completedDays.includes(yesterday);

  useEffect(() => {
    let active = true;
    setVisible(false);
    if (checkin && checkin.status !== 'insufficient_data') {
      void AsyncStorage.getItem(ackKey).then(v => { if (active && !v) setVisible(true); }).catch(() => undefined);
    }
    return () => { active = false; };
  }, [ackKey, checkin]);

  const acknowledge = async () => {
    try { await AsyncStorage.setItem(ackKey, 'true'); setVisible(false); }
    catch { setError('Could not save acknowledgement. Please try again.'); }
  };
  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'Please try again.'); } finally { setBusy(false); }
  };

  return <Card style={{ gap: 12 }}>
    <View style={s.row}>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={s.eyebrow}>YOUR COACH</Text>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '800' }}>Diary, week and perspective</Text>
      </View>
      <Sprout color={C.green} size={21} />
    </View>
    <Text style={s.sub}>{checkin?.explanation ?? result.explanation}</Text>
    <Text style={s.sub}>
      Suggested remaining today: {remaining.calories.toLocaleString()} kcal · P {remaining.protein} g · C {remaining.carbs} g · F {remaining.fat} g.
      Protein comes first inside your remaining budget. {weekSummary.loggedDays} days nourished this week.
    </Text>
    <Text style={[s.sub, { fontSize: 12 }]}>
      {yesterdayComplete
        ? 'Yesterday diary is confirmed complete. Nice and honest.'
        : yesterdayLogged
          ? 'Yesterday has food logged. Confirm it only if everything you ate and drank is in.'
          : 'Yesterday has no food logged yet. Backfill it in Nutrition if you ate.'}
    </Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {yesterdayLogged && <Button style={{ flex: 1, minWidth: 0 }} title={yesterdayComplete ? 'Mark yesterday incomplete' : 'Confirm yesterday complete'} secondary disabled={busy}
        onPress={() => void act(() => n.setDayComplete(yesterday, !yesterdayComplete))} />}
      {parseLocalDate(today).getDay() === 0 && !checkin && <Button style={{ flex: 1, minWidth: 0 }} title="Sunday check-in" disabled={busy || !result.ready}
        onPress={() => void act(async () => { await n.runWeeklyCoach(); })} />}
      {!!checkin && <Button style={{ flex: 1, minWidth: 0 }} title="Review weekly check-in" secondary onPress={() => setVisible(true)} />}
    </View>
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => void acknowledge()}>
      <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 28, backgroundColor: '#000A' }}>
        <Card>
          <Text style={s.label}>{checkin?.status === 'adjusted' ? 'Your targets have been updated' : 'Keep your targets steady'}</Text>
          <Text style={s.sub}>{checkin?.explanation}</Text>
          <Text style={s.sub}>{checkin?.goals.calories} kcal/day · P {checkin?.goals.protein} g · C {checkin?.goals.carbs} g · F {checkin?.goals.fat} g</Text>
          <Button title="Got it" onPress={() => void acknowledge()} />
        </Card>
      </View>
    </Modal>
  </Card>;
}
