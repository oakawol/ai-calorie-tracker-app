import { useStableAnimatedValue } from './useStableAnimatedValue';
import { useFocusEffect } from 'expo-router';
import { useMotionAppState, useReducedMotion } from './motionEnvironment';
import Cloud from 'lucide-react-native/icons/cloud';
import CloudFog from 'lucide-react-native/icons/cloud-fog';
import CloudLightning from 'lucide-react-native/icons/cloud-lightning';
import CloudRain from 'lucide-react-native/icons/cloud-rain';
import CloudSnow from 'lucide-react-native/icons/cloud-snow';
import Haze from 'lucide-react-native/icons/haze';
import Moon from 'lucide-react-native/icons/moon';
import RefreshCw from 'lucide-react-native/icons/refresh-cw';
import Sun from 'lucide-react-native/icons/sun';
import X from 'lucide-react-native/icons/x';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Modal, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { IndoreWeather as WeatherData, WeatherIconKind } from '../shared/weather';
import { getIndoreWeather, loadCachedIndoreWeather, peekIndoreWeather } from '../src/services/weather';
import { useAppTheme } from '../src/theme/ThemeContext';
import GuardedBlurView from './GuardedBlurView';
import { glassTokens } from './ui';
import { hapticButtonPress, hapticStrongSelection } from '../src/utils/haptics';
import AnimatedWeatherIcon from './AnimatedWeatherIcon';
import { C } from './ui';
import { FeedbackPressable } from './Motion';

const REFRESH_MS = 10 * 60 * 1000;
// Built once. The updated clock is read in three places per render and
// toLocaleTimeString builds a fresh Intl formatter on every call.
const UPDATED_CLOCK_FORMAT = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' });

function WeatherIcon({ kind, size = 18 }: { kind: WeatherIconKind; size?: number }) {
  if (kind === 'sun') return <Sun color={C.yellow} size={size} strokeWidth={2.4} />;
  if (kind === 'moon') return <Moon color={C.periwinkle} size={size} strokeWidth={2.4} />;
  if (kind === 'rain') return <CloudRain color={C.blue} size={size} strokeWidth={2.4} />;
  if (kind === 'thunderstorm') return <CloudLightning color={C.yellow} size={size} strokeWidth={2.4} />;
  if (kind === 'snow') return <CloudSnow color={C.blue} size={size} strokeWidth={2.4} />;
  if (kind === 'fog') return <CloudFog color={C.muted} size={size} strokeWidth={2.4} />;
  if (kind === 'haze') return <Haze color={C.orange} size={size} strokeWidth={2.4} />;
  return <Cloud color={C.blue} size={size} strokeWidth={2.4} />;
}

function rounded(value: number) {
  return Math.round(value) + '°';
}

function localClock(value: string) {
  const match = value.match(/T(\d{2}):(\d{2})/);
  if (!match) return 'Unknown';
  const hour24 = Number(match[1]);
  const hour = hour24 % 12 || 12;
  return hour + ':' + match[2] + ' ' + (hour24 >= 12 ? 'PM' : 'AM');
}

function updatedClock(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return UPDATED_CLOCK_FORMAT.format(date);
}

function hourLabel(value: string, first: boolean) {
  if (first) return 'Now';
  const match = value.match(/T(\d{2}):/);
  if (!match) return 'Unknown';
  const hour24 = Number(match[1]);
  return (hour24 % 12 || 12) + ' ' + (hour24 >= 12 ? 'PM' : 'AM');
}

