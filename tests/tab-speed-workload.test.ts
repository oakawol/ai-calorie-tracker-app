import {readFileSync} from 'node:fs';
import {describe, expect, it, vi} from 'vitest';
import {createTabModuleCache} from '../shared/tabModuleCache';
import {createTabRevealQueue} from '../shared/tabRevealQueue';
import {transpileModule, ModuleKind, ScriptTarget} from 'typescript';

const layout=readFileSync('app/(tabs)/_layout.tsx','utf8');
const root=readFileSync('app/_layout.tsx','utf8');
const deferred=readFileSync('client/Deferred.tsx','utf8');
const battery=readFileSync('client/LottiePlayer.tsx','utf8');
describe('module-only tab prewarming',()=>{
  it('does not evaluate any screen until explicitly loaded, and never repeats an evaluated module',()=>{
    const loader=vi.fn((name:string)=>({name}));
    const cache=createTabModuleCache(loader);
    expect(loader).not.toHaveBeenCalled();
    expect(cache.loaded('log')).toBe(false);
    const log=cache.load('log');
    expect(cache.load('log')).toBe(log);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(cache.loaded('progress')).toBe(false);
    cache.load('progress'); cache.load('progress');
    expect(loader).toHaveBeenCalledTimes(2);
  });
  it('does not cache a failed optional module evaluation',()=>{
    const loader=vi.fn().mockImplementationOnce(()=>{throw new Error('warm failed');}).mockReturnValue('screen');
    const cache=createTabModuleCache<string,string>(loader);
    expect(()=>cache.load('log')).toThrow();
    expect(cache.loaded('log')).toBe(false);
    expect(cache.load('log')).toBe('screen');
  });
  it('actual route module and getter evaluate exactly one requested module, and mounting is the only render',()=>{
    const moduleJs=transpileModule(readFileSync('client/tabModules.ts','utf8'), {
      compilerOptions:{module:ModuleKind.CommonJS,target:ScriptTarget.ES2022},
    }).outputText;
    const evals:string[]=[];const renders:string[]=[];
    const exports:Record<string,any>={};
    const requireFn=(name:string)=>{
      if(name==='../shared/tabModuleCache') return {createTabModuleCache};
      if(name.startsWith('./screens/')) {
        evals.push(name);
        return {default:()=>{renders.push(name);return name;}};
      }
      throw new Error(name);
    };
    new Function('require','exports',moduleJs)(requireFn,exports);
    const logRoute=transpileModule(readFileSync('app/(tabs)/log.tsx','utf8'),{
      compilerOptions:{module:ModuleKind.CommonJS,target:ScriptTarget.ES2022,jsx:2,esModuleInterop:true}
    }).outputText;
    const routeExports:Record<string,any>={};
    const fakeReact={createElement:(Component:()=>unknown)=>Component()};
    new Function('require','exports',logRoute)((name:string)=>{
      if(name==='react')return fakeReact;
      if(name==='../../client/tabModules')return exports;
      throw new Error(name);
    },routeExports);
    expect(evals).toEqual([]);expect(renders).toEqual([]);
    expect(exports.nextWarmTab('/')).toBe('log');
    exports.loadTabScreen('log');
    expect(evals).toEqual(['./screens/LogScreen']);expect(renders).toEqual([]);
    expect(exports.nextWarmTab('/')).toBeNull();
    expect(exports.nextWarmTab('/log')).toBe('progress');
    routeExports.default();routeExports.default();
    expect(evals).toEqual(['./screens/LogScreen']);
    expect(renders).toEqual(['./screens/LogScreen','./screens/LogScreen']);
    expect(exports.nextWarmTab('/chat')).toBeNull();
    expect(exports.nextWarmTab('/profile')).toBeNull();
  });
  it('starts warming only after the actual root splash/ready idle signal, and skips unknown or low-power states',()=>{
    expect(root).toContain('if (!splashDone || !ready || bridgesReady) return');
    expect(root).toContain('<StartupWarmContext.Provider value={bridgesReady}>');
    expect(layout).toContain('if (!startupWarmReady || lowPower !== false || !n.ready || !n.profile.onboardingCompleted) return');
    expect(layout).toContain('return enqueueIdleWork(async () =>');
    expect(layout).toContain('if (intent && warmIntent.current === intent && !tabScreenLoaded(target)) loadTabScreen(target)');
    expect(layout).toContain('[cleanPath, startupWarmReady, lowPower, n.ready, n.profile.onboardingCompleted, owner]');
    expect(layout).toContain('detachInactiveScreens={false}');
    expect(layout).toContain('freezeOnBlur: false');
    expect(layout).not.toContain('router.prefetch');
    expect(battery).toContain('let lowPower: boolean | null = null');
    expect(battery).toContain('active && appActive && !reducedMotion');
  });
});

function frameFixture() {
  let id=0;
  const frames=new Map<number,()=>void>();
  const request=vi.fn((callback:()=>void)=>{const key=++id;frames.set(key,callback);return key;});
  const cancel=vi.fn((key:number)=>{frames.delete(key);});
  const advance=()=>{const batch=[...frames.values()];frames.clear();batch.forEach(callback=>callback());};
  return {frames,request,cancel,advance,enqueue:createTabRevealQueue(request,cancel)};
}
describe('deferred tab reveal budget',()=>{
  it('reveals at most one section per frame instead of all three together',()=>{
    const f=frameFixture(), reveals:string[]=[];
    for(const name of ['micronutrients','meals','below-fold']) f.enqueue(()=>reveals.push(name));
    expect(f.frames.size).toBe(1);
    f.advance();expect(reveals).toEqual(['micronutrients']);
    f.advance();expect(reveals).toEqual(['micronutrients','meals']);
    f.advance();expect(reveals).toEqual(['micronutrients','meals','below-fold']);
    expect(f.frames.size).toBe(0);
  });
  it('rapid tab switch cancels hidden mounts and leaves only focused work',()=>{
    const f=frameFixture(),reveal=vi.fn(),focused=vi.fn();
    const cancelA=f.enqueue(reveal),cancelB=f.enqueue(reveal);
    cancelA();cancelB();
    expect(f.frames.size).toBe(0);expect(f.cancel).toHaveBeenCalledTimes(1);
    f.enqueue(focused);
    f.advance();
    expect(reveal).not.toHaveBeenCalled();expect(focused).toHaveBeenCalledTimes(1);
  });
  it('guards queued reveals while backgrounded and stops pending subscriptions after mount',()=>{
    expect(deferred).toContain('useFocusEffect(useCallback');
    expect(deferred).toContain("appState === 'background' || appState === 'inactive'");
    expect(deferred).toContain("AppState.currentState === 'background' || AppState.currentState === 'inactive'");
    expect(deferred).toContain('cancelQueued?.()');
    expect(deferred).toContain('if (shown) return <>{children}</>');
    expect(deferred).not.toContain('delayMs');
  });
  it('keeps visible animation timing and removes per-enter asynchronous native preference lookup',()=>{
    expect(layout).not.toContain('AccessibilityInfo.isReduceMotionEnabled');
    expect(layout).toContain('chatChromeDurationMs(true, reducedMotionRef.current)');
    expect(layout).toContain('if (duration === 0) immersiveAnim.setValue(1)');
    expect(layout).toContain('useNativeDriver: true');
    expect(layout).toContain('immersiveAnim.stopAnimation(); unsubscribe()');
  });
});
