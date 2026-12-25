import { viewerSwipeDirection } from '../shared/photoViewer';

export type PhotoTransform = { scale: number; x: number; y: number };
type Point = { x: number; y: number };
type Size = { width: number; height: number };
type Touch = { identifier: number | string; pageX: number; pageY: number; locationX: number; locationY: number };
type TouchInput = { nativeEvent: { touches: readonly Touch[]; changedTouches: readonly Touch[] } };
export type PhotoGestureDiagnostics = {
  touches: number; peakTouches: number; starts: number; moves: number; pinches: number; writes: number;
  scale: number; x: number; y: number; cancels: number;
};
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
  diagnostics?: (snapshot: PhotoGestureDiagnostics) => void;
};
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const zoomed = (scale: number) => scale > 1.01;
const bounded = (s: Size, scale: number, x: number, y: number): PhotoTransform => {
  if (!zoomed(scale)) return { scale: 1, x: 0, y: 0 };
  const lx = Math.max(0, s.width * (scale - 1) / 2);
  const ly = Math.max(0, s.height * (scale - 1) / 2);
  return { scale, x: clamp(x, -lx, lx), y: clamp(y, -ly, ly) };
};
const distance = (a: Touch, b: Touch) => Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
const focal = (a: Touch, b: Touch, size: Size): Point => ({
  x: (a.locationX + b.locationX - size.width) / 2,
  y: (a.locationY + b.locationY - size.height) / 2,
});
const valid = (touch: Touch) => Number.isFinite(touch.pageX) && Number.isFinite(touch.pageY);
type Sequence = {
  session: number; first: Touch; base: PhotoTransform; startedAt: number;
  moved: boolean; multi: boolean; pinch: null | {
    ids: [Touch['identifier'], Touch['identifier']]; distance: number; focal: Point; base: PhotoTransform;
  };
};

