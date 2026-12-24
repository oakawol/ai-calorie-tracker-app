import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoodLog } from '../shared/types';
const mock=vi.hoisted(()=>({
  storage:new Map<string,string>(),
  samples:new Map<string,number>(),
  getItem:vi.fn<(key:string)=>Promise<string|null>>(),
  saved:vi.fn((_type:string,_unit:string,value:number,_start:Date,_end:Date,metadata:{HKSyncIdentifier:string})=>{
    mock.samples.set(metadata.HKSyncIdentifier,value); return Promise.resolve(true);
  }),
  deleted:vi.fn((_type:string,filter:{metadata:{value:string}})=>{
    mock.samples.delete(filter.metadata.value); return Promise.resolve(true);
  }),
}));
vi.mock('react-native',()=>({Platform:{OS:'ios'}}));
vi.mock('expo',()=>({isRunningInExpoGo:()=>false}));
vi.mock('@react-native-async-storage/async-storage',()=>({default:{
  getItem:mock.getItem,
  setItem:async(key:string,value:string)=>{mock.storage.set(key,value);},
}}));
vi.mock('@kingstinct/react-native-healthkit',()=>({
  isHealthDataAvailable:()=>true,authorizationStatusFor:()=>2,AuthorizationStatus:{sharingAuthorized:2},
  ComparisonPredicateOperator:{equalTo:0},saveQuantitySample:mock.saved,deleteObjects:mock.deleted,
}));
const meal:FoodLog={id:'meal',date:'2026-12-24',meal:'breakfast',createdAt:'2026-12-24T10:00:00Z',name:'Paneer',serving:'100 g',source:'manual',macros:{calories:200,protein:10,carbs:20,fat:5}};
beforeEach(()=>{
  vi.resetModules();vi.clearAllMocks();mock.storage.clear();mock.samples.clear();
  mock.getItem.mockReset().mockImplementation(async key=>key.includes('/apple-health/')&&key.endsWith('/v1')&&!key.includes('pending-meal-deletes')?'true':mock.storage.get(key)??null);
});
afterEach(()=>vi.useRealTimers());
function deferred(){let release!:(v:string)=>void;const promise=new Promise<string>(resolve=>{release=resolve;});return{promise,release};}
describe('ordered native health writes',()=>{
  it('delete queued behind a blocked first opt-in read leaves no samples',async()=>{
    const gate=deferred();mock.getItem.mockReturnValueOnce(gate.promise);
    const health=await import('../src/services/healthKit');
    const write=health.writeMealToHealth(meal,'a');
    await vi.waitFor(()=>expect(mock.getItem).toHaveBeenCalledTimes(1));
    const remove=health.removeMealFromHealth(meal.id,'a');
    // Earlier write still owns reservation; removal cannot jump ahead.
    await Promise.resolve();
    gate.release('true');
    await Promise.all([write,remove]);
    expect(mock.saved).toHaveBeenCalledTimes(4);
    expect(mock.deleted.mock.calls.length).toBeGreaterThan(4);
    expect(mock.samples.size).toBe(0);
  });
  it('a later edit stays last even when first opt-in read is blocked',async()=>{
    const gate=deferred();mock.getItem.mockReturnValueOnce(gate.promise);
    const health=await import('../src/services/healthKit');
    const write=health.writeMealToHealth(meal,'a');
    await vi.waitFor(()=>expect(mock.getItem).toHaveBeenCalledTimes(1));
    const edit=health.writeMealToHealth({...meal,macros:{...meal.macros,calories:275}},'a');
    gate.release('true');
    await Promise.all([write,edit]);
    expect(mock.saved).toHaveBeenCalledTimes(8);
    expect([...mock.samples.values()]).toContain(275);
    expect([...mock.samples.values()]).not.toContain(200);
  });
});
