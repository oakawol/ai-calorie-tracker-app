import React, { useEffect } from 'react';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { C } from './ui';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

interface FoodSpriteProps {
  name: string;
  size?: number;
}

type SpriteKind = 'roti' | 'chai' | 'fruit' | 'shake' | 'bowl';

function detectSpriteKind(name: string): SpriteKind {
  const lower = name.toLowerCase();
  if (lower.includes('roti') || lower.includes('chapati') || lower.includes('paratha') || lower.includes('naan')) {
    return 'roti';
  }
  if (lower.includes('chai') || lower.includes('coffee') || lower.includes('latte') || lower.includes('tea')) {
    return 'chai';
  }
  if (lower.includes('banana') || lower.includes('apple') || lower.includes('mango') || lower.includes('fruit')) {
    return 'fruit';
  }
  if (lower.includes('shake') || lower.includes('whey') || lower.includes('protein') || lower.includes('lassi')) {
    return 'shake';
  }
  return 'bowl';
}

export default function FoodSprite({ name, size = 36 }: FoodSpriteProps) {
  const scale = useSharedValue(0.8);
  const kind = detectSpriteKind(name);

  useEffect(() => {
    scale.value = withSpring(1, { damping: 12, stiffness: 220 });
  }, [scale]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View style={animStyle}>
      <Svg width={size} height={size} viewBox="0 0 36 36">
        <Rect x={2} y={2} width={32} height={32} rx={10} fill={C.cardInner} />
        {kind === 'roti' && (
          <>
            <Circle cx={18} cy={18} r={10} fill="#FBBF24" />
            <Circle cx={15} cy={15} r={1.6} fill="#92400E" />
            <Circle cx={21} cy={20} r={1.4} fill="#92400E" />
            <Circle cx={19} cy={14} r={1.1} fill="#92400E" />
          </>
        )}
        {kind === 'chai' && (
          <>
            <Rect x={10} y={13} width={14} height={13} rx={4} fill="#F59E0B" />
            <Path d="M24 16 C28 16, 28 22, 24 22" stroke="#F59E0B" strokeWidth={2.2} fill="none" />
            <Path d="M14 9 Q15 6 17 9" stroke="#94A3B8" strokeWidth={1.6} fill="none" strokeLinecap="round" />
            <Path d="M19 9 Q20 6 22 9" stroke="#94A3B8" strokeWidth={1.6} fill="none" strokeLinecap="round" />
          </>
        )}
        {kind === 'fruit' && (
          <>
            <Circle cx={18} cy={19} r={9} fill="#4ADE80" />
            <Path d="M18 10 Q21 7 23 10" stroke="#22C55E" strokeWidth={2.2} fill="none" strokeLinecap="round" />
          </>
        )}
        {kind === 'shake' && (
          <>
            <Rect x={12} y={10} width={12} height={17} rx={3} fill="#60A5FA" />
            <Rect x={11} y={8} width={14} height={3} rx={1.5} fill="#E2E8F0" />
          </>
        )}
        {kind === 'bowl' && (
          <>
            <Path d="M8 17 C8 25, 28 25, 28 17 Z" fill="#FF6B4A" />
            <Circle cx={15} cy={15} r={3} fill="#4ADE80" />
            <Circle cx={21} cy={15} r={3} fill="#FBBF24" />
          </>
        )}
      </Svg>
    </Animated.View>
  );
}
