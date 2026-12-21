import {beforeEach,afterEach,describe,expect,it,vi} from 'vitest';
import {sha256} from '../shared/sha256';
const mock=vi.hoisted(()=>({
  storage:new Map<string,string>(),
  insert:vi.fn(async (_records:unknown[])=>['saved']),
}));
vi.mock('react-native',()=>({Platform:{OS:'android'}}));
vi.mock('expo',()=>({isRunningInExpoGo:()=>false}));
vi.mock('@react-native-async-storage/async-storage',()=>({default:{
  getItem:async (key:string)=>mock.storage.get(key)??null,
  setItem:async(key:string,value:string)=>{mock.storage.set(key,value);},
  multiGet:async(keys:string[])=>keys.map(key=>[key,mock.storage.get(key)??null]),
}}));
vi.mock('react-native-health-connect',()=>({
  getSdkStatus:async()=>3,SdkAvailabilityStatus:{SDK_AVAILABLE:3},initialize:async()=>true,
  getGrantedPermissions:async()=>[{accessType:'write',recordType:'Weight'}],
  insertRecords:mock.insert,
}));
const scope=(owner:string)=>sha256(owner).slice(0,24);
const fingerprintKey=(owner:string)=>`@reshape/health-exported/${scope(owner)}/v1`;
const log={id:'weight',date:'2026-12-21',weight:70};
beforeEach(()=>{
  vi.resetModules(); vi.clearAllMocks(); mock.storage.clear();
  for(const owner of ['a','b']) mock.storage.set(`@reshape/health-connect/${scope(owner)}/v1`,'true');
});
afterEach(()=>vi.useRealTimers());
describe('health export fingerprint persistence',()=>{
  it('rapid account switching preserves both owners fingerprints and avoids duplicate writes on return',async()=>{
    const health=await import('../src/services/healthKit');
    vi.useFakeTimers();
    await health.writeWeightToHealth(log,'a');
    await health.writeWeightToHealth(log,'b');
    await health.writeWeightToHealth(log,'a');
    expect(mock.insert).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(700);
    expect(JSON.parse(mock.storage.get(fingerprintKey('a'))??'{}')['weight:2026-12-21']).toBeTruthy();
    expect(JSON.parse(mock.storage.get(fingerprintKey('b'))??'{}')['weight:2026-12-21']).toBeTruthy();
  });
});

it('batched health priming cannot discard a dirty previous account fingerprint',async()=>{
  const health=await import('../src/services/healthKit');
  vi.useFakeTimers();
  await health.writeWeightToHealth(log,'a');
  await health.primeHealthSyncReads('b');
  await health.writeWeightToHealth(log,'b');
  await health.primeHealthSyncReads('a');
  await health.writeWeightToHealth(log,'a');
  expect(mock.insert).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(700);
  expect(JSON.parse(mock.storage.get(fingerprintKey('a'))??'{}')['weight:2026-12-21']).toBeTruthy();
  expect(JSON.parse(mock.storage.get(fingerprintKey('b'))??'{}')['weight:2026-12-21']).toBeTruthy();
});
