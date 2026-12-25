import { useStableAnimatedValue } from '../../client/useStableAnimatedValue';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Text, View } from 'react-native';
import PixelAvatar, { type PixelSpriteId } from '../../client/PixelAvatar';
import { firstNameFrom } from '../../shared/name';
import { companionLine, type CompanionFocus } from '../../shared/companion';
import { hapticDelete, hapticTabSelect } from '../utils/haptics';
import { COMPANION_SPEAK_MS } from '../../shared/companionVisibility';
import { FeedbackPressable } from '../../client/Motion';

export function RoamingCompanion({ step, focus, name, rate, goal, spriteId, steps, notice }: {
  step: number;
  focus: CompanionFocus;
  name: string;
  rate: number;
  goal: string;
  spriteId?: PixelSpriteId;
  lastScrollActivityAt?: React.MutableRefObject<number>;
  steps?: number;
  notice?: { key: string; text: string } | null;
}) {
  const [line, setLine] = useState(() => companionLine(step, focus, name, rate, goal));
  const [peeking, setPeeking] = useState(false);
  const bubbleOpacity = useStableAnimatedValue(1);
  const peekShift = useStableAnimatedValue(0);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstName = firstNameFrom(name);
  const nameValid = firstName.length >= 2;
  const paceVeryHard = rate >= 0.9;
  const stepsVeryHard = (steps ?? 0) >= 12500;
  const previousRef = useRef({ step, goal, paceVeryHard, stepsVeryHard, noticeKey: notice?.key ?? '' });
  const lastAnnouncedNameRef = useRef<string | null>(null);

  const scheduleHide = useCallback((delay = COMPANION_SPEAK_MS) => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setPeeking(true), delay);
  }, []);

  const speak = useCallback((nextLine: string, delay = COMPANION_SPEAK_MS, strong = false) => {
    setLine(nextLine);
    setPeeking(false);
    scheduleHide(delay);
    AccessibilityInfo.announceForAccessibility(nextLine);
    if (strong) void hapticDelete();
  }, [scheduleHide]);

  useEffect(() => {
    scheduleHide();
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [scheduleHide]);

  useEffect(() => {
    if (focus !== 'name' || !nameValid) return;
    if (lastAnnouncedNameRef.current === firstName) return;
    lastAnnouncedNameRef.current = firstName;
    speak(`Cool name, ${firstName}!`, 2000);
  }, [firstName, focus, nameValid, speak]);

  useEffect(() => {
    const previous = previousRef.current;
    if (notice && notice.key !== previous.noticeKey) {
      speak(notice.text);
    } else if (!previous.paceVeryHard && paceVeryHard && step === 1) {
      speak('Whoa. That pace is very hard. A gentler pace is kinder.', COMPANION_SPEAK_MS, true);
    } else if (!previous.stepsVeryHard && stepsVeryHard && step === 3) {
      speak('That is a very hard step goal. Start kind and build up.', COMPANION_SPEAK_MS, true);
    } else if (previous.step !== step) {
      speak(companionLine(step, 'none', name, rate, goal));
    } else if (previous.goal !== goal) {
      speak(goal === 'maintain' ? 'Staying steady is a real goal.' : goal === 'gain' ? 'Strong and steady. We will fuel it well.' : 'Steady rhythm. We will keep it kind.');
    }
    previousRef.current = { step, goal, paceVeryHard, stepsVeryHard, noticeKey: notice?.key ?? '' };
  }, [goal, name, notice, paceVeryHard, rate, speak, step, stepsVeryHard]);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(bubbleOpacity, { toValue: peeking ? 0 : 1, duration: 260, useNativeDriver: true }),
      Animated.spring(peekShift, { toValue: peeking ? -6 : 0, damping: 14, stiffness: 140, useNativeDriver: true }),
    ]).start();
  }, [bubbleOpacity, peekShift, peeking]);

  return (
    <View
      pointerEvents="box-none"
      style={{ height: 74, justifyContent: 'center', paddingHorizontal: 0, backgroundColor: 'transparent', overflow: 'visible' }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, maxWidth: 570, width: '100%', alignSelf: 'center' }}>
        <Animated.View style={{ transform: [{ translateX: peekShift }] }}>
          <FeedbackPressable
            accessibilityRole="button"
            accessibilityLabel={peeking ? 'Bring your companion back' : 'Hide companion bubble'}
            onPress={() => {
              void hapticTabSelect();
              if (peeking) speak(line);
              else setPeeking(true);
            }}
            style={{ width: 54, height: 62, alignItems: 'center', justifyContent: 'center' }}
          >
            <PixelAvatar spriteId={spriteId} seed={firstName || 'oakawol buddy'} size={52} bare interactive={false} />
            {peeking && (
              <View style={{ position: 'absolute', top: 0, right: 0, backgroundColor: '#F5F5F5', borderColor: '#737373', borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 5, paddingVertical: 1 }}>
                <Text style={{ color: '#4A2E18', fontSize: 10, fontWeight: '900' }}>…</Text>
              </View>
            )}
          </FeedbackPressable>
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          accessibilityRole="alert"
          accessibilityLabel={line}
          style={{
            opacity: bubbleOpacity,
            flex: 1,
            maxWidth: 330,
            backgroundColor: '#F5F5F5',
            borderColor: '#737373',
            borderWidth: 2,
            borderRadius: 14,
            paddingHorizontal: 12,
            paddingVertical: 9,
            shadowColor: 'transparent',
            shadowOffset: { width: 0, height: 0 },
            shadowOpacity: 0,
            shadowRadius: 0,
            elevation: 0,
          }}
        >
          <Text style={{ color: '#4A2E18', fontSize: 12.5, lineHeight: 17, fontWeight: '800' }}>{line}</Text>
        </Animated.View>
      </View>
    </View>
  );
}
