import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocked=vi.hoisted(()=>({
  os:'android',store:new Map<string,string>(), summary:vi.fn<()=>Promise<{steps:number|null}>>(),
  milestone:vi.fn<(steps:number|null,goal:number,accountId?:string,current?:()=>boolean)=>Promise<string|null>>(async()=> 'goal'), register:vi.fn(async()=>undefined), unregister:vi.fn(async()=>undefined),
  taskDefined:vi.fn(()=>true),taskRegistered:vi.fn(async()=>true),
}));
vi.mock('react-native',()=>({Platform:{get OS(){return mocked.os;}}}));
vi.mock('@kingstinct/react-native-healthkit',()=>({
  isHealthDataAvailable:()=>true,UpdateFrequency:{hourly:1},configureBackgroundTypes:async()=>true,
  enableBackgroundDelivery:async()=>true,clearBackgroundTypes:async()=>true,disableBackgroundDelivery:async()=>true,
  subscribeToChanges:()=>({remove:()=>undefined}),
}));
vi.mock('expo',()=>({isRunningInExpoGo:()=>false}));
vi.mock('@react-native-async-storage/async-storage',()=>({default:{
  getItem:async(k:string)=>mocked.store.get(k)??null,setItem:async(k:string,v:string)=>{mocked.store.set(k,v);},
  getAllKeys:async()=>[...mocked.store.keys()],multiRemove:async(keys:string[])=>{keys.forEach(k=>mocked.store.delete(k));},
}}));
vi.mock('../src/services/healthConnect',()=>({getHealthConnectBackgroundStatus:async()=>({granted:true,featureAvailable:true}),readHealthConnectSummary:mocked.summary,requestHealthConnectBackgroundAccess:async()=>true}));
vi.mock('../src/services/healthKit',()=>({getHealthStatus:async()=>({enabled:true}),readHealthSummary:mocked.summary}));
vi.mock('../src/services/chatNotifications',()=>({checkStepMilestones:mocked.milestone,ensureNotificationChannels:async()=>undefined,getNotificationPermissionState:async()=> 'granted',requestNotificationPermission:async()=>true}));
vi.mock('expo-task-manager',()=>({isTaskDefined:mocked.taskDefined,isTaskRegisteredAsync:mocked.taskRegistered,defineTask:()=>undefined}));
vi.mock('expo-background-task',()=>({registerTaskAsync:mocked.register,unregisterTaskAsync:mocked.unregister,getStatusAsync:async()=>1,BackgroundTaskStatus:{Available:1},BackgroundTaskResult:{Success:1,Failed:2}}));
const key='@oakawol/background-steps/v1';
beforeEach(()=>{
  vi.resetModules();vi.clearAllMocks();mocked.store.clear();mocked.os='android';
  mocked.store.set(key,JSON.stringify({enabled:true,goal:8000,accountId:'old'}));
  mocked.summary.mockReset().mockResolvedValue({steps:9000});
});
describe('background steps owner and resource lifecycle',()=>{
  it('a wake in flight cannot post a milestone after the active account changes',async()=>{
    let finish!:(value:{steps:number})=>void;
    mocked.summary.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
    const service=await import('../src/services/backgroundSteps');
    const reading=service.runBackgroundStepCheck();
    await vi.waitFor(()=>expect(mocked.summary).toHaveBeenCalledTimes(1));
    await service.syncBackgroundSteps(8000,'new');
    finish({steps:9000});
    expect(await reading).toBeNull();
    expect(mocked.milestone).not.toHaveBeenCalled();
    expect(JSON.parse(mocked.store.get(key)!).lastSteps).toBeUndefined();
  });
  it.each(['ios', 'android'])('enabling for a different owner on %s never carries over a previous step check', async os => {
    mocked.os=os;
    mocked.store.set(key,JSON.stringify({enabled:true,goal:8000,accountId:'old',lastSteps:12345,lastCheckAt:'2026-06-08T08:00:00.000Z'}));
    let finish!:(value:{steps:number})=>void;
    mocked.summary.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
    const service=await import('../src/services/backgroundSteps');
    expect(await service.enableBackgroundSteps(9000,'new')).toBe('Background Steps is on.');
    const activeCheck=service.runBackgroundStepCheck();
    try {
      const status=await service.getBackgroundStepsStatus('new');
      expect(status.lastSteps).toBeNull();
      expect(status.lastCheckAt).toBeNull();
    } finally {
      finish({steps:2345});
      await activeCheck;
    }
    expect((await service.getBackgroundStepsStatus('new')).lastSteps).toBe(2345);
  });
  it('drops an Android step read that crosses local midnight before notifying or persisting',async()=>{
    vi.useFakeTimers({toFake:['Date']});
    try {
      vi.setSystemTime(new Date(2026,5,8,23,59,59));
      let finish!:(value:{steps:number})=>void;
      mocked.summary.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
      const service=await import('../src/services/backgroundSteps');
      const reading=service.runBackgroundStepCheck();
      await vi.waitFor(()=>expect(mocked.summary).toHaveBeenCalledTimes(1));
      vi.setSystemTime(new Date(2026,5,9,0,0,1));
      mocked.summary.mockResolvedValueOnce({steps:1000});
      const currentReading=service.runBackgroundStepCheck();
      expect(currentReading).not.toBe(reading);
      await currentReading;
      finish({steps:9000});
      expect(await reading).toBeNull();
      expect(mocked.milestone).toHaveBeenCalledTimes(1);
      expect(mocked.milestone.mock.calls[0]?.[0]).toBe(1000);
      expect(JSON.parse(mocked.store.get(key)!).lastSteps).toBe(1000);
    } finally { vi.useRealTimers(); }
  });
  it('an unchanged registered Android task is not registered again on a normal foreground sync',async()=>{
    const service=await import('../src/services/backgroundSteps');
    await service.syncBackgroundSteps(8000,'old');
    await service.syncBackgroundSteps(8000,'old');
    expect(mocked.register).not.toHaveBeenCalled();
  });
  it('invalid restored goals use the existing safe default rather than a stored string',async()=>{
    mocked.store.set(key,JSON.stringify({enabled:true,goal:'9000',accountId:'old'}));
    const service=await import('../src/services/backgroundSteps');
    await service.runBackgroundStepCheck();
    expect(mocked.milestone.mock.calls[0]?.[1]).toBe(8000);
  });
});
