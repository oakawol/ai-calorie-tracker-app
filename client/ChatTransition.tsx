import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';
import { hapticScrollEdge, hapticTabSelect } from '../src/utils/haptics';
import { getChatTransitionAnimation, subscribeChatImmersive } from '../shared/chatImmersive';
import { chatTransitionMotion, navbarShardMotion, type NavbarAnimation } from '../shared/navbarAnimations';

export default function ChatTransition({ leaving, onExited, children }: { leaving: boolean; onExited?: () => void; children: React.ReactNode }) {
  const progress = useRef(new Animated.Value(0)).current;
  const [animation, setAnimation] = useState<NavbarAnimation>(() => getChatTransitionAnimation());
  const startedRef = useRef(false);
  const motion = chatTransitionMotion(animation);
  useEffect(() => subscribeChatImmersive((immersive, picked) => {
    if (immersive) setAnimation(picked);
  }), []);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    let alive = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!alive) return;
      const duration = reduced ? 160 : 1200;
      Animated.timing(progress, { toValue: 1, duration, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
      if (reduced) void hapticTabSelect();
      else [0, 300, 650, 1050].forEach((delay, index) => timers.push(setTimeout(() => void hapticScrollEdge(index), delay)));
    }).catch(() => Animated.timing(progress, { toValue: 1, duration: 1200, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start());
    return () => { alive = false; timers.forEach(clearTimeout); };
  }, [progress]);
  useEffect(() => {
    if (!leaving) return;
    let alive = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!alive) return;
      const duration = reduced ? 140 : 1000;
      Animated.timing(progress, { toValue: 0, duration, easing: Easing.inOut(Easing.cubic), useNativeDriver: true })
        .start(({ finished }) => { if (finished) onExited?.(); });
      if (reduced) void hapticTabSelect();
      else [0, 280, 600, 900].forEach((delay, index) => timers.push(setTimeout(() => void hapticScrollEdge(3 - index), delay)));
    }).catch(() => onExited?.());
    return () => { alive = false; timers.forEach(clearTimeout); };
  }, [leaving, onExited, progress]);
  return <View style={{ flex: 1, overflow: 'hidden' }}>
    <Animated.View style={{ flex: 1,
      opacity: progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [motion.opacityFrom, 0.82, 1] }),
      transform: [
        { perspective: 900 },
        { translateX: progress.interpolate({ inputRange: [0, 0.65, 1], outputRange: [motion.translateX, motion.translateX * -0.08, 0] }) },
        { translateY: progress.interpolate({ inputRange: [0, 0.65, 1], outputRange: [motion.translateY, motion.translateY * -0.08, 0] }) },
        { scale: progress.interpolate({ inputRange: [0, 0.7, 1], outputRange: [motion.scale, 1.015, 1] }) },
        { rotate: progress.interpolate({ inputRange: [0, 1], outputRange: [`${motion.rotate}deg`, '0deg'] }) },
        { rotateX: progress.interpolate({ inputRange: [0, 1], outputRange: [`${motion.rotateX}deg`, '0deg'] }) },
        { rotateY: progress.interpolate({ inputRange: [0, 1], outputRange: [`${motion.rotateY}deg`, '0deg'] }) },
        { skewX: progress.interpolate({ inputRange: [0, 1], outputRange: [`${motion.skewX}deg`, '0deg'] }) },
      ] }}>
      {children}
    </Animated.View>
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 40 }}>
      {Array.from({ length: 24 }, (_, i) => {
        const piece = navbarShardMotion(animation, i);
        const start = Math.min(0.72, piece.start);
        return <Animated.View key={i} style={{
          position: 'absolute', left: `${(i * 41) % 94}%`, top: `${(i * 29) % 92}%`,
          width: 18 + ((i * 13) % 42), height: 10 + ((i * 17) % 30),
          borderRadius: piece.radius, borderWidth: 1, borderColor: i % 3 ? '#C98A4B' : '#FF6B4A',
          backgroundColor: i % 4 === 0 ? 'rgba(138,90,43,0.88)' : i % 4 === 1 ? 'rgba(255,241,207,0.9)' : i % 4 === 2 ? 'rgba(255,107,74,0.82)' : 'rgba(243,226,188,0.9)',
          opacity: progress.interpolate({ inputRange: [0, start, Math.min(1, start + 0.18), 1], outputRange: [0.95, 0.95, 0.55, 0] }),
          transform: [
            { translateX: progress.interpolate({ inputRange: [start, 1], outputRange: [0, piece.dx * 1.6], extrapolate: 'clamp' }) },
            { translateY: progress.interpolate({ inputRange: [start, 1], outputRange: [0, piece.dy * 1.6], extrapolate: 'clamp' }) },
            { rotate: progress.interpolate({ inputRange: [start, 1], outputRange: ['0deg', `${piece.rotate}deg`], extrapolate: 'clamp' }) },
            { scale: progress.interpolate({ inputRange: [start, 1], outputRange: [1, piece.scale], extrapolate: 'clamp' }) },
          ],
        }} />;
      })}
    </View>
  </View>;
}
