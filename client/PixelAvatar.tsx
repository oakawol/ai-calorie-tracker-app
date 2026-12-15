import React, { useEffect, useState } from 'react';
import { Image, Pressable, View, type ImageSourcePropType, type ViewStyle } from 'react-native';
import Animated, {
  type AnimatedStyle,
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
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

export type PixelAvatarPose = 'idle' | 'sitting' | 'standing' | 'walking' | 'running';
export type PixelAvatarActivity =
  | 'sleeping' | 'stretching' | 'laptop' | 'gaming' | 'eating' | 'waving'
  | 'reading' | 'watering' | 'fishing' | 'cooking' | 'drinking' | 'alert';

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

// Generated atlases use four columns. The first twelve cells are sleeping,
// stretching, laptop, gaming, eating, waving, reading, watering, fishing,
// cooking, drinking and alert. The first male and female atlases then carry
// four real frames each for sleeping, laptop, eating and alert.
const ACTIVITY_CELL: Record<PixelAvatarActivity, number> = {
  sleeping: 0, stretching: 1, laptop: 2, gaming: 3, eating: 4, waving: 5,
  reading: 6, watering: 7, fishing: 8, cooking: 9, drinking: 10, alert: 11,
};
const REAL_FRAME_ROW: Partial<Record<PixelAvatarActivity, number>> = {
  sleeping: 3, laptop: 4, eating: 5, alert: 6,
};
const POSE_ACTIVITY: Record<PixelAvatarPose, PixelAvatarActivity> = {
  idle: 'waving', standing: 'waving', sitting: 'laptop', walking: 'gaming', running: 'alert',
};
const FRAME_MS: Partial<Record<PixelAvatarActivity, number>> = {
  sleeping: 430, laptop: 185, eating: 245, alert: 175,
};
const MOTION_MS: Record<PixelAvatarActivity, number> = {
  sleeping: 1500, stretching: 1250, laptop: 520, gaming: 560, eating: 760,
  waving: 720, reading: 1350, watering: 1050, fishing: 1250, cooking: 680,
  drinking: 1150, alert: 620,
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
  const rows = hasRealFrames ? 7 : 3;
  const [frameIndex, setFrameIndex] = useState(0);
  const scale = useSharedValue(1);
  const progress = useSharedValue(0);
  const motion = activityMotion(activity, realRow !== undefined);
  const live = animated && breathing;

  useEffect(() => {
    setFrameIndex(0);
    if (!live || frames.length < 2) return;
    const timer = setInterval(
      () => setFrameIndex(value => (value + 1) % frames.length),
      FRAME_MS[activity] ?? 240,
    );
    return () => clearInterval(timer);
  }, [activity, frames.length, live, spriteId]);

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
  const cell = frames[frameIndex % frames.length] ?? frames[0] ?? ACTIVITY_CELL.waving;
  const column = cell % 4;
  const row = Math.floor(cell / 4);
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
        shadowColor: '#F5B841',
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
        <Image
          source={SPRITE_SHEETS[spriteId]}
          resizeMode="stretch"
          fadeDuration={0}
          style={{
            width: size * 4,
            height: size * rows,
            transform: [{ translateX: -column * size }, { translateY: -row * size }],
          }}
        />
      </Animated.View>
    </View>
  );
  if (!interactive) return sprite;
  return (
    <Pressable
      accessibilityLabel="Pixel avatar"
      onPress={() => {
        void hapticGoalCelebration();
        scale.value = withSequence(withSpring(1.16, { damping: 8, stiffness: 260 }), withSpring(1, { damping: 12, stiffness: 200 }));
        onPress?.();
      }}
    >
      {sprite}
    </Pressable>
  );
}

export default function PixelAvatar(props: PixelAvatarProps) {
  const normalized = normalizeAvatarSpriteId(props.spriteId) ?? 'male-01';
  return <PhotoPixelAvatar {...props} spriteId={normalized} />;
}
