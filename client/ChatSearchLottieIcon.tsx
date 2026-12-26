import { useStableAnimatedValue } from './useStableAnimatedValue';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';
import Search from 'lucide-react-native/icons/search';
import X from 'lucide-react-native/icons/x';
import LottiePlayer from './LottiePlayer';
import { useReducedMotion, useMotionAppState } from './motionEnvironment';

const SOURCE = require('../assets/animations/search-to-x.json') as unknown;
const recoloredSources = new Map<string, unknown>();

function hexToRgba(color: string): [number, number, number, number] {
  const match = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return [1, 1, 1, 1];
  const value = match[1]!;
  return [
    parseInt(value.slice(0, 2), 16) / 255,
    parseInt(value.slice(2, 4), 16) / 255,
    parseInt(value.slice(4, 6), 16) / 255,
    1,
  ];
}

function recolorStrokes(value: unknown, rgba: [number, number, number, number]): unknown {
  if (Array.isArray(value)) return value.map(item => recolorStrokes(item, rgba));
  if (!value || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(record)) {
    next[key] = recolorStrokes(item, rgba);
  }
  if (record.ty === 'st') {
    const stroke = next.c as { a?: number; k?: unknown } | undefined;
    if (stroke && Array.isArray(stroke.k) && stroke.k.length === 4) {
      next.c = { ...stroke, k: [...rgba] };
    }
  }
  return next;
}

export function recoloredSearchAnimation(color: string): unknown {
  const cached = recoloredSources.get(color);
  if (cached) return cached;
  const source = recolorStrokes(SOURCE, hexToRgba(color));
  recoloredSources.set(color, source);
  return source;
}

export default React.memo(function ChatSearchLottieIcon({
  open,
  size,
  color,
}: {
  open: boolean;
  size: number;
  color: string;
}) {
  const target = open ? 1 : 0;
  const value = useStableAnimatedValue(target);
  const previousOpen = useRef(open);
  const lastProgressRef = useRef(target);
  const [progress, setProgress] = useState(target);
  const reducedMotion = useReducedMotion();
  const appActive = useMotionAppState() === 'active';
  const source = useMemo(() => recoloredSearchAnimation(color), [color]);

  useEffect(() => {
    const listener = value.addListener(({ value: next }) => {
      if (next === 0 || next === 1 || Math.abs(next - lastProgressRef.current) >= 0.033) {
        lastProgressRef.current = next;
        setProgress(next);
      }
    });
    return () => value.removeListener(listener);
  }, [value]);

  useEffect(() => {
    if (previousOpen.current === open && !reducedMotion && appActive) return undefined;
    previousOpen.current = open;
    let alive = true;
    value.stopAnimation(current => {
      if (!alive) return;
      if (reducedMotion || !appActive) {
        value.setValue(target);
        lastProgressRef.current = target;
        setProgress(target);
        return;
      }
      value.setValue(current);
      Animated.timing(value, {
        toValue: target,
        duration: Math.max(120, Math.round(600 * Math.abs(target - current))),
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (alive && finished) {
          lastProgressRef.current = target;
          setProgress(target);
        }
      });
    });
    return () => { alive = false; value.stopAnimation(); };
  }, [appActive, open, reducedMotion, target, value]);

  return (
    <LottiePlayer
      source={source}
      sourceKey={`chatSearch:${color}`}
      width={size}
      height={size}
      loop={false}
      progressValue={progress}
      fallback={open
        ? <X size={size} color={color} strokeWidth={2.1} />
        : <Search size={size} color={color} strokeWidth={2.1} />}
    />
  );
});
