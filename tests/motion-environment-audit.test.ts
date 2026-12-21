import { beforeEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({
  event: undefined as undefined | ((value:boolean)=>void),
  appEvent: undefined as undefined | ((value:string)=>void),
  initial: undefined as undefined | ((value:boolean)=>void),
  current: 'active',
  reduceSubscribe: vi.fn(),
  appSubscribe: vi.fn(),
  snapshots: [] as (()=>unknown)[],
  unsubscribes: [] as (()=>void)[],
}));
vi.mock('react',()=>({useSyncExternalStore:(subscribe:(f:()=>void)=>()=>void,snapshot:()=>unknown)=>{
  state.snapshots.push(snapshot);
  state.unsubscribes.push(subscribe(()=>undefined));
  return snapshot();
}}));
vi.mock('react-native',()=>({
  AccessibilityInfo:{
    addEventListener:(_:string,fn:(value:boolean)=>void)=>{state.event=fn;state.reduceSubscribe();return{remove:()=>undefined};},
    isReduceMotionEnabled:()=>new Promise<boolean>(resolve=>{state.initial=resolve;}),
  },
  AppState:{
    get currentState(){return state.current;},
    addEventListener:(_:string,fn:(value:string)=>void)=>{state.appEvent=fn;state.appSubscribe();return{remove:()=>undefined};},
  },
}));
beforeEach(()=>{vi.resetModules();vi.clearAllMocks();state.event=undefined;state.appEvent=undefined;state.initial=undefined;state.current='active';state.snapshots=[];state.unsubscribes=[];});
it('shares native subscriptions and late startup preference cannot overwrite a fresh event',async()=>{
  const env=await import('../client/motionEnvironment');
  env.useReducedMotion();env.useReducedMotion();env.useMotionAppState();env.useMotionAppState();
  expect(state.reduceSubscribe).toHaveBeenCalledTimes(1);
  expect(state.appSubscribe).toHaveBeenCalledTimes(1);
  state.event?.(true);
  state.initial?.(false);
  await Promise.resolve();
  expect(state.snapshots[0]?.()).toBe(true);
  state.appEvent?.('background');
  expect(state.snapshots[2]?.()).toBe('background');
  state.unsubscribes.forEach(fn=>fn());
  expect(state.reduceSubscribe).toHaveBeenCalledTimes(1);
});
it('resamples app readiness on the first subscriber',async()=>{
  const env=await import('../client/motionEnvironment');
  state.current='background';
  expect(env.useMotionAppState()).toBe('background');
});
