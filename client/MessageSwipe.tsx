import { useStableAnimatedValue } from './useStableAnimatedValue';
import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import Reply from 'lucide-react-native/icons/reply';
import Smile from 'lucide-react-native/icons/smile';
import { hapticStrongSnap } from '../src/utils/haptics';
import { createMessageSwipeTouchGuard, messageSwipeAxis } from '../src/lib/messageSwipeAxis';
import type { MessageSwipeAxis } from '../src/lib/messageSwipeAxis';

export const MESSAGE_SWIPE_TRIGGER = 18;
export const MESSAGE_LONG_PRESS_DELAY = 350;
export const MESSAGE_SWIPE_MAX = 44;

function MessageSwipe({ disabled = false, guardRef, onReply, onReact, onLockChange, iconColor, iconBackground, children }: {
  disabled?: boolean;
  // Shared covered guard read through a ref, never a prop
  // value: passing the covered boolean rerendered every chat
  // row whenever a sheet, viewer or search opened or closed.
  guardRef?: { current: boolean };
  onReply: () => void;
  onReact: () => void;
  onLockChange?: (locked: boolean) => void;
  iconColor: string;
  iconBackground: string;
  children: React.ReactNode;
}) {
  const translateX = useStableAnimatedValue(0);
  const triggered = useRef(false);
  const axis = useRef<MessageSwipeAxis>('none');
  const callbacks = useRef({ onReply, onReact, onLockChange });
  callbacks.current = { onReply, onReact, onLockChange };
  const lockedRef = useRef(false);
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const guardRefRef = useRef(guardRef);
  guardRefRef.current = guardRef;
  const isDisabled = () => disabledRef.current || !!guardRefRef.current?.current;
  const touchStartAtRef = useRef(0);
  const firstMoveAtRef = useRef(0);
  // Disable mid swipe, a touch that began disabled, and a
  // second finger all cancel this touch in the guard. The
  // cancel survives re enabling and the second finger lifting,
  // so a long press menu opened by either finger can never
  // have Reply or Reactions fire behind it on release.
  const touchGuardRef = useRef(createMessageSwipeTouchGuard());
  const beginTouch = (activeTouches: number) => {
    if (touchGuardRef.current.begin(isDisabled(), activeTouches)) {
      axis.current = 'none';
      touchStartAtRef.current = Date.now();
      firstMoveAtRef.current = 0;
    }
  };
  // Track touch identifiers so the guard clears only when the
  // last finger leaves, whatever the touches array holds at
  // touch end on each platform.
  const activeTouchIdsRef = useRef(new Set<string | number>());
  type TouchEventLike = {
    nativeEvent: {
      touches?: readonly { identifier: string | number }[];
      changedTouches?: readonly { identifier: string | number }[];
    };
  };
  const noteTouchStart = (event: TouchEventLike) => {
    const changed = event.nativeEvent.changedTouches ?? event.nativeEvent.touches ?? [];
    changed.forEach(touch => activeTouchIdsRef.current.add(touch.identifier));
    beginTouch(activeTouchIdsRef.current.size || event.nativeEvent.touches?.length || 1);
  };
  const noteTouchEnd = (event: TouchEventLike) => {
    const changed = event.nativeEvent.changedTouches ?? [];
    changed.forEach(touch => activeTouchIdsRef.current.delete(touch.identifier));
    if (!event.nativeEvent.touches?.length) activeTouchIdsRef.current.clear();
    touchGuardRef.current.end(activeTouchIdsRef.current.size);
    if (axis.current === 'vertical') axis.current = 'none';
  };
  // One release per acquire. Release, terminate, disable and
  // unmount can all fire for the same touch, and an unguarded
  // second release decremented the counted list lock another
  // row swipe still held, unlocking scroll mid swipe.
  const releaseLock = () => {
    if (!lockedRef.current) return;
    lockedRef.current = false;
    callbacks.current.onLockChange?.(false);
  };
  const pan = useRef(PanResponder.create({
    // A vertical scroll never grants this responder, so release/terminate
    // never run and the axis would stay latched vertical forever.
    // A second finger start must not reset the first finger
    // timing: that erased the long press hold and let the drag
    // after the menu fire behind it.
    onStartShouldSetPanResponderCapture: event => {
      noteTouchStart(event);
      return false;
    },
    // Capture phase decides before the chat list can start scrolling.
    onMoveShouldSetPanResponderCapture: (_event, gesture) => {
      touchGuardRef.current.noteTouches(gesture.numberActiveTouches);
      if (isDisabled() || touchGuardRef.current.cancelled()) return false;
      axis.current = messageSwipeAxis(gesture.dx, gesture.dy, axis.current);
      return axis.current === 'horizontal';
    },
    onMoveShouldSetPanResponder: (_event, gesture) => {
      touchGuardRef.current.noteTouches(gesture.numberActiveTouches);
      if (isDisabled() || touchGuardRef.current.cancelled()) return false;
      axis.current = messageSwipeAxis(gesture.dx, gesture.dy, axis.current);
      return axis.current === 'horizontal';
    },
    // Once locked horizontal the list must not steal the touch back.
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (_event, gesture) => {
      touchGuardRef.current.noteTouches(gesture.numberActiveTouches);
      if (isDisabled() || touchGuardRef.current.cancelled()) return;
      axis.current = 'horizontal';
      // One lock per row. A second grant without a release must
      // not take a second counted lock the release never frees.
      if (lockedRef.current) return;
      lockedRef.current = true;
      // A spring back from the previous swipe must not fight this grab.
      translateX.stopAnimation();
      callbacks.current.onLockChange?.(true);
    },
    onPanResponderMove: (_event, gesture) => {
      touchGuardRef.current.noteTouches(gesture.numberActiveTouches);
      if (isDisabled() || touchGuardRef.current.cancelled()) {
        translateX.setValue(0);
        return;
      }
      if (!firstMoveAtRef.current && Math.abs(gesture.dx) >= 8) firstMoveAtRef.current = Date.now();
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
      // Hold still long enough and the long press menu opens. Dragging
      // after that must not also fire Reply or Reactions behind the menu.
      const heldBeforeDrag = firstMoveAtRef.current > 0
        && touchStartAtRef.current > 0
        && firstMoveAtRef.current - touchStartAtRef.current >= MESSAGE_LONG_PRESS_DELAY;
      touchGuardRef.current.noteTouches(gesture.numberActiveTouches);
      if (!isDisabled() && !touchGuardRef.current.cancelled()
        && gesture.numberActiveTouches <= 1 && !heldBeforeDrag) {
        if (gesture.dx >= MESSAGE_SWIPE_TRIGGER) callbacks.current.onReply();
        else if (gesture.dx <= -MESSAGE_SWIPE_TRIGGER) callbacks.current.onReact();
      }
      triggered.current = false;
      axis.current = 'none';
      // Release outside the row never delivers the row touch
      // end, so settle the guard and its touch ids here or the
      // next swipe starts inside this dead touch.
      if (gesture.numberActiveTouches <= 1) {
        activeTouchIdsRef.current.clear();
        touchGuardRef.current.settle();
      }
      releaseLock();
      Animated.spring(translateX, { toValue: 0, damping: 15, stiffness: 250, mass: 0.72, useNativeDriver: true }).start();
    },
    onPanResponderTerminate: () => {
      triggered.current = false;
      axis.current = 'none';
      activeTouchIdsRef.current.clear();
      touchGuardRef.current.settle();
      releaseLock();
      Animated.spring(translateX, { toValue: 0, damping: 15, stiffness: 250, mass: 0.72, useNativeDriver: true }).start();
    },
  })).current;

  // If this row unmounts or is disabled mid swipe the release handler never
  // runs and the chat list would stay scroll locked forever.
  useEffect(() => () => releaseLock(), []);
  useEffect(() => {
    // Disabling mid swipe cancels the touch in the guard, so
    // re enabling before the finger lifts cannot revive it.
    touchGuardRef.current.setDisabled(disabled);
    if (disabled) {
      releaseLock();
      axis.current = 'none';
      triggered.current = false;
      translateX.setValue(0);
    }
  }, [disabled, translateX]);

  const swipeMotion = useMemo(() => ({
    rowStyle: { transform: [{ translateX }] },
    replyOpacity: translateX.interpolate({ inputRange: [0, 8, MESSAGE_SWIPE_TRIGGER], outputRange: [0, 0.45, 1], extrapolate: 'clamp' }),
    reactOpacity: translateX.interpolate({ inputRange: [-MESSAGE_SWIPE_TRIGGER, -8, 0], outputRange: [1, 0.45, 0], extrapolate: 'clamp' }),
    replyScale: translateX.interpolate({ inputRange: [0, MESSAGE_SWIPE_TRIGGER, MESSAGE_SWIPE_MAX], outputRange: [0.72, 1, 1.08], extrapolate: 'clamp' }),
    reactScale: translateX.interpolate({ inputRange: [-MESSAGE_SWIPE_MAX, -MESSAGE_SWIPE_TRIGGER, 0], outputRange: [1.08, 1, 0.72], extrapolate: 'clamp' }),
    replyShift: translateX.interpolate({ inputRange: [0, MESSAGE_SWIPE_MAX], outputRange: [-12, 0], extrapolate: 'clamp' }),
    reactShift: translateX.interpolate({ inputRange: [-MESSAGE_SWIPE_MAX, 0], outputRange: [0, 12], extrapolate: 'clamp' }),
  }), [translateX]);

  // The outer tree never changes with disabled. Deleted and queued
  // messages keep the same wrapper, icons and pan view, and the
  // disabled guard lives inside the pan handlers above. Swapping the
  // tree remounted the bubble and wobbled the row on Android.
  return (
    <View
      style={styles.wrap}
      onTouchStart={noteTouchStart}
      onTouchEnd={noteTouchEnd}
      onTouchCancel={noteTouchEnd}
    >
      <Animated.View pointerEvents="none" style={[styles.icon, styles.leftIcon, { backgroundColor: iconBackground, opacity: swipeMotion.replyOpacity, transform: [{ translateX: swipeMotion.replyShift }, { scale: swipeMotion.replyScale }] }]}>
        <Reply size={21} color="#FF7A1A" strokeWidth={2.3} />
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.icon, styles.rightIcon, { backgroundColor: iconBackground, opacity: swipeMotion.reactOpacity, transform: [{ translateX: swipeMotion.reactShift }, { scale: swipeMotion.reactScale }] }]}>
        <Smile size={21} color={iconColor} strokeWidth={2.3} />
      </Animated.View>
      <Animated.View {...pan.panHandlers} style={swipeMotion.rowStyle}>
        {children}
      </Animated.View>
    </View>
  );
}

export default React.memo(MessageSwipe);

const styles = StyleSheet.create({
  wrap: { position: 'relative' },
  icon: { position: 'absolute', top: '50%', marginTop: -19, width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', zIndex: 0 },
  leftIcon: { left: 8 },
  rightIcon: { right: 8 },
});
