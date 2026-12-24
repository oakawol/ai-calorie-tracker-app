import { describe, expect, it } from 'vitest';
import { currentHealthExportRecords } from '../shared/healthExport';

describe('health export during diary edits', () => {
  it('does not export deleted or edited snapshot records after a slow previous write', async () => {
    const date='2026-12-24';
    const a={id:'a',date,weight:70};
    const b={id:'b',date,weight:72};
    const c={id:'c',date,weight:74};
    const d={id:'d',date,weight:76};
    let diary=[a,b,c,d];
    let resume!:()=>void;
    const wait=new Promise<void>(resolve=>{resume=resolve;});
    const nativeWrites:string[]=[];
    const sync=(async()=>{
      for(const record of currentHealthExportRecords(()=>diary,date)) {
        nativeWrites.push(record.id);
        if(record===a) await wait;
      }
    })();
    diary=[a,{...b,weight:73},d]; // user edits b and deletes c while a is pending
    resume();
    await sync;
    expect(nativeWrites).toEqual(['a','d']);
  });
  it('keeps an unchanged window and filters dates', () => {
    const diary=[{date:'2026-12-23'},{date:'2026-12-24'}];
    expect([...currentHealthExportRecords(()=>diary,'2026-12-24')]).toEqual([diary[1]]);
  });
});
