import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, Text, View, useWindowDimensions } from 'react-native';
import PixelAvatar, { type PixelSpriteId } from '../../client/PixelAvatar';
import { firstNameFrom } from '../../shared/name';
import { companionLine, type CompanionFocus } from '../../shared/companion';
import { hapticRingTick, hapticTabSelect } from '../utils/haptics';
import { COMPANION_SPEAK_MS, companionPeekOffset, companionPeekSide } from '../../shared/companionVisibility';

const SPOTS: Record<CompanionFocus, { x: number; y: number }> = {
  none: { x: 0.02, y: 0.78 },
  target: { x: 0.68, y: 0.39 },
  pace: { x: 0.02, y: 0.47 },
  name: { x: 0.5, y: 0.27 },
  age: { x: 0.02, y: 0.43 },
  height: { x: 0.5, y: 0.52 },
  weight: { x: 0.02, y: 0.62 },
  bodyFat: { x: 0.62, y: 0.42 },
};

export function RoamingCompanion({ step, focus, name, rate, goal, spriteId }: {
  step: number;
  focus: CompanionFocus;
  name: string;
  rate: number;
  goal: string;
  spriteId?: PixelSpriteId;
}) {
  const { width, height } = useWindowDimensions();
  const [reducedMotion, setReducedMotion] = useState(false);
  const position = useRef(new Animated.ValueXY({ x: 8, y: 120 })).current;
  const bob = useRef(new Animated.Value(0)).current;
  const line = companionLine(step, focus, name, rate, goal);
  const firstName = firstNameFrom(name);
  const lastLine = useRef('');
  const [peeking, setPeeking] = useState(false);
  const [showPeek, setShowPeek] = useState(false);
  useEffect(() => { if (!peeking) { setShowPeek(false); return; } const t = setTimeout(() => setShowPeek(true), 550); return () => clearTimeout(t); }, [peeking]);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bubbleOpacity = useRef(new Animated.Value(1)).current;
  const scheduleHide = () => { if (hideTimer.current) clearTimeout(hideTimer.current); hideTimer.current = setTimeout(() => setPeeking(true), COMPANION_SPEAK_MS); };

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (mounted) setReducedMotion(value); });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    return () => { mounted = false; subscription.remove(); };
  }, []);

  useEffect(() => {
    const spot = SPOTS[focus];
    const side = companionPeekSide(spot.x);
    const target = peeking
      ? { x: side === 'left' ? -202 : width + 12, y: Math.max(92, Math.min(height - 190, spot.y * height)) }
      : {
          x: Math.max(4, Math.min(width - 202, spot.x * width)),
          y: Math.max(92, Math.min(height - 190, spot.y * height)),
        };
    Animated.timing(bubbleOpacity, { toValue: peeking ? 0 : 1, duration: reducedMotion ? 0 : 260, useNativeDriver: true }).start();
    if (reducedMotion) {
      position.setValue(target);
      bob.setValue(0);
      return;
    }
    Animated.spring(position, { toValue: target, damping: 13, stiffness: 105, mass: 0.9, useNativeDriver: true }).start();
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: -5, duration: 650, useNativeDriver: true }),
      Animated.timing(bob, { toValue: 0, duration: 650, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [bob, bubbleOpacity, focus, height, peeking, position, reducedMotion, step, width]);

  useEffect(() => {
    if (lastLine.current === line) return;
    lastLine.current = line;
    setPeeking(false);
    scheduleHide();
    if (focus === 'name' && firstName.length >= 2) AccessibilityInfo.announceForAccessibility(line);
    if (!reducedMotion && focus !== 'none') void hapticRingTick();
  }, [firstName.length, focus, line, reducedMotion]);

  useEffect(() => () => { if (hideTimer.current) clearTimeout(hideTimer.current); }, []);
  const bubbleOnLeft = useMemo(() => SPOTS[focus].x > 0.5, [focus]);
  const peekSide = companionPeekSide(SPOTS[focus].x);
  const peekTop = Math.max(92, Math.min(height - 190, SPOTS[focus].y * height)) + 8;

  return <>
  {showPeek && <Pressable
    accessibilityRole="button"
    accessibilityLabel="Bring your companion back"
    onPress={() => { void hapticTabSelect(); setPeeking(false); scheduleHide(); }}
    style={{ position: 'absolute', top: peekTop, zIndex: 31, elevation: 31, width: 52, height: 64, alignItems: 'center', justifyContent: 'center', ...(peekSide === 'left' ? { left: companionPeekOffset(52) } : { right: companionPeekOffset(52) }) }}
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
      position: 'absolute', left: 0, top: 0, zIndex: 30, elevation: 30,
      width: 190, flexDirection: bubbleOnLeft ? 'row-reverse' : 'row', alignItems: 'flex-end', gap: 7,
      transform: [...position.getTranslateTransform(), { translateY: bob }],
    }}
  >
    <View pointerEvents="none"><PixelAvatar spriteId={spriteId} seed={firstName || 'reshape buddy'} size={52} /></View>
    <Animated.View pointerEvents="none" style={{ opacity: bubbleOpacity, flex: 1, backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 2, borderRadius: 14, paddingHorizontal: 11, paddingVertical: 9, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.28, shadowRadius: 7, elevation: 7 }}>
      <Text style={{ color: '#4A2E18', fontSize: 12, lineHeight: 16, fontWeight: '800' }}>{line}</Text>
    </Animated.View>
  </Animated.View></>;
}
