import { useRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { hapticScrollEdge } from './haptics';

export type ScrollEdgeState = { topArmed: boolean; bottomArmed: boolean; lastAt: number; lastStrength: number };
export function scrollEdgeStrength(offset: number, viewport: number, content: number): { edge: 'top' | 'bottom' | null; overscroll: number; atEdge: boolean } {
  const max = Math.max(0, content - viewport);
  if (offset < 0) return { edge: 'top', overscroll: -offset, atEdge: true };
  if (offset > max) return { edge: 'bottom', overscroll: offset - max, atEdge: true };
  return { edge: offset <= 2 ? 'top' : offset >= max - 2 ? 'bottom' : null, overscroll: 0, atEdge: offset <= 2 || offset >= max - 2 };
}
export function useScrollEdgeHaptics(onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void) {
  const state = useRef<ScrollEdgeState>({ topArmed: false, bottomArmed: true, lastAt: 0, lastStrength: 0 });
  return (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    onScroll?.(event);
    const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
    const result = scrollEdgeStrength(contentOffset.y, layoutMeasurement.height, contentSize.height);
    const now = Date.now();
    if (!result.atEdge) { state.current.topArmed = true; state.current.bottomArmed = true; state.current.lastStrength = 0; return; }
    const armed = result.edge === 'top' ? state.current.topArmed : state.current.bottomArmed;
    const strength = result.overscroll > 90 ? 3 : result.overscroll > 38 ? 2 : result.overscroll > 8 ? 1 : 0;
    if ((armed || strength > state.current.lastStrength) && now - state.current.lastAt > 260) {
      state.current.lastAt = now; state.current.lastStrength = strength;
      if (result.edge === 'top') state.current.topArmed = false; else state.current.bottomArmed = false;
      void hapticScrollEdge(strength);
    }
  };
}
