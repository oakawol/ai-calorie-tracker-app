import React from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import FastImage from './FastImage';
import { festivalForDate } from '../src/data/appIcons';
import { localDate } from '../shared/dates';
import { useAppTheme } from '../src/theme/ThemeContext';
import { useNutritionData, useNutritionSession } from '../src/store';
import { useUserPixelSprite } from './PixelAvatarPicker';
import { festivalSpriteSource } from './FestivalSprite';
const THUMBS: Record<string, number> = {
  diwali: require('../assets/app-icons/thumbs/diwali.webp'), holi: require('../assets/app-icons/thumbs/holi.webp'),
  eid: require('../assets/app-icons/thumbs/eid.webp'), christmas: require('../assets/app-icons/thumbs/christmas.webp'),
  'new-year': require('../assets/app-icons/thumbs/new-year.webp'), 'independence-day': require('../assets/app-icons/thumbs/independence-day.webp'),
  'republic-day': require('../assets/app-icons/thumbs/republic-day.webp'), 'raksha-bandhan': require('../assets/app-icons/thumbs/raksha-bandhan.webp'),
  janmashtami: require('../assets/app-icons/thumbs/janmashtami.webp'), navratri: require('../assets/app-icons/thumbs/navratri.webp'),
  halloween: require('../assets/app-icons/thumbs/halloween.webp'), 'makar-sankranti': require('../assets/app-icons/thumbs/makar-sankranti.webp'),
  lohri: require('../assets/app-icons/thumbs/lohri.webp'), pongal: require('../assets/app-icons/thumbs/pongal.webp'),
  'basant-panchami': require('../assets/app-icons/thumbs/basant-panchami.webp'), 'maha-shivratri': require('../assets/app-icons/thumbs/maha-shivratri.webp'),
  'ram-navami': require('../assets/app-icons/thumbs/ram-navami.webp'), 'hanuman-jayanti': require('../assets/app-icons/thumbs/hanuman-jayanti.webp'),
  'ganesh-chaturthi': require('../assets/app-icons/thumbs/ganesh-chaturthi.webp'), 'durga-puja': require('../assets/app-icons/thumbs/durga-puja.webp'),
  dussehra: require('../assets/app-icons/thumbs/dussehra.webp'), valentine: require('../assets/app-icons/thumbs/valentine.webp'),
  ramadan: require('../assets/app-icons/thumbs/ramadan.webp'), 'eid-al-adha': require('../assets/app-icons/thumbs/eid-al-adha.webp'),
};
export default function FestivalHomeDecoration({ date = localDate() }: { date?: string }) {
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const data = useNutritionData(); const session = useNutritionSession(); const n = { ...data, ...session };
  const { spriteId } = useUserPixelSprite(n.user?.id ?? n.profile.displayName, n.profile.avatarId);
  const festival = festivalForDate(date);
  const dress = festival ? festivalSpriteSource(festival.slug, spriteId) : null;
  if (!festival) return null;
  return (
    <View accessibilityLabel={`${festival.name} decoration`} style={{ flexDirection: 'row', alignItems: 'center', gap: width < 350 ? 9 : 12, borderWidth: 1, borderColor: colors.coral, backgroundColor: colors.card, borderRadius: 20, padding: 10 }}>
      <FastImage source={dress ?? THUMBS[festival.slug]} resizeMode="contain" style={{ width: dress ? 62 : 52, height: dress ? 62 : 52, borderRadius: 14, flexShrink: 0 }} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={{ color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '900', includeFontPadding: true }}>{festival.name}</Text>
        <Text numberOfLines={2} style={{ color: colors.muted, fontSize: 12.5, lineHeight: 17 }}>{festival.greeting}</Text>
      </View>
      {width >= 350 && <Text style={{ color: colors.coral, fontSize: 16, lineHeight: 20 }}>✦ ✦</Text>}
    </View>
  );
}
