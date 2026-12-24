import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => {
  type Callback = (...args: any[]) => void;
  const builder = (name: string) => {
    const callbacks: Record<string, Callback> = {};
    const result: any = { name, callbacks, config: {} };
    for (const method of ['runOnJS', 'minDistance', 'maxPointers', 'maxDistance']) {
      result[method] = (value: unknown) => { result.config[method] = value; return result; };
    }
    for (const method of ['onStart', 'onUpdate', 'onEnd', 'onFinalize', 'onBegin', 'onTouchesDown']) {
      result[method] = (callback: Callback) => { callbacks[method] = callback; return result; };
    }
    return result;
  };
  return { Gesture: {
    Pinch: () => builder('pinch'), Pan: () => builder('pan'), Tap: () => builder('tap'),
    Race: (...gestures: any[]) => ({ name: 'race', gestures }),
    Simultaneous: (...gestures: any[]) => ({ name: 'simultaneous', gestures }),
  } };
});
vi.mock('react-native-gesture-handler', () => native);
import { createPhotoViewerGestures, type PhotoGestureBridge, type PhotoTransform } from '../client/photoViewerGestures';

function fixture() {
  let transform: PhotoTransform = { scale: 1, x: 0, y: 0 };
  let session: number | null = 1;
  const bridge: PhotoGestureBridge = {
    session: () => session, viewport: () => ({ width: 400, height: 800 }),
    transform: () => transform, begin: vi.fn(),
    write: vi.fn(next => { transform = next; }), reset: vi.fn(() => { transform = { scale: 1, x: 0, y: 0 }; }),
    tap: vi.fn(), navigate: vi.fn(), close: vi.fn(),
  };
  const root = createPhotoViewerGestures(() => bridge) as any;
  const [sim, tap] = root.gestures;
  const [pinch, pan] = sim.gestures;
  const pt = (scale: number, focalX = 200, focalY = 400) => ({ scale, focalX, focalY });
  const move = (translationX: number, translationY: number, numberOfPointers = 1, velocityY = 0) => ({ translationX, translationY, numberOfPointers, velocityY });
  return { bridge, root, sim, pinch, pan, tap, pt, move, get: () => transform, session: (n: number | null) => { session = n; } };
}

describe('native fullscreen photo gesture surface', () => {
  it('uses actual native pinch and pan simultaneously with tap competing, without a parent Pressable', () => {
    const f = fixture();
    expect(f.root.name).toBe('race'); expect(f.sim.name).toBe('simultaneous');
    expect(f.pinch.name).toBe('pinch'); expect(f.pan.name).toBe('pan'); expect(f.tap.name).toBe('tap');
    expect(f.pinch.config.runOnJS).toBe(true); expect(f.pan.config.maxPointers).toBe(1);
    const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8').split('<Modal visible={!!fullImage}')[1]!.split('</Modal>')[0]!;
    const surface = screen.split('<GestureDetector gesture={fullImageGestures}>')[1]!.split('</GestureDetector>')[0]!;
    expect(screen).toContain('<GestureHandlerRootView style={{ flex: 1 }}>');
    expect(surface).toContain('<View collapsable={false}');
    expect(surface).not.toContain('FeedbackPressable');
    expect(surface).not.toContain('panHandlers');
  });
  it('pinches to the native focal point, clamps zoom and resets when zooming out', () => {
    const f = fixture(); f.pinch.callbacks.onStart(f.pt(1, 300));
    f.pinch.callbacks.onUpdate(f.pt(2, 300));
    expect(f.get()).toEqual({ scale: 2, x: -100, y: 0 });
    f.pinch.callbacks.onUpdate(f.pt(12, 300)); expect(f.get().scale).toBe(4);
    f.pinch.callbacks.onFinalize();
    f.pinch.callbacks.onStart(f.pt(1)); f.pinch.callbacks.onUpdate(f.pt(0.1));
    expect(f.get()).toEqual({ scale: 1, x: 0, y: 0 });
    f.pinch.callbacks.onFinalize(); expect(f.bridge.reset).toHaveBeenCalled();
  });
  it('normalizes a native pinch that activates with an initial non-unit scale', () => {
    const f = fixture(); f.pinch.callbacks.onStart(f.pt(1.1)); f.pinch.callbacks.onUpdate(f.pt(2.2));
    expect(f.get().scale).toBe(2);
  });
  it('never swipes or dismisses when the second finger interrupts an active one-finger pan', () => {
    const f = fixture(); f.pan.callbacks.onStart(f.move(0,0)); f.pan.callbacks.onUpdate(f.move(-80,0));
    f.pinch.callbacks.onStart(f.pt(1)); f.pinch.callbacks.onUpdate(f.pt(2));
    f.pan.callbacks.onUpdate(f.move(0,140,2)); f.pinch.callbacks.onFinalize();
    f.pan.callbacks.onUpdate(f.move(0,180,1)); f.pan.callbacks.onEnd(f.move(0,180,1,1200), true); f.pan.callbacks.onFinalize({},true);
    expect(f.get().scale).toBe(2); expect(f.bridge.close).not.toHaveBeenCalled(); expect(f.bridge.navigate).not.toHaveBeenCalled();
  });
  it('one-finger pan on a zoomed photo is bounded; normal swipe and dismiss remain available', () => {
    const f=fixture(); f.pinch.callbacks.onStart(f.pt(1)); f.pinch.callbacks.onUpdate(f.pt(2)); f.pinch.callbacks.onFinalize();
    f.pan.callbacks.onStart(f.move(0,0)); f.pan.callbacks.onUpdate(f.move(999,-999)); f.pan.callbacks.onEnd(f.move(999,-999),true);f.pan.callbacks.onFinalize({},true);
    expect(f.get()).toEqual({scale:2,x:200,y:-400}); expect(f.bridge.navigate).not.toHaveBeenCalled();
    f.bridge.reset(); f.pan.callbacks.onStart(f.move(0,0)); f.pan.callbacks.onUpdate(f.move(-90,5)); f.pan.callbacks.onEnd(f.move(-90,5),true); f.pan.callbacks.onFinalize({},true);
    expect(f.bridge.navigate).toHaveBeenCalledWith(1);
    f.pan.callbacks.onStart(f.move(0,0)); f.pan.callbacks.onEnd(f.move(0,55,1,1000),true); f.pan.callbacks.onFinalize({},true); expect(f.bridge.close).toHaveBeenCalledTimes(1);
  });
  it('ignores old gesture callbacks after photo switch and cancelled/multifinger taps', () => {
    const f=fixture(); f.pinch.callbacks.onStart(f.pt(1)); f.session(2); f.bridge.reset(); f.pinch.callbacks.onUpdate(f.pt(3)); f.pinch.callbacks.onFinalize();
    expect(f.get().scale).toBe(1);
    f.tap.callbacks.onBegin(); f.tap.callbacks.onTouchesDown({numberOfTouches:2}); f.tap.callbacks.onEnd({},true); expect(f.bridge.tap).not.toHaveBeenCalled();
    f.tap.callbacks.onBegin(); f.tap.callbacks.onEnd({},false); expect(f.bridge.tap).not.toHaveBeenCalled();
    f.tap.callbacks.onBegin(); f.tap.callbacks.onEnd({},true); expect(f.bridge.tap).toHaveBeenCalledTimes(1);
  });
});
