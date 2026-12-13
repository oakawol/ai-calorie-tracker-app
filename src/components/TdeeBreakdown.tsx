import React from 'react';
import { Text, View } from 'react-native';
import type { MinBurnToday, TdeeBreakdown as Breakdown } from '../../shared/nutrition';
import { C, s } from '../../client/ui';

function Row({ label, note, kcal, color }: { label: string; note: string; kcal: number; color: string }) {
  return (
    <View style={s.row}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color, fontSize: 13, fontWeight: '900' }}>{label}</Text>
        <Text style={[s.sub, { fontSize: 11 }]}>{note}</Text>
      </View>
      <Text style={{ color: C.text, fontSize: 14, fontWeight: '800' }}>{kcal.toLocaleString()} kcal</Text>
    </View>
  );
}

export function TdeeBreakdown({ value }: { value: Breakdown | MinBurnToday }) {
  if ('baseBmr' in value) {
    return (
      <View style={{ gap: 10, borderTopWidth: 1, borderColor: C.line, paddingTop: 14 }}>
        <View style={s.row}>
          <Text style={[s.label, { fontSize: 14 }]}>Min burn today</Text>
          <Text style={{ color: C.coral, fontSize: 20, fontWeight: '900' }}>{value.total.toLocaleString()} kcal</Text>
        </View>
        <Row label="Base BMR" note="Resting body energy" kcal={value.baseBmr} color={C.coral} />
        <Row label="NEAT buffer" note="5% of BMR for everyday movement" kcal={value.neatBuffer} color={C.blue} />
        <Row label="Activity" note="Steps plus cardio plus strength" kcal={value.activity} color={C.green} />
        <Row label="TEF" note="Digestion energy from food eaten" kcal={value.tef} color={C.yellow} />
        <Text style={[s.sub, { fontSize: 11 }]}>
          Activity and TEF start at 0 here. Both grow during your day as you move and eat.
        </Text>
      </View>
    );
  }

  return (
    <View style={{ gap: 10, borderTopWidth: 1, borderColor: C.line, paddingTop: 14 }}>
      <View style={s.row}>
        <Text style={[s.label, { fontSize: 14 }]}>Maintenance · TDEE</Text>
        <Text style={{ color: C.coral, fontSize: 20, fontWeight: '900' }}>{value.maintenance.toLocaleString()} kcal</Text>
      </View>
      <Row label="Base BMR" note="Resting body energy" kcal={value.bmr} color={C.coral} />
      <Row label="NEAT buffer" note="5% of BMR for everyday movement" kcal={value.neatBuffer} color={C.blue} />
      <Row label="Steps" note={`${value.dailySteps.toLocaleString()} steps a day`} kcal={value.steps} color={C.green} />
      <Row label="Exercise" note="Workouts only. Steps are separate" kcal={value.exercise} color={C.coral} />
      <Row label="TEF" note="Digestion energy" kcal={value.tef} color={C.yellow} />
      <Text style={[s.sub, { fontSize: 11 }]}>
        NEAT buffer and steps and exercise are separate. Your activity level already assumes {value.baselineSteps.toLocaleString()} steps a day.
      </Text>
    </View>
  );
}
