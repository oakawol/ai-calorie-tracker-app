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
import { spriteSheetCrop } from '../shared/spriteCrop';
import { SPRITE_ANCHORS } from '../shared/spriteAnchors';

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


const SPRITE_SHEETS: Record<AvatarSpriteId, ImageSourcePropType> = {
  'male-01': require('../assets/sprites/male-01.webp'),
  'male-02': require('../assets/sprites/male-02.webp'),
  'male-03': require('../assets/sprites/male-03.webp'),
  'male-04': require('../assets/sprites/male-04.webp'),
  'male-05': require('../assets/sprites/male-05.webp'),
  'male-06': require('../assets/sprites/male-06.webp'),
  'male-07': require('../assets/sprites/male-07.webp'),
  'male-08': require('../assets/sprites/male-08.webp'),
  'male-09': require('../assets/sprites/male-09.webp'),
  'male-10': require('../assets/sprites/male-10.webp'),
  'male-11': require('../assets/sprites/male-11.webp'),
  'male-12': require('../assets/sprites/male-12.webp'),
  'female-01': require('../assets/sprites/female-01.webp'),
  'female-02': require('../assets/sprites/female-02.webp'),
  'female-03': require('../assets/sprites/female-03.webp'),
  'female-04': require('../assets/sprites/female-04.webp'),
  'female-05': require('../assets/sprites/female-05.webp'),
  'female-06': require('../assets/sprites/female-06.webp'),
  'female-07': require('../assets/sprites/female-07.webp'),
  'female-08': require('../assets/sprites/female-08.webp'),
  'female-09': require('../assets/sprites/female-09.webp'),
  'female-10': require('../assets/sprites/female-10.webp'),
  'female-11': require('../assets/sprites/female-11.webp'),
  'female-12': require('../assets/sprites/female-12.webp'),
};

// Each sheet is a 4 by 4 grid. Cell order is profile, sitting, standing,
// walking, running, four walking frames, four running frames, sitting
// alternate, standing blink and happy wave. Three generated sheets put
// standing in the last top cell, so those ids use the shifted map.
const STANDARD_FRAMES: Record<PixelAvatarPose, number[]> = {
  idle: [2, 2, 14, 2, 15],
  standing: [2, 14],
  sitting: [1, 13],
  walking: [5, 6, 7, 8],
  running: [9, 10, 11, 12],
};
const SHIFTED_FRAMES: Record<PixelAvatarPose, number[]> = {
  idle: [3, 3, 14, 3, 15],
  standing: [3, 14],
  sitting: [2, 13],
  walking: [5, 6, 7, 8],
  running: [9, 10, 11, 12],
};
const SHIFTED_SHEETS = new Set<AvatarSpriteId>(['male-04', 'female-05', 'female-10']);

function PhotoPixelAvatar({ spriteId, size = 52, onPress, pose = 'idle', selected = false, bare = false, interactive = true, breathing = true }: PixelAvatarProps & { spriteId: AvatarSpriteId }) {
  const frames = (SHIFTED_SHEETS.has(spriteId) ? SHIFTED_FRAMES : STANDARD_FRAMES)[pose];
  const [frameIndex, setFrameIndex] = useState(0);
  const scale = useSharedValue(1);
  const breath = useSharedValue(1);

  useEffect(() => {
    setFrameIndex(0);
    const intervalMs = pose === 'running' ? (selected ? 175 : 210)
      : pose === 'walking' ? (selected ? 300 : 360)
        : pose === 'sitting' ? 650
          : pose === 'standing' ? 1500
            : 1700;
    const timer = setInterval(() => setFrameIndex(value => (value + 1) % frames.length), intervalMs);
    return () => clearInterval(timer);
  }, [frames.length, pose, selected, spriteId]);

  useEffect(() => {
    if (!breathing || pose !== 'standing') {
      breath.value = 1;
      return;
    }
    breath.value = withRepeat(withSequence(withTiming(1.008, { duration: 1400 }), withTiming(1, { duration: 1400 })), -1, false);
    return () => cancelAnimation(breath);
  }, [breath, breathing, pose]);

  useEffect(() => {
    if (!selected) return;
    scale.value = withSequence(
      withSpring(1.04, { damping: 12, stiffness: 240 }),
      withSpring(1, { damping: 14, stiffness: 210 }),
    );
  }, [scale, selected, spriteId]);

  const animStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value * breath.value }] }));
  const cell = frames[frameIndex % frames.length] ?? frames[0] ?? 2;
  const anchor = pose === 'idle' ? undefined : SPRITE_ANCHORS[spriteId]?.[pose]?.[frameIndex % frames.length];
  const crop = spriteSheetCrop(cell, size, anchor);
  const sprite = (
    <Animated.View
      style={[
        animStyle,
        {
          width: size,
          height: size,
          borderRadius: bare ? Math.max(10, size * 0.22) : 14,
          backgroundColor: '#FFF3D6',
          borderWidth: bare ? 0 : 1,
          borderColor: C.line,
          overflow: 'hidden',
          shadowColor: '#F5B841',
          shadowOffset: { width: 0, height: 3 },
          shadowOpacity: selected ? 0.45 : 0,
          shadowRadius: 8,
        },
      ]}
    >
      <Image
        source={SPRITE_SHEETS[spriteId]}
        resizeMode="cover"
        style={{
          width: crop.width,
          height: crop.height,
          transform: [{ translateX: crop.translateX }, { translateY: crop.translateY }],
        }}
      />
    </Animated.View>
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
  if (isAvatarSpriteId(props.spriteId)) {
    return <PhotoPixelAvatar {...props} spriteId={props.spriteId} />;
  }
  return <LegacyPixelAvatar {...props} />;
}

