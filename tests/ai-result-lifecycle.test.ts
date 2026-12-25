import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { transpileModule, ScriptTarget } from 'typescript';

const source=readFileSync('client/AiProcessing.tsx','utf8');
const block=source.slice(source.indexOf('  const deliverResult ='),source.indexOf('  const openJob ='));
const js=transpileModule(block,{compilerOptions:{target:ScriptTarget.ES2022}}).outputText;
function fixture(onResult:()=>unknown) {
  const owner={current:'a'};
  const generation={current:0};
  const job={id:'j',ownerKey:'a',consumed:false,cancelled:false,onResult,result:1,macroPreview:{foodName:'dal'},identity:{foodName:'dal'}};
  const jobs=new Map<string,unknown>([['j',job]]);
  const env={
    useCallback:(fn:unknown)=>fn, aiJobOwnerRef:owner, aiJobOwnerGenerationRef:generation,
    jobsRef:{current:jobs}, removeJob:(id:string)=>jobs.delete(id), sync:vi.fn(),
  };
  const deliver=new Function(...Object.keys(env),`${js}; return deliverResult;`)(...Object.values(env));
  return {deliver,job,jobs,owner,generation};
}

describe('AI result callback lifecycle',()=>{
  it('synchronous result callback throw becomes an actionable error',async()=>{
    const {deliver,job,jobs}=fixture(()=>{throw new Error('bad data')});
    expect(()=>deliver(job)).not.toThrow();
    await vi.waitFor(()=>expect(jobs.get('j-open-error')).toMatchObject({status:'error',error:'bad data'}));
  });
  it('a delayed callback error cannot reinsert a removed account job',async()=>{
    let reject!:(error:Error)=>void;
    const pending=new Promise<void>((_,fail)=>{reject=fail;});
    const {deliver,job,jobs,owner,generation}=fixture(()=>pending);
    deliver(job);
    owner.current='b'; generation.current+=1;
    owner.current='a'; generation.current+=1;
    reject(new Error('late failure'));
    await pending.catch(()=>undefined); await Promise.resolve();
    expect(jobs.size).toBe(0);
  });
  it('failed result opening removes stale macro previews and does not cover a newer job', async () => {
    let reject!:(error:Error)=>void;
    const pending=new Promise<void>((_,fail)=>{reject=fail;});
    const {deliver,job,jobs}=fixture(()=>pending);
    deliver(job);
    const newer={id:'newer',status:'processing',foreground:true};
    jobs.set(newer.id,newer);
    reject(new Error('late failure'));
    await vi.waitFor(()=>expect(jobs.get('j-open-error')).toMatchObject({
      status:'error',foreground:false,error:'late failure',
      macroPreview:undefined,identity:undefined,result:undefined,
    }));
    expect(newer.foreground).toBe(true);
  });
  it('offers Continue for every ready result and Close for errors, independently of macros', () => {
    expect(source).toContain("const canContinue = job.status === 'ready';");
    expect(source).toContain("onPress={canContinue ? onContinue : onClose}");
  });
});

describe('closing an undelivered AI result',()=>{
  it('restores a cancelled ready caller draft, but never sends a second error callback',()=>{
    const code=source.slice(source.indexOf('  const cancelJob ='),source.indexOf('  useEffect(() => () => {\n    aiJobOwnerGenerationRef.current'));
    const compiled=transpileModule(code,{compilerOptions:{target:ScriptTarget.ES2022}}).outputText;
    const onCancel=vi.fn(), errorCancel=vi.fn();
    const ready={id:'ready',status:'ready',controller:new AbortController(),onCancel};
    const error={id:'error',status:'error',controller:new AbortController(),onCancel:errorCancel};
    const jobs=new Map<string,unknown>([[ready.id,ready],[error.id,error]]);
    const env={useCallback:(fn:unknown)=>fn,jobsRef:{current:jobs},hapticDelete:vi.fn(),removeJob:(id:string)=>jobs.delete(id)};
    const close=new Function(...Object.keys(env),compiled+'; return closeJob;')(...Object.values(env));
    close('ready');close('ready');close('error');
    expect(onCancel).toHaveBeenCalledOnce();
    expect(ready.controller.signal.aborted).toBe(true);
    expect(errorCancel).not.toHaveBeenCalled();
    expect(jobs.size).toBe(0);
  });
});
