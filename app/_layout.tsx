import React, { useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Animated, Easing, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NutritionProvider } from '../src/store';
import { ThemeProvider, useAppTheme } from '../src/theme/ThemeContext';
import { GlobalCompanion } from '../src/components/GlobalCompanion';
import PixelAvatar from '../client/PixelAvatar';
import ThemeLogo from '../client/ThemeLogo';
import { hapticFoodUploaded, hapticGoalCelebration, hapticWheelTick } from '../src/utils/haptics';
import './global.css';

const SPLASH_SEEN_KEY = '@oakawol/splash-seen/v1';
const STARS = [
  { left: '8%', top: '12%', size: 4 },
  { left: '18%', top: '24%', size: 3 },
  { left: '82%', top: '14%', size: 4 },
  { left: '70%', top: '28%', size: 3 },
  { left: '30%', top: '10%', size: 3 },
  { left: '58%', top: '8%', size: 4 },
  { left: '90%', top: '34%', size: 3 },
  { left: '12%', top: '40%', size: 3 },
] as const;
const FIREFLIES = [
  { left: '16%', top: '62%' },
  { left: '78%', top: '58%' },
  { left: '66%', top: '72%' },
  { left: '26%', top: '76%' },
  { left: '88%', top: '78%' },
] as const;

function SplashOverlay() {
  const { colors, isDark } = useAppTheme();
  const { width } = useWindowDimensions();
  const [visible, setVisible] = useState(true);
  const fade = useRef(new Animated.Value(1)).current;
  const stars = useRef(new Animated.Value(0)).current;
  const glow = useRef(new Animated.Value(0)).current;
  const sprout = useRef(new Animated.Value(0)).current;
  const title = useRef(new Animated.Value(0)).current;
  const subtitle = useRef(new Animated.Value(0)).current;
  const companion = useRef(new Animated.Value(0)).current;
  const drift = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const loops: Animated.CompositeAnimation[] = [];

    const run = async () => {
      let firstLaunch = false;
      try {
        firstLaunch = await AsyncStorage.getItem(SPLASH_SEEN_KEY) !== 'true';
      } catch {
        firstLaunch = false;
      }
      if (cancelled) return;
      const duration = firstLaunch ? 4000 : 1500;
      const beat = duration / 4000;

      void hapticWheelTick();
      timers.push(setTimeout(() => { void hapticFoodUploaded(); }, 650 * beat));
      timers.push(setTimeout(() => { void hapticWheelTick(); }, 1500 * beat));
      timers.push(setTimeout(() => { void hapticGoalCelebration(); }, 2350 * beat));
      timers.push(setTimeout(() => { void hapticFoodUploaded(); }, Math.max(0, duration - 420)));

      Animated.timing(stars, { toValue: 1, duration: 900 * beat, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
      Animated.timing(glow, { toValue: 1, duration: 1900 * beat, delay: 350 * beat, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      Animated.spring(sprout, { toValue: 1, delay: 500 * beat, damping: 9, stiffness: 90, mass: 0.9, useNativeDriver: true }).start();
      Animated.timing(title, { toValue: 1, duration: 800 * beat, delay: 1050 * beat, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      Animated.timing(subtitle, { toValue: 1, duration: 800 * beat, delay: 1450 * beat, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      Animated.spring(companion, { toValue: 1, delay: 2050 * beat, damping: 11, stiffness: 120, useNativeDriver: true }).start();

      const driftLoop = Animated.loop(Animated.sequence([
        Animated.timing(drift, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(drift, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]));
      loops.push(driftLoop);
      driftLoop.start();

      timers.push(setTimeout(() => {
        Animated.timing(fade, { toValue: 0, duration: 380, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start(() => {
          if (!cancelled) setVisible(false);
        });
      }, Math.max(0, duration - 380)));
      timers.push(setTimeout(() => {
        void AsyncStorage.setItem(SPLASH_SEEN_KEY, 'true').catch(() => undefined);
      }, duration));
    };

    void run();
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      loops.forEach(loop => loop.stop());
    };
  }, [companion, drift, fade, glow, sprout, stars, subtitle, title]);

  if (!visible) return null;

  const glowScale = glow.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1.25] });
  const sproutScale = sprout.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] });
  const sproutLift = sprout.interpolate({ inputRange: [0, 1], outputRange: [34, 0] });
  const titleLift = title.interpolate({ inputRange: [0, 1], outputRange: [26, 0] });
  const subtitleLift = subtitle.interpolate({ inputRange: [0, 1], outputRange: [20, 0] });
  const companionShift = companion.interpolate({ inputRange: [0, 1], outputRange: [76, 18] });
  const fireflyLift = drift.interpolate({ inputRange: [0, 1], outputRange: [0, -12] });

  return (
    <Animated.View
      pointerEvents="auto"
      accessibilityLabel="Oakawol Calorie Tracker"
      style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 999, elevation: 999, backgroundColor: colors.bg, opacity: fade, overflow: 'hidden' }}
    >
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute', alignSelf: 'center', top: '24%', width: Math.min(width * 0.92, 430), height: Math.min(width * 0.92, 430),
          borderRadius: 999, backgroundColor: colors.coral, opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0, isDark ? 0.2 : 0.16] }),
          transform: [{ scale: glowScale }],
        }}
      />
      {STARS.map((star, index) => (
        <Animated.View
          key={index}
          pointerEvents="none"
          style={{
            position: 'absolute', left: star.left, top: star.top, width: star.size, height: star.size, borderRadius: 2,
            backgroundColor: colors.yellow, opacity: stars, transform: [{ rotate: '45deg' }],
          }}
        />
      ))}
      {FIREFLIES.map((firefly, index) => (
        <Animated.View
          key={index}
          pointerEvents="none"
          style={{
            position: 'absolute', left: firefly.left, top: firefly.top, width: 7, height: 7, borderRadius: 999,
            backgroundColor: colors.green, opacity: stars,
            shadowColor: colors.green, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.9, shadowRadius: 8, elevation: 4,
            transform: [{ translateY: fireflyLift }],
          }}
        />
      ))}
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 14 }}>
        <Animated.View style={{ opacity: sprout, transform: [{ translateY: sproutLift }, { scale: sproutScale }] }}>
          <ThemeLogo size={132} />
        </Animated.View>
        <Animated.Text
          style={{
            color: colors.text, fontSize: 44, lineHeight: 50, fontWeight: '900', letterSpacing: -1.2, textAlign: 'center',
            opacity: title, transform: [{ translateY: titleLift }],
            textShadowColor: colors.coral, textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 12,
          }}
        >
          Oakawol
        </Animated.Text>
        <Animated.Text
          style={{
            color: colors.coral, fontSize: 27, lineHeight: 33, fontWeight: '900', letterSpacing: 1.4, textAlign: 'center', textTransform: 'uppercase',
            opacity: subtitle, transform: [{ translateY: subtitleLift }],
          }}
        >
          Calorie Tracker
        </Animated.Text>
        <Animated.View style={{ flexDirection: 'row', gap: 7, opacity: subtitle, marginTop: 4 }}>
          {[0, 1, 2].map(item => (
            <View key={item} style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: item === 1 ? colors.green : colors.yellow, transform: [{ rotate: '45deg' }] }} />
          ))}
        </Animated.View>
      </View>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 92 }}>
        <View style={{ position: 'absolute', left: -30, right: -30, bottom: -52, height: 120, borderRadius: 999, backgroundColor: colors.cardInner, borderTopWidth: 3, borderColor: '#8A5A2B' }} />
        <View style={{ position: 'absolute', left: '12%', bottom: 30, width: 54, height: 34, borderTopLeftRadius: 10, borderTopRightRadius: 10, backgroundColor: '#8A5A2B' }} />
        <View style={{ position: 'absolute', left: '10%', bottom: 60, width: 70, height: 14, borderRadius: 4, backgroundColor: '#5B3A1E', transform: [{ rotate: '-4deg' }] }} />
        <View style={{ position: 'absolute', left: '16%', bottom: 42, width: 13, height: 13, backgroundColor: colors.yellow }} />
      </View>
      <Animated.View
        pointerEvents="none"
        style={{ position: 'absolute', right: 0, bottom: 74, opacity: companion, transform: [{ translateX: companionShift }] }}
      >
        <PixelAvatar spriteId="cat" size={66} bare interactive={false} />
      </Animated.View>
    </Animated.View>
  );
}

