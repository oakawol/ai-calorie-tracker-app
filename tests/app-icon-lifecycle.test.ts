import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({store:new Map<string,string>(),get:vi.fn(),nativeGet:vi.fn(),nativeSet:vi.fn(), defineTask:vi.fn(), taskRegistered:vi.fn(), registerTask:vi.fn()}));
vi.mock('@react-native-async-storage/async-storage',()=>({default:{getItem:m.get,multiGet:async(keys:string[])=>keys.map(k=>[k,m.store.get(k)??null]),multiSet:async(pairs:[string,string][])=>{pairs.forEach(([k,v])=>m.store.set(k,v));},setItem:async(k:string,v:string)=>{m.store.set(k,v);}}}));
vi.mock('react-native',()=>({Platform:{OS:'android'}}));
vi.mock('expo-task-manager',()=>({isTaskDefined:()=>false,defineTask:m.defineTask,isTaskRegisteredAsync:m.taskRegistered}));
vi.mock('expo-background-task',()=>({getStatusAsync:async()=>2,BackgroundTaskStatus:{Available:2},BackgroundTaskResult:{Success:1,Failed:2},registerTaskAsync:m.registerTask}));
vi.mock('expo-modules-core',()=>({requireOptionalNativeModule:()=>({getIcon:m.nativeGet,setIcon:m.nativeSet})}));
const key='@oakawol/app-icon-winter-default/v1';const current='@oakawol/app-icon-current/v1';const base='@oakawol/app-icon/v1';const auto='@oakawol/app-icon-auto/v1';
beforeEach(()=>{vi.resetModules();m.store.clear();m.get.mockReset().mockImplementation(async(k:string)=>m.store.get(k)??null);m.nativeGet.mockReset().mockResolvedValue('winter');m.nativeSet.mockReset().mockImplementation(async(s:string)=>s);});
it('late foreground festival lookup cannot overwrite a newer manual icon',async()=>{m.store.set(key,'1');m.store.set(base,'winter');m.store.set(current,'winter');m.store.set(auto,'1');const icons=await import('../src/services/appIcon');let release!:(s:string)=>void;m.nativeGet.mockReturnValueOnce(new Promise<string>(r=>{release=r;}));const syncing=icons.syncFestivalAppIcon('2026-12-25');await vi.waitFor(()=>expect(m.nativeGet).toHaveBeenCalled());const choosing=icons.chooseManualAppIcon('holi');await new Promise(r=>setTimeout(r,20));release('winter');await Promise.all([syncing,choosing]);expect(m.nativeSet.mock.calls.at(-1)?.[0]).toBe('holi');expect(m.store.get(current)).toBe('holi');expect(await icons.getAppIconState('2026-12-25')).toMatchObject({auto:false,base:'holi',current:'holi'});});
it('a pending one-time Winter migration cannot overwrite a user manual selection',async()=>{const icons=await import('../src/services/appIcon');let release!:(s:null)=>void;m.get.mockReturnValueOnce(new Promise<null>(r=>{release=r;}));const splash=icons.getSplashAppIconSlug('2026-06-15');const choosing=icons.chooseManualAppIcon('holi');await new Promise(r=>setTimeout(r,20));release(null);await Promise.all([splash,choosing]);expect(m.store.get(base)).toBe('holi');expect(m.store.get(auto)).toBe('0');expect(m.store.get(current)).toBe('holi');});

it('defines the task on headless import before any React effect or registration',async()=>{
  m.defineTask.mockClear();
  m.store.set(key,'1');m.store.set(base,'winter');m.store.set(current,'winter');m.store.set(auto,'0');
  await import('../src/services/appIcon');
  expect(m.defineTask).toHaveBeenCalledExactlyOnceWith('oakawol-festival-icon',expect.any(Function));
  expect(await m.defineTask.mock.calls[0]![1]()).toBe(1);
});
it('registers only once for concurrent callers and skips an already registered task',async()=>{
  m.registerTask.mockReset().mockResolvedValue(undefined);
  m.taskRegistered.mockReset().mockResolvedValueOnce(false).mockResolvedValue(true);
  const icons=await import('../src/services/appIcon');
  expect(await Promise.all([icons.registerFestivalIconBackgroundTask(),icons.registerFestivalIconBackgroundTask()])).toEqual([true,true]);
  expect(await icons.registerFestivalIconBackgroundTask()).toBe(true);
  expect(m.registerTask).toHaveBeenCalledExactlyOnceWith('oakawol-festival-icon',{minimumInterval:720});
});
