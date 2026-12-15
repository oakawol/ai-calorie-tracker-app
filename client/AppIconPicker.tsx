import React, { useState } from 'react';
import { Image, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { chooseManualAppIcon, getAppIconState, setFestivalAppIconAuto } from '../src/services/appIcon';
import type { AppIconSlug } from '../src/data/appIcons';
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
  ['mango-summer', 'Mango', require('../assets/app-icons/thumbs/mango-summer.png')],
  ['monsoon', 'Monsoon', require('../assets/app-icons/thumbs/monsoon.png')],
  ['winter', 'Winter', require('../assets/app-icons/thumbs/winter.png')],
  ['makar-sankranti', 'Sankranti', require('../assets/app-icons/thumbs/makar-sankranti.png')],
  ['lohri', 'Lohri', require('../assets/app-icons/thumbs/lohri.png')],
  ['pongal', 'Pongal', require('../assets/app-icons/thumbs/pongal.png')],
  ['basant-panchami', 'Basant', require('../assets/app-icons/thumbs/basant-panchami.png')],
  ['maha-shivratri', 'Shivratri', require('../assets/app-icons/thumbs/maha-shivratri.png')],
  ['ram-navami', 'Ram Navami', require('../assets/app-icons/thumbs/ram-navami.png')],
  ['hanuman-jayanti', 'Hanuman', require('../assets/app-icons/thumbs/hanuman-jayanti.png')],
  ['ganesh-chaturthi', 'Ganesh', require('../assets/app-icons/thumbs/ganesh-chaturthi.png')],
  ['durga-puja', 'Durga Puja', require('../assets/app-icons/thumbs/durga-puja.png')],
  ['dussehra', 'Dussehra', require('../assets/app-icons/thumbs/dussehra.png')],
  ['valentine', 'Valentine', require('../assets/app-icons/thumbs/valentine.png')],
  ['ramadan', 'Ramadan', require('../assets/app-icons/thumbs/ramadan.png')],
  ['eid-al-adha', 'Eid al Adha', require('../assets/app-icons/thumbs/eid-al-adha.png')],
] as const;

export default function AppIconPicker() {
  const { colors } = useAppTheme();
  const [selected, setSelected] = useState<AppIconSlug>('default');
  const [auto, setAuto] = useState(true);
  const [message, setMessage] = useState('');
  React.useEffect(() => {
    getAppIconState().then(state => { setSelected(state.current); setAuto(state.auto); }).catch(() => undefined);
  }, []);
  if (Platform.OS === 'web') return null;
  const choose = async (slug: AppIconSlug, label: string) => {
    void hapticTabSelect();
    try {
      const changed = await chooseManualAppIcon(slug);
      if (!changed) { setMessage('Naya APK ya IPA install karne ke baad icon badlega.'); return; }
      setSelected(slug); setAuto(false);
      void hapticGoalCelebration();
      setMessage(`${label} icon lag gaya. Auto band hai. Home screen par dekho.`);
    } catch {
      setMessage('Icon nahi badla. App dobara khol kar try karo.');
    }
  };
  const toggleAuto = async () => {
    void hapticTabSelect();
    const next = !auto;
    try {
      const slug = await setFestivalAppIconAuto(next);
      setAuto(next); setSelected(slug);
      setMessage(next ? 'Auto on hai. Tyohar par icon khud badlega aur baad me purana icon wapas aayega.' : 'Auto band hai. Chuna hua icon rahega.');
    } catch { setMessage('Auto setting save nahi hui. Dobara try karo.'); }
  };
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: '900' }}>App icon</Text>
      <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}>Tyohar ke hisaab se home screen icon badlo. Ek hi app rahega.</Text>
      <Pressable accessibilityRole="switch" accessibilityLabel="Auto festival app icon" accessibilityState={{ checked: auto }} onPress={() => void toggleAuto()} style={{ alignSelf: 'flex-start', borderWidth: 1, borderColor: auto ? colors.coral : colors.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
        <Text style={{ color: auto ? colors.coral : colors.muted, fontSize: 13, lineHeight: 18, fontWeight: '900' }}>{auto ? 'Auto festival icon ON' : 'Auto festival icon OFF'}</Text>
      </Pressable>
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
