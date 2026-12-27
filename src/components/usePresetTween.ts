import { useCallback, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../../client/motionEnvironment';

// Presets are real selections on press. Only their presentation can lag behind.
export function usePresetTween(value: number, scope: string, duration: number) {
  const reduced = useReducedMotion();
  const [visual, setVisual] = useState<{ at: number; target: number; scope: string } | null>(null);
  const frame = useRef<number | null>(null);
  const stop = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);
  const interrupt = useCallback(() => { stop(); setVisual(null); }, [stop]);
  const visualScope = visual?.scope;
  const visualTarget = visual?.target;
  const display = !reduced && visual?.scope === scope && visual.target === value ? visual.at : value;
  useEffect(() => stop, [stop]);
  useEffect(() => {
    if (visualTarget !== undefined && (reduced || visualScope !== scope || visualTarget !== value)) interrupt();
  }, [interrupt, reduced, scope, value, visualScope, visualTarget]);
  const start = (target: number) => {
    stop();
    if (reduced || display === target) { setVisual(null); return; }
    const from = display;
    let firstFrame: number | null = null;
    setVisual({ at: from, target, scope });
    const tick = (timestamp: number) => {
      // Frame timestamps are monotonic; the user/network can reset device wall time.
      firstFrame ??= timestamp;
      const progress = Math.max(0, Math.min(1, (timestamp - firstFrame) / duration));
      if (progress === 1) {
        frame.current = null;
        setVisual(null);
      } else {
        setVisual({ at: from + (target - from) * (1 - Math.pow(1 - progress, 3)), target, scope });
        frame.current = requestAnimationFrame(tick);
      }
    };
    frame.current = requestAnimationFrame(tick);
  };
  return { display, start, interrupt };
}
