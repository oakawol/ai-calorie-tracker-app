import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { transpileModule, ScriptTarget } from 'typescript';

const source=readFileSync('client/AiProcessing.tsx','utf8');
const block=source.slice(source.indexOf('  const deliverResult ='),source.indexOf('  const openJob ='));
const js=transpileModule(block,{compilerOptions:{target:ScriptTarget.ES2022}}).outputText;
function fixture(onResult:()=>unknown) {
  const owner={current:'a'};
  const generation={current:0};
  const job={id:'j',ownerKey:'a',consumed:false,cancelled:false,onResult,result:1};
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
});
