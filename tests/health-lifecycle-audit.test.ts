import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 30000 });
const mock = vi.hoisted(() => ({
  os: 'android' as string,
  storage: new Map<string,string>(),
  getItem: vi.fn<(key:string)=>Promise<string|null>>(),
  multiGet: vi.fn<(keys:string[])=>Promise<[string,string|null][]>>(),
  getSdkStatus: vi.fn<()=>Promise<number>>(),
  initialize: vi.fn<()=>Promise<boolean>>(),
  getGrantedPermissions: vi.fn<()=>Promise<{accessType:string;recordType:string}[]>>(),
  isHealthDataAvailable: vi.fn<()=>boolean>(),
  aggregateRecord: vi.fn<()=>Promise<{COUNT_TOTAL:number}>>(),
  readRecords: vi.fn(async()=>({records:[{}]})),
  getFeatureStatus: vi.fn(async()=>1),
  requestPermission: vi.fn<()=>Promise<{accessType:string;recordType:string}[]>>(),
  requestAuthorization: vi.fn<()=>Promise<boolean>>(),
  pause: vi.fn(async()=>undefined),
  resume: vi.fn(async()=>undefined),
}));
vi.mock('react-native',()=>({Platform:{get OS(){return mock.os;}}}));
vi.mock('expo',()=>({isRunningInExpoGo:()=>false}));
vi.mock('@react-native-async-storage/async-storage',()=>({default:{
  getItem:mock.getItem,multiGet:mock.multiGet,
  setItem:async(key:string,value:string)=>{mock.storage.set(key,value);},
}}));
vi.mock('react-native-health-connect',()=>({
  getSdkStatus:mock.getSdkStatus,initialize:mock.initialize,
  SdkAvailabilityStatus:{SDK_AVAILABLE:3},getGrantedPermissions:mock.getGrantedPermissions,
  requestPermission:mock.requestPermission,getFeatureStatus:mock.getFeatureStatus,
  aggregateRecord:mock.aggregateRecord,readRecords:mock.readRecords,
  HealthConnectFeature:{READ_HEALTH_DATA_IN_BACKGROUND:1},FeatureStatus:{AVAILABLE:1},
}));
vi.mock('@kingstinct/react-native-healthkit',()=>({
  isHealthDataAvailable:mock.isHealthDataAvailable,requestAuthorization:mock.requestAuthorization,
  AuthorizationStatus:{sharingAuthorized:2},authorizationStatusFor:()=>2,
}));
vi.mock('../src/services/backgroundSteps',()=>({pauseBackgroundSteps:mock.pause,resumeBackgroundSteps:mock.resume}));
const allowed=[{accessType:'read',recordType:'Steps'}];
beforeEach(()=>{
  vi.resetModules(); vi.clearAllMocks(); mock.storage.clear(); mock.os='android';
  mock.getItem.mockReset().mockImplementation(async key=>mock.storage.get(key)??null);
  mock.multiGet.mockReset().mockImplementation(async keys=>keys.map(key=>[key,mock.storage.get(key)??null]));
  mock.getSdkStatus.mockReset().mockResolvedValue(3);
  mock.initialize.mockReset().mockResolvedValue(true);
  mock.aggregateRecord.mockReset().mockResolvedValue({COUNT_TOTAL:100});
  mock.readRecords.mockReset().mockResolvedValue({records:[{}]});
  mock.getGrantedPermissions.mockReset().mockResolvedValue(allowed);
  mock.isHealthDataAvailable.mockReset().mockReturnValue(true);
  mock.requestPermission.mockReset().mockResolvedValue(allowed);
  mock.requestAuthorization.mockReset().mockResolvedValue(true);
});
afterEach(()=>vi.useRealTimers());
function deferred<T>() {let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done;});return{promise,resolve};}
describe('health initialization and opt-in lifecycle',()=>{
  it('Android initialization retries the failed result after a bounded cooldown and deduplicates concurrent callers',async()=>{
    mock.initialize.mockResolvedValueOnce(false);
    const health=await import('../src/services/healthConnect');
    expect((await health.getHealthConnectStatus('a')).available).toBe(false);
    await health.getHealthConnectStatus('a');
    expect(mock.initialize).toHaveBeenCalledTimes(1);
    vi.useFakeTimers({toFake:['Date']});
    vi.setSystemTime(Date.now()+120000);
    const statuses=await Promise.all(Array.from({length:20},()=>health.getHealthConnectStatus('a')));
    expect(statuses.every(value=>value.available)).toBe(true);
    expect(mock.initialize).toHaveBeenCalledTimes(2);
  });
  it('Apple Health availability recovers after the native provider becomes available',async()=>{
    mock.os='ios'; mock.isHealthDataAvailable.mockReturnValueOnce(false);
    const health=await import('../src/services/healthKit');
    expect((await health.getHealthStatus('a')).available).toBe(false);
    await health.getHealthStatus('a');
    expect(mock.isHealthDataAvailable).toHaveBeenCalledTimes(1);
    vi.useFakeTimers({toFake:['Date']});
    vi.setSystemTime(Date.now()+120000);
    const statuses=await Promise.all(Array.from({length:20},()=>health.getHealthStatus('a')));
    expect(statuses.every(value=>value.available)).toBe(true);
    expect(mock.isHealthDataAvailable).toHaveBeenCalledTimes(2);
  });
  it('Android disconnect wins over a previously started permission request',async()=>{
    const request=deferred<typeof allowed>(); mock.requestPermission.mockReturnValueOnce(request.promise);
    const health=await import('../src/services/healthConnect');
    const enabling=health.requestHealthConnectAccess('a');
    await vi.waitFor(()=>expect(mock.requestPermission).toHaveBeenCalledTimes(1));
    expect((await health.setHealthConnectEnabled(false,'a')).enabled).toBe(false);
    request.resolve(allowed);
    await enabling.catch(()=>undefined);
    expect(await health.healthConnectOptedIn('a')).toBe(false);
    expect(mock.resume).not.toHaveBeenCalled();
  });
  it('Apple Health disconnect wins over a previously started permission request',async()=>{
    mock.os='ios'; const request=deferred<boolean>(); mock.requestAuthorization.mockReturnValueOnce(request.promise);
    const health=await import('../src/services/healthKit');
    const enabling=health.requestHealthAccess('a');
    await vi.waitFor(()=>expect(mock.requestAuthorization).toHaveBeenCalledTimes(1));
    expect((await health.setHealthEnabled(false,'a')).enabled).toBe(false);
    request.resolve(true);
    await enabling.catch(()=>undefined);
    expect((await health.getHealthStatus('a')).enabled).toBe(false);
    expect(mock.resume).not.toHaveBeenCalled();
  });
});