function LegacyPixelAvatar({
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
  void seed;
  const id: PixelSpriteId = isPixelSpriteId(spriteId) ? spriteId : 'male-01';
  const grid = PIXEL_GRIDS[id];
  const rows = grid.rows;
  const isAvatar = isAvatarSpriteId(id);
  const animatedLimbs = isAvatar && pose !== 'idle';
  const viewBox = `0 0 ${rows[0]?.length ?? 12} ${rows.length}`;
  const scale = useSharedValue(1);
  const lift = useSharedValue(0);
  const sway = useSharedValue(0);
  const breath = useSharedValue(1);
  const phase = useSharedValue(0);
  const strength = selected ? 1.35 : 1;

  useEffect(() => {
    cancelAnimation(lift);
    cancelAnimation(sway);
    cancelAnimation(breath);
    cancelAnimation(phase);
    phase.value = 0;
    if (pose === 'walking') {
      const stepMs = selected ? 250 : 330;
      phase.value = withRepeat(withTiming(1, { duration: stepMs * 2, easing: Easing.linear }), -1, false);
      lift.value = withRepeat(withSequence(withTiming(-3 * strength, { duration: stepMs }), withTiming(0, { duration: stepMs })), -1, false);
      sway.value = withRepeat(withSequence(withTiming(-2.5 * strength, { duration: stepMs }), withTiming(2.5 * strength, { duration: stepMs })), -1, true);
    } else if (pose === 'running') {
      const stepMs = selected ? 135 : 175;
      phase.value = withRepeat(withTiming(1, { duration: stepMs * 2, easing: Easing.linear }), -1, false);
      lift.value = withRepeat(withSequence(withTiming(-6 * strength, { duration: stepMs }), withTiming(0, { duration: stepMs })), -1, false);
      sway.value = withRepeat(withSequence(withTiming(7, { duration: stepMs }), withTiming(4, { duration: stepMs })), -1, true);
    } else if (pose === 'sitting') {
      phase.value = withRepeat(withTiming(1, { duration: selected ? 420 : 560, easing: Easing.linear }), -1, false);
      lift.value = withTiming(3, { duration: 220 });
      sway.value = withRepeat(withSequence(withTiming(-1.2, { duration: 700 }), withTiming(1.2, { duration: 700 })), -1, true);
    } else if (pose === 'standing') {
      phase.value = withRepeat(withTiming(1, { duration: 2200, easing: Easing.inOut(Easing.quad) }), -1, true);
      lift.value = withRepeat(withSequence(withTiming(-1.5 * strength, { duration: 1100 }), withTiming(0, { duration: 1100 })), -1, true);
      sway.value = withRepeat(withSequence(withTiming(-1, { duration: 1100 }), withTiming(1, { duration: 1100 })), -1, true);
    } else {
      lift.value = withTiming(0, { duration: 220 });
      sway.value = withTiming(0, { duration: 220 });
    }
    if (breathing) {
      breath.value = withRepeat(withSequence(withTiming(pose === 'standing' ? 1.04 : 1.025, { duration: 1100 }), withTiming(1, { duration: 1100 })), -1, false);
    } else {
      breath.value = 1;
    }
    return () => {
      cancelAnimation(lift);
      cancelAnimation(sway);
      cancelAnimation(breath);
      cancelAnimation(phase);
    };
  }, [breath, breathing, lift, phase, pose, selected, strength, sway]);

  useEffect(() => {
    if (!selected) return;
    scale.value = withSequence(
      withSpring(1.14, { damping: 7, stiffness: 280 }),
      withSpring(1, { damping: 11, stiffness: 210 }),
    );
  }, [id, scale, selected]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: lift.value },
      { rotate: `${sway.value}deg` },
      { scale: scale.value * breath.value },
    ],
  }));

  const swing = pose === 'running' ? 42 * strength : pose === 'walking' ? 30 * strength : 5;
  const leftLegStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${interpolate(phase.value, [0, 0.25, 0.5, 0.75, 1], [swing, 0, -swing, 0, swing])}deg` }],
  }));
  const rightLegStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${interpolate(phase.value, [0, 0.25, 0.5, 0.75, 1], [-swing, 0, swing, 0, -swing])}deg` }],
  }));
  const leftArmStyle = useAnimatedStyle(() => ({
    transform: pose === 'sitting'
      ? [{ rotate: '-58deg' }, { translateY: interpolate(phase.value, [0, 0.25, 0.5, 0.75, 1], [0, -2.4, 0, -1.2, 0]) }]
      : [{ rotate: `${interpolate(phase.value, [0, 0.25, 0.5, 0.75, 1], [-swing * 0.8, 0, swing * 0.8, 0, -swing * 0.8])}deg` }],
  }));
  const rightArmStyle = useAnimatedStyle(() => ({
    transform: pose === 'sitting'
      ? [{ rotate: '58deg' }, { translateY: interpolate(phase.value, [0, 0.25, 0.5, 0.75, 1], [-1.2, 0, -2.4, 0, -1.2]) }]
      : [{ rotate: `${interpolate(phase.value, [0, 0.25, 0.5, 0.75, 1], [swing * 0.8, 0, -swing * 0.8, 0, swing * 0.8])}deg` }],
  }));
  const speedStyle = useAnimatedStyle(() => ({
    opacity: pose === 'running' ? interpolate(phase.value, [0, 0.5, 1], [0.25, 0.9, 0.25]) : 0,
    transform: [{ translateX: interpolate(phase.value, [0, 1], [4, -7]) }],
  }));
  const headStyle = useAnimatedStyle(() => ({
    transform: pose === 'sitting'
      ? [
          { translateY: interpolate(phase.value, [0, 0.25, 0.5, 0.75, 1], [0, 1.6, 0.4, 1.9, 0]) },
          { rotate: `${interpolate(phase.value, [0, 0.5, 1], [-2, 2, -2])}deg` },
        ]
      : pose === 'standing'
        ? [
            { translateY: interpolate(phase.value, [0, 1], [0, -1.4]) },
            { rotate: `${interpolate(phase.value, [0, 1], [-1.5, 1.5])}deg` },
          ]
        : [
            { translateY: interpolate(phase.value, [0, 0.25, 0.5, 0.75, 1], [0, pose === 'running' ? -2.2 : -1.2, 0, pose === 'running' ? -2.2 : -1.2, 0]) },
            { rotate: `${pose === 'running' ? 5 : interpolate(phase.value, [0, 0.5, 1], [-2, 2, -2])}deg` },
          ],
  }));
  const blinkStyle = useAnimatedStyle(() => ({
    opacity: pose === 'standing' ? interpolate(phase.value, [0.88, 0.94, 1], [0, 1, 0]) : 0,
  }));

  const handlePress = () => {
    void hapticGoalCelebration();
    scale.value = withSequence(
      withSpring(1.16, { damping: 8, stiffness: 260 }),
      withSpring(1, { damping: 12, stiffness: 200 }),
    );
    onPress?.();
  };

  const svgSize = size * 0.86;
  const offset = (size - svgSize) / 2;
  const cell = svgSize / 16;
  const torsoRow = rows[8] ?? '';
  const torsoLeft = Math.max(0, torsoRow.indexOf('t'));
  const torsoRight = Math.max(torsoLeft, torsoRow.lastIndexOf('t'));
  const palette = grid.palette;
  const skin = palette.s ?? '#C68642';
  const top = palette.t ?? '#2F7D4F';
  const bottom = palette.b ?? '#334155';
  const shoes = palette.o ?? '#5B3A24';

  const limb = (
    style: AnimatedStyle<ViewStyle>,
    leftCells: number,
    topCells: number,
    widthCells: number,
    heightCells: number,
    color: string,
    endColor: string,
  ) => (
    <Animated.View
      pointerEvents="none"
      style={[
        style,
        {
          position: 'absolute',
          left: offset + leftCells * cell,
          top: offset + topCells * cell,
          width: widthCells * cell,
          height: heightCells * cell,
          borderRadius: cell * 0.45,
          backgroundColor: color,
          overflow: 'hidden',
          transformOrigin: '50% 0%',
        },
      ]}
    >
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: cell * 0.9, backgroundColor: endColor }} />
    </Animated.View>
  );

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
          shadowColor: '#F5B841',
          shadowOffset: { width: 0, height: 3 },
          shadowOpacity: selected ? 0.45 : 0,
          shadowRadius: 8,
        },
      ]}
    >
      <Svg width={svgSize} height={svgSize} viewBox={viewBox}>
        {rows.map((row, y) =>
          Array.from(row).map((ch, x) => {
            const fill = grid.palette[ch];
            if (!fill) return null;
            if (animatedLimbs && y < 8) return null;
            if (animatedLimbs && y >= 12) return null;
            if (animatedLimbs && (y === 9 || y === 10) && ch === 's' && (x < torsoLeft || x > torsoRight)) return null;
            return <Rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={fill} />;
          }),
        )}
      </Svg>

      {animatedLimbs && (
        <Animated.View pointerEvents="none" style={[headStyle, { position: 'absolute', left: offset, top: offset, width: svgSize, height: cell * 8, transformOrigin: '50% 100%' }]}>
          <Svg width={svgSize} height={cell * 8} viewBox="0 0 16 8">
            {rows.slice(0, 8).map((row, y) =>
              Array.from(row).map((ch, x) => {
                const fill = grid.palette[ch];
                return fill ? <Rect key={`head-${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={fill} /> : null;
              }),
            )}
          </Svg>
          <Animated.View style={[blinkStyle, { position: 'absolute', left: cell * 5, top: cell * 4, width: cell * 2, height: cell * 2, backgroundColor: skin }]} />
          <Animated.View style={[blinkStyle, { position: 'absolute', left: cell * 9, top: cell * 4, width: cell * 2, height: cell * 2, backgroundColor: skin }]} />
        </Animated.View>
      )}

      {animatedLimbs && pose !== 'sitting' && limb(leftLegStyle, 4.7, 11.7, 2.1, 4.1, bottom, shoes)}
      {animatedLimbs && pose !== 'sitting' && limb(rightLegStyle, 9.2, 11.7, 2.1, 4.1, bottom, shoes)}
      {animatedLimbs && limb(leftArmStyle, torsoLeft - 1.15, 8.7, 1.35, 3.4, skin, skin)}
      {animatedLimbs && limb(rightArmStyle, torsoRight + 0.8, 8.7, 1.35, 3.4, skin, skin)}
      {animatedLimbs && (
        <>
          <View pointerEvents="none" style={{ position: 'absolute', left: offset + (torsoLeft - 1.25) * cell, top: offset + 8.55 * cell, width: 1.55 * cell, height: 1.25 * cell, borderRadius: cell * 0.4, backgroundColor: top }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: offset + (torsoRight + 0.7) * cell, top: offset + 8.55 * cell, width: 1.55 * cell, height: 1.25 * cell, borderRadius: cell * 0.4, backgroundColor: top }} />
        </>
      )}

      {animatedLimbs && pose === 'sitting' && (
        <>
          <View pointerEvents="none" style={{ position: 'absolute', left: offset + 3.4 * cell, top: offset + 12.25 * cell, width: 4.2 * cell, height: 1.55 * cell, borderRadius: cell * 0.5, backgroundColor: bottom }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: offset + 8.4 * cell, top: offset + 12.25 * cell, width: 4.2 * cell, height: 1.55 * cell, borderRadius: cell * 0.5, backgroundColor: bottom }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: offset + 3.1 * cell, top: offset + 13.65 * cell, width: 2.2 * cell, height: 0.95 * cell, borderRadius: cell * 0.4, backgroundColor: shoes }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: offset + 10.7 * cell, top: offset + 13.65 * cell, width: 2.2 * cell, height: 0.95 * cell, borderRadius: cell * 0.4, backgroundColor: shoes }} />
          <View pointerEvents="none" style={{ position: 'absolute', bottom: size * 0.015, alignItems: 'center' }}>
            <View style={{ width: size * 0.46, height: size * 0.31, borderRadius: 4, backgroundColor: '#1F2937', borderWidth: 2, borderColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center', gap: 3 }}>
              <View style={{ width: '72%', height: 3, borderRadius: 2, backgroundColor: '#7DD3FC' }} />
              <View style={{ width: '50%', height: 3, borderRadius: 2, backgroundColor: '#F5B841' }} />
              <View style={{ width: '62%', height: 3, borderRadius: 2, backgroundColor: '#86EFAC' }} />
            </View>
            <View style={{ width: size * 0.58, height: Math.max(4, size * 0.07), borderRadius: 3, backgroundColor: '#475569' }} />
            <View style={{ width: size * 0.96, height: Math.max(6, size * 0.11), borderRadius: 3, backgroundColor: '#8A5A2B', borderWidth: 1.5, borderColor: '#5B3A1E' }} />
          </View>
        </>
      )}

      {pose === 'running' && (
        <Animated.View pointerEvents="none" style={[speedStyle, { position: 'absolute', left: -size * 0.08, top: size * 0.34, gap: size * 0.12 }]}>
          {[0.34, 0.24, 0.3].map((width, index) => (
            <View key={index} style={{ width: size * width, height: Math.max(2, size * 0.045), borderRadius: 999, backgroundColor: '#F5B841' }} />
          ))}
        </Animated.View>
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
