import { useStableAnimatedValue } from '../../client/useStableAnimatedValue';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Animated, Easing, Text, useWindowDimensions } from 'react-native';
import { usePathname } from 'expo-router';
import { useMotionAppState, useReducedMotion } from '../../client/motionEnvironment';
import ActionCompanionMascot from '../../client/ActionCompanionMascot';
import { useNutritionPick } from '../store';
import { pickCompanionActionPose } from '../../shared/companionActionPose';
import type { GreetingPose } from '../../shared/homeGreetingPoses';
import { parseCompanionHistory, pickCompanionLine, type CompanionCategory } from '../../shared/companionLines';
import {
  COMPANION_ENTER_MS,
  COMPANION_EXIT_MS,
  COMPANION_LANE_BOTTOM_PX,
  COMPANION_SPEAK_MS,
  companionHiddenOffset,
  companionSpeechMaxWidth,
  isCompanionEligibleRoute,
  nextCompanionVisibility,
  type CompanionVisibility,
} from '../../shared/companionVisibility';
import { shouldCompanionSpeak, type CompanionSpeechReason } from '../../shared/companionSpeech';
import { companionEventDecision, companionSeenKey, type CompanionCounts, type CompanionSyncStatus } from '../../shared/companionEvents';

const VISIBLE_X = 8;
const COMPANION_HISTORY_READ_MS = 1200;
const COMPANION_EXIT_GRACE_MS = 250;

