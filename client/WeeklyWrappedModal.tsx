import { useStableAnimatedValue } from './useStableAnimatedValue';
import React, { useEffect, useState } from 'react';
import { Animated, Modal, Share, StyleSheet, Text, View } from 'react-native';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import Flame from 'lucide-react-native/icons/flame';
import Share2 from 'lucide-react-native/icons/share-2';
import X from 'lucide-react-native/icons/x';
import { hapticGoalCelebration, hapticTabSelect } from '../src/utils/haptics';
import { C, glassTokens, s } from './ui';
import GuardedBlurView from './GuardedBlurView';
import { useAppTheme } from '../src/theme/ThemeContext';
import PixelAvatar from './PixelAvatar';
import { useNutritionPick } from '../src/store';
import { formatWaterMl, formatWeightKg } from '../shared/appSettingsLogic';
import { FeedbackPressable } from './Motion';

interface WeeklyWrappedModalProps {
  visible: boolean;
  onClose: () => void;
  streakDays: number;
  avgProteinG: number | null;
  mealsLogged: number;
  weightDeltaKg: number | null;
  topFood?: string;
  avgCalories?: number | null;
  loggedDays?: number;
  waterLitres?: number | null;
  waterIsFloor?: boolean;
}

export default function WeeklyWrappedModal(props: WeeklyWrappedModalProps) {
  useAppTheme();
  const { visible, onClose, streakDays, avgProteinG, mealsLogged, weightDeltaKg } = props;
  const n = useNutritionPick(['appSettings']);
  const [slide, setSlide] = useState(0);
  const fade = useStableAnimatedValue(1);
  const validDelta = weightDeltaKg !== null && Number.isFinite(weightDeltaKg) && Math.abs(weightDeltaKg) <= 370 ? weightDeltaKg : null;
  const deltaLabel = validDelta === null
    ? 'Unknown'
    : validDelta === 0 ? formatWeightKg(0, n.appSettings.unitSystem) : `${validDelta > 0 ? '+' : ''}${formatWeightKg(validDelta, n.appSettings.unitSystem)}`;
  const validWaterLitres = props.waterLitres !== undefined && props.waterLitres !== null && Number.isFinite(props.waterLitres) && props.waterLitres >= 0 ? props.waterLitres : null;
  const partialWeek = props.loggedDays !== undefined && props.loggedDays < 7;
  const partialLabel = partialWeek ? `Partial week · ${props.loggedDays} of 7 days logged` : null;
  const personality = avgProteinG !== null && avgProteinG >= 100 ? 'Protein Powerhouse' : streakDays >= 5 ? 'Streak Keeper' : mealsLogged >= 14 ? 'Steady Logger' : 'Gentle Starter';
  const slides = [
    { eyebrow: 'OAKAWOL WEEKLY WRAPPED', title: 'Your week, in balance.', big: `${mealsLogged}`, unit: 'meals logged', note: partialLabel ? `${partialLabel}. Averages use logged days only.` : props.loggedDays ? `Across ${props.loggedDays} nourished days. Every log taught your plan something.` : 'Every log taught your plan something.', color: C.coral },
    { eyebrow: 'YOUR TOP FOOD', title: props.topFood || 'A fresh plate', big: props.topFood || 'Unknown', unit: 'most loved this week', note: props.topFood ? 'Your comfort pick. Balance loves a favourite it can plan around.' : 'Log meals to see your top food.', color: C.green },
    { eyebrow: 'PROTEIN STORY', title: 'Stronger, one meal at a time.', big: avgProteinG === null ? 'Unknown' : `${Math.round(avgProteinG)} g`, unit: 'average protein a day', note: avgProteinG === null ? 'Log meals to see protein. Unknown stays unknown.' : props.avgCalories !== null && props.avgCalories !== undefined ? `Around ${Math.round(props.avgCalories).toLocaleString()} kcal a day on logged days.` : 'Protein first keeps hunger calmer.', color: C.blue },
    { eyebrow: 'STREAK AND TREND', title: 'Small steps, real progress.', big: `${streakDays} days`, unit: 'current streak', note: validDelta === null ? 'Weight trend Unknown. Log weight on two days to see the trend.' : `Weight trend ${deltaLabel}. The trend matters more than one morning.`, color: C.yellow },
    { eyebrow: 'WATER AND REST', title: 'Strong roots, steady rain.', big: validWaterLitres !== null ? `${props.waterIsFloor ? '≥' : ''}${formatWaterMl(validWaterLitres * 1000, n.appSettings.waterUnit, 'compact')}` : 'Unknown', unit: 'logged water and known food water', note: validWaterLitres !== null ? `Logged water plus known food water came to ${props.waterIsFloor ? 'at least ' : ''}${formatWaterMl(validWaterLitres * 1000, n.appSettings.waterUnit, 'compact')} across the week.` : 'Water Unknown. Log water to see this part.', color: C.green },
    { eyebrow: 'YOUR WEEKLY PERSONALITY', title: personality, big: personality, unit: partialLabel ?? 'this week you were', note: 'Share your week, then let next week surprise you.', color: C.coral },
  ];
  useEffect(() => {
    if (visible) {
      setSlide(0);
      fade.setValue(1);
    }
    return () => fade.stopAnimation();
  }, [visible, fade]);
  const go = (next: number) => {
    const target = Math.max(0, Math.min(slides.length - 1, next));
    if (target === slide) return;
    void hapticTabSelect();
    fade.stopAnimation();
    Animated.timing(fade, { toValue: 0, duration: 120, useNativeDriver: true }).start(({ finished }) => {
      if (!finished) return;
      setSlide(target);
      Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    });
  };
  const current = slides[slide]!;
  const share = async () => {
    void hapticGoalCelebration();
    const proteinPart = avgProteinG === null ? '' : `, ${Math.round(avgProteinG)} g protein a day`;
    const partialPart = partialLabel ? ` ${partialLabel}.` : '';
    try {
      await Share.share({ message: `My Oakawol Weekly Wrapped: ${personality}. ${mealsLogged} meals${proteinPart}, ${streakDays} day streak${props.topFood ? `, top food ${props.topFood}` : ''}.${partialPart}` });
    } catch { /* cancelled or unavailable */ }
  };
  return <Modal visible={visible} transparent statusBarTranslucent animationType="fade" onRequestClose={onClose}>
    {visible && <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.52)', justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 24 }}>
      <View style={{ overflow: 'hidden', backgroundColor: glassTokens(C).surfaceStrong, borderColor: current.color, borderWidth: 1, borderRadius: 28, width: '100%', maxWidth: 520, alignSelf: 'center', maxHeight: '100%', padding: 20, gap: 16, minHeight: 460 }}>
        <GuardedBlurView androidParentSurface intensity={65} tint={glassTokens(C).dark ? 'dark' : 'light'} fallbackColor={glassTokens(C).surfaceStrong} />
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {slides.map((item, i) => <View key={item.eyebrow} style={{ flex: 1, height: 5, borderRadius: 999, backgroundColor: i <= slide ? current.color : C.cardInner }} />)}
        </View>
        <View style={s.row}>
          <Text style={{ color: current.color, fontSize: 11, fontWeight: '800', letterSpacing: 1.4 }}>{current.eyebrow}</Text>
          <FeedbackPressable accessibilityLabel="Close Weekly Wrapped" onPress={onClose}><X color={C.muted} size={21} /></FeedbackPressable>
        </View>
        {!!partialLabel && <Text style={[s.sub, { color: current.color, fontWeight: '800' }]}>{partialLabel}</Text>}
        <Animated.View style={{ opacity: fade, flex: 1, gap: 16, justifyContent: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}><PixelAvatar seed="weekly-wrapped" size={64} /><Flame color={current.color} size={34} /></View>
          <Text style={{ color: C.text, fontSize: 27, lineHeight: 34, includeFontPadding: true, fontWeight: '800' }}>{current.title}</Text>
          <View style={{ gap: 3 }}>
            <Text style={{ color: current.color, fontSize: current.big.length > 14 ? 30 : 48, lineHeight: current.big.length > 14 ? 37 : 56, includeFontPadding: true, fontWeight: '800' }}>{current.big}</Text>
            <Text style={[s.sub, { fontSize: 14 }]}>{current.unit}</Text>
          </View>
          <Text style={[s.sub, { fontSize: 15, lineHeight: 23 }]}>{current.note}</Text>
        </Animated.View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <FeedbackPressable accessibilityLabel="Previous Wrapped slide" disabled={slide === 0} onPress={() => go(slide - 1)}
            style={{ width: 52, height: 52, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardInner, opacity: slide === 0 ? 0.4 : 1 }}>
            <ChevronLeft color={C.text} size={24} />
          </FeedbackPressable>
          {slide < slides.length - 1
            ? <FeedbackPressable accessibilityLabel="Next Wrapped slide" onPress={() => go(slide + 1)}
                style={{ flex: 1, height: 52, borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: current.color }}>
                <Text style={{ color: C.onAccent, fontWeight: '800', fontSize: 15 }}>Next</Text><ChevronRight color={C.onAccent} size={20} />
              </FeedbackPressable>
            : <FeedbackPressable accessibilityLabel="Share Weekly Wrapped" onPress={() => void share()}
                style={{ flex: 1, height: 52, borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: current.color }}>
                <Share2 color={C.onAccent} size={18} /><Text style={{ color: C.onAccent, fontWeight: '800', fontSize: 15 }}>Share Summary</Text>
              </FeedbackPressable>}
        </View>
        <Text style={[s.sub, { textAlign: 'center', fontSize: 11 }]}>{slide + 1} of {slides.length} · Tap Next to keep unwrapping</Text>
      </View>
    </View>}
  </Modal>;
}
