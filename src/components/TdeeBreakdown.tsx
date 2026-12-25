import React from 'react';
import { Text, View } from 'react-native';
import type { MinBurnToday } from '../../shared/nutrition';
import { useAppTheme } from '../theme/ThemeContext';
import { s } from '../../client/ui';

function Row({ label, note, kcal, color, muted }: { label: string; note: string; kcal: number; color: string; muted: string }) {
  return (
    <View style={s.row}>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={{ color, fontSize: 13, fontWeight: '900' }}>{label}</Text>
        <Text style={[s.sub, { fontSize: 11, color: muted }]}>{note}</Text>
      </View>
      <Text style={{ color, fontSize: 14, fontWeight: '800' }}>{kcal.toLocaleString()} kcal</Text>
    </View>
  );
}

export function TdeeBreakdown({ value }: { value: MinBurnToday }) {
  const { colors, isDark } = useAppTheme();
  return (
    <View style={{ gap: 10, borderTopWidth: 1, borderColor: colors.line, paddingTop: 14 }}>
      <View style={s.row}>
        <Text style={[s.label, { fontSize: 14, color: colors.orange }]}>Min burn today</Text>
        <Text style={{ color: colors.orange, fontSize: 20, fontWeight: '900' }}>{value.total.toLocaleString()} kcal</Text>
      </View>
      <Row label="Base BMR" note="Resting body energy" kcal={value.baseBmr} color={colors.purple} muted={colors.muted} />
      <Row label="NEAT buffer" note="5% of BMR for everyday movement" kcal={value.neatBuffer} color={isDark ? '#2DD4BF' : '#0F766E'} muted={colors.muted} />
      <Row label="Activity" note="Real steps today" kcal={value.activity} color={colors.red} muted={colors.muted} />
      <Row label="TEF" note="Digestion energy from food eaten" kcal={value.tef} color={colors.pink} muted={colors.muted} />
      <Text style={[s.sub, { fontSize: 11, color: colors.muted }]}>
        Activity and TEF start at 0. Both grow during your day as you move and eat.
      </Text>
    </View>
  );
}
