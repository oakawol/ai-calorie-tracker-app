import React from 'react';
import { Text, View } from 'react-native';
import Check from 'lucide-react-native/icons/check';
import Helicopter from 'lucide-react-native/icons/helicopter';
import Mars from 'lucide-react-native/icons/mars';
import Transgender from 'lucide-react-native/icons/transgender';
import Venus from 'lucide-react-native/icons/venus';
import { GENDER_OPTIONS } from '../shared/gender';
import type { CalculationBasis, GenderOption } from '../shared/types';
import { useAppTheme } from '../src/theme/ThemeContext';
import { hapticStrongSelection } from '../src/utils/haptics';
import { FeedbackPressable } from './Motion';

const ICONS = { male: Mars, female: Venus, transgender: Transgender, attackHelicopter: Helicopter } as const;
const BASIS_OPTIONS: readonly { value: CalculationBasis; label: string }[] = [
  { value: 'male', label: 'Male formula' },
  { value: 'female', label: 'Female formula' },
  { value: 'average', label: 'Average' },
];

/** Approved gender cards shared by onboarding Profile and Settings. */
export default function GenderOptions({ value, calculationBasis, onChange }: {
  value: GenderOption;
  calculationBasis?: CalculationBasis;
  onChange: (sex: GenderOption, basis: CalculationBasis | undefined) => void;
}) {
  const { colors } = useAppTheme();
  const basis = calculationBasis ?? 'average';
  return (
    <View style={{ gap: 12 }}>
      <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: '900', includeFontPadding: true }}>Gender</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {GENDER_OPTIONS.map(option => {
          const active = value === option.value;
          const Icon = ICONS[option.value];
          return (
            <FeedbackPressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ checked: active }}
              onPress={() => { void hapticStrongSelection(); onChange(option.value, option.value === 'transgender' ? basis : undefined); }}
              style={{
                flexGrow: 1, flexBasis: '47%', minWidth: 0, minHeight: 96, borderRadius: 18, padding: 14,
                alignItems: 'center', justifyContent: 'center', gap: 8,
                borderWidth: active ? 2.5 : 1.5, borderColor: active ? option.color : colors.line,
                backgroundColor: active ? `${option.color}24` : colors.cardInner,
              }}
            >
              {active && (
                <View pointerEvents="none" style={{ position: 'absolute', right: 10, top: 10, width: 28, height: 28, borderRadius: 14, backgroundColor: option.color, alignItems: 'center', justifyContent: 'center' }}>
                  <Check color="#111116" size={16} strokeWidth={3.6} />
                </View>
              )}
              <Icon color={active ? option.color : colors.muted} size={34} strokeWidth={2.4} />
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.15} style={{ color: colors.text, fontSize: option.label.length > 12 ? 14 : 16, lineHeight: 21, fontWeight: '900', textAlign: 'center', includeFontPadding: true }}>{option.label}</Text>
            </FeedbackPressable>
          );
        })}
      </View>
      <View style={{ gap: 10, borderRadius: 18, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.cardInner, padding: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: '900', includeFontPadding: true }}>Calculation basis</Text>
          {value === 'transgender' && <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17, fontWeight: '800', includeFontPadding: true }}>Private</Text>}
        </View>
        {value === 'transgender' ? (
          <>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {BASIS_OPTIONS.map(option => {
                const active = basis === option.value;
                return (
                  <FeedbackPressable
                    key={option.value}
                    accessibilityRole="radio"
                    accessibilityLabel={`Calculation basis ${option.label}`}
                    accessibilityState={{ checked: active }}
                    onPress={() => { void hapticStrongSelection(); onChange('transgender', option.value); }}
                    style={{ flex: 1, minWidth: 0, minHeight: 46, borderRadius: 13, paddingHorizontal: 6, paddingVertical: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: active ? '#5EC9FF' : colors.line, backgroundColor: active ? '#5EC9FF' : colors.card }}
                  >
                    <Text numberOfLines={2} maxFontSizeMultiplier={1.1} style={{ color: active ? '#111116' : colors.text, fontSize: 12.5, lineHeight: 17, fontWeight: '900', textAlign: 'center', includeFontPadding: true }}>{option.label}</Text>
                  </FeedbackPressable>
                );
              })}
            </View>
            <Text style={{ color: colors.muted, fontSize: 12.5, lineHeight: 19, includeFontPadding: true }}>Optional. Only used for calorie math.</Text>
          </>
        ) : value === 'attackHelicopter' ? (
          <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 20, includeFontPadding: true }}>Fun label. Calories use the average Mifflin formula. No fake helicopter science.</Text>
        ) : (
          <>
            <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 20, includeFontPadding: true }}>{value === 'male' ? 'Male Mifflin formula.' : 'Female Mifflin formula.'}</Text>
            <Text style={{ color: colors.muted, fontSize: 12.5, lineHeight: 19, includeFontPadding: true }}>Saved in Profile and Settings.</Text>
          </>
        )}
      </View>
    </View>
  );
}
