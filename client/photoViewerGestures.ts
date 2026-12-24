import { Gesture } from 'react-native-gesture-handler';
import { viewerSwipeDirection } from '../shared/photoViewer';

export type PhotoTransform = { scale: number; x: number; y: number };
type Point = { x: number; y: number };
type Size = { width: number; height: number };
export type PhotoGestureBridge = {
  session: () => number | null;
  viewport: () => Size;
  transform: () => PhotoTransform;
  begin: () => void;
  write: (next: PhotoTransform) => void;
  reset: () => void;
  tap: () => void;
  navigate: (direction: 1 | -1) => void;
  close: () => void;
};
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const zoomed = (scale: number) => scale > 1.01;
const bounded = (s: Size, scale: number, x: number, y: number): PhotoTransform => {
  if (!zoomed(scale)) return { scale: 1, x: 0, y: 0 };
  const lx = Math.max(0, s.width * (scale - 1) / 2);
  const ly = Math.max(0, s.height * (scale - 1) / 2);
  return { scale, x: clamp(x, -lx, lx), y: clamp(y, -ly, ly) };
};

// The native recognizers share one non-transformed surface. A parent RN
// Pressable previously competed for the JS responder and could swallow pinch.
// Callbacks run on JS because the existing viewer uses RN Animated values;
// no React state update, re-render or animation object is allocated per move.
export function createPhotoViewerGestures(bridge: () => PhotoGestureBridge) {
  let pinch: { session: number; base: PhotoTransform; focal: Point; nativeScale: number } | null = null;
  let pan: { session: number; base: PhotoTransform; interrupted: boolean } | null = null;
  let multiTap = false;
  const current = (session: number) => bridge().session() === session;
  const pinchGesture = Gesture.Pinch().runOnJS(true)
    .onStart(event => {
      const b = bridge(); const session = b.session();
      if (session === null) return;
      if (pan) pan.interrupted = true;
      b.begin();
      const previous = b.transform();
      const base = bounded(b.viewport(), previous.scale, previous.x, previous.y);
      b.write(base);
      const size = b.viewport();
      pinch = { session, base, focal: { x: event.focalX - size.width / 2, y: event.focalY - size.height / 2 }, nativeScale: event.scale > 0 ? event.scale : 1 };
    })
    .onUpdate(event => {
      if (!pinch || !current(pinch.session) || !Number.isFinite(event.scale) || event.scale <= 0) return;
      const b = bridge(); const size = b.viewport();
      const scale = clamp(pinch.base.scale * event.scale / pinch.nativeScale, 1, 4);
      const ratio = scale / pinch.base.scale;
      const fx = event.focalX - size.width / 2;
      const fy = event.focalY - size.height / 2;
      if (!Number.isFinite(fx) || !Number.isFinite(fy)) return;
      b.write(bounded(size, scale,
        fx - (pinch.focal.x - pinch.base.x) * ratio,
        fy - (pinch.focal.y - pinch.base.y) * ratio));
    })
    .onFinalize(() => {
      const finished = pinch; pinch = null;
      if (finished && current(finished.session) && !zoomed(bridge().transform().scale)) bridge().reset();
    });

  const panGesture = Gesture.Pan().runOnJS(true).minDistance(12).maxPointers(1)
    .onStart(event => {
      const b = bridge(); const session = b.session();
      if (session === null) return;
      const interrupted = !!pinch || event.numberOfPointers > 1;
      pan = { session, base: b.transform(), interrupted };
      if (!interrupted) b.begin();
    })
    .onUpdate(event => {
      if (!pan || !current(pan.session)) return;
      if (pinch || event.numberOfPointers > 1) pan.interrupted = true;
      if (pan.interrupted) return;
      const b = bridge(); const { translationX: x, translationY: y } = event;
      if (zoomed(pan.base.scale)) {
        b.write(bounded(b.viewport(), pan.base.scale, pan.base.x + x, pan.base.y + y));
      } else if (Math.abs(x) > Math.abs(y)) b.write({ scale: 1, x, y: 0 });
      else if (y > 0) b.write({ scale: 1, x: 0, y });
      else b.write({ scale: 1, x: 0, y: 0 });
    })
    .onEnd((event, success) => {
      if (!success || !pan || !current(pan.session) || pan.interrupted || pinch) return;
      const b = bridge();
      if (zoomed(b.transform().scale)) return;
      const { translationX: x, translationY: y, velocityY } = event;
      if (y > Math.abs(x) * 1.4 && (y > 110 || (y > 40 && velocityY > 900))) { b.close(); return; }
      b.reset();
      const direction = viewerSwipeDirection(x, y);
      if (direction) b.navigate(direction);
    })
    .onFinalize((_event, success) => {
      const finished = pan; pan = null;
      if (!success && finished && current(finished.session) && !finished.interrupted && !pinch && !zoomed(bridge().transform().scale)) bridge().reset();
    });

  const tapGesture = Gesture.Tap().runOnJS(true).maxDistance(8)
    .onBegin(() => { multiTap = false; })
    .onTouchesDown(event => { if (event.numberOfTouches > 1) multiTap = true; })
    .onEnd((_event, success) => { if (success && !multiTap && bridge().session() !== null) bridge().tap(); });
  return Gesture.Race(Gesture.Simultaneous(pinchGesture, panGesture), tapGesture);
}
