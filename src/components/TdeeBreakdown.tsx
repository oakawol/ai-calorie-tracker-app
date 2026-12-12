import React from 'react';
import { Text, View } from 'react-native';
import type { TdeeBreakdown as Breakdown } from '../../shared/nutrition';
import { C, s } from '../../client/ui';

export function TdeeBreakdown({ value }: { value: Breakdown }) {
  const rows = [
    ['BMR', 'Resting body energy', value.bmr, C.coral],
    ['TEF', 'Digestion, about 10%', value.tef, C.yellow],
    ['Steps', `${value.dailySteps.toLocaleString()} steps/day`, value.steps, C.green],
    ['NEAT + exercise', 'Daily movement and workouts', value.neatAndExercise, C.blue],
  ] as const;
  return <View style={{ gap: 10, borderTopWidth: 1, borderColor: C.line, paddingTop: 14 }}>
    <View style={s.row}>
      <Text style={[s.label, { fontSize: 14 }]}>Maintenance · TDEE</Text>
      <Text style={{ color: C.coral, fontSize: 20, fontWeight: '800' }}>{value.maintenance.toLocaleString()} kcal</Text>
    </View>
    {rows.map(([label, note, kcal, color]) => <View key={label} style={s.row}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color, fontSize: 13, fontWeight: '800' }}>{label}</Text>
        <Text style={[s.sub, { fontSize: 11 }]}>{note}</Text>
      </View>
      <Text style={{ color: C.text, fontSize: 14, fontWeight: '700' }}>{kcal.toLocaleString()} kcal</Text>
    </View>)}
    <Text style={[s.sub, { fontSize: 11 }]}>
      Steps are counted once. Your activity level already assumes {value.baselineSteps.toLocaleString()} steps/day, so only the difference changes TDEE.
    </Text>
  </View>;
}
