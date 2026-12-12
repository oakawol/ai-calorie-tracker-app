import React, { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AccessibilityInfo, Animated, Text, View, useWindowDimensions } from 'react-native';
import { usePathname } from 'expo-router';
import PixelAvatar from '../../client/PixelAvatar';
import { useUserPixelSprite } from '../../client/PixelAvatarPicker';
import { useNutrition } from '../store';
import { firstNameFrom } from '../../shared/name';
import { pickCompanionLine, type CompanionCategory } from '../../shared/companionLines';

const ROUTES: Record<string, { x: number; y: number; category: CompanionCategory }> = {
  '/': { x: 0.58, y: 0.72, category: 'home' },
  '/log': { x: 0.03, y: 0.72, category: 'scan' },
  '/progress': { x: 0.58, y: 0.72, category: 'history' },
  '/profile': { x: 0.03, y: 0.72, category: 'profile' },
};
const SEEN_KEY = 'reshape.companion.seen.v1';

export function GlobalCompanion() {
  const pathname = usePathname();
  const n = useNutrition();
  const { spriteId } = useUserPixelSprite(n.user?.id ?? n.profile.displayName);
  const { width, height } = useWindowDimensions();
  const [reducedMotion, setReducedMotion] = useState(false);
  const [running, setRunning] = useState(false);
  const position = useRef(new Animated.ValueXY({ x: -210, y: 130 })).current;
  const bob = useRef(new Animated.Value(0)).current;
  const tilt = useRef(new Animated.Value(0)).current;
  const previousX = useRef(-210);
  const route = ROUTES[pathname];
  const firstName = firstNameFrom(n.profile.displayName);
  const [line, setLine] = useState('Coming with you!');
  const seenRef = useRef<Record<string, string[]>>({});
  const seenLoadedRef = useRef<Promise<void> | null>(null);
  const countsRef = useRef<{ logs: number; water: number; weights: number } | null>(null);

  const speak = useCallback((category: CompanionCategory, prefix?: string) => {
    if (!seenLoadedRef.current) {
      seenLoadedRef.current = AsyncStorage.getItem(SEEN_KEY).then(saved => {
        if (saved) {
          try { seenRef.current = JSON.parse(saved) as Record<string, string[]>; } catch { seenRef.current = {}; }
        }
      }).catch(() => undefined);
    }
    void seenLoadedRef.current.then(() => {
      const result = pickCompanionLine(category, seenRef.current[category] ?? []);
      seenRef.current = { ...seenRef.current, [category]: result.seen };
      void AsyncStorage.setItem(SEEN_KEY, JSON.stringify(seenRef.current)).catch(() => undefined);
      setLine(prefix ? `${prefix} ${result.line}` : result.line);
    });
  }, []);

  useEffect(() => {
    if (route && n.ready) speak(route.category, pathname === '/' && firstName.length >= 2 ? `Hi ${firstName}!` : undefined);
  }, [firstName, n.ready, pathname, route, speak]);

  useEffect(() => {
    if (!n.ready) return;
    const counts = { logs: n.logs.length, water: n.waterLogs.length, weights: n.weights.length };
    const previous = countsRef.current;
    countsRef.current = counts;
    if (!previous) return;
    if (counts.logs > previous.logs) {
      const latest = [...n.logs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      speak('foodLogged', latest?.name ? `Nice, ${latest.name} logged!` : undefined);
    } else if (counts.water > previous.water) {
      speak('water');
    } else if (counts.weights > previous.weights) {
      speak('weight');
    }
  }, [n.logs, n.ready, n.waterLogs.length, n.weights.length, speak]);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (mounted) setReducedMotion(value); });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    return () => { mounted = false; subscription.remove(); };
  }, []);

  useEffect(() => {
    if (!route) return;
    const target = {
      x: Math.max(4, Math.min(width - 196, route.x * width)),
      y: Math.max(76, Math.min(height - 210, route.y * height)),
    };
    if (reducedMotion) {
      position.setValue(target);
      bob.setValue(0);
      tilt.setValue(0);
      setRunning(false);
      previousX.current = target.x;
      return;
    }
    setRunning(true);
    const direction = target.x >= previousX.current ? 1 : -1;
    previousX.current = target.x;
    const runBob = Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: -9, duration: 130, useNativeDriver: true }),
      Animated.timing(bob, { toValue: 0, duration: 130, useNativeDriver: true }),
    ]));
    const runTilt = Animated.loop(Animated.sequence([
      Animated.timing(tilt, { toValue: direction * 0.08, duration: 130, useNativeDriver: true }),
      Animated.timing(tilt, { toValue: direction * -0.05, duration: 130, useNativeDriver: true }),
    ]));
    runBob.start();
    runTilt.start();
    const move = Animated.spring(position, {
      toValue: target,
      damping: 15,
      stiffness: 92,
      mass: 0.85,
      useNativeDriver: true,
    });
    move.start(({ finished }) => {
      runBob.stop();
      runTilt.stop();
      if (!finished) return;
      setRunning(false);
      Animated.parallel([
        Animated.spring(bob, { toValue: 0, damping: 10, stiffness: 160, useNativeDriver: true }),
        Animated.spring(tilt, { toValue: 0, damping: 10, stiffness: 160, useNativeDriver: true }),
      ]).start();
    });
    return () => {
      move.stop();
      runBob.stop();
      runTilt.stop();
    };
  }, [bob, height, pathname, position, reducedMotion, route, tilt, width]);

  useEffect(() => {
    if (!reducedMotion) {
      const idle = Animated.loop(Animated.sequence([
        Animated.timing(bob, { toValue: -4, duration: 700, useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 700, useNativeDriver: true }),
      ]));
      if (!running) idle.start();
      return () => idle.stop();
    }
  }, [bob, reducedMotion, running]);

  if (!route || !n.ready) return null;
  const bubbleOnLeft = route.x > 0.5;
  const rotate = tilt.interpolate({ inputRange: [-0.1, 0.1], outputRange: ['-6deg', '6deg'] });

  return <Animated.View
    pointerEvents="none"
    accessibilityRole="alert"
    accessibilityLabel={line}
    style={{
      position: 'absolute', left: 0, top: 0, zIndex: 60, elevation: 60,
      width: 184, flexDirection: bubbleOnLeft ? 'row-reverse' : 'row', alignItems: 'flex-end', gap: 7,
      transform: [...position.getTranslateTransform(), { translateY: bob }],
    }}
  >
    <Animated.View pointerEvents="none" style={{ transform: [{ rotate }] }}>
      <PixelAvatar spriteId={spriteId} seed={firstName || 'reshape buddy'} size={52} />
    </Animated.View>
    <View pointerEvents="none" style={{ flex: 1, backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 2, borderRadius: 14, paddingHorizontal: 11, paddingVertical: 9, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.28, shadowRadius: 7, elevation: 7 }}>
      <Text style={{ color: '#4A2E18', fontSize: 12, lineHeight: 16, fontWeight: '800' }}>{running ? 'Coming with you!' : line}</Text>
    </View>
  </Animated.View>;
}
