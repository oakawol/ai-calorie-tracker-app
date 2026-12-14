import React, { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AccessibilityInfo, Animated, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { usePathname } from 'expo-router';
import PixelAvatar from '../../client/PixelAvatar';
import { useUserPixelSprite } from '../../client/PixelAvatarPicker';
import { useNutrition } from '../store';
import { firstNameFrom } from '../../shared/name';
import { pickCompanionLine, type CompanionCategory } from '../../shared/companionLines';
import { COMPANION_SPEAK_MS, companionPeekOffset, companionPeekSide } from '../../shared/companionVisibility';
import { shouldCompanionSpeak, type CompanionSpeechReason } from '../../shared/companionSpeech';
import { hapticTabSelect } from '../utils/haptics';

const ROUTES: Record<string, { x: number; y: number; category: CompanionCategory }> = {
  '/': { x: 0.58, y: 0.72, category: 'home' },
  '/log': { x: 0.03, y: 0.72, category: 'scan' },
  '/progress': { x: 0.58, y: 0.72, category: 'history' },
  '/profile': { x: 0.03, y: 0.72, category: 'profile' },
  '/workouts': { x: 0.58, y: 0.72, category: 'history' },
  '/social': { x: 0.03, y: 0.72, category: 'home' },
  '/settings': { x: 0.03, y: 0.72, category: 'profile' },
  '/weekly-report': { x: 0.58, y: 0.72, category: 'history' },
};
const SEEN_KEY = 'reshape.companion.seen.v1';

export function GlobalCompanion() {
  const pathname = usePathname();
  const n = useNutrition();
  const { spriteId } = useUserPixelSprite(n.user?.id ?? n.profile.displayName, n.profile.avatarId);
  const { width, height } = useWindowDimensions();
  const [reducedMotion, setReducedMotion] = useState(false);
  const [running, setRunning] = useState(false);
  const [peeking, setPeeking] = useState(false);
  const [showPeek, setShowPeek] = useState(false);
  useEffect(() => { if (!peeking) { setShowPeek(false); return; } const t = setTimeout(() => setShowPeek(true), 550); return () => clearTimeout(t); }, [peeking]);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bubbleOpacity = useRef(new Animated.Value(1)).current;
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
  const [displayPathname, setDisplayPathname] = useState(pathname);
  const displayRoute = ROUTES[displayPathname] ?? route;
  const lastSpokeAtRef = useRef<number | null>(null);
  const lastEventKeyRef = useRef<string | null>(null);
  const speechTokenRef = useRef(0);
  const routeVisitRef = useRef(0);
  const previousPathnameRef = useRef<string | null>(null);

  const scheduleHide = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setPeeking(true), COMPANION_SPEAK_MS);
  }, []);
  const speak = useCallback((category: CompanionCategory, reason: CompanionSpeechReason, eventKey: string, prefix?: string) => {
    const now = Date.now();
    if (!shouldCompanionSpeak({ now, lastSpokeAt: lastSpokeAtRef.current, reason, eventKey, lastEventKey: lastEventKeyRef.current })) return false;
    lastSpokeAtRef.current = now;
    lastEventKeyRef.current = eventKey;
    const token = ++speechTokenRef.current;
    setDisplayPathname(pathname);
    setPeeking(false);
    scheduleHide();
    if (!seenLoadedRef.current) {
      seenLoadedRef.current = AsyncStorage.getItem(SEEN_KEY).then(saved => {
        if (saved) {
          try { seenRef.current = JSON.parse(saved) as Record<string, string[]>; } catch { seenRef.current = {}; }
        }
      }).catch(() => undefined);
    }
    void seenLoadedRef.current.then(() => {
      if (token !== speechTokenRef.current) return;
      const result = pickCompanionLine(category, seenRef.current[category] ?? []);
      seenRef.current = { ...seenRef.current, [category]: result.seen };
      void AsyncStorage.setItem(SEEN_KEY, JSON.stringify(seenRef.current)).catch(() => undefined);
      setLine(prefix ? `${prefix} ${result.line}` : result.line);
    });
    return true;
  }, [pathname, scheduleHide]);

  useEffect(() => () => { if (hideTimer.current) clearTimeout(hideTimer.current); }, []);

  useEffect(() => {
    if (!route || !n.ready || previousPathnameRef.current === pathname) return;
    const firstVisit = previousPathnameRef.current === null;
    previousPathnameRef.current = pathname;
    routeVisitRef.current += 1;
    speak(route.category, 'route', `route:${pathname}:${routeVisitRef.current}`, firstVisit && pathname === '/' && firstName.length >= 2 ? `Hi ${firstName}!` : undefined);
  }, [firstName, n.ready, pathname, route, speak]);

  useEffect(() => {
    if (!n.ready) return;
    const counts = { logs: n.logs.length, water: n.waterLogs.length, weights: n.weights.length };
    const previous = countsRef.current;
    countsRef.current = counts;
    if (!previous) return;
    if (counts.logs > previous.logs) {
      const latest = [...n.logs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      speak('foodLogged', 'meaningful', `food:${counts.logs}`, latest?.name ? `Nice, ${latest.name} logged!` : undefined);
    } else if (counts.water > previous.water) {
      speak('water', 'meaningful', `water:${counts.water}`);
    } else if (counts.weights > previous.weights) {
      speak('weight', 'meaningful', `weight:${counts.weights}`);
    }
  }, [n.logs, n.ready, n.waterLogs.length, n.weights.length, speak]);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (mounted) setReducedMotion(value); });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    return () => { mounted = false; subscription.remove(); };
  }, []);

  useEffect(() => {
    if (!displayRoute) return;
    const side = companionPeekSide(displayRoute.x);
    const target = peeking
      ? { x: side === 'left' ? -196 : width + 12, y: Math.max(76, Math.min(height - 210, displayRoute.y * height)) }
      : {
          x: Math.max(4, Math.min(width - 196, displayRoute.x * width)),
          y: Math.max(76, Math.min(height - 210, displayRoute.y * height)),
        };
    Animated.timing(bubbleOpacity, { toValue: peeking ? 0 : 1, duration: reducedMotion ? 0 : 260, useNativeDriver: true }).start();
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
  }, [bob, bubbleOpacity, displayRoute, height, peeking, position, reducedMotion, tilt, width]);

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

  if (!route || !displayRoute || !n.ready) return null;
  const bubbleOnLeft = displayRoute.x > 0.5;
  const peekSide = companionPeekSide(displayRoute.x);
  const peekTop = Math.max(76, height - 196);
  const rotate = tilt.interpolate({ inputRange: [-0.1, 0.1], outputRange: ['-6deg', '6deg'] });

  return <>
  {showPeek && <Pressable
    accessibilityRole="button"
    accessibilityLabel="Bring your companion back"
    onPress={() => { void hapticTabSelect(); speak(route.category, 'explicit', `tap:${Date.now()}`); }}
    style={{ position: 'absolute', top: peekTop, zIndex: 61, elevation: 61, width: 58, height: 70, borderRadius: 29, backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 2, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 7, ...(peekSide === 'left' ? { left: companionPeekOffset(52) } : { right: companionPeekOffset(52) }) }}
  >
    <PixelAvatar spriteId={spriteId} seed={firstName || 'reshape buddy'} size={52} />
    <View style={{ position: 'absolute', top: 2, ...(peekSide === 'left' ? { right: 0 } : { left: 0 }), backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 5, paddingVertical: 1 }}>
      <Text style={{ color: '#4A2E18', fontSize: 10, fontWeight: '900' }}>…</Text>
    </View>
  </Pressable>}
  <Animated.View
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
    <Animated.View pointerEvents="none" style={{ opacity: bubbleOpacity, flex: 1, backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 2, borderRadius: 14, paddingHorizontal: 11, paddingVertical: 9, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.28, shadowRadius: 7, elevation: 7 }}>
      <Text style={{ color: '#4A2E18', fontSize: 12, lineHeight: 16, fontWeight: '800' }}>{line}</Text>
    </Animated.View>
  </Animated.View></>;
}
