import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Pressable,
  Text,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import { usePathname } from 'expo-router';
import { type PixelAvatarActivity } from '../../client/PixelAvatar';
import { RealisticCompanionSprite, prefetchRealisticSprite } from './RealisticCompanionSprite';
import { REALISTIC_SPRITE_ACTIVITIES, type RealisticSpriteActivity } from '../../shared/realisticSpriteAnimation';
import { useUserPixelSprite } from '../../client/PixelAvatarPicker';
import { useNutrition } from '../store';
import { useAppTheme } from '../theme/ThemeContext';
import { firstNameFrom } from '../../shared/name';
import { hapticCompanionAlert } from '../utils/haptics';
import { festivalForDate } from '../data/appIcons';
import { localDate } from '../../shared/dates';
import { festivalSpriteSource } from '../../client/FestivalSprite';
import {
  companionIntroDurationMs,
  createCompanionIntroSessionGate,
  formatCompanionReturnLine,
  isCompanionIntroScene,
  isCompanionReturnLine,
  pickCompanionIntroScene,
  pickCompanionReturnLine,
  type CompanionIntroScene,
} from '../../shared/companionIntro';

const LAST_SCENE_KEY = 'reshape.companion.intro.lastScene.v1';
const LAST_LINE_KEY = 'reshape.companion.intro.lastLine.v1';
// Module state survives tab navigation and Home remounts in this app session.
// It is intentionally not persisted, so a cold start can play the intro again.
const companionIntroSessionGate = createCompanionIntroSessionGate();
const CAPTIONS: Record<CompanionIntroScene, string> = {
  sleepWake: 'Time to wake up',
  sleepStay: 'Still sleepy',
  laptop: 'Checking your day',
  gaming: 'Quick game break',
  eating: 'Snack time',
  stretching: 'Big stretch',
  waving: 'Hello again',
  reading: 'One more page',
  watering: 'Watering the plant',
  fishing: 'Gone fishing',
  cooking: 'Cooking something cozy',
  drinking: 'Paani break',
  brushing: 'Brush brush brush',
  bathing: 'Bubble bath time',
  yoga: 'Calm yoga flow',
  running: 'Run run run',
  cycling: 'Cycle ride time',
  dumbbell: 'Strong arms today',
  painting: 'Painting a tiny world',
  singing: 'Singing my heart out',
  dancing: 'Dance break',
  football: 'Football practice',
  basketball: 'Basketball practice',
  skateboarding: 'Skateboard tricks',
  knitting: 'Knitting something cozy',
  baking: 'Baking a sweet cake',
  dishes: 'Washing the dishes',
  sweeping: 'Sweeping the floor',
  guitar: 'Playing a soft tune',
  photography: 'Say cheese',
};

type CompanionIntroGate = {
  splashDone: boolean;
  markSplashDone: () => void;
};

const CompanionIntroGateContext = createContext<CompanionIntroGate>({
  splashDone: false,
  markSplashDone: () => undefined,
});

export function CompanionIntroProvider({ children }: { children: React.ReactNode }) {
  const [splashDone, setSplashDone] = useState(false);
  const markSplashDone = useCallback(() => setSplashDone(true), []);
  const value = useMemo(() => ({ splashDone, markSplashDone }), [markSplashDone, splashDone]);
  return (
    <CompanionIntroGateContext.Provider value={value}>
      {children}
    </CompanionIntroGateContext.Provider>
  );
}

export function useCompanionIntroGate() {
  return useContext(CompanionIntroGateContext);
}

type Anim = Animated.Value;

// The generated sprite carries its own activity props and live motion.
function Sparkle({ osc, style }: { osc: Anim; style: ViewStyle }) {
  return (
    <Animated.View
      pointerEvents="none"
      style={[{
        position: 'absolute',
        width: 9,
        height: 9,
        borderRadius: 2,
        backgroundColor: '#F5B841',
        opacity: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.25, 1, 0.25] }),
        transform: [
          { rotate: osc.interpolate({ inputRange: [0, 1], outputRange: ['12deg', '58deg'] }) },
          { scale: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.7, 1.15, 0.7] }) },
        ],
      }, style]}
    />
  );
}


