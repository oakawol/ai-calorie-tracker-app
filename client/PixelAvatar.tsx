import React, { useEffect, useSyncExternalStore } from 'react';
import { AppState, View, type ImageSourcePropType, type ViewStyle } from 'react-native';
import Animated, {
  type AnimatedStyle,
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { C } from './ui';
import {
  ALL_PIXEL_SPRITES,
  AVATAR_SPRITES,
  FEMALE_AVATAR_SPRITES,
  MALE_AVATAR_SPRITES,
  PIXEL_SPRITES,
  avatarSpritesForSex,
  isAvatarSpriteId,
  isPixelSpriteId,
  normalizeAvatarSpriteId,
  pickDefaultSprite,
  type AvatarSex,
  type AvatarSpriteId,
  type PixelSpriteId,
  type PixelSpriteMeta,
} from '../src/data/pixelSprites';
import { hapticGoalCelebration } from '../src/utils/haptics';
import { FeedbackPressable } from './Motion';

export {
  ALL_PIXEL_SPRITES,
  AVATAR_SPRITES,
  FEMALE_AVATAR_SPRITES,
  MALE_AVATAR_SPRITES,
  PIXEL_SPRITES,
  avatarSpritesForSex,
  isAvatarSpriteId,
  isPixelSpriteId,
  normalizeAvatarSpriteId,
  pickDefaultSprite,
  type AvatarSex,
  type AvatarSpriteId,
  type PixelSpriteId,
  type PixelSpriteMeta,
};

/**
 * One shared app state subscription for every avatar. Each avatar used to
 * add its own AppState listener and rerender on every change.
 */
let appActiveSnapshot = AppState.currentState === 'active';
const appActiveListeners = new Set<() => void>();
let appActiveStarted = false;
function subscribeAppActive(listener: () => void): () => void {
  if (!appActiveStarted) {
    appActiveStarted = true;
    AppState.addEventListener('change', state => {
      const next = state === 'active';
      if (next === appActiveSnapshot) return;
      appActiveSnapshot = next;
      appActiveListeners.forEach(item => item());
    });
  }
  appActiveListeners.add(listener);
  return () => { appActiveListeners.delete(listener); };
}
function useAppActive(): boolean {
  return useSyncExternalStore(subscribeAppActive, () => appActiveSnapshot, () => appActiveSnapshot);
}

export type PixelAvatarPose = 'idle' | 'sitting' | 'standing' | 'walking' | 'running';
export type PixelAvatarActivity =
  | 'sleeping' | 'stretching' | 'laptop' | 'gaming' | 'eating' | 'waving'
  | 'reading' | 'watering' | 'fishing' | 'cooking' | 'drinking' | 'alert'
  | 'brushing' | 'bathing' | 'yoga' | 'running' | 'cycling' | 'dumbbell'
  | 'painting' | 'singing' | 'dancing' | 'football' | 'basketball'
  | 'skateboarding' | 'knitting' | 'baking' | 'dishes' | 'sweeping'
  | 'guitar' | 'photography';

interface PixelAvatarProps {
  spriteId?: PixelSpriteId | string;
  seed?: string;
  size?: number;
  onPress?: () => void;
  pose?: PixelAvatarPose;
  activity?: PixelAvatarActivity;
  selected?: boolean;
  bare?: boolean;
  interactive?: boolean;
  breathing?: boolean;
  animated?: boolean;
}


const SPRITE_SHEETS: Record<AvatarSpriteId, ImageSourcePropType> = {
  'male-01': require('../assets/sprites/male-01.webp'),
  'male-02': require('../assets/sprites/male-02.webp'),
  'male-03': require('../assets/sprites/male-03.webp'),
  'female-01': require('../assets/sprites/female-01.webp'),
  'female-02': require('../assets/sprites/female-02.webp'),
  'female-03': require('../assets/sprites/female-03.webp'),
};

// Generated atlases use four columns and thirty activity cells. The first
// male and female atlases then carry four real frames each for sleeping,
// laptop, eating and alert.
const ACTIVITY_CELL: Record<PixelAvatarActivity, number> = {
  sleeping: 0, stretching: 1, laptop: 2, gaming: 3, eating: 4, waving: 5,
  reading: 6, watering: 7, fishing: 8, cooking: 9, drinking: 10, alert: 11,
  brushing: 12, bathing: 13, yoga: 14, running: 15, cycling: 16,
  dumbbell: 17, painting: 18, singing: 19, dancing: 20, football: 21,
  basketball: 22, skateboarding: 23, knitting: 24, baking: 25, dishes: 26,
  sweeping: 27, guitar: 28, photography: 29,
};
const REAL_FRAME_ROW: Partial<Record<PixelAvatarActivity, number>> = {
  sleeping: 8, laptop: 9, eating: 10, alert: 11,
};
const POSE_ACTIVITY: Record<PixelAvatarPose, PixelAvatarActivity> = {
  idle: 'waving', standing: 'waving', sitting: 'laptop', walking: 'football', running: 'running',
};
const FRAME_MS: Partial<Record<PixelAvatarActivity, number>> = {
  sleeping: 430, laptop: 185, eating: 245, alert: 175,
};
const MOTION_MS: Record<PixelAvatarActivity, number> = {
  sleeping: 1500, stretching: 1250, laptop: 520, gaming: 560, eating: 760,
  waving: 720, reading: 1350, watering: 1050, fishing: 1250, cooking: 680,
  drinking: 1150, alert: 620, brushing: 480, bathing: 1050, yoga: 1600,
  running: 420, cycling: 620, dumbbell: 780, painting: 900, singing: 760,
  dancing: 520, football: 560, basketball: 620, skateboarding: 700,
  knitting: 980, baking: 860, dishes: 640, sweeping: 760, guitar: 680,
  photography: 900,
};

function activityMotion(activity: PixelAvatarActivity, realFrames: boolean) {
  if (realFrames) {
    return activity === 'sleeping'
      ? { lift: [0, -1, 0], rotate: [-0.35, 0.35, -0.35], scaleY: [1, 1.012, 1] }
      : { lift: [0, 0, 0], rotate: [0, 0, 0], scaleY: [1, 1, 1] };
  }
  switch (activity) {
    case 'sleeping': return { lift: [0, -1.5, 0], rotate: [-0.6, 0.6, -0.6], scaleY: [1, 1.018, 1] };
    case 'stretching': return { lift: [0, -3, 0], rotate: [-0.8, 0.8, -0.8], scaleY: [1, 1.04, 1] };
    case 'laptop': return { lift: [0, -1.6, 0], rotate: [-0.8, 0.8, -0.8], scaleY: [1, 1.008, 1] };
    case 'gaming': return { lift: [0, -4.5, 0], rotate: [-1.4, 1.4, -1.4], scaleY: [1, 1.015, 1] };
    case 'eating': return { lift: [0, -1.8, 0], rotate: [-1.2, 1.2, -1.2], scaleY: [1, 1.01, 1] };
    case 'waving': return { lift: [0, -2.5, 0], rotate: [-2.2, 2.2, -2.2], scaleY: [1, 1.012, 1] };
    case 'reading': return { lift: [0, -1.6, 0], rotate: [-0.7, 0.7, -0.7], scaleY: [1, 1.01, 1] };
    case 'watering': return { lift: [0, -1, 0], rotate: [-2, 1.4, -2], scaleY: [1, 1.008, 1] };
    case 'fishing': return { lift: [0, -1.4, 0], rotate: [-1.4, 1.8, -1.4], scaleY: [1, 1.008, 1] };
    case 'cooking': return { lift: [0, -1.8, 0], rotate: [-1.7, 1.7, -1.7], scaleY: [1, 1.01, 1] };
    case 'drinking': return { lift: [0, -1.2, 0], rotate: [-2.2, 0.4, -2.2], scaleY: [1, 1.012, 1] };
    case 'alert': return { lift: [0, -11, 0], rotate: [-1.5, 1.5, -1.5], scaleY: [0.985, 1.025, 0.985] };
    case 'brushing': return { lift: [0, -1.2, 0], rotate: [-1.8, 1.8, -1.8], scaleY: [1, 1.008, 1] };
    case 'bathing': return { lift: [0, -2.2, 0], rotate: [-1.2, 1.2, -1.2], scaleY: [1, 1.014, 1] };
    case 'yoga': return { lift: [0, -1, 0], rotate: [-0.5, 0.5, -0.5], scaleY: [1, 1.025, 1] };
    case 'running': return { lift: [0, -6, 0], rotate: [-2.4, 2.4, -2.4], scaleY: [0.99, 1.02, 0.99] };
    case 'cycling': return { lift: [0, -2.4, 0], rotate: [-1.6, 1.6, -1.6], scaleY: [1, 1.012, 1] };
    case 'dumbbell': return { lift: [0, -2, 0], rotate: [-1.4, 1.4, -1.4], scaleY: [0.985, 1.03, 0.985] };
    case 'painting': return { lift: [0, -1.4, 0], rotate: [-1.8, 1.2, -1.8], scaleY: [1, 1.008, 1] };
    case 'singing': return { lift: [0, -3, 0], rotate: [-2, 2, -2], scaleY: [1, 1.018, 1] };
    case 'dancing': return { lift: [0, -7, 0], rotate: [-3.2, 3.2, -3.2], scaleY: [0.99, 1.025, 0.99] };
    case 'football': return { lift: [0, -4, 0], rotate: [-2, 2, -2], scaleY: [1, 1.015, 1] };
    case 'basketball': return { lift: [0, -5, 0], rotate: [-1.6, 1.6, -1.6], scaleY: [0.99, 1.02, 0.99] };
    case 'skateboarding': return { lift: [0, -3.4, 0], rotate: [-2.6, 2.6, -2.6], scaleY: [1, 1.012, 1] };
    case 'knitting': return { lift: [0, -1.2, 0], rotate: [-0.9, 0.9, -0.9], scaleY: [1, 1.01, 1] };
    case 'baking': return { lift: [0, -1.8, 0], rotate: [-1.5, 1.5, -1.5], scaleY: [1, 1.01, 1] };
    case 'dishes': return { lift: [0, -1.5, 0], rotate: [-1.9, 1.9, -1.9], scaleY: [1, 1.008, 1] };
    case 'sweeping': return { lift: [0, -1.6, 0], rotate: [-2.4, 2.4, -2.4], scaleY: [1, 1.01, 1] };
    case 'guitar': return { lift: [0, -2.2, 0], rotate: [-1.7, 1.7, -1.7], scaleY: [1, 1.012, 1] };
    case 'photography': return { lift: [0, -1.4, 0], rotate: [-1, 1, -1], scaleY: [1, 1.01, 1] };
  }
}

function PhotoPixelAvatar({
  spriteId, size = 52, onPress, pose = 'idle', activity: requestedActivity,
  selected = false, bare = false, interactive = true, breathing = true, animated = true,
}: PixelAvatarProps & { spriteId: AvatarSpriteId }) {
  const activity = requestedActivity ?? POSE_ACTIVITY[pose];
  const hasRealFrames = spriteId === 'male-01' || spriteId === 'female-01';
  const realRow = hasRealFrames ? REAL_FRAME_ROW[activity] : undefined;
  const frames = realRow === undefined
    ? [ACTIVITY_CELL[activity]]
    : [0, 1, 2, 3, 2, 1].map(column => realRow * 4 + column);
  const rows = hasRealFrames ? 12 : 8;
  const frameProgress = useSharedValue(0);
  const scale = useSharedValue(1);
  const progress = useSharedValue(0);
  const motion = activityMotion(activity, realRow !== undefined);
  const reducedMotion = useReducedMotion();
  const appActive = useAppActive();
  const live = animated && breathing && !reducedMotion && appActive;
  const frameLive = live && size >= 44;

  // Sprite frames step on the UI thread through a shared value. The old
  // interval rerendered the avatar on the JS thread every frame tick.
  useEffect(() => {
    cancelAnimation(frameProgress);
    frameProgress.value = 0;
    if (!frameLive || frames.length < 2) return;
    frameProgress.value = withRepeat(
      withTiming(frames.length, {
        duration: (FRAME_MS[activity] ?? 240) * frames.length,
        easing: Easing.linear,
      }),
      -1,
      false,
    );
    return () => cancelAnimation(frameProgress);
  }, [activity, frameLive, frameProgress, frames.length, spriteId]);

  useEffect(() => {
    cancelAnimation(progress);
    progress.value = 0;
    if (!live) return;
    progress.value = withRepeat(
      withTiming(1, { duration: MOTION_MS[activity], easing: Easing.inOut(Easing.sin) }),
      -1,
      false,
    );
    return () => cancelAnimation(progress);
  }, [activity, live, progress, spriteId]);

  useEffect(() => {
    if (!selected) return;
    scale.value = withSequence(
      withSpring(1.04, { damping: 12, stiffness: 240 }),
      withSpring(1, { damping: 14, stiffness: 210 }),
    );
  }, [scale, selected, spriteId]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(progress.value, [0, 0.5, 1], motion.lift) * (size / 96) },
      { rotate: `${interpolate(progress.value, [0, 0.5, 1], motion.rotate)}deg` },
      { scaleY: interpolate(progress.value, [0, 0.5, 1], motion.scaleY) },
      { scale: scale.value },
    ],
  }));
  const frameCells = frames;
  const spriteStyle = useAnimatedStyle(() => {
    const index = Math.min(frameCells.length - 1, Math.max(0, Math.floor(frameProgress.value)));
    const cell = frameCells[index] ?? frameCells[0] ?? 0;
    const column = cell % 4;
    const row = Math.floor(cell / 4);
    return {
      transform: [{ translateX: -column * size }, { translateY: -row * size }],
    };
  });
  const sprite = (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: bare ? Math.max(10, size * 0.22) : 14,
        backgroundColor: bare ? 'transparent' : '#FFF3D6',
        borderWidth: bare ? 0 : 1,
        borderColor: C.line,
        overflow: 'hidden',
        shadowColor: '#D4D4D4',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: selected ? 0.45 : 0,
        shadowRadius: 8,
      }}
    >
      <Animated.View
        style={[
          animStyle,
          {
            position: 'absolute',
            left: 0,
            top: 0,
            width: size,
            height: size,
            transformOrigin: '50% 100%',
          },
        ]}
      >
        <Animated.Image
          source={SPRITE_SHEETS[spriteId]}
          resizeMode="stretch"
          fadeDuration={0}
          style={[
            {
              width: size * 4,
              height: size * rows,
            },
            spriteStyle,
          ]}
        />
      </Animated.View>
    </View>
  );
  if (!interactive) return sprite;
  return (
    <FeedbackPressable
      accessibilityLabel="Pixel avatar"
      onPress={() => {
        void hapticGoalCelebration();
        scale.value = withSequence(withSpring(1.16, { damping: 8, stiffness: 260 }), withSpring(1, { damping: 12, stiffness: 200 }));
        onPress?.();
      }}
    >
      {sprite}
    </FeedbackPressable>
  );
}

const PixelAvatar = React.memo(function PixelAvatar(props: PixelAvatarProps) {
  const normalized = normalizeAvatarSpriteId(props.spriteId) ?? 'male-01';
  return <PhotoPixelAvatar {...props} spriteId={normalized} />;
});

export default PixelAvatar;