// Bottom companion. It appears only for a meaningful event. After speaking
// it fades and slides fully off screen. Nothing peeks from the side and
// nothing is rendered at all while hidden so content stays untouched.
export function GlobalCompanion() {
  const pathname = usePathname();
  const n = useNutritionPick(['logs', 'ready', 'syncStatus', 'user', 'waterLogs', 'weights']);
  const { width } = useWindowDimensions();
  const speechWidth = companionSpeechMaxWidth(width);
  const appState = useMotionAppState();
  const eligible = n.ready && appState === 'active' && isCompanionEligibleRoute(pathname);
  const logs = n.logs;
  const ready = n.ready;
  const waterCount = n.waterLogs.length;
  const weightCount = n.weights.length;
  const syncStatus = n.syncStatus;
  const owner = n.user?.id ?? 'guest';
  const ownerRef = useRef(owner);
  ownerRef.current = owner;

  const reducedMotion = useReducedMotion(true);
  const [visibility, setVisibility] = useState<CompanionVisibility>('hidden');
  const [presentation, setPresentation] = useState<{ line: string; pose: GreetingPose; token: number }>({ line: 'Coming with you!', pose: 'waving', token: 0 });
  const lastPoseRef = useRef<GreetingPose | undefined>(undefined);
  const line = presentation.line;

  const slide = useStableAnimatedValue(companionHiddenOffset(speechWidth));
  const fade = useStableAnimatedValue(0);
  const moveRef = useRef<Animated.CompositeAnimation | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seenRef = useRef<Record<string, string[]>>({});
  const seenLoadedRef = useRef<Promise<boolean> | null>(null);
  const cancelSeenReadRef = useRef<(() => void) | null>(null);
  const countsRef = useRef<CompanionCounts | null>(null);
  const previousOwnerRef = useRef<string | null>(null);
  const previousSyncRef = useRef<CompanionSyncStatus | null>(null);
  const lastSpokeAtRef = useRef<number | null>(null);
  const lastEventKeyRef = useRef<string | null>(null);
  const speechTokenRef = useRef(0);
  const mountedRef = useRef(true);
  const eligibleRef = useRef(eligible);
  eligibleRef.current = eligible;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const speechWidthRef = useRef(speechWidth);
  speechWidthRef.current = speechWidth;

  // Leaving the supported screens or backgrounding ends this presentation.
  // Neither returning nor a delayed disk read should bring that speech back.
  useEffect(() => {
    if (eligible) return;
    speechTokenRef.current += 1;
    if (hideTimer.current !== null) clearTimeout(hideTimer.current);
    hideTimer.current = null;
    moveRef.current?.stop();
    moveRef.current = null;
    setVisibility('hidden');
    slide.setValue(companionHiddenOffset(speechWidthRef.current));
    fade.setValue(0);
  }, [eligible, fade, slide]);

  // Owner reset. A new owner never inherits counts, seen lines,
  // cooldown or a visible bubble from the person before. Counts seed
  // again from that owner diary, so cloud data earns no praise.
  useEffect(() => {
    if (previousOwnerRef.current === owner) return;
    previousOwnerRef.current = owner;
    speechTokenRef.current += 1;
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = null;
    moveRef.current?.stop();
    countsRef.current = null;
    previousSyncRef.current = null;
    lastSpokeAtRef.current = null;
    lastEventKeyRef.current = null;
    cancelSeenReadRef.current?.();
    cancelSeenReadRef.current = null;
    seenRef.current = {};
    seenLoadedRef.current = null;
    lastPoseRef.current = undefined;
    setPresentation({ line: 'Coming with you!', pose: 'waving', token: 0 });
    setVisibility('hidden');
    slide.setValue(companionHiddenOffset(speechWidthRef.current));
    fade.setValue(0);
  }, [fade, owner, slide]);

  const beginLeave = useCallback(() => {
    if (hideTimer.current !== null) clearTimeout(hideTimer.current);
    hideTimer.current = null;
    const token = speechTokenRef.current;
    setVisibility(current => nextCompanionVisibility(current, 'speechFinished'));
    moveRef.current?.stop();
    const hiddenX = companionHiddenOffset(speechWidthRef.current);
    if (reducedMotionRef.current) {
      slide.setValue(hiddenX);
      fade.setValue(0);
      setVisibility(current => nextCompanionVisibility(current, 'exitFinished'));
      return;
    }
    const exit = Animated.parallel([
      Animated.timing(slide, {
        toValue: hiddenX,
        duration: COMPANION_EXIT_MS,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true, isInteraction: false,
      }),
      Animated.timing(fade, {
        toValue: 0,
        duration: COMPANION_EXIT_MS,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true, isInteraction: false,
      }),
    ]);
    moveRef.current = exit;
    const finishExit = () => {
      if (speechTokenRef.current !== token || moveRef.current !== exit) return;
      if (hideTimer.current !== null) clearTimeout(hideTimer.current);
      hideTimer.current = null;
      moveRef.current = null;
      exit.stop();
      slide.setValue(hiddenX);
      fade.setValue(0);
      setVisibility(current => nextCompanionVisibility(current, 'exitFinished'));
    };
    // Native completion can be lost when a transition is interrupted.
    hideTimer.current = setTimeout(finishExit, COMPANION_EXIT_MS + COMPANION_EXIT_GRACE_MS);
    exit.start(({ finished }) => { if (finished) finishExit(); });
  }, [fade, slide]);

  const speak = useCallback((
    category: CompanionCategory,
    reason: CompanionSpeechReason,
    eventKey: string,
    getMealContext?: () => { prefix?: string; foodName?: string },
  ) => {
    if (!eligible) return false;
    const now = Date.now();
    if (!shouldCompanionSpeak({
      now,
      lastSpokeAt: lastSpokeAtRef.current,
      reason,
      eventKey,
      lastEventKey: lastEventKeyRef.current,
    })) return false;
    lastSpokeAtRef.current = now;
    lastEventKeyRef.current = eventKey;
    const token = ++speechTokenRef.current;
    const context = getMealContext?.();

    const showBubble = () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(beginLeave, COMPANION_SPEAK_MS);
      setVisibility(current => nextCompanionVisibility(current, 'speak'));
      moveRef.current?.stop();
      if (reducedMotionRef.current) {
        slide.setValue(VISIBLE_X);
        fade.setValue(1);
      } else {
        const enter = Animated.parallel([
          Animated.timing(slide, {
            toValue: VISIBLE_X,
            duration: COMPANION_ENTER_MS,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true, isInteraction: false,
          }),
          Animated.timing(fade, {
            toValue: 1,
            duration: COMPANION_ENTER_MS,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true, isInteraction: false,
          }),
        ]);
        moveRef.current = enter;
        enter.start();
      }
    };

    const speakOwner = owner;
    const seenKey = companionSeenKey(speakOwner);
    if (!seenLoadedRef.current) {
      let settle: (readable: boolean) => void = () => {};
      const read: Promise<boolean> = new Promise<boolean>(resolve => {
        let settled = false;
        const timer = setTimeout(() => settle(false), COMPANION_HISTORY_READ_MS);
        settle = readable => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (cancelSeenReadRef.current === cancel) cancelSeenReadRef.current = null;
          if (!readable && seenLoadedRef.current === read) seenLoadedRef.current = null;
          resolve(readable);
        };
        const cancel = () => settle(false);
        cancelSeenReadRef.current = cancel;
        void Promise.resolve().then(() => AsyncStorage.getItem(seenKey)).then(saved => {
          if (settled || ownerRef.current !== speakOwner || seenLoadedRef.current !== read) {
            settle(false);
            return;
          }
          seenRef.current = parseCompanionHistory(saved);
          settle(true);
        }).catch(() => settle(false));
      });
      // Timeout/failure still shows an unsaved line; future events retry.
      // A late native response cannot overwrite a newer owner's history.
      seenLoadedRef.current = read;
    }
    void seenLoadedRef.current.then(readable => {
      if (!mountedRef.current || !eligibleRef.current) return;
      if (ownerRef.current !== speakOwner) return;
      if (token !== speechTokenRef.current) return;
      if (Date.now() - now >= COMPANION_SPEAK_MS) return;
      const result = pickCompanionLine(category, seenRef.current[category] ?? []);
      seenRef.current = { ...seenRef.current, [category]: result.seen };
      if (readable) void AsyncStorage.setItem(seenKey, JSON.stringify(seenRef.current)).catch(() => undefined);
      const pose = pickCompanionActionPose(category, lastPoseRef.current, context?.foodName);
      lastPoseRef.current = pose;
      setPresentation({ line: context?.prefix ? `${context.prefix} ${result.line}` : result.line, pose, token });
      showBubble();
    });
    return true;
  }, [beginLeave, eligible, fade, owner, slide]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelSeenReadRef.current?.();
      speechTokenRef.current += 1;
      if (hideTimer.current) clearTimeout(hideTimer.current);
      moveRef.current?.stop();
    };
  }, []);

  // Meaningful events only. Plain navigation never brings the companion back.
  // Counts seed on owner change and while cloud data lands. Seeded
  // cloud meals, water and weights never earn praise.
  useEffect(() => {
    const previousSyncStatus = previousSyncRef.current;
    previousSyncRef.current = syncStatus;
    if (!ready) return;
    const counts = { logs: logs.length, water: waterCount, weights: weightCount };
    const previous = countsRef.current;
    countsRef.current = counts;
    const decision = companionEventDecision({
      owner,
      ownerChanged: false,
      previous,
      next: counts,
      syncStatus,
      previousSyncStatus,
    });
    if (previousSyncStatus === 'syncing' && syncStatus === 'synced') return;
    if (decision.kind !== 'speak') return;
    if (decision.category === 'foodLogged') {
      // Only look up the latest meal when a bubble will actually be shown.
      speak('foodLogged', 'meaningful', decision.eventKey, () => {
        let latest: (typeof logs)[number] | undefined;
        for (const log of logs) {
          if (!latest || log.createdAt.localeCompare(latest.createdAt) > 0) latest = log;
        }
        return latest?.name ? { prefix: `Nice, ${latest.name} logged!`, foodName: latest.name } : {};
      });
    } else {
      speak(decision.category, 'meaningful', decision.eventKey);
    }
  }, [logs, owner, ready, speak, syncStatus, waterCount, weightCount]);

  // An owner change can render once before the reset effect clears the old line.
  if (!eligible || previousOwnerRef.current !== owner || visibility === 'hidden') return null;

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityRole="alert"
      accessibilityLabel={line}
      style={{
        position: 'absolute',
        left: 0,
        bottom: COMPANION_LANE_BOTTOM_PX,
        zIndex: 40,
        elevation: 8,
        width: speechWidth,
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 7,
        opacity: fade,
        transform: [{ translateX: slide }],
      }}
    >
      <ActionCompanionMascot key={presentation.token}
        pose={presentation.pose} active={eligible && visibility === 'speaking'} reduced={reducedMotion}
      />
      <Animated.View
        pointerEvents="none"
        style={{
          flex: 1,
          backgroundColor: '#F5F5F5',
          borderColor: '#737373',
          borderWidth: 2,
          borderRadius: 14,
          paddingHorizontal: 11,
          paddingVertical: 9,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.28,
          shadowRadius: 7,
          elevation: 7,
        }}
      >
        <Text style={{ color: '#4A2E18', fontSize: 12, lineHeight: 16, fontWeight: '800' }}>{line}</Text>
      </Animated.View>
    </Animated.View>
  );
}
