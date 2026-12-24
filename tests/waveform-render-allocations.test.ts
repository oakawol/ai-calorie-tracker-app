import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { transpileModule, ScriptTarget } from 'typescript';

describe('voice playback waveform render allocations',()=>{
  it('reuses interpolation nodes and responder through 100 progress renders',()=>{
    const source=readFileSync('client/WaveformScrub.tsx','utf8');
    const a=source.indexOf('  const clamped =');
    const b=source.indexOf('\n  useEffect(',a);
    const c=source.indexOf('  const pan = useMemo',b);
    const d=source.indexOf('\n\n  return (',c);
    const js=transpileModule(source.slice(a,b)+'\n'+source.slice(c,d),{compilerOptions:{target:ScriptTarget.ES2022}}).outputText;
    const pulse={interpolate:vi.fn((value:unknown)=>value)};
    const PanResponder={create:vi.fn((value:unknown)=>value)};
    const bars=Array.from({length:28},(_,i)=>i/28);
    const widthRef={current:10},onSeekRef={current:vi.fn()};
    let index=0;
    const cache:{deps:unknown[];value:unknown}[]=[];
    const useMemo=(factory:()=>unknown,deps:unknown[])=>{
      const i=index++;
      if(!cache[i]||deps.some((dep,j)=>!Object.is(dep,cache[i]!.deps[j]))) cache[i]={deps,value:factory()};
      return cache[i]!.value;
    };
    const render=new Function('progress','bars','pulse','useMemo','PanResponder','widthRef','onSeekRef',`${js};return {geometry,playedCount,pan};`);
    let previous:{geometry:unknown;playedCount:number;pan:unknown}|undefined;
    for(let i=0;i<100;i++){
      index=0;
      const result=render(i/100,bars,pulse,useMemo,PanResponder,widthRef,onSeekRef);
      if(previous){expect(result.geometry).toBe(previous.geometry);expect(result.pan).toBe(previous.pan);}
      expect(result.playedCount).toBe(Math.round(i/100*bars.length));
      previous=result;
    }
    expect(pulse.interpolate).toHaveBeenCalledTimes(28); // before: 2800
    expect(PanResponder.create).toHaveBeenCalledTimes(1); // before: 100
    index=0;
    const newBars=bars.map(value=>value/2);
    const fresh=render(0.5,newBars,pulse,useMemo,PanResponder,widthRef,onSeekRef);
    expect(fresh.geometry).not.toBe(previous!.geometry);
    expect(pulse.interpolate).toHaveBeenCalledTimes(56);
    expect(PanResponder.create).toHaveBeenCalledTimes(1);
  });
});
