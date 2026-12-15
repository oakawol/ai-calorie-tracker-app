import React from 'react';
import { Image, Text, useWindowDimensions, View } from 'react-native';
import { festivalForDate } from '../src/data/appIcons';
import { localDate } from '../shared/dates';
import { useAppTheme } from '../src/theme/ThemeContext';
import { useNutrition } from '../src/store';
import { useUserPixelSprite } from './PixelAvatarPicker';
import { festivalSpriteSource } from './FestivalSprite';
const THUMBS: Record<string, number> = {
  diwali: require('../assets/app-icons/thumbs/diwali.png'), holi: require('../assets/app-icons/thumbs/holi.png'),
  eid: require('../assets/app-icons/thumbs/eid.png'), christmas: require('../assets/app-icons/thumbs/christmas.png'),
  'new-year': require('../assets/app-icons/thumbs/new-year.png'), 'independence-day': require('../assets/app-icons/thumbs/independence-day.png'),
  'republic-day': require('../assets/app-icons/thumbs/republic-day.png'), 'raksha-bandhan': require('../assets/app-icons/thumbs/raksha-bandhan.png'),
  janmashtami: require('../assets/app-icons/thumbs/janmashtami.png'), navratri: require('../assets/app-icons/thumbs/navratri.png'),
  halloween: require('../assets/app-icons/thumbs/halloween.png'), 'makar-sankranti': require('../assets/app-icons/thumbs/makar-sankranti.png'),
  lohri: require('../assets/app-icons/thumbs/lohri.png'), pongal: require('../assets/app-icons/thumbs/pongal.png'),
  'basant-panchami': require('../assets/app-icons/thumbs/basant-panchami.png'), 'maha-shivratri': require('../assets/app-icons/thumbs/maha-shivratri.png'),
  'ram-navami': require('../assets/app-icons/thumbs/ram-navami.png'), 'hanuman-jayanti': require('../assets/app-icons/thumbs/hanuman-jayanti.png'),
  'ganesh-chaturthi': require('../assets/app-icons/thumbs/ganesh-chaturthi.png'), 'durga-puja': require('../assets/app-icons/thumbs/durga-puja.png'),
  dussehra: require('../assets/app-icons/thumbs/dussehra.png'), valentine: require('../assets/app-icons/thumbs/valentine.png'),
  ramadan: require('../assets/app-icons/thumbs/ramadan.png'), 'eid-al-adha': require('../assets/app-icons/thumbs/eid-al-adha.png'),
};
export default function FestivalHomeDecoration({ date = localDate() }: { date?: string }) {
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const n = useNutrition();
  const { spriteId } = useUserPixelSprite(n.user?.id ?? n.profile.displayName, n.profile.avatarId);
  const festival = festivalForDate(date);
  const dress = festival ? festivalSpriteSource(festival.slug, spriteId) : null;
  if (!festival) return null;
  return (
    <View accessibilityLabel={`${festival.name} decoration`} style={{ flexDirection: 'row', alignItems: 'center', gap: width < 350 ? 9 : 12, borderWidth: 1, borderColor: colors.coral, backgroundColor: colors.card, borderRadius: 20, padding: 10 }}>
      <Image source={dress ?? THUMBS[festival.slug]} resizeMode="contain" style={{ width: dress ? 62 : 52, height: dress ? 62 : 52, borderRadius: 14, flexShrink: 0 }} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={{ color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '900', includeFontPadding: true }}>{festival.name}</Text>
        <Text numberOfLines={2} style={{ color: colors.muted, fontSize: 12.5, lineHeight: 17 }}>{festival.greeting}</Text>
      </View>
      {width >= 350 && <Text style={{ color: colors.coral, fontSize: 16, lineHeight: 20 }}>✦ ✦</Text>}
    </View>
  );
}