describe('health permission cache isolation',()=>{
  it('old Android opt-in read cannot restore a disconnected state',async()=>{
    const old=deferred<string|null>(); mock.getItem.mockReturnValueOnce(old.promise);
    const health=await import('../src/services/healthConnect');
    const reading=health.healthConnectOptedIn('a');
    await vi.waitFor(()=>expect(mock.getItem).toHaveBeenCalledTimes(1));
    await health.setHealthConnectEnabled(false,'a');
    old.resolve('true');
    expect(await reading).toBe(false);
    expect(await health.healthConnectOptedIn('a')).toBe(false);
  });
  it('old Android permission read cannot repopulate an invalidated cache',async()=>{
    const grant=deferred<typeof allowed>();
    mock.getGrantedPermissions.mockReturnValueOnce(grant.promise).mockResolvedValue([]);
    const health=await import('../src/services/healthConnect');
    const reading=health.getHealthConnectStatus('a');
    await vi.waitFor(()=>expect(mock.getGrantedPermissions).toHaveBeenCalledTimes(1));
    await health.setHealthConnectEnabled(false,'a');
    grant.resolve([{accessType:'read',recordType:'BackgroundAccessPermission'}]);
    await reading;
    expect((await health.getHealthConnectBackgroundStatus()).granted).toBe(false);
  });
});

