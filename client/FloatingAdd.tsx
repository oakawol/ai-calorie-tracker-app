import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, usePathname } from 'expo-router';
import { Camera, Check, Mic, Plus, ScanBarcode, Search, X } from 'lucide-react-native';
import { localDate } from '../shared/dates';
import { useNutrition } from '../src/store';
import { hapticButtonPress, hapticTabSelect } from '../src/utils/haptics';
import { C, s } from './ui';

const ACTIONS = [
  { label: 'Photo', note: 'Gallery or camera. AI reads the plate.', mode: 'Photo', icon: Camera },
  { label: 'Voice', note: 'Hindi, English or mix. Bol kar batao.', mode: 'Voice', icon: Mic },
  { label: 'Search', note: 'Recent and saved first. Typo chalega.', mode: 'Search', icon: Search },
  { label: 'Barcode', note: 'Scan a packet and check the numbers.', mode: 'Barcode', icon: ScanBarcode },
] as const;

export default function FloatingAdd() {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const n = useNutrition();
  const { width } = useWindowDimensions();
  const compact = width < 380;
  const go = (mode: string) => {
    void hapticTabSelect();
    setOpen(false);
    if (pathname === '/') n.setSelectedDate(localDate());
    router.push({ pathname: '/log', params: { mode, t: String(Date.now()) } });
  };
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="Add food" accessibilityState={{ expanded: open }}
      onPress={() => { void hapticButtonPress(); setOpen(true); }}
      style={{ position: 'absolute', right: compact ? 14 : 18, bottom: Math.max(96, insets.bottom + 86), zIndex: 90, width: compact ? 58 : 62, height: compact ? 58 : 62, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: C.coral, borderWidth: 2.5, borderColor: '#8A5A2B', shadowColor: '#000', shadowOffset: { width: 0, height: 7 }, shadowOpacity: 0.32, shadowRadius: 12, elevation: 24 }}>
      <Plus color={C.onAccent} size={30} strokeWidth={2.8} />
    </Pressable>
    <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
      <Pressable accessibilityLabel="Close add food sheet" onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: '#0009', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => undefined} style={{ backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 2, borderColor: '#8A5A2B', maxHeight: '92%', padding: compact ? 16 : 22, paddingBottom: Math.max(22, insets.bottom + 14), gap: 14 }}>
          <View style={s.row}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={s.eyebrow}>ADD FOOD</Text>
              <Text style={{ color: C.text, fontSize: 22, fontWeight: '900' }}>How are we logging?</Text>
              <Text style={s.sub}>Meal is picked by time of day. You can change it before saving.</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => setOpen(false)}
              style={{ width: 38, height: 38, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line }}>
              <X color={C.muted} size={19} />
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            {ACTIONS.map(action => {
              const Icon = action.icon;
              return <Pressable key={action.mode} accessibilityRole="button" accessibilityLabel={'Add food by ' + action.label} onPress={() => go(action.mode)}
                style={{ flexGrow: 1, flexBasis: '46%', minWidth: 0, minHeight: compact ? 116 : 128, backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 2, borderRadius: 20, padding: compact ? 13 : 16, gap: 8, shadowColor: '#000', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.22, shadowRadius: 8, elevation: 5 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <View style={{ width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#8A5A2B' }}>
                    <Icon color="#FFF1CF" size={24} />
                  </View>
                  <View style={{ width: 22, height: 22, borderRadius: 7, backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-7deg' }] }}>
                    <Check color="#8A5A2B" size={14} strokeWidth={3.4} />
                  </View>
                </View>
                <Text style={{ color: '#4A2E18', fontSize: 19, fontWeight: '900' }}>{action.label}</Text>
                <Text style={{ color: '#7C5846', fontSize: 12, lineHeight: 17, fontWeight: '600' }}>{action.note}</Text>
              </Pressable>;
            })}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  </>;
}
