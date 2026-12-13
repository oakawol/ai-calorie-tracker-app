import React, { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Rect } from 'react-native-svg';
import { C } from './ui';
import {
  ALL_PIXEL_SPRITES,
  AVATAR_SPRITES,
  FEMALE_AVATAR_SPRITES,
  MALE_AVATAR_SPRITES,
  PIXEL_GRIDS,
  PIXEL_SPRITES,
  avatarSpritesForSex,
  isAvatarSpriteId,
  isPixelSpriteId,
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
  pickDefaultSprite,
  type AvatarSex,
  type AvatarSpriteId,
  type PixelSpriteId,
  type PixelSpriteMeta,
};

export type PixelAvatarPose = 'idle' | 'sitting' | 'standing' | 'walking' | 'running';

interface PixelAvatarProps {
  spriteId?: PixelSpriteId | string;
  seed?: string;
  size?: number;
  onPress?: () => void;
  pose?: PixelAvatarPose;
  selected?: boolean;
  bare?: boolean;
  interactive?: boolean;
  breathing?: boolean;
}

export default function PixelAvatar({
  spriteId,
  seed = 'oakawol',
  size = 52,
  onPress,
  pose = 'idle',
  selected = false,
  bare = false,
  interactive = true,
  breathing = true,
}: PixelAvatarProps) {
  const id: PixelSpriteId = isPixelSpriteId(spriteId) ? spriteId : pickDefaultSprite(seed);
  const grid = PIXEL_GRIDS[id];
  const rows = grid.rows;
  const viewBox = `0 0 ${rows[0]?.length ?? 12} ${rows.length}`;
  const scale = useSharedValue(1);
  const lift = useSharedValue(0);
  const sway = useSharedValue(0);
  const breath = useSharedValue(1);

  useEffect(() => {
    cancelAnimation(lift);
    cancelAnimation(sway);
    cancelAnimation(breath);
    if (pose === 'walking') {
      lift.value = withRepeat(withSequence(withTiming(-3, { duration: 260 }), withTiming(0, { duration: 260 })), -1, false);
      sway.value = withRepeat(withSequence(withTiming(-4, { duration: 260 }), withTiming(4, { duration: 520 }), withTiming(0, { duration: 260 })), -1, false);
    } else if (pose === 'running') {
      lift.value = withRepeat(withSequence(withTiming(-6, { duration: 150 }), withTiming(0, { duration: 150 })), -1, false);
      sway.value = withRepeat(withSequence(withTiming(7, { duration: 150 }), withTiming(3, { duration: 150 })), -1, false);
    } else if (pose === 'sitting') {
      lift.value = withTiming(4, { duration: 220 });
      sway.value = withTiming(0, { duration: 220 });
    } else {
      lift.value = withTiming(0, { duration: 220 });
      sway.value = withTiming(0, { duration: 220 });
    }
    if (breathing) {
      breath.value = withRepeat(withSequence(withTiming(1.025, { duration: 1100 }), withTiming(1, { duration: 1100 })), -1, false);
    } else {
      breath.value = 1;
    }
    return () => {
      cancelAnimation(lift);
      cancelAnimation(sway);
      cancelAnimation(breath);
    };
  }, [breath, breathing, lift, pose, sway]);

  useEffect(() => {
    if (!selected) return;
    scale.value = withSequence(
      withSpring(1.14, { damping: 7, stiffness: 280 }),
      withSpring(1, { damping: 11, stiffness: 210 }),
    );
    lift.value = withSequence(
      withSpring(-9, { damping: 8, stiffness: 300 }),
      withSpring(pose === 'sitting' ? 4 : 0, { damping: 10, stiffness: 220 }),
    );
  }, [id, lift, pose, scale, selected]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: lift.value },
      { rotate: `${sway.value}deg` },
      { scale: scale.value * breath.value },
    ],
  }));

  const handlePress = () => {
    void hapticGoalCelebration();
    scale.value = withSequence(
      withSpring(1.16, { damping: 8, stiffness: 260 }),
      withSpring(1, { damping: 12, stiffness: 200 }),
    );
    lift.value = withSequence(
      withSpring(-8, { damping: 8, stiffness: 300 }),
      withSpring(pose === 'sitting' ? 4 : 0, { damping: 10, stiffness: 220 }),
    );
    onPress?.();
  };

  const sprite = (
    <Animated.View
      style={[
        animStyle,
        {
          width: size,
          height: size,
          borderRadius: bare ? 0 : 14,
          backgroundColor: bare ? 'transparent' : C.cardInner,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: bare ? 0 : 1,
          borderColor: C.line,
          overflow: 'visible',
        },
      ]}
    >
      <Svg width={size * 0.86} height={size * 0.86} viewBox={viewBox}>
        {rows.map((row, y) =>
          Array.from(row).map((ch, x) => {
            const fill = grid.palette[ch];
            if (!fill) return null;
            return <Rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={fill} />;
          }),
        )}
      </Svg>
      {pose === 'sitting' && (
        <View pointerEvents="none" style={{ position: 'absolute', bottom: size * 0.02, alignItems: 'center' }}>
          <View style={{ width: size * 0.42, height: size * 0.3, borderRadius: 3, backgroundColor: '#334155', borderWidth: 2, borderColor: '#94A3B8', alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: '70%', height: 3, borderRadius: 2, backgroundColor: '#7DD3FC' }} />
            <View style={{ width: '48%', height: 3, borderRadius: 2, backgroundColor: '#F5B841', marginTop: 3 }} />
          </View>
          <View style={{ width: size * 0.92, height: Math.max(5, size * 0.1), borderRadius: 3, backgroundColor: '#8A5A2B', borderWidth: 1, borderColor: '#5B3A1E' }} />
        </View>
      )}
    </Animated.View>
  );

  if (!interactive) return sprite;
  return (
    <Pressable accessibilityLabel={`Pixel avatar ${id}`} onPress={handlePress}>
      {sprite}
    </Pressable>
  );
}
