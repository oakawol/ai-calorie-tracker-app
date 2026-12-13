import React from 'react';
import { Pressable } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated';
import { C } from './ui';
import Svg, { Rect } from 'react-native-svg';
import {
  PIXEL_GRIDS,
  PIXEL_SPRITES,
  pickDefaultSprite,
  type PixelSpriteId,
  type PixelSpriteMeta,
} from '../src/data/pixelSprites';
import { hapticTabSelect } from '../src/utils/haptics';

export { PIXEL_SPRITES, pickDefaultSprite, type PixelSpriteId, type PixelSpriteMeta };

interface PixelAvatarProps {
  spriteId?: PixelSpriteId;
  seed?: string;
  size?: number;
  onPress?: () => void;
}

export default function PixelAvatar({ spriteId, seed = 'reshape', size = 52, onPress }: PixelAvatarProps) {
  const id = spriteId ?? pickDefaultSprite(seed);
  const { palette, rows } = PIXEL_GRIDS[id];
  const scale = useSharedValue(1);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePress = () => {
    void hapticTabSelect();
    scale.value = withSequence(
      withSpring(1.16, { damping: 8, stiffness: 260 }),
      withSpring(1, { damping: 12, stiffness: 200 })
    );
    onPress?.();
  };

  return (
    <Pressable accessibilityLabel={`Pixel avatar ${id}`} onPress={handlePress}>
      <Animated.View
        style={[
          animStyle,
          {
            width: size,
            height: size,
            borderRadius: 14,
            backgroundColor: C.cardInner,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 1,
            borderColor: C.line,
          },
        ]}
      >
        <Svg width={size * 0.78} height={size * 0.78} viewBox="0 0 12 12">
          {rows.map((row, y) =>
            Array.from(row).map((ch, x) => {
              const fill = palette[ch];
              if (!fill) return null;
              return <Rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={fill} />;
            })
          )}
        </Svg>
      </Animated.View>
    </Pressable>
  );
}
