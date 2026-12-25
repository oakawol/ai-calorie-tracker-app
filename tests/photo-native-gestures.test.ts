import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPhotoViewerGestures, type PhotoGestureBridge, type PhotoTransform } from '../client/photoViewerGestures';

const pt = (identifier: number, x: number, y = 400) => ({ identifier, pageX: x + 10, pageY: y + 30, locationX: x, locationY: y });
type Touch = ReturnType<typeof pt>;
function fixture() {
  let transform: PhotoTransform = { scale: 1, x: 0, y: 0 };
  let session: number | null = 1;
  let viewport={width:400,height:800};
  let taps = 0;
  const bridge: PhotoGestureBridge = {
    session: () => session, viewport: () => viewport,
    transform: () => transform, begin: vi.fn(),
    write: vi.fn(next => { transform = next; }), reset: vi.fn(() => { transform = { scale: 1, x: 0, y: 0 }; }),
    tap: vi.fn(() => { if (++taps === 2) transform = { scale: 2.5, x: 0, y: 0 }; }),
    navigate: vi.fn(), close: vi.fn(), diagnostics: vi.fn(),
  };
  const controller = createPhotoViewerGestures(() => bridge);
  const event = (touches: Touch[], changedTouches = touches) => ({ nativeEvent: { touches, changedTouches } });
  return { bridge, controller, resize:(width:number,height:number)=>{viewport={width,height};controller.resize(1);}, get: () => transform, session: (n: number | null) => { session = n; },
    start: (...touches: Touch[]) => controller.start(1,event(touches)),
    move: (...touches: Touch[]) => controller.move(1,event(touches)),
    end: (remaining: Touch[], ...changed: Touch[]) => controller.end(1,event(remaining,changed)),
    event,
  };
}
afterEach(() => vi.useRealTimers());
describe('responder-owned fullscreen photo touch surface', () => {
  it('wires raw touch events to the untransformed surface, with no competing parent recognizer', () => {
    const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8').split('<Modal visible={!!fullImage}')[1]!.split('</Modal>')[0]!;
    const surface = screen.split('<View key={renderedFullImageRequest}')[1]!.split('          </View>')[0]!;
    expect(screen).not.toContain('GestureDetector');
    expect(screen).not.toContain('GestureHandlerRootView');
    expect(surface).toContain('onStartShouldSetResponder={() => true}');
    for (const handler of ['onTouchStart','onTouchMove','onTouchEnd','onTouchCancel','onResponderTerminate']) expect(surface).toContain(handler);
    expect(surface).not.toContain('FeedbackPressable');
    expect(surface).toContain('<Animated.View pointerEvents="none"');
    expect(screen).toContain('Long press to toggle touch diagnostics');
  });
  it('preserves two taps and uses current 2.5x transform for one-finger pan', () => {
    const f = fixture(); f.start(pt(1,200)); f.end([],pt(1,200)); f.start(pt(1,200)); f.end([],pt(1,200));
    expect(f.bridge.tap).toHaveBeenCalledTimes(2);
    expect(f.bridge.begin).not.toHaveBeenCalled();
    f.start(pt(1,200)); f.move(pt(1,240,460)); f.end([],pt(1,240,460));
    expect(f.get()).toEqual({ scale: 2.5, x: 40, y: 60 });
    f.start(pt(2,200)); f.move(pt(2,999,-999)); f.end([],pt(2,999,-999));
    expect(f.get()).toEqual({scale:2.5,x:300,y:-600});
    expect(f.bridge.navigate).not.toHaveBeenCalled();
  });
  it('pins focal point even on shifted surface, matches stable IDs and clamps scale', () => {
    const f = fixture(); f.start(pt(1,275)); f.start(pt(1,275),pt(2,325));
    f.move(pt(2,350),pt(1,250));
    expect(f.get()).toEqual({ scale: 2, x: -100, y: 0 });
    f.move(pt(1,0),pt(2,600)); expect(f.get().scale).toBe(4);
    f.move(pt(1,299),pt(2,301)); expect(f.get()).toEqual({ scale: 1, x: 0, y: 0 });
    f.end([],pt(1,299),pt(2,301)); expect(f.bridge.reset).toHaveBeenCalled();
  });
  it('transitions pan into pinch and ignores remaining single finger and replacement pair', () => {
    const f = fixture(); f.start(pt(1,200)); f.move(pt(1,120));
    f.start(pt(1,120),pt(2,220)); f.move(pt(1,70),pt(2,270));
    const zoom = f.get(); expect(zoom.scale).toBe(2);
    f.end([pt(1,70)],pt(2,270)); f.move(pt(1,70,600));
    f.start(pt(1,70,600),pt(3,120)); f.move(pt(1,40,700),pt(3,300));
    f.end([],pt(1,40,700),pt(3,300));
    expect(f.get()).toEqual(zoom); expect(f.bridge.navigate).not.toHaveBeenCalled(); expect(f.bridge.close).not.toHaveBeenCalled(); expect(f.bridge.tap).not.toHaveBeenCalled();
  });
  it('navigates album once and dismisses an unzoomed photo with downward swipe', () => {
    const f = fixture(); f.start(pt(1,200)); f.move(pt(1,110)); f.end([],pt(1,105));
    expect(f.bridge.navigate).toHaveBeenCalledExactlyOnceWith(1);
    f.end([],pt(1,105)); expect(f.bridge.navigate).toHaveBeenCalledTimes(1);
    f.start(pt(2,200)); f.move(pt(2,200,530)); f.end([],pt(2,200,530));
    expect(f.bridge.close).toHaveBeenCalledTimes(1);
  });
  it('cancels without any swipe/tap, drops late events for an old session', () => {
    const f = fixture(); f.start(pt(1,200)); f.move(pt(1,100)); f.controller.cancel(1); f.end([],pt(1,100));
    expect(f.get()).toEqual({scale:1,x:0,y:0}); expect(f.bridge.navigate).not.toHaveBeenCalled();
    f.start(pt(2,200)); f.session(2); f.bridge.reset();
    f.move(pt(2,1)); f.end([],pt(2,1)); f.controller.cancel(1);
    expect(f.get().scale).toBe(1); expect(f.bridge.tap).not.toHaveBeenCalled();
    f.controller.start(2,f.event([pt(3,200)]));
    f.controller.end(2,f.event([], [pt(3,200)]));
    expect(f.bridge.tap).toHaveBeenCalledTimes(1);
  });
  it('clamps pan on a smaller rotated viewport and drops the interrupted gesture',()=>{
    const f=fixture();f.bridge.write({scale:4,x:0,y:1200});
    f.start(pt(1,200));f.resize(800,400);
    expect(f.get()).toEqual({scale:4,x:0,y:600});
    f.move(pt(1,200,0));f.end([],pt(1,200,0));
    expect(f.get()).toEqual({scale:4,x:0,y:600});expect(f.bridge.tap).not.toHaveBeenCalled();
    f.start(pt(2,200));f.move(pt(2,200,300));f.end([],pt(2,200,300));
    expect(f.get()).toEqual({scale:4,x:0,y:500});
    f.session(2);f.resize(400,800);expect(f.get()).toEqual({scale:4,x:0,y:500});
  });
  it('diagnostics are opt-in, throttled with trailing snapshot, and reset on clear', () => {
    vi.useFakeTimers(); vi.setSystemTime(1000);
    const f = fixture(); f.start(pt(1,200)); f.move(pt(1,100)); f.end([],pt(1,100));
    expect(f.bridge.diagnostics).not.toHaveBeenCalled();
    f.controller.setDiagnostics(true); expect(f.bridge.diagnostics).toHaveBeenCalledTimes(1);
    f.start(pt(1,200)); f.start(pt(1,200),pt(2,250)); f.move(pt(1,175),pt(2,275));
    f.move(pt(1,150),pt(2,300)); f.end([],pt(1,150),pt(2,300));
    expect(f.bridge.diagnostics).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(250);
    expect(f.bridge.diagnostics).toHaveBeenCalledTimes(2);
    expect(f.bridge.diagnostics).toHaveBeenLastCalledWith(expect.objectContaining({touches:0,peakTouches:2,pinches:1,moves:2,scale:3,writes:3}));
    f.start(pt(3,200)); f.controller.clear(); vi.advanceTimersByTime(300);
    expect(f.bridge.diagnostics).toHaveBeenCalledTimes(2);
  });
});