export default React.memo(function IndoreWeather() {
  useAppTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [weather, setWeather] = useState<WeatherData | null>(() => peekIndoreWeather());
  const [loading, setLoading] = useState(() => !peekIndoreWeather());
  const [refreshing, setRefreshing] = useState(false);
  const [offline, setOffline] = useState(false);
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const foreground = useMotionAppState() === 'active';
  const reducedMotion = useReducedMotion(true);
  const visibleRef = useRef(false);
  const refreshSequence = useRef(0);
  const mounted = useRef(true);
  const scale = useStableAnimatedValue(0.92);
  const opacity = useStableAnimatedValue(0);
  const detailSequence = useRef(0);
  const detailAnimation = useRef<Animated.CompositeAnimation | null>(null);
  const closingRef = useRef(false);
  const closeWatchdog = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      closingRef.current = false;
      if (closeWatchdog.current) clearTimeout(closeWatchdog.current);
      detailAnimation.current?.stop();
    };
  }, []);

  const refresh = useCallback(async (force = false) => {
    if (!visibleRef.current) return;
    const sequence = ++refreshSequence.current;
    const current = () => mounted.current && visibleRef.current && sequence === refreshSequence.current;
    if (force) setRefreshing(true);
    try {
      const body = await getIndoreWeather(force);
      if (!current()) return;
      setWeather(body);
      setOffline(Boolean(body.stale));
    } catch {
      if (current()) setOffline(true);
    } finally {
      if (current()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useFocusEffect(useCallback(() => {
    if (!foreground) return;
    let active = true;
    visibleRef.current = true;
    setFocused(true);
    void loadCachedIndoreWeather().then(cached => {
      if (!active || !cached) return;
      setWeather(current => current ?? cached);
      setLoading(false);
    }).catch(() => undefined);
    void refresh(false);
    const timer = setInterval(() => { void refresh(false); }, REFRESH_MS);
    return () => {
      active = false;
      visibleRef.current = false;
      ++refreshSequence.current;
      setRefreshing(false);
      setFocused(false);
      clearInterval(timer);
    };
  }, [foreground, refresh]));

  const restartDetailMotion = () => {
    const sequence = ++detailSequence.current;
    if (closeWatchdog.current) { clearTimeout(closeWatchdog.current); closeWatchdog.current = null; }
    detailAnimation.current?.stop();
    detailAnimation.current = null;
    return sequence;
  };
  const showDetail = () => {
    restartDetailMotion();
    closingRef.current = false;
    void hapticStrongSelection();
    setOpen(true);
    scale.setValue(reducedMotion ? 1 : 0.92);
    opacity.setValue(reducedMotion ? 1 : 0);
    if (reducedMotion) return;
    const animation = Animated.parallel([
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 5 }),
      Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
    ]);
    detailAnimation.current = animation;
    animation.start();
  };

  const closeDetail = () => {
    if (closingRef.current) return;
    const sequence = restartDetailMotion();
    closingRef.current = true;
    void hapticButtonPress();
    const finish = () => {
      if (!mounted.current || detailSequence.current !== sequence || !closingRef.current) return;
      closingRef.current = false;
      if (closeWatchdog.current) { clearTimeout(closeWatchdog.current); closeWatchdog.current = null; }
      detailAnimation.current = null;
      setOpen(false);
    };
    if (reducedMotion) { finish(); return; }
    const animation = Animated.parallel([
      Animated.timing(scale, { toValue: 0.94, duration: 140, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0, duration: 140, useNativeDriver: true }),
    ]);
    detailAnimation.current = animation;
    // An interrupted native animation can omit completion. The sheet
    // should still close; a stale completion cannot close a reopened sheet.
    closeWatchdog.current = setTimeout(finish, 280);
    animation.start(finish);
  };

  // Glass tokens and the updated clock are read several times below.
  // Compute each once per render instead of at every use site.
  const glass = glassTokens(C);
  const updatedLabel = open && weather ? updatedClock(weather.updatedAt) : '';
  const detailTiles = open && weather ? [
    ['Humidity', Math.round(weather.humidity) + '%'],
    ['Wind', Math.round(weather.windKph) + ' km/h'],
    ['Rain chance', weather.rainChance === null ? 'Unknown' : Math.round(weather.rainChance) + '%'],
    ['Sunrise', localClock(weather.sunrise)],
    ['Sunset', localClock(weather.sunset)],
    ['Updated', updatedLabel],
  ] : [];

  return <>
    <FeedbackPressable
      accessibilityRole="button"
      accessibilityLabel={weather ? `Indore weather ${Math.round(weather.temperature)} degrees. Tap for detail.` : 'Indore weather loading. Tap for detail.'}
      onPress={showDetail}
      style={({ pressed }) => ({
        minWidth: width < 350 ? 104 : 116,
        minHeight: 42,
        borderRadius: 999,
        paddingHorizontal: 11,
        paddingVertical: 7,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        backgroundColor: glass.surface,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: glass.border,
        transform: [{ scale: pressed ? 0.96 : 1 }],
      })}>
      {loading && !weather ? <>
        <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: C.cardInner }} />
        <View style={{ width: 42, height: 10, borderRadius: 999, backgroundColor: C.cardInner }} />
        <View style={{ width: 24, height: 10, borderRadius: 999, backgroundColor: C.cardInner }} />
      </> : weather ? <>
        <AnimatedWeatherIcon kind={weather.icon} condition={weather.condition} size={27} active={focused && !open} fallback={<WeatherIcon kind={weather.icon} size={20} />} />
        <Text numberOfLines={1} style={{ color: C.text, fontSize: 13.5, lineHeight: 18, fontWeight: '900', includeFontPadding: true }}>Indore</Text>
        <Text numberOfLines={1} style={{ color: C.text, fontSize: 14.5, lineHeight: 18, fontWeight: '900', includeFontPadding: true }}>{rounded(weather.temperature)}</Text>
      </> : <>
        <Cloud color={C.muted} size={18} />
        <Text numberOfLines={1} style={{ color: C.text, fontSize: 13.5, lineHeight: 18, fontWeight: '900', includeFontPadding: true }}>Indore</Text>
        <Text numberOfLines={1} style={{ color: C.muted, fontSize: 14.5, lineHeight: 18, fontWeight: '900', includeFontPadding: true }}>Unknown</Text>
      </>}
    </FeedbackPressable>

    <Modal visible={open} transparent statusBarTranslucent animationType="none" onRequestClose={closeDetail}>
      {open && <FeedbackPressable accessibilityLabel="Close weather detail" onPress={closeDetail} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.52)', justifyContent: 'flex-start', paddingHorizontal: 16, paddingTop: Math.max(insets.top + 54, 76), paddingBottom: Math.max(insets.bottom + 18, 24) }}>
        <Animated.View style={{ opacity, transform: [{ scale }], overflow: 'hidden', width: '100%', maxWidth: 560, alignSelf: 'center', borderRadius: 28, borderWidth: StyleSheet.hairlineWidth, borderColor: glass.border, backgroundColor: glass.surfaceStrong, padding: width < 350 ? 18 : 22, gap: 16 }}>
          <GuardedBlurView androidParentSurface intensity={65} tint={glass.dark ? 'dark' : 'light'} fallbackColor={glass.surfaceStrong} />
          <FeedbackPressable accessible={false} onPress={() => undefined} style={{ gap: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <Text style={{ color: C.text, fontSize: 25, lineHeight: 31, fontWeight: '900', includeFontPadding: true }}>Indore</Text>
              <FeedbackPressable accessibilityRole="button" accessibilityLabel="Close weather" onPress={closeDetail} hitSlop={10} style={({ pressed }) => ({ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line, transform: [{ scale: pressed ? 0.94 : 1 }] })}>
                <X color={C.text} size={19} strokeWidth={2.6} />
              </FeedbackPressable>
            </View>

            {weather ? <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <AnimatedWeatherIcon kind={weather.icon} condition={weather.condition} size={68} active={open} fallback={<WeatherIcon kind={weather.icon} size={48} />} />
                <Text style={{ color: C.text, fontSize: 54, lineHeight: 60, fontWeight: '900', letterSpacing: -2, includeFontPadding: true }}>{rounded(weather.temperature)}</Text>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: C.text, fontSize: 18, lineHeight: 23, fontWeight: '900', includeFontPadding: true }}>{weather.condition}</Text>
                  <Text style={{ color: C.muted, fontSize: 13.5, lineHeight: 18, fontWeight: '700', includeFontPadding: true }}>Feels {rounded(weather.feelsLike)}</Text>
                </View>
              </View>
              <Text style={{ color: C.blue, fontSize: 14, lineHeight: 19, fontWeight: '900', includeFontPadding: true }}>H {rounded(weather.high)}   L {rounded(weather.low)}</Text>
              {(offline || weather.stale) && <View style={{ alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line }}>
                <Text style={{ color: C.orange, fontSize: 12, lineHeight: 16, fontWeight: '900' }}>Last known · {updatedLabel}</Text>
              </View>}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {detailTiles.map(([label, value]) => <View key={label} style={{ width: '31.5%', minWidth: 92, flexGrow: 1, borderRadius: 16, paddingHorizontal: 11, paddingVertical: 10, backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line, gap: 3 }}>
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={{ color: C.muted, fontSize: 11, lineHeight: 15, fontWeight: '800', includeFontPadding: true }}>{label}</Text>
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={{ color: C.text, fontSize: 15, lineHeight: 20, fontWeight: '900', includeFontPadding: true }}>{value}</Text>
                </View>)}
              </View>
              <View style={{ gap: 10 }}>
                <Text style={{ color: C.text, fontSize: 16, lineHeight: 21, fontWeight: '900', includeFontPadding: true }}>Next hours</Text>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 4 }}>
                  {weather.hourly.slice(0, 5).map((hour, index) => <View key={hour.time} style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 7 }}>
                    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color: C.muted, fontSize: 11.5, lineHeight: 15, fontWeight: '800' }}>{hourLabel(hour.time, index === 0)}</Text>
                    <AnimatedWeatherIcon kind={hour.icon} size={31} active={open} fallback={<WeatherIcon kind={hour.icon} size={24} />} />
                    <Text style={{ color: C.text, fontSize: 14, lineHeight: 18, fontWeight: '900' }}>{rounded(hour.temperature)}</Text>
                  </View>)}
                </View>
              </View>
            </> : loading ? <View style={{ gap: 12, paddingVertical: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: glass.inner }} />
                <View style={{ flex: 1, gap: 8 }}>
                  <View style={{ width: '52%', height: 28, borderRadius: 10, backgroundColor: glass.inner }} />
                  <View style={{ width: '36%', height: 14, borderRadius: 7, backgroundColor: glass.inner }} />
                </View>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 6, marginTop: 4 }}>
                {[0, 1, 2, 3, 4].map(i => (
                  <View key={i} style={{ flex: 1, height: 62, borderRadius: 14, backgroundColor: glass.inner }} />
                ))}
              </View>
              <Text style={{ color: C.muted, fontSize: 12.5, lineHeight: 18, fontWeight: '700', textAlign: 'center' }}>Loading weather · No temperature is shown until real weather arrives.</Text>
            </View> : <View style={{ alignItems: 'center', gap: 10, paddingVertical: 24 }}>
              <Cloud color={C.muted} size={38} />
              <Text style={{ color: C.text, fontSize: 17, lineHeight: 22, fontWeight: '900', textAlign: 'center' }}>Weather unavailable</Text>
              <Text style={{ color: C.muted, fontSize: 13, lineHeight: 18, fontWeight: '700', textAlign: 'center' }}>Check your internet and tap refresh.</Text>
            </View>}

            <FeedbackPressable accessibilityRole="button" accessibilityLabel="Refresh Indore weather" disabled={refreshing} onPress={() => { void hapticButtonPress(); void refresh(true); }} style={({ pressed }) => ({ minHeight: 44, borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line, opacity: refreshing ? 0.65 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] })}>
              {refreshing ? <ActivityIndicator color={C.blue} size="small" /> : <RefreshCw color={C.blue} size={17} strokeWidth={2.5} />}
              <Text style={{ color: C.text, fontSize: 13.5, lineHeight: 18, fontWeight: '900', includeFontPadding: true }}>{weather ? `Updated ${updatedLabel} · Tap to refresh` : 'Tap to refresh'}</Text>
            </FeedbackPressable>
          </FeedbackPressable>
        </Animated.View>
      </FeedbackPressable>}
    </Modal>
  </>;
});
