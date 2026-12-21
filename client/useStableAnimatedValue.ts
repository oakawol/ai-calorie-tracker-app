import { useRef } from 'react';
import { Animated } from 'react-native';

/** Allocate once per mount; eager Animated.Value construction in useRef
 * otherwise creates throwaway nodes on every chat or composer render. */
export function useStableAnimatedValue(initialValue: number): Animated.Value {
  const ref = useRef<Animated.Value | null>(null);
  if (ref.current === null) ref.current = new Animated.Value(initialValue);
  return ref.current;
}
