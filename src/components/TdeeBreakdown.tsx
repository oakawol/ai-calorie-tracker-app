import React from 'react';
import { Text, View } from 'react-native';
import type { MinBurnToday } from '../../shared/nutrition';
import { C, s } from '../../client/ui';

function Row({ label, note, kcal, color }: { label: string; note: string; kcal: number; color: string }) {
  return (
    <View style={s.row}>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={{ color, fontSize: 13, fontWeight: '900' }}>{label}</Text>
        <Text style={[s.sub, { fontSize: 11 }]}>{note}</Text>
      </View>
      <Text style={{ color, fontSize: 14, fontWeight: '800' }}>{kcal.toLocaleString()} kcal</Text>
    </View>
  );
}

export function TdeeBreakdown({ value }: { value: MinBurnToday }) {
  return (
    <View style={{ gap: 10, borderTopWidth: 1, borderColor: C.line, paddingTop: 14 }}>
      <View style={s.row}>
        <Text style={[s.label, { fontSize: 14, color: C.orange }]}>Min burn today</Text>
        <Text style={{ color: C.orange, fontSize: 20, fontWeight: '900' }}>{value.total.toLocaleString()} kcal</Text>
      </View>
      <Row label="Base BMR" note="Resting body energy" kcal={value.baseBmr} color={C.purple} />
      <Row label="NEAT buffer" note="5% of BMR for everyday movement" kcal={value.neatBuffer} color={C.bg === '#000000' ? '#2DD4BF' : '#0F766E'} />
      <Row label="Activity" note="Real steps today" kcal={value.activity} color={C.red} />
      <Row label="TEF" note="Digestion energy from food eaten" kcal={value.tef} color={C.pink} />
      <Text style={[s.sub, { fontSize: 11 }]}>
        Activity and TEF start at 0. Both grow during your day as you move and eat.
      </Text>
    </View>
  );
}
