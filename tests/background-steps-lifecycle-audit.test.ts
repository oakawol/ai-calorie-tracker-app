import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocked=vi.hoisted(()=>({
  os:'android',store:new Map<string,string>(), summary:vi.fn<()=>Promise<{steps:number|null}>>(),
  milestone:vi.fn<(steps:number|null,goal:number,accountId?:string,current?:()=>boolean)=>Promise<string|null>>(async()=> 'goal'), register:vi.fn(async()=>undefined), unregister:vi.fn(async()=>undefined),
  taskDefined:vi.fn(()=>true),taskRegistered:vi.fn(async()=>true),
  setItem:vi.fn<(key:string,value:string)=>Promise<void>>(),getItem:vi.fn<(key:string)=>Promise<string|null>>(),
  configure:vi.fn(async()=>true), subscribe:vi.fn(()=>({remove:()=>undefined})), clear:vi.fn(async()=>true), disable:vi.fn(async()=>true),
}));
vi.mock('react-native',()=>({Platform:{get OS(){return mocked.os;}}}));
vi.mock('@kingstinct/react-native-healthkit',()=>({
  isHealthDataAvailable:()=>true,UpdateFrequency:{hourly:1},configureBackgroundTypes:mocked.configure,
  enableBackgroundDelivery:async()=>true,clearBackgroundTypes:mocked.clear,disableBackgroundDelivery:mocked.disable,
  subscribeToChanges:mocked.subscribe,
}));
vi.mock('expo',()=>({isRunningInExpoGo:()=>false}));
vi.mock('@react-native-async-storage/async-storage',()=>({default:{
  getItem:mocked.getItem,setItem:mocked.setItem,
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
  mocked.setItem.mockReset().mockImplementation(async(key,value)=>{mocked.store.set(key,value);});
  mocked.getItem.mockReset().mockImplementation(async key=>mocked.store.get(key)??null);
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

it('iOS re-enable during a slow disable write ends registered and enabled', async()=>{
  mocked.os='ios';
  const service=await import('../src/services/backgroundSteps');
  await vi.waitFor(()=>expect(mocked.subscribe).toHaveBeenCalledTimes(1));
  service.setBackgroundStepsAccount('old');
  let release!:()=>void;
  mocked.setItem.mockImplementationOnce(async(key,value)=>{
    await new Promise<void>(resolve=>{release=resolve;});
    mocked.store.set(key,value);
  });
  const disabling=service.disableBackgroundSteps();
  await vi.waitFor(()=>expect(release).toBeDefined());
  const enabling=service.enableBackgroundSteps(9000,'old');
  // Neither registration nor teardown may overtake the pending disable.
  await new Promise(resolve=>setTimeout(resolve,30));
  expect(mocked.configure).not.toHaveBeenCalled();
  release();
  await Promise.all([disabling,enabling]);
  expect(mocked.clear).toHaveBeenCalledTimes(1);
  expect(mocked.configure).toHaveBeenCalledTimes(1);
  expect((await service.getBackgroundStepsStatus('old'))).toMatchObject({enabled:true,registered:true});
  expect(JSON.parse(mocked.store.get(key)!)).toMatchObject({enabled:true,accountId:'old',goal:9000});
});

it('Android re-enable during a slow disable write does not let late teardown unregister the newly enabled task', async () => {
  let registered=true;
  mocked.taskRegistered.mockImplementation(async()=>registered);
  mocked.register.mockImplementation(async()=>{registered=true;});
  mocked.unregister.mockImplementation(async()=>{registered=false;});
  const service=await import('../src/services/backgroundSteps');
  service.setBackgroundStepsAccount('old');
  let release!:()=>void;
  mocked.setItem.mockImplementationOnce(async(key,value)=>{
    await new Promise<void>(resolve=>{release=resolve;});
    mocked.store.set(key,value);
  });
  const disabling=service.disableBackgroundSteps();
  await vi.waitFor(()=>expect(release).toBeDefined());
  const enabling=service.enableBackgroundSteps(9000,'old');
  try {
    await new Promise(resolve=>setTimeout(resolve,30));
    expect(mocked.register).not.toHaveBeenCalled();
  } finally {
    release();
    await Promise.all([disabling,enabling]);
  }
  expect((await service.getBackgroundStepsStatus('old'))).toMatchObject({enabled:true,registered:true});
  expect(JSON.parse(mocked.store.get(key)!)).toMatchObject({enabled:true,accountId:'old',goal:9000});
});

it('a transient config read failure during a milestone write never replaces the durable enabled config',async()=>{
  const service=await import('../src/services/backgroundSteps');
  const previous=mocked.store.get(key);
  mocked.milestone.mockImplementationOnce(async()=>{
    mocked.getItem.mockRejectedValueOnce(new Error('storage temporarily unavailable'));
    return 'goal';
  });
  expect(await service.runBackgroundStepCheck()).toBe('goal');
  expect(mocked.store.get(key)).toBe(previous);
  expect(mocked.setItem).not.toHaveBeenCalled();
  expect(await service.runBackgroundStepCheck()).toBe('goal');
  expect(JSON.parse(mocked.store.get(key)!)).toMatchObject({enabled:true,goal:8000,accountId:'old',lastSteps:9000});
});
it('account deletion on unreadable config does not remove another account’s opted-in setting',async()=>{
  const service=await import('../src/services/backgroundSteps');
  const previous=mocked.store.get(key);
  mocked.getItem.mockRejectedValueOnce(new Error('storage unavailable')).mockRejectedValueOnce(new Error('storage still unavailable'));
  await service.deleteBackgroundStepsData('other');
  expect(mocked.store.get(key)).toBe(previous);
  expect(mocked.unregister).not.toHaveBeenCalled();
});
