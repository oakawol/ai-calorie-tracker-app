import React, { useRef, useState } from 'react';
import { Modal, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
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
import { C, s } from './ui';
import { useAppTheme } from '../src/theme/ThemeContext';
import { FeedbackPressable, useReducedMotion } from './Motion';

const ACTIONS = [
  { label: 'Photo', note: 'Gallery or camera. AI reads the plate.', mode: 'Photo', icon: Camera },
  { label: 'Voice', note: 'Say your meal out loud.', mode: 'Voice', icon: Mic },
  { label: 'Search', note: 'Recent and saved first. Typos are fine.', mode: 'Search', icon: Search },
  { label: 'Barcode', note: 'Scan a packet and check the numbers.', mode: 'Barcode', icon: ScanBarcode },
] as const;

export default function FloatingAdd({ variant = 'floating' }: { variant?: 'floating' | 'navbar' }) {
  useAppTheme();
  const reducedMotion = useReducedMotion();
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
          style={{ width: tabletLandscape ? 50 : compact ? 44 : 46, height: tabletLandscape ? 50 : compact ? 44 : 46, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: C.text, shadowOpacity: 0, elevation: 0 }}>
          <Plus color={C.bg} size={compact ? 22 : 24} strokeWidth={2.8} />
        </FeedbackPressable>
      </View>
    ) : (
      <FeedbackPressable accessibilityRole="button" accessibilityLabel="Add food" accessibilityState={{ expanded: open }}
        onPress={openSheet}
        style={{ position: 'absolute', right: tabletLandscape ? 24 : compact ? 14 : 18, bottom: Math.max(112, insets.bottom + 102), zIndex: 90, width: tabletLandscape ? 68 : compact ? 58 : 62, height: tabletLandscape ? 68 : compact ? 58 : 62, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: C.text, shadowOpacity: 0, elevation: 0 }}>
        <Plus color={C.bg} size={30} strokeWidth={2.8} />
      </FeedbackPressable>
    )}
    {sheetMounted && <Modal visible={open} transparent statusBarTranslucent animationType={reducedMotion ? 'none' : 'slide'} onRequestClose={() => setOpen(false)}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.42)', justifyContent: 'flex-end', alignItems: 'center' }}>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Close add food sheet" onPress={() => setOpen(false)} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal style={{ width: '100%', maxWidth: 620, overflow: 'hidden', backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.line, maxHeight: '92%', padding: compact ? 16 : 22, paddingBottom: Math.max(22, insets.bottom + 14), gap: 14 }}>
          <View pointerEvents="none" style={{ width: 34, height: 4, borderRadius: 2, alignSelf: 'center', backgroundColor: C.muted, opacity: 0.45 }} />
          <View style={s.row}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text accessibilityRole="header" style={{ color: C.text, fontSize: 24, lineHeight: 30, fontWeight: '700', letterSpacing: -0.6 }}>Add food</Text>
              <Text style={s.sub}>Choose how to log your meal, then review before saving.</Text>
            </View>
            <FeedbackPressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => setOpen(false)}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <X color={C.muted} size={19} />
            </FeedbackPressable>
          </View>
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingBottom: 2 }} keyboardShouldPersistTaps="handled">
            {ACTIONS.map((action, index) => {
              const Icon = action.icon;
              return <FeedbackPressable key={action.mode} accessibilityRole="button" accessibilityLabel={'Add food by ' + action.label} onPress={() => go(action.mode)}
                style={{ flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingHorizontal: 3, paddingVertical: 12, gap: 12, borderBottomWidth: index === ACTIONS.length - 1 ? 0 : StyleSheet.hairlineWidth, borderBottomColor: C.line }}>
                <View style={{ width: 32, height: 40, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon color={C.text} size={22} strokeWidth={1.8} />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{action.label}</Text>
                  <Text style={{ color: C.muted, fontSize: 12, lineHeight: 17 }}>{action.note}</Text>
                </View>
                <ChevronRight color={C.muted} size={17} strokeWidth={1.8} />
              </FeedbackPressable>;
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>}
  </>;
}