/**
 * Trial remote update proof. Shows a big HELLO board on launch so oakawol
 * can see the OTA landed. Tap anywhere to dismiss. Remove by next OTA
 * after he confirms.
 */
function TrialHelloOverlay() {
  const { colors } = useAppTheme();
  const [visible, setVisible] = useState(false);
  const pop = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const timer = setTimeout(() => {
      setVisible(true);
      void hapticGoalCelebration();
      Animated.spring(pop, { toValue: 1, damping: 10, stiffness: 110, mass: 0.9, useNativeDriver: true }).start();
    }, 1800);
    return () => clearTimeout(timer);
  }, [pop]);

  if (!visible) return null;

  return (
    <Pressable
      accessibilityLabel="HELLO. Tap to dismiss."
      onPress={() => setVisible(false)}
      style={{
        position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 1000, elevation: 1000,
        alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24,
        backgroundColor: 'rgba(12, 8, 24, 0.55)',
      }}
    >
      <Animated.View
        style={{
          width: '100%', maxWidth: 430, alignItems: 'center', paddingVertical: 42, paddingHorizontal: 22,
          borderRadius: 22, borderWidth: 5, borderColor: '#5B3A1E', backgroundColor: '#8A5A2B',
          shadowColor: '#000000', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.4, shadowRadius: 22, elevation: 14,
          opacity: pop,
          transform: [
            { scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.72, 1] }) },
            { translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [42, 0] }) },
          ],
        }}
      >
        {[0, 1, 2].map(row => (
          <View
            key={row}
            pointerEvents="none"
            style={{ position: 'absolute', left: 14, right: 14, top: 58 + row * 72, height: 3, borderRadius: 2, backgroundColor: 'rgba(60, 36, 16, 0.45)' }}
          />
        ))}
        <ThemeLogo size={92} />
        <Text
          style={{
            marginTop: 16, color: '#FFF3D6', fontSize: 82, lineHeight: 90, fontWeight: '900', letterSpacing: 2, textAlign: 'center',
            textShadowColor: 'rgba(60, 36, 16, 0.9)', textShadowOffset: { width: 0, height: 4 }, textShadowRadius: 0,
          }}
        >
          HELLO
        </Text>
        <Text style={{ marginTop: 8, color: colors.yellow, fontSize: 17, lineHeight: 23, fontWeight: '800', textAlign: 'center' }}>
          Remote update pahunch gaya bhai
        </Text>
        <View
          style={{
            marginTop: 24, paddingVertical: 10, paddingHorizontal: 22, borderRadius: 999,
            borderWidth: 3, borderColor: '#5B3A1E', backgroundColor: '#FFF3D6',
          }}
        >
          <Text style={{ color: '#5B3A1E', fontSize: 15, fontWeight: '900' }}>Tap karke band karo</Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

function RootNavigator() {
  const { isDark, colors } = useAppTheme();
  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'fade' }} />
      <GlobalCompanion />
      <SplashOverlay />
      <TrialHelloOverlay />
    </>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <NutritionProvider>
            <RootNavigator />
          </NutritionProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