// Home scene below the greeting. It plays once per app session for five
// seconds and then leaves fully. Returning to Home never replays it. Only
// the strip itself takes touches.
export function CompanionIntro() {
  const { splashDone } = useCompanionIntroGate();
  const pathname = usePathname();
  const n = useNutrition();
  const { colors } = useAppTheme();
  const { width: windowWidth } = useWindowDimensions();
  const { spriteId } = useUserPixelSprite(n.user?.id ?? n.profile.displayName, n.profile.avatarId);
  const festival = festivalForDate(localDate());
  const festivalDress = festival ? festivalSpriteSource(festival.slug, spriteId) : null;
  const firstName = firstNameFrom(n.profile.displayName);
  const eligible = pathname === '/';

  const [scene, setScene] = useState<CompanionIntroScene | null>(null);
  const [stage, setStage] = useState<'activity' | 'wake' | 'alert' | 'line'>('activity');
  const [returnLine, setReturnLine] = useState('Oh you are back!!!!');
  const [reducedMotion, setReducedMotion] = useState(false);
  const phase = useRef(new Animated.Value(0)).current;
  const osc = useRef(new Animated.Value(0)).current;
  const shell = useRef(new Animated.Value(0)).current;
  const alert = useRef(new Animated.Value(0)).current;
  const showingRef = useRef(false);
  const lastSceneRef = useRef<CompanionIntroScene | null>(null);
  const lastLineRef = useRef<string | null>(null);
  const lastSceneLoadedRef = useRef<Promise<void> | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stageTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (mounted) {
        reducedMotionRef.current = value;
        setReducedMotion(value);
      }
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      reducedMotionRef.current = value;
      setReducedMotion(value);
    });
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  const hide = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    stageTimers.current.forEach(timer => clearTimeout(timer));
    stageTimers.current = [];
    hideTimer.current = null;
    if (!showingRef.current) return;
    showingRef.current = false;
    Animated.timing(shell, {
      toValue: 0,
      duration: reducedMotionRef.current ? 180 : 450,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      phase.stopAnimation();
      osc.stopAnimation();
      setScene(null);
    });
  }, [osc, phase, shell]);

  const show = useCallback(() => {
    if (showingRef.current) return;
    showingRef.current = true;
    if (!lastSceneLoadedRef.current) {
      lastSceneLoadedRef.current = AsyncStorage.multiGet([LAST_SCENE_KEY, LAST_LINE_KEY]).then(entries => {
        const savedScene = entries[0]?.[1];
        const savedLine = entries[1]?.[1];
        if (isCompanionIntroScene(savedScene)) lastSceneRef.current = savedScene;
        if (isCompanionReturnLine(savedLine)) lastLineRef.current = savedLine;
      }).catch(() => undefined);
    }
    void lastSceneLoadedRef.current.then(() => {
      if (!showingRef.current) return;
      const next = pickCompanionIntroScene(lastSceneRef.current);
      const nextLine = pickCompanionReturnLine(lastLineRef.current, new Date().getHours());
      lastSceneRef.current = next;
      lastLineRef.current = nextLine;
      void AsyncStorage.multiSet([[LAST_SCENE_KEY, next], [LAST_LINE_KEY, nextLine]]).catch(() => undefined);
      setReturnLine(formatCompanionReturnLine(nextLine, firstName));
      setScene(next);
    });
  }, [firstName]);

  useEffect(() => {
    if (!splashDone || !n.ready || !eligible || companionIntroSessionGate.hasClaimed()) return;
    const timer = setTimeout(() => {
      // Claim at play time. Leaving Home before this timer does not spend
      // the one session play. Returning after it cannot replay the intro.
      if (companionIntroSessionGate.claim()) show();
    }, 280);
    return () => clearTimeout(timer);
  }, [eligible, n.ready, show, splashDone]);

  useEffect(() => {
    if (!scene) return;
    shell.setValue(0);
    Animated.timing(shell, {
      toValue: 1,
      duration: reducedMotion ? 180 : 450,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    alert.setValue(0);
    setStage('activity');
    stageTimers.current.forEach(timer => clearTimeout(timer));
    stageTimers.current = [];
    if (scene === 'sleepWake') {
      stageTimers.current.push(setTimeout(() => setStage('wake'), reducedMotion ? 1200 : 1550));
    }
    stageTimers.current.push(setTimeout(() => {
      setStage('alert');
      void hapticCompanionAlert();
      Animated.timing(alert, {
        toValue: 1,
        duration: reducedMotion ? 160 : 300,
        easing: Easing.out(Easing.back(2.2)),
        useNativeDriver: true,
      }).start();
    }, reducedMotion ? 2400 : 2850));
    stageTimers.current.push(setTimeout(() => setStage('line'), reducedMotion ? 3300 : 3800));
    const visibleMs = companionIntroDurationMs(reducedMotion);
    const exitMs = reducedMotion ? 180 : 450;
    hideTimer.current = setTimeout(hide, Math.max(0, visibleMs - exitMs));
    if (reducedMotion) {
      phase.setValue(0.55);
      osc.setValue(0.5);
      return () => {
        if (hideTimer.current) clearTimeout(hideTimer.current);
        stageTimers.current.forEach(timer => clearTimeout(timer));
      };
    }
    phase.setValue(0);
    osc.setValue(0);
    Animated.timing(phase, {
      toValue: 1,
      duration: visibleMs,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start();
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(osc, { toValue: 1, duration: 430, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(osc, { toValue: 0, duration: 430, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => {
      loop.stop();
      if (hideTimer.current) clearTimeout(hideTimer.current);
      stageTimers.current.forEach(timer => clearTimeout(timer));
    };
  }, [alert, hide, osc, phase, reducedMotion, scene, shell]);

  useEffect(() => {
    if (!scene || reducedMotion) return;
    const timer = setTimeout(() => {
      const pool = REALISTIC_SPRITE_ACTIVITIES.filter(activity => activity !== scene);
      for (let i = 0; i < 2; i++) {
        const next = pool[Math.floor(Math.random() * pool.length)];
        if (next) prefetchRealisticSprite(spriteId, next);
      }
    }, 6500);
    return () => clearTimeout(timer);
  }, [reducedMotion, scene, spriteId]);

  useEffect(() => () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    stageTimers.current.forEach(timer => clearTimeout(timer));
  }, []);

  if (!scene || !eligible || !n.ready) return null;

  const activityCaption = CAPTIONS[scene];
  const caption = stage === 'line' ? returnLine : stage === 'alert' ? '!!!' : activityCaption;
  const sleeping = (scene === 'sleepWake' && stage === 'activity') || scene === 'sleepStay';
  const sceneActivity: PixelAvatarActivity = scene === 'sleepWake' || scene === 'sleepStay'
    ? 'sleeping'
    : scene;
  const spriteActivity: PixelAvatarActivity = stage === 'alert'
    ? 'alert'
    : stage === 'line'
      ? 'waving'
      : stage === 'wake'
        ? 'stretching'
        : sceneActivity;
  const realisticActivity: RealisticSpriteActivity = stage === 'alert'
    ? 'alert'
    : stage === 'line'
      ? 'waving'
      : stage === 'wake'
        ? 'stretching'
        : scene;
  const cardShift = shell.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });

  return (
    <Animated.View
      pointerEvents="box-none"
      style={{
        height: 188,
        opacity: shell,
        overflow: 'hidden',
        transform: [{ translateY: cardShift }],
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${caption}. Tap to skip`}
        onPress={hide}
        style={{
          height: 188,
          width: '100%',
          borderRadius: 24,
          backgroundColor: colors.card,
          borderWidth: 2,
          borderColor: '#8A5A2B',
          padding: 8,
          flexDirection: 'row',
          alignItems: 'stretch',
          gap: 8,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 6 },
          shadowOpacity: 0.22,
          shadowRadius: 10,
          elevation: 7,
        }}
      >
        <View style={{
          flex: 1,
          minWidth: 0,
          borderRadius: 17,
          backgroundColor: '#FFF3D6',
          overflow: 'hidden',
        }}>
          <View style={{
            position: 'absolute',
            left: 0,
            bottom: 0,
            width: 220,
            height: 172,
            transformOrigin: '0% 100%',
            transform: [{ scale: Math.max(0.78, Math.min(1, (windowWidth - 142) / 220)) }],
          }}>
          <View style={{
            position: 'absolute', left: 18, top: 16, width: 104, height: 104,
            borderRadius: 999, backgroundColor: 'rgba(245,184,65,0.22)',
          }} />
          <View style={{
            position: 'absolute', left: 10, right: 10, bottom: 12, height: 22,
            borderRadius: 999, backgroundColor: 'rgba(138,90,43,0.18)',
          }} />
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute', left: 18, bottom: 18, width: 132, height: 132,
            }}
          >
            {festivalDress ? (
              <Image source={festivalDress} resizeMode="contain" style={{ width: 132, height: 132 }} />
            ) : (
              <RealisticCompanionSprite
                spriteId={spriteId}
                activity={realisticActivity}
                fallbackActivity={spriteActivity}
                size={132}
                animated={!reducedMotion}
              />
            )}
          </Animated.View>
          {sleeping ? null : <Sparkle osc={osc} style={{ left: 16, top: 18 }} />}
          </View>
        </View>
        <View style={{
          width: windowWidth < 350 ? 78 : windowWidth < 430 ? 92 : 104,
          borderRadius: 17,
          backgroundColor: 'rgba(255,243,214,0.14)',
          borderWidth: 1,
          borderColor: 'rgba(138,90,43,0.35)',
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 8,
          gap: 8,
        }}>
          <Text style={{
            color: colors.text,
            fontSize: windowWidth < 350 ? 13.5 : 15,
            lineHeight: 19,
            includeFontPadding: true,
            fontWeight: '900',
            textAlign: 'center',
          }}>
            {caption}
          </Text>
          <Text style={{
            color: colors.muted,
            fontSize: 11,
            lineHeight: 14,
            fontWeight: '800',
            textAlign: 'center',
          }}>
            {stage === 'line' ? activityCaption : stage === 'alert' ? 'Oh!!!!' : '...'}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}
