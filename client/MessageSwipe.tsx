import React, { useMemo, useRef } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import { Reply, Smile } from 'lucide-react-native';
import { hapticStrongSnap } from '../src/utils/haptics';

export const MESSAGE_SWIPE_TRIGGER = 18;
export const MESSAGE_SWIPE_MAX = 44;

export default function MessageSwipe({ disabled = false, onReply, onReact, iconColor, iconBackground, children }: {
  disabled?: boolean;
  onReply: () => void;
  onReact: () => void;
  iconColor: string;
  iconBackground: string;
  children: React.ReactNode;
}) {
  const translateX = useRef(new Animated.Value(0)).current;
  const triggered = useRef(false);
  const callbacks = useRef({ onReply, onReact });
  callbacks.current = { onReply, onReact };
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dx) > 6 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.35,
    onPanResponderMove: (_event, gesture) => {
      const distance = Math.abs(gesture.dx);
      const resisted = Math.sign(gesture.dx) * (distance <= MESSAGE_SWIPE_TRIGGER ? distance * 0.94 : Math.min(MESSAGE_SWIPE_MAX, MESSAGE_SWIPE_TRIGGER * 0.94 + (distance - MESSAGE_SWIPE_TRIGGER) * 0.34));
      translateX.setValue(resisted);
      if (Math.abs(gesture.dx) >= MESSAGE_SWIPE_TRIGGER && !triggered.current) {
        triggered.current = true;
        void hapticStrongSnap();
      }
      if (Math.abs(gesture.dx) < MESSAGE_SWIPE_TRIGGER - 6) triggered.current = false;
    },
    onPanResponderRelease: (_event, gesture) => {
      if (gesture.dx >= MESSAGE_SWIPE_TRIGGER) callbacks.current.onReply();
      else if (gesture.dx <= -MESSAGE_SWIPE_TRIGGER) callbacks.current.onReact();
      triggered.current = false;
      Animated.spring(translateX, { toValue: 0, damping: 15, stiffness: 250, mass: 0.72, useNativeDriver: true }).start();
    },
    onPanResponderTerminate: () => {
      triggered.current = false;
      Animated.spring(translateX, { toValue: 0, damping: 15, stiffness: 250, mass: 0.72, useNativeDriver: true }).start();
    },
  })).current;

  const swipeMotion = useMemo(() => ({
    replyOpacity: translateX.interpolate({ inputRange: [0, 8, MESSAGE_SWIPE_TRIGGER], outputRange: [0, 0.45, 1], extrapolate: 'clamp' }),
    reactOpacity: translateX.interpolate({ inputRange: [-MESSAGE_SWIPE_TRIGGER, -8, 0], outputRange: [1, 0.45, 0], extrapolate: 'clamp' }),
    replyScale: translateX.interpolate({ inputRange: [0, MESSAGE_SWIPE_TRIGGER, MESSAGE_SWIPE_MAX], outputRange: [0.72, 1, 1.08], extrapolate: 'clamp' }),
    reactScale: translateX.interpolate({ inputRange: [-MESSAGE_SWIPE_MAX, -MESSAGE_SWIPE_TRIGGER, 0], outputRange: [1.08, 1, 0.72], extrapolate: 'clamp' }),
    replyShift: translateX.interpolate({ inputRange: [0, MESSAGE_SWIPE_MAX], outputRange: [-12, 0], extrapolate: 'clamp' }),
    reactShift: translateX.interpolate({ inputRange: [-MESSAGE_SWIPE_MAX, 0], outputRange: [0, 12], extrapolate: 'clamp' }),
  }), [translateX]);

  if (disabled) return <>{children}</>;

  return (
    <View style={styles.wrap}>
      <Animated.View pointerEvents="none" style={[styles.icon, styles.leftIcon, { backgroundColor: iconBackground, opacity: swipeMotion.replyOpacity, transform: [{ translateX: swipeMotion.replyShift }, { scale: swipeMotion.replyScale }] }]}>
        <Reply size={21} color="#FF7A1A" strokeWidth={2.3} />
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.icon, styles.rightIcon, { backgroundColor: iconBackground, opacity: swipeMotion.reactOpacity, transform: [{ translateX: swipeMotion.reactShift }, { scale: swipeMotion.reactScale }] }]}>
        <Smile size={21} color={iconColor} strokeWidth={2.3} />
      </Animated.View>
      <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX }] }}>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'relative' },
  icon: { position: 'absolute', top: '50%', marginTop: -19, width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', zIndex: 0 },
  leftIcon: { left: 8 },
  rightIcon: { right: 8 },
});