describe('health summary refresh',()=>{
  it('Android positive aggregates remain known when the supplemental raw-record probe fails',async()=>{
    mock.getItem.mockResolvedValue('true');
    mock.readRecords.mockRejectedValueOnce(new Error('raw records unavailable')).mockRejectedValueOnce(new Error('raw records unavailable'));
    const health=await import('../src/services/healthConnect');
    expect((await health.readHealthConnectSummary('2026-12-21','a')).steps).toBe(100);
    expect(await health.readHealthConnectStepsWindow(new Date(2026,11,21),new Date(2026,11,22),'a')).toBe(100);
  });
  it('Android zero aggregate without any supporting record remains unknown',async()=>{
    mock.getItem.mockResolvedValue('true');
    mock.aggregateRecord.mockResolvedValue({COUNT_TOTAL:0});
    mock.readRecords.mockResolvedValueOnce({records:[]});
    const health=await import('../src/services/healthConnect');
    expect((await health.readHealthConnectSummary('2026-12-21','a')).steps).toBeNull();
  });
  it('Android manual fresh summary reads native data instead of the old short-lived cache',async()=>{
    mock.getItem.mockResolvedValue('true');
    const health=await import('../src/services/healthKit');
    expect((await health.readHealthSummary('2026-12-21','a')).steps).toBe(100);
    mock.aggregateRecord.mockResolvedValue({COUNT_TOTAL:200});
    expect((await health.readHealthSummary('2026-12-21','a')).steps).toBe(100);
    expect((await health.readHealthSummary('2026-12-21','a',{fresh:true})).steps).toBe(200);
    expect(mock.aggregateRecord).toHaveBeenCalledTimes(2);
  });
  it('a summary finishing after disconnect cannot repopulate the cache',async()=>{
    mock.getItem.mockResolvedValueOnce('true');
    const health=await import('../src/services/healthConnect');
    const old=deferred<{COUNT_TOTAL:number}>(); mock.aggregateRecord.mockReturnValueOnce(old.promise);
    const reading=health.readHealthConnectSummary('2026-12-21','a');
    await vi.waitFor(()=>expect(mock.aggregateRecord).toHaveBeenCalledTimes(1));
    await health.setHealthConnectEnabled(false,'a');
    old.resolve({COUNT_TOTAL:100});
    await reading.catch(()=>undefined);
    expect((await health.readHealthConnectSummary('2026-12-21','a')).steps).toBeNull();
  });
});

describe('Apple Health batch cache invalidation', () => {
  it.each([false, true])('ignores an old snapshot after setting enabled=%s', async enabled => {
    mock.os='ios';
    const health=await import('../src/services/healthKit');
    let keys: string[] = [];
    const old=deferred<[string,string|null][]>();
    mock.multiGet.mockImplementationOnce(input => { keys=input; return old.promise; });
    const priming=health.primeHealthSyncReads('a');
    await vi.waitFor(()=>expect(mock.multiGet).toHaveBeenCalledTimes(1));
    const status=await health.setHealthEnabled(enabled,'a');
    expect(status.enabled).toBe(enabled);
    old.resolve(keys.map((key,index)=>[key,index===0?String(!enabled):null]));
    await priming;
    expect((await health.getHealthStatus('a')).enabled).toBe(enabled);
  });
  it('ignores an old snapshot after clearing the owner cache', async () => {
    mock.os='ios';
    const health=await import('../src/services/healthKit');
    let keys: string[] = [];
    const old=deferred<[string,string|null][]>();
    mock.multiGet.mockImplementationOnce(input=>{keys=input; return old.promise;});
    const priming=health.primeHealthSyncReads('a');
    await vi.waitFor(()=>expect(mock.multiGet).toHaveBeenCalledTimes(1));
    health.clearHealthSyncCaches('a');
    old.resolve(keys.map((key,index)=>[key,index===0?'true':null]));
    await priming;
    expect((await health.getHealthStatus('a')).enabled).toBe(false);
  });
});
