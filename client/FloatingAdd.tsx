import React, { useRef, useState } from 'react';
import { Modal, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, usePathname } from 'expo-router';
import Camera from 'lucide-react-native/icons/camera';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import Mic from 'lucide-react-native/icons/mic';
import Plus from 'lucide-react-native/icons/plus';
import ScanBarcode from 'lucide-react-native/icons/scan-barcode';
import Search from 'lucide-react-native/icons/search';
import X from 'lucide-react-native/icons/x';
import { globalAddResetsToToday } from '../shared/addEntryDate';
import { useNutritionPick } from '../src/store';
import { hapticButtonPress, hapticStrongSelection, hapticTabSelect } from '../src/utils/haptics';
import { isTabletLandscape } from '../shared/tabletLayout';
import { C, glassTokens, s } from './ui';
import GuardedBlurView from './GuardedBlurView';
import { useAppTheme } from '../src/theme/ThemeContext';
import { FeedbackPressable } from './Motion';

const ACTIONS = [
  { label: 'Photo', note: 'Gallery or camera. AI reads the plate.', mode: 'Photo', color: 'purple', icon: Camera },
  { label: 'Voice', note: 'Say your meal out loud.', mode: 'Voice', color: 'pink', icon: Mic },
  { label: 'Search', note: 'Recent and saved first. Typos are fine.', mode: 'Search', color: 'blue', icon: Search },
  { label: 'Barcode', note: 'Scan a packet and check the numbers.', mode: 'Barcode', color: 'green', icon: ScanBarcode },
] as const;

export default function FloatingAdd({ variant = 'floating' }: { variant?: 'floating' | 'navbar' }) {
  useAppTheme();
  const [open, setOpen] = useState(false);
  const navigatingRef = useRef(false);
  // The add sheet subtree is built on first tap only, never on the
  // startup path or on tab chrome rerenders before that. Once built it
  // stays mounted, so the slide out animation keeps working on close.
  const [sheetMounted, setSheetMounted] = useState(false);
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const n = useNutritionPick(['setSelectedDate', 'todayDate']);
  const { width, height } = useWindowDimensions();
  const tabletLandscape = isTabletLandscape(width, height, Platform.OS);
  const compact = width < 380;
  const go = (mode: string) => {
    // Two fast taps must not push duplicate Nutrition screens.
    if (navigatingRef.current) return;
    navigatingRef.current = true;
    void hapticTabSelect();
    setOpen(false);
    // Global add means today from every tab except Nutrition. A past
    // day chosen inside Nutrition stays for a past day add there.
    if (globalAddResetsToToday(pathname)) n.setSelectedDate(n.todayDate);
    router.push({ pathname: '/log', params: { mode, t: String(Date.now()) } });
  };
  const openSheet = () => {
    navigatingRef.current = false;
    void (tabletLandscape ? hapticStrongSelection() : hapticButtonPress());
    setSheetMounted(true);
    setOpen(true);
  };
  return <>
    {variant === 'navbar' ? (
      <View style={{ flex: 1, zIndex: 2, alignItems: 'center', justifyContent: 'center' }}>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Add food" accessibilityState={{ expanded: open }}
          onPress={openSheet}
          style={{ width: tabletLandscape ? 50 : compact ? 42 : 46, height: tabletLandscape ? 50 : compact ? 42 : 46, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: C.coral, borderWidth: 1, borderColor: C.orange, shadowColor: C.orange, shadowOpacity: 0.38, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 5 }}>
          <Plus color={C.onAccent} size={compact ? 22 : 24} strokeWidth={2.8} />
        </FeedbackPressable>
      </View>
    ) : (
      <FeedbackPressable accessibilityRole="button" accessibilityLabel="Add food" accessibilityState={{ expanded: open }}
        onPress={openSheet}
        style={{ position: 'absolute', right: tabletLandscape ? 24 : compact ? 14 : 18, bottom: Math.max(112, insets.bottom + 102), zIndex: 90, width: tabletLandscape ? 68 : compact ? 58 : 62, height: tabletLandscape ? 68 : compact ? 58 : 62, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: C.coral, borderWidth: 1, borderColor: C.orange, shadowColor: C.orange, shadowOpacity: 0.45, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6 }}>
        <Plus color={C.onAccent} size={30} strokeWidth={2.8} />
      </FeedbackPressable>
    )}
    {sheetMounted && <Modal visible={open} transparent statusBarTranslucent animationType="slide" onRequestClose={() => setOpen(false)}>
      <FeedbackPressable accessibilityLabel="Close add food sheet" onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.42)', justifyContent: 'flex-end' }}>
        <FeedbackPressable accessible={false} onPress={() => undefined} style={{ overflow: 'hidden', backgroundColor: glassTokens(C).surfaceStrong, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: StyleSheet.hairlineWidth, borderColor: glassTokens(C).border, maxHeight: '92%', padding: compact ? 16 : 22, paddingBottom: Math.max(22, insets.bottom + 14), gap: 14 }}>
          <GuardedBlurView androidParentSurface intensity={65} tint={glassTokens(C).dark ? 'dark' : 'light'} fallbackColor={glassTokens(C).surfaceStrong} />
          <View pointerEvents="none" style={{ width: 34, height: 4, borderRadius: 2, alignSelf: 'center', backgroundColor: C.muted, opacity: 0.45 }} />
          <View style={s.row}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text accessibilityRole="header" style={{ color: C.text, fontSize: 24, lineHeight: 30, fontWeight: '700', letterSpacing: -0.6 }}>Add food</Text>
              <Text style={s.sub}>Choose a method. You can change the meal before saving.</Text>
            </View>
            <FeedbackPressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => setOpen(false)}
              style={{ width: 38, height: 38, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line }}>
              <X color={C.muted} size={19} />
            </FeedbackPressable>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            {ACTIONS.map(action => {
              const Icon = action.icon;
              return <FeedbackPressable key={action.mode} accessibilityRole="button" accessibilityLabel={'Add food by ' + action.label} onPress={() => go(action.mode)}
                style={{ flexGrow: 1, flexBasis: '46%', minWidth: 0, minHeight: compact ? 104 : 116, backgroundColor: glassTokens(C).inner, borderColor: glassTokens(C).border, borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: compact ? 13 : 16, gap: 8, shadowOpacity: 0, elevation: 0 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <View style={{ width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card }}>
                    <Icon color={C[action.color]} size={24} strokeWidth={2} />
                  </View>
                  <ChevronRight color={C.muted} size={18} strokeWidth={2} />
                </View>
                <Text style={{ color: C.text, fontSize: 18, fontWeight: '700' }}>{action.label}</Text>
                <Text style={{ color: C.muted, fontSize: 12, lineHeight: 17, fontWeight: '600' }}>{action.note}</Text>
              </FeedbackPressable>;
            })}
          </View>
        </FeedbackPressable>
      </FeedbackPressable>
    </Modal>}
  </>;
}