// One responder-owned, untransformed surface; descendants never take touches.
// All updates go directly to existing Animated values. No per-move React state.
export function createPhotoViewerGestures(bridge: () => PhotoGestureBridge) {
  let sequence: Sequence | null = null;
  let diagnostic: PhotoGestureDiagnostics | null = null;
  let diagnosticTimer: ReturnType<typeof setTimeout> | null = null;
  let lastReport = 0;
  const report = () => {
    if (!diagnostic || diagnosticTimer !== null) return;
    const elapsed = Date.now() - lastReport;
    const emit = () => {
      diagnosticTimer = null;
      if (!diagnostic) return;
      lastReport = Date.now();
      bridge().diagnostics?.({ ...diagnostic, ...bridge().transform() });
    };
    if (elapsed >= 250) emit();
    else diagnosticTimer = setTimeout(emit, 250 - Math.max(0, elapsed));
  };
  const setDiagnostics = (enabled: boolean) => {
    if (diagnosticTimer !== null) clearTimeout(diagnosticTimer);
    diagnosticTimer = null;
    diagnostic = enabled ? { touches: 0, peakTouches: 0, starts: 0, moves: 0, pinches: 0, writes: 0, ...bridge().transform(), cancels: 0 } : null;
    lastReport = 0;
    report();
  };
  const current = (session: number) => bridge().session() === session;
  const write = (next: PhotoTransform) => {
    bridge().write(next);
    if (diagnostic) { diagnostic.writes++; Object.assign(diagnostic, next); }
  };
  const beginPinch = (s: Sequence, touches: readonly Touch[]) => {
    s.multi = true;
    if (s.pinch || touches.length < 2) return;
    const a = touches[0]!, b = touches[1]!;
    const d = distance(a, b);
    if (!valid(a) || !valid(b) || !Number.isFinite(d) || d < 1) return;
    const origin = focal(a, b, bridge().viewport());
    if (!Number.isFinite(origin.x) || !Number.isFinite(origin.y)) return;
    const api = bridge();
    api.begin();
    const t = api.transform();
    const base = bounded(api.viewport(), t.scale, t.x, t.y);
    write(base);
    s.pinch = { ids: [a.identifier, b.identifier], distance: d, focal: origin, base };
    if (diagnostic) diagnostic.pinches++;
  };
  const delta = (s: Sequence, touch: Touch) => ({ x: touch.pageX - s.first.pageX, y: touch.pageY - s.first.pageY });
  const updateOne = (s: Sequence, touch: Touch) => {
    if (!valid(touch)) return;
    const { x, y } = delta(s, touch);
    const api = bridge();
    if (!s.moved && Math.hypot(x, y) < 8) return;
    if (!s.moved) { s.moved = true; api.begin(); }
    if (zoomed(s.base.scale)) write(bounded(api.viewport(), s.base.scale, s.base.x + x, s.base.y + y));
    else if (Math.abs(x) > Math.abs(y)) write({ scale: 1, x, y: 0 });
    else write({ scale: 1, x: 0, y: Math.max(0, y) });
  };
  const updatePinch = (s: Sequence, touches: readonly Touch[]) => {
    if (!s.pinch) { beginPinch(s, touches); return; }
    const p = s.pinch;
    const a = touches.find(t => t.identifier === p.ids[0]), b = touches.find(t => t.identifier === p.ids[1]);
    if (!a || !b) return; // Don't replace a lifted finger or jump to a new pair.
    const size = bridge().viewport();
    const d = distance(a, b);
    const point = focal(a, b, size);
    if (!Number.isFinite(d) || d <= 0 || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    const scale = clamp(p.base.scale * d / p.distance, 1, 4);
    const ratio = scale / p.base.scale;
    write(bounded(size, scale,
      point.x - (p.focal.x - p.base.x) * ratio,
      point.y - (p.focal.y - p.base.y) * ratio));
  };
  const record = (count: number, kind: 'starts' | 'moves' | 'cancels' | null) => {
    if (!diagnostic) return;
    diagnostic.touches = count;
    diagnostic.peakTouches = Math.max(diagnostic.peakTouches, count);
    if (kind) diagnostic[kind]++;
    report();
  };
  const start = (session: number, event: TouchInput) => {
    if (!current(session)) return;
    const { touches } = event.nativeEvent;
    if (!touches.length) return;
    if (!sequence || sequence.session !== session) {
      const first = touches[0]!;
      if (!valid(first)) return;
      sequence = { session, first: { identifier: first.identifier, pageX: first.pageX, pageY: first.pageY, locationX: first.locationX, locationY: first.locationY }, base: bridge().transform(), startedAt: Date.now(), moved: false, multi: false, pinch: null };
    }
    if (touches.length > 1) beginPinch(sequence, touches);
    record(touches.length, 'starts');
  };
  const move = (session: number, event: TouchInput) => {
    const s = sequence;
    if (!s || s.session !== session || !current(session)) return;
    const { touches } = event.nativeEvent;
    if (touches.length > 1) updatePinch(s, touches);
    else if (!s.multi && touches[0]?.identifier === s.first.identifier) updateOne(s, touches[0]);
    record(touches.length, 'moves');
  };
  const end = (session: number, event: TouchInput) => {
    const s = sequence;
    if (!s || s.session !== session || !current(session)) return;
    const { touches, changedTouches } = event.nativeEvent;
    if (touches.length) {
      if (s.multi || touches.length > 1) s.multi = true;
      record(touches.length, null);
      return;
    }
    sequence = null;
    const api = bridge();
    if (s.multi) {
      if (!zoomed(api.transform().scale)) api.reset();
    } else {
      const touch = changedTouches.find(t => t.identifier === s.first.identifier);
      if (touch && valid(touch)) {
        const { x, y } = delta(s, touch);
        updateOne(s, touch);
        if (s.moved && !zoomed(s.base.scale)) {
          const velocityY = y * 1000 / Math.max(1, Date.now() - s.startedAt);
          if (y > Math.abs(x) * 1.4 && (y > 110 || (y > 40 && velocityY > 900))) api.close();
          else { api.reset(); const direction = viewerSwipeDirection(x, y); if (direction) api.navigate(direction); }
        } else if (!s.moved) api.tap();
      } else if (!zoomed(api.transform().scale)) api.reset();
    }
    record(0, null);
  };
  const cancel = (session: number) => {
    if (sequence?.session !== session || !current(session)) return;
    sequence = null;
    if (!zoomed(bridge().transform().scale)) bridge().reset();
    record(0, 'cancels');
  };
  // A different native viewport invalidates the old gesture's focal
  // points and pan bounds. Keep the zoom, but re-clamp its translation.
  const resize = (session: number) => {
    if (!current(session)) return;
    sequence = null;
    const api = bridge();
    api.begin();
    const t = api.transform();
    write(bounded(api.viewport(), t.scale, t.x, t.y));
    record(0, 'cancels');
  };
  const clear = () => { sequence = null; setDiagnostics(false); };
  return { start, move, end, cancel, resize, clear, setDiagnostics };
}
