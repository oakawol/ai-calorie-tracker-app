import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronUp from 'lucide-react-native/icons/chevron-up';
import type { MinBurnToday } from '../shared/nutrition';
import { useAppTheme } from '../src/theme/ThemeContext';
import { FeedbackPressable } from './Motion';
import { Card } from './ui';

type Props = {
  burn: MinBurnToday | null;
  steps: number | null;
  expanded: boolean;
  onToggle: () => void;
};

// Preview 2: the four existing components of the estimate, not an additional
// activity total. A missing step count is not a genuine zero.
export default function ActivityBurnCard({ burn, steps, expanded, onToggle }: Props) {
  const { colors } = useAppTheme();
  const rows = burn ? [
    { label: 'Resting energy (BMR)', value: burn.baseBmr, color: colors.lavender },
    { label: 'Everyday movement (NEAT)', value: burn.neatBuffer, color: colors.green },
    { label: 'Steps', value: steps === null ? null : burn.steps, color: colors.coral },
    { label: 'Digestion (TEF)', value: burn.tef, color: colors.blue },
  ] : [];
  const segments = rows.filter(row => row.value !== null && Number.isFinite(row.value) && row.value > 0);
  const Chevron = expanded ? ChevronUp : ChevronDown;

  return <Card style={{ gap: 14 }}>
    <FeedbackPressable accessibilityRole="button" accessibilityLabel="Toggle estimated daily burn details"
      accessibilityState={{ expanded }} onPress={onToggle}
      style={{ minHeight: 48, gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Text style={{ flex: 1, minWidth: 0, color: colors.muted, fontSize: 15, fontWeight: '600', lineHeight: 20 }}>Estimated daily burn</Text>
        <Chevron color={colors.muted} size={19} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 6 }}>
        <Text style={{ color: colors.text, fontSize: 40, lineHeight: 48, fontWeight: '700', letterSpacing: -1.2, fontVariant: ['tabular-nums'] }}>
          {burn ? burn.total.toLocaleString() : '—'}
        </Text>
        {burn && <Text style={{ color: colors.muted, fontSize: 19, fontWeight: '500' }}>kcal</Text>}
      </View>
    </FeedbackPressable>
    {expanded && (burn ? <>
      {!!segments.length && <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={{ flexDirection: 'row', height: 12, gap: 3, borderRadius: 8, overflow: 'hidden' }}>
        {segments.map(row => <View key={row.label} style={{ flexGrow: row.value!, flexBasis: 0, minWidth: 0, borderRadius: 3, backgroundColor: row.color }} />)}
      </View>}
      <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 16 }}>Where your energy goes</Text>
      <View>
        {rows.map((row, index) => <View key={row.label} style={{
          flexDirection: 'row', alignItems: 'center', gap: 10,
          paddingVertical: 12, borderBottomWidth: index < rows.length - 1 ? StyleSheet.hairlineWidth : 0,
          borderColor: colors.line,
        }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, flexShrink: 0, backgroundColor: row.value === null ? colors.muted : row.color }} />
          <Text style={{ flex: 1, minWidth: 0, color: colors.text, fontSize: 14, fontWeight: '500', lineHeight: 20 }}>{row.label}</Text>
          <Text style={{ flexShrink: 0, color: row.value === null ? colors.muted : colors.text, fontSize: 15, lineHeight: 20, fontWeight: '600', fontVariant: ['tabular-nums'] }}>
            {row.value === null ? 'Not available' : row.value.toLocaleString()}
            {row.value !== null && <Text style={{ color: colors.muted, fontSize: 11, fontWeight: '500' }}> kcal</Text>}
          </Text>
        </View>)}
      </View>
      <Text style={{ color: colors.muted, fontSize: 11, lineHeight: 16 }}>
        {steps === null ? 'Steps unavailable; excluded from this estimate.' : 'Estimates based on profile, steps and logged meals.'}
      </Text>
    </> : <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>Complete your profile to see your burn breakdown.</Text>)}
  </Card>;
}
