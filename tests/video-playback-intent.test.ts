import {readFileSync} from 'node:fs';
import {transpileModule,ScriptTarget} from 'typescript';
import {describe,expect,it,vi} from 'vitest';
const source=readFileSync('client/RoomVideoModal.tsx','utf8');
const extract=(startText:string,endText:string,env:Record<string,unknown>,name:string)=>{
  const a=source.indexOf(startText),b=source.indexOf(endText,a);
  const js=transpileModule(source.slice(a,b),{compilerOptions:{target:ScriptTarget.ES2022}}).outputText;
  return new Function(...Object.keys(env),`${js};return ${name};`)(...Object.values(env));
};
function fixture(){
  const listeners=new Map<string,(event:unknown)=>void>();
  const player={duration:60,currentTime:0,playbackRate:1,
    play:vi.fn(),pause:vi.fn(),replaceAsync:vi.fn(async(_source:unknown):Promise<void>=>undefined),
    addListener:(name:string,fn:(event:unknown)=>void)=>{listeners.set(name,fn);return {remove:vi.fn()};},
  };
  const env={
    player,playingRef:{current:true},setPlaying:vi.fn(),setStatus:vi.fn(),setDuration:vi.fn(),
    setCurrentTime:vi.fn(),setBufferedPosition:vi.fn(),scrubbingRef:{current:false},
    durationFallbackSeconds:60,duration:60,speedRef:{current:1},showFlash:vi.fn(),
    hapticStrongSelection:vi.fn(),useCallback:(fn:unknown)=>fn,useEffect:(fn:()=>unknown)=>fn(),
    AppState:{addEventListener:(_name:string,fn:(event:unknown)=>void)=>{listeners.set('appState',fn);return {remove:vi.fn()};}},
    playerLifecycleRef:{current:1},retryingRef:{current:false},source:{uri:'file://video'},
    onRetrySource:async()=>({uri:'file://retry'}),
  };
  const toggle=extract('  useEffect(() => {\n    const subscriptions =','  const cycleSpeed',env,'togglePlayback');
  const retry=extract('  const retryPlayback =','  const shownTime',env,'retryPlayback');
  return {env,toggle,retry,emit:(name:string,value:unknown)=>listeners.get(name)?.(value)};
}
describe('video playback user intent during native buffering',()=>{
  it('native false while buffering cannot swallow the pause tap or reverse rapid taps',()=>{
    const {env,emit,toggle}=fixture();
    emit('playingChange',{isPlaying:false});
    emit('statusChange',{status:'loading'});
    expect(env.playingRef.current).toBe(true);
    toggle();
    expect(env.player.pause).toHaveBeenCalledTimes(1);
    expect(env.playingRef.current).toBe(false);
    // A repeated stale native event cannot override the requested pause.
    emit('playingChange',{isPlaying:true});
    toggle();
    expect(env.player.play).toHaveBeenCalledTimes(1);
    expect(env.playingRef.current).toBe(true);
    emit('playToEnd',{});
    expect(env.playingRef.current).toBe(false);
    expect(source).toContain("accessibilityLabel={playing ? 'Pause video' : 'Play video'}");
  });
  it('background pause becomes an immediately actionable play button on foreground',()=>{
    const {env,emit,toggle}=fixture();
    emit('appState','background');
    expect(env.playingRef.current).toBe(false);
    expect(env.player.pause).toHaveBeenCalledTimes(1);
    emit('appState','active');
    toggle();
    expect(env.player.play).toHaveBeenCalledTimes(1);
    expect(env.playingRef.current).toBe(true);
  });
  it('pause during retry prevents autoplay after the asynchronous source replacement',async()=>{
    const {env,retry,toggle,emit}=fixture();
    let resolve!:()=>void;
    env.player.replaceAsync.mockImplementationOnce(()=>new Promise<void>(done=>{resolve=done;}));
    emit('statusChange',{status:'error'});
    expect(env.playingRef.current).toBe(false);
    retry();
    await vi.waitFor(()=>expect(env.player.replaceAsync).toHaveBeenCalledTimes(1));
    toggle();
    expect(env.playingRef.current).toBe(false);
    resolve();
    await vi.waitFor(()=>expect(env.retryingRef.current).toBe(false));
    expect(env.player.play).not.toHaveBeenCalled();
    expect(env.player.pause).toHaveBeenCalled();
  });
});
