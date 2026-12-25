import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pushTokenPersistKey } from '../shared/pushTokenPersist';
const state = vi.hoisted(() => ({
  session: 'old-session',
  items: new Map<string,string>(),
  clear: vi.fn(async (_session: string) => undefined),
}));
vi.mock('react-native',()=>({Platform:{OS:'android'}}));
vi.mock('expo-constants',()=>({default:{}}));
vi.mock('../src/lib/oracleAuth',()=>({CALORIE_API_URL:'https://example.test',onOracleSessionExpired:()=>undefined,oracleSessionToken:async()=>state.session}));
vi.mock('../src/services/chatDeliveredTask',()=>({ackDeliveredPayload:async()=>false,clearPendingDeliveredAcks:state.clear,ensureChatDeliveredTask:async()=>undefined,flushPendingDeliveredAcks:async()=>undefined,CHAT_DELIVERED_TASK:'test'}));
vi.mock('@react-native-async-storage/async-storage',()=>({default:{
  getItem:async(key:string)=>state.items.get(key)??null,
  setItem:async(key:string,value:string)=>{state.items.set(key,value);},
  getAllKeys:async()=>[...state.items.keys()],
  multiRemove:async(keys:string[])=>{for(const key of keys)state.items.delete(key);},
  removeItem:async(key:string)=>{state.items.delete(key);},
}}));
vi.mock('expo-notifications',()=>({
  setNotificationHandler:()=>undefined,addNotificationReceivedListener:()=>undefined,
  setNotificationCategoryAsync:async()=>undefined,setNotificationChannelAsync:async()=>undefined,
  getPermissionsAsync:async()=>({granted:true,status:'granted'}),getDevicePushTokenAsync:async()=>({data:'same-device-token'}),
  addPushTokenListener:()=>undefined,
  AndroidImportance:{DEFAULT:3,MAX:5},AndroidNotificationVisibility:{PUBLIC:1},
}));
beforeEach(()=>{vi.resetModules();state.session='old-session';state.items.clear();state.clear.mockClear();});
afterEach(()=>vi.unstubAllGlobals());
function mockFetch(){
  const calls: {method?:string;authorization?:string}[]=[];
  vi.stubGlobal('fetch',vi.fn(async(_url:string,init:RequestInit)=>{
    calls.push({method:init.method,authorization:(init.headers as Record<string,string>).Authorization});
    return new Response('{}',{status:200});
  }));
  return calls;
}
it('late old-session unregister neither deletes nor invalidates newer registration',async()=>{
  const calls=mockFetch();
  const api=await import('../src/services/chatNotifications');
  expect((await api.registerChatNotifications()).push).toBe(true);
  state.session='new-session';
  expect((await api.registerChatNotifications()).push).toBe(true);
  await api.unregisterChatNotifications('old-session');
  expect((await api.registerChatNotifications()).push).toBe(true);
  expect(calls.map(call=>call.method)).toEqual(['POST','POST']);
  expect(state.clear).toHaveBeenCalledWith('old-session');
  expect(state.items.has(pushTokenPersistKey('new-session'))).toBe(true);
  await api.unregisterChatNotifications('new-session');
  expect(calls.at(-1)).toEqual({method:'DELETE',authorization:'Bearer new-session'});
  expect(state.items.has(pushTokenPersistKey('new-session'))).toBe(false);
});
it('cold stale session unregister preserves a newer persisted device registration',async()=>{
  const calls=mockFetch();
  state.session='new-session';
  state.items.set(pushTokenPersistKey('new-session'),JSON.stringify({token:'same-device-token',tokenType:'native',registeredAt:1}));
  const api=await import('../src/services/chatNotifications');
  await api.unregisterChatNotifications('old-session');
  expect(calls).toEqual([]);
  expect(state.items.has(pushTokenPersistKey('new-session'))).toBe(true);
});
it('a push test started on account A never sends a test notification to B after registration', async()=>{
  let resolve!: (r: Response) => void;
  const calls:string[]=[];
  vi.stubGlobal('fetch', vi.fn((url:string) => {
    calls.push(url);
    return new Promise<Response>(r=>{resolve=r;});
  }));
  const api=await import('../src/services/chatNotifications');
  const pending=api.sendTestChatPush();
  await vi.waitFor(()=>expect(calls).toHaveLength(1));
  state.session='new-session';
  resolve(new Response('{}',{status:200}));
  expect(await pending).toEqual({attempted:0,accepted:0,reason:'no-session'});
  expect(calls).toEqual(['https://example.test/rooms/push-token']);
});
it('push test rejects malformed success and impossible accepted count', async()=>{
  const outputs:unknown[]=[null,{attempted:1,accepted:2},{attempted:"1",accepted:1},{attempted:2,accepted:1,failures:{unregistered:1,bad:"yes"}}];
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>new Response(JSON.stringify(url.endsWith('/push-test') ? outputs.shift() : {}),{status:200})));
  const api=await import('../src/services/chatNotifications');
  for(let i=0;i<3;i++) expect(await api.sendTestChatPush()).toEqual({attempted:0,accepted:0,reason:'server-error'});
  expect(await api.sendTestChatPush()).toEqual({attempted:2,accepted:1,reason:'sent',failures:{unregistered:1}});
});
