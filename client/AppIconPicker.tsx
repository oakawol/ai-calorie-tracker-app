import React, { useState } from 'react';
import { Image, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { useAppTheme } from '../src/theme/ThemeContext';
import { hapticGoalCelebration, hapticTabSelect } from '../src/utils/haptics';

const ICONS = [
  ['default', 'Default', require('../assets/app-icons/thumbs/default.png')],
  ['theme-midnight-farm', 'Midnight', require('../assets/app-icons/thumbs/theme-midnight-farm.png')],
  ['theme-stardew-night', 'Stardew', require('../assets/app-icons/thumbs/theme-stardew-night.png')],
  ['theme-parchment-day', 'Parchment', require('../assets/app-icons/thumbs/theme-parchment-day.png')],
  ['theme-matcha-forest', 'Matcha', require('../assets/app-icons/thumbs/theme-matcha-forest.png')],
  ['diwali', 'Diwali', require('../assets/app-icons/thumbs/diwali.png')],
  ['holi', 'Holi', require('../assets/app-icons/thumbs/holi.png')],
  ['eid', 'Eid', require('../assets/app-icons/thumbs/eid.png')],
  ['christmas', 'Christmas', require('../assets/app-icons/thumbs/christmas.png')],
  ['new-year', 'New Year', require('../assets/app-icons/thumbs/new-year.png')],
  ['independence-day', '15 August', require('../assets/app-icons/thumbs/independence-day.png')],
  ['republic-day', '26 January', require('../assets/app-icons/thumbs/republic-day.png')],
  ['raksha-bandhan', 'Rakhi', require('../assets/app-icons/thumbs/raksha-bandhan.png')],
  ['janmashtami', 'Janmashtami', require('../assets/app-icons/thumbs/janmashtami.png')],
  ['navratri', 'Navratri', require('../assets/app-icons/thumbs/navratri.png')],
  ['halloween', 'Halloween', require('../assets/app-icons/thumbs/halloween.png')],
  ['birthday', 'Birthday', require('../assets/app-icons/thumbs/birthday.png')],
  ['mango-summer', 'Mango', require('../assets/app-icons/thumbs/mango-summer.png')],
  ['monsoon', 'Monsoon', require('../assets/app-icons/thumbs/monsoon.png')],
  ['winter', 'Winter', require('../assets/app-icons/thumbs/winter.png')],
] as const;

type NativeIconSwitcher = { setIcon: (slug: string) => Promise<string> };

export default function AppIconPicker() {
  const { colors } = useAppTheme();
  const [selected, setSelected] = useState('default');
  const [message, setMessage] = useState('');
  React.useEffect(() => {
    AsyncStorage.getItem('@oakawol/app-icon/v1').then(value => { if (value) setSelected(value); }).catch(() => undefined);
  }, []);
  if (Platform.OS !== 'android') return null;
  const choose = async (slug: string, label: string) => {
    void hapticTabSelect();
    const native = requireOptionalNativeModule<NativeIconSwitcher>('AppIconSwitcher');
    if (!native) { setMessage('Naya APK install karne ke baad icon badlega.'); return; }
    try {
      await native.setIcon(slug);
      setSelected(slug);
      await AsyncStorage.setItem('@oakawol/app-icon/v1', slug);
      void hapticGoalCelebration();
      setMessage(`${label} icon lag gaya. Home screen par dekho.`);
    } catch {
      setMessage('Icon nahi badla. App dobara khol kar try karo.');
    }
  };
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: '900' }}>App icon</Text>
      <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}>Tyohar ke hisaab se home screen icon badlo. Ek hi app rahega.</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingVertical: 4 }}>
        {ICONS.map(([slug, label, source]) => (
          <Pressable key={slug} accessibilityRole="button" accessibilityLabel={`${label} app icon`} accessibilityState={{ selected: selected === slug }}
            onPress={() => void choose(slug, label)} style={{ width: 76, alignItems: 'center', gap: 6 }}>
            <Image source={source} style={{ width: 64, height: 64, borderRadius: 16, borderWidth: selected === slug ? 3 : 1, borderColor: selected === slug ? colors.coral : colors.line }} />
            <Text numberOfLines={1} style={{ color: selected === slug ? colors.coral : colors.muted, fontSize: 11, lineHeight: 15, fontWeight: '800' }}>{label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {!!message && <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17 }}>{message}</Text>}
    </View>
  );
}
