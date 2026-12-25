import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({
  token: 'old-session' as string | null,
  onState: null as null | ((state:string)=>void),
  read: vi.fn(), write: vi.fn(), remove: vi.fn(),
}));
vi.mock('react-native',()=>({Platform:{OS:'ios'},AppState:{addEventListener:(_event:string,fn:(value:string)=>void)=>{state.onState=fn;return {remove:()=>undefined};}}}));
vi.mock('expo-secure-store',()=>({AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY:7,WHEN_UNLOCKED_THIS_DEVICE_ONLY:6,getItemAsync:state.read,setItemAsync:state.write,deleteItemAsync:state.remove}));
beforeEach(()=>{
  vi.resetModules();state.token='old-session';state.onState=null;
  state.read.mockReset().mockImplementation(async()=>state.token);
  state.write.mockReset().mockImplementation(async(_key:string,token:string)=>{state.token=token;});
  state.remove.mockReset().mockImplementation(async()=>{state.token=null;});
});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
const success=(body:unknown)=>new Response(JSON.stringify(body),{status:200,headers:{'Content-Type':'application/json'}});
const login=()=>success({token:'new-session',user:{id:'new',email:'new@example.test'}});

describe('authentication lifecycle and malformed transport',()=>{
  it('does not restore a logged out session after both secure deletion and overwrite fail',async()=>{
    const auth=await import('../src/lib/oracleAuth');
    await auth.oracleSessionToken();
    state.remove.mockRejectedValue(new Error('locked'));
    state.write.mockRejectedValue(new Error('locked'));
    vi.stubGlobal('fetch',vi.fn(async()=>success({ok:true})));
    await auth.oracleLogout();
    state.onState?.('background');
    expect(await auth.oracleSessionToken()).toBeNull();
    expect(state.read).toHaveBeenCalledTimes(1);
  });
  it('keeps a pending secure token write authoritative during background transitions',async()=>{
    const auth=await import('../src/lib/oracleAuth');
    await auth.oracleSessionToken();
    let finish!:()=>void;
    state.write.mockImplementationOnce(async(_key:string,token:string)=>new Promise<void>(resolve=>{finish=()=>{state.token=token;resolve();};}));
    vi.stubGlobal('fetch',vi.fn(async()=>login()));
    const pending=auth.verifyEmailOtp('new@example.test','123456');
    await vi.waitFor(()=>expect(state.write).toHaveBeenCalledTimes(1));
    try {
      state.onState?.('background');
      expect(await auth.oracleSessionToken()).toBe('new-session');
    } finally {finish();await pending;}
  });
  it('rejects malformed successful diary responses and does not clear a valid session',async()=>{
    const auth=await import('../src/lib/oracleAuth');
    vi.stubGlobal('fetch',vi.fn(async()=>new Response('<invalid>',{status:200})));
    await expect(auth.oracleLoadDiary()).rejects.toThrow();
    await expect(auth.oracleCurrentUser()).rejects.toThrow();
    expect(await auth.oracleSessionToken()).toBe('old-session');
  });
  it('rejects JSON null or array rather than treating these as a successful save',async()=>{
    const auth=await import('../src/lib/oracleAuth');
    for (const body of [null,[],42]) {
      vi.stubGlobal('fetch',vi.fn(async()=>success(body)));
      await expect(auth.oracleSaveDiary({})).rejects.toThrow();
    }
  });
  it('coalesces simultaneous 401 expiry notifications and clears timers',async()=>{
    const auth=await import('../src/lib/oracleAuth');
    await auth.oracleSessionToken();
    const handler=vi.fn(async()=>undefined);
    auth.onOracleSessionExpired(handler);
    vi.useFakeTimers();
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({error:'expired'}),{status:401})));
    await Promise.allSettled(Array.from({length:8},()=>auth.oracleLoadDiary()));
    expect(handler).toHaveBeenCalledTimes(1);
    expect(state.remove).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('scanner unauthorized requests also run the expiry cleanup',async()=>{
    const auth=await import('../src/lib/oracleAuth');
    const handler=vi.fn(async()=>undefined);
    auth.onOracleSessionExpired(handler);
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({error:'expired'}),{status:401})));
    await expect(auth.oracleScannerRequest('/scanner/photo',{})).rejects.toThrow('expired');
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

it('a failed secure read after background during logout cannot revive the old token',async()=>{
  const auth=await import('../src/lib/oracleAuth');
  let reply!:(response:Response)=>void;
  vi.stubGlobal('fetch',vi.fn(async()=>new Promise<Response>(resolve=>{reply=resolve;})));
  const logout=auth.oracleLogout();
  await vi.waitFor(()=>expect(reply).toBeDefined());
  state.onState?.('background');
  state.read.mockRejectedValueOnce(new Error('locked'));
  reply(success({ok:true}));
  await logout;
  expect(await auth.oracleSessionToken()).toBeNull();
});
it('malformed 401 is still unauthorized and a valid empty HTTP 204 is accepted',async()=>{
  const auth=await import('../src/lib/oracleAuth');
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(null,{status:204})));
  await expect(auth.requestEmailOtp('a@example.test')).resolves.toBeUndefined();
  vi.stubGlobal('fetch',vi.fn(async()=>new Response('invalid',{status:401})));
  await expect(auth.oracleLoadDiary()).rejects.toMatchObject({status:401});
  expect(await auth.oracleSessionToken()).toBeNull();
});
it('late unauthorized response for old session cannot clear a newer successful login',async()=>{
  const auth=await import('../src/lib/oracleAuth');
  let reply!:(response:Response)=>void;
  const fetchMock=vi.fn(async()=>new Promise<Response>(resolve=>{reply=resolve;}));
  vi.stubGlobal('fetch',fetchMock);
  const old=auth.oracleLoadDiary().catch(error=>error);
  await vi.waitFor(()=>expect(reply).toBeDefined());
  vi.stubGlobal('fetch',vi.fn(async()=>login()));
  await auth.verifyEmailOtp('new@example.test','123456');
  const handler=vi.fn(async()=>undefined);
  auth.onOracleSessionExpired(handler);
  reply(new Response('invalid',{status:401}));
  expect(await old).toMatchObject({status:401});
  expect(await auth.oracleSessionToken()).toBe('new-session');
  expect(handler).not.toHaveBeenCalled();
});


it('only accepts an explicit absent diary or a versioned record', async()=>{
  const auth=await import('../src/lib/oracleAuth');
  for(const body of [{},{data:null},{data:[] ,updatedAt:1},{data:{},updatedAt:null},{data:{},updatedAt:-1},{data:{},updatedAt:1.5},{data:null,updatedAt:5}]) {
    vi.stubGlobal('fetch',vi.fn(async()=>success(body)));
    await expect(auth.oracleLoadDiary()).rejects.toThrow('invalid diary');
  }
  vi.stubGlobal('fetch',vi.fn(async()=>success({data:null,updatedAt:null})));
  await expect(auth.oracleLoadDiary()).resolves.toEqual({data:null,updatedAt:null});
  vi.stubGlobal('fetch',vi.fn(async()=>success({data:{foods:[]},updatedAt:100})));
  await expect(auth.oracleLoadDiary()).resolves.toEqual({data:{foods:[]},updatedAt:100});
});

it('rejects unversioned or invalid successful saves instead of losing sync base',async()=>{
  const auth=await import('../src/lib/oracleAuth');
  for(const body of [{},{updatedAt:null},{updatedAt:0},{updatedAt:1.5},{updatedAt:'1'}]) {
    vi.stubGlobal('fetch',vi.fn(async()=>success(body)));
    await expect(auth.oracleSaveDiary({})).rejects.toThrow('invalid diary save');
  }
  vi.stubGlobal('fetch',vi.fn(async()=>success({updatedAt:100})));
  await expect(auth.oracleSaveDiary({})).resolves.toBe(100);
});

describe('private photo and diary operation ownership', () => {
  it('rejects diary requests explicitly pinned to an inactive token without any network call', async () => {
    const auth=await import('../src/lib/oracleAuth');
    const network=vi.fn(async()=>success({}));
    vi.stubGlobal('fetch',network);
    await expect(auth.oracleLoadDiary('other-token')).rejects.toThrow('account changed');
    await expect(auth.oracleSaveDiary({},null,undefined,'other-token')).rejects.toThrow('account changed');
    await expect(auth.oracleDeletePhoto('photo-id','other-token')).rejects.toThrow('account changed');
    await expect(auth.oracleUploadProfilePhoto('photo','other-token')).rejects.toThrow('account changed');
    expect(network).not.toHaveBeenCalled();
  });
  it('rejects a successful late diary response from an older session', async () => {
    const auth=await import('../src/lib/oracleAuth');
    let reply!:(response:Response)=>void;
    const transport=vi.fn(async()=>new Promise<Response>(resolve=>{reply=resolve;}));
    vi.stubGlobal('fetch',transport);
    const result=auth.oracleLoadDiary('old-session').catch(error=>error);
    await vi.waitFor(()=>expect(reply).toBeDefined());
    vi.stubGlobal('fetch',vi.fn(async()=>login()));
    await auth.verifyEmailOtp('new@example.test','123456');
    reply(success({data:{logs:[]},updatedAt:1}));
    expect(await result).toMatchObject({message:expect.stringContaining('account changed')});
  });
  it('rejects late successful old profile photo upload after a new login', async () => {
    const auth=await import('../src/lib/oracleAuth');
    let reply!:(response:Response)=>void;
    const transport=vi.fn(async()=>new Promise<Response>(resolve=>{reply=resolve;}));
    vi.stubGlobal('fetch',transport);
    const result=auth.oracleUploadProfilePhoto('photo','old-session').catch(error=>error);
    await vi.waitFor(()=>expect(reply).toBeDefined());
    vi.stubGlobal('fetch',vi.fn(async()=>login()));
    await auth.verifyEmailOtp('new@example.test','123456');
    reply(success({updatedAt:1}));
    expect(await result).toMatchObject({message:expect.stringContaining('account changed')});
  });
});

it('explicit deletion and logout never adopt a newer global credential', async()=>{
  const auth=await import('../src/lib/oracleAuth');
  vi.stubGlobal('fetch',vi.fn(async()=>login()));
  await auth.verifyEmailOtp('new@example.test','123456');
  const network=vi.fn(async()=>success({ok:true}));
  vi.stubGlobal('fetch',network);
  await expect(auth.oracleDeleteAccount('old-session')).rejects.toThrow('account changed');
  await expect(auth.oracleLogout('old-session')).rejects.toThrow('account changed');
  expect(network).not.toHaveBeenCalled();
  await auth.oracleLogout('new-session',true);
  expect(network).not.toHaveBeenCalled();
  expect(await auth.oracleSessionToken()).toBeNull();
});

describe('weekly report privacy preference ownership', () => {
  it('passes the rendered owner through the Profile action to a verified token', () => {
    const profile=readFileSync('client/screens/ProfileScreen.tsx','utf8');
    const store=readFileSync('src/store.tsx','utf8');
    expect(profile).toContain('n.weeklyReportEmail(n.user.id)');
    expect(profile).toContain('n.setWeeklyReportEmail(value, ownerAtTap)');
    expect(store).toContain('currentMutation({ owner: expectedOwner, turn })');
    expect(store).toContain('(await oracleCurrentUser(token))?.id !== expectedOwner');
    expect(store).toContain('oracleSetWeeklyReportPreference(enabled, token)');
  });
  it('rejects an old account preference read or write without sending a newer credential', async () => {
    const auth=await import('../src/lib/oracleAuth');
    vi.stubGlobal('fetch',vi.fn(async()=>login()));
    await auth.verifyEmailOtp('new@example.test','123456');
    const network=vi.fn(async()=>success({weeklyReportEmail:true}));
    vi.stubGlobal('fetch',network);
    await expect(auth.oracleWeeklyReportPreference('old-session')).rejects.toThrow('account changed');
    await expect(auth.oracleSetWeeklyReportPreference(false,'old-session')).rejects.toThrow('account changed');
    expect(network).not.toHaveBeenCalled();
  });
  it('does not return a stale account preference when sign-in changes during the read', async () => {
    const auth=await import('../src/lib/oracleAuth');
    let reply!:(response:Response)=>void;
    vi.stubGlobal('fetch',vi.fn(async()=>new Promise<Response>(resolve=>{reply=resolve;})));
    const old=auth.oracleWeeklyReportPreference('old-session').catch(error=>error);
    await vi.waitFor(()=>expect(reply).toBeDefined());
    vi.stubGlobal('fetch',vi.fn(async()=>login()));
    await auth.verifyEmailOtp('new@example.test','123456');
    reply(success({weeklyReportEmail:false}));
    expect(await old).toMatchObject({message:expect.stringContaining('account changed')});
  });
  it('rejects missing or invalid preference values instead of reporting opt-in', async () => {
    const auth=await import('../src/lib/oracleAuth');
    for (const value of [undefined,null,'false',0]) {
      vi.stubGlobal('fetch',vi.fn(async()=>success({weeklyReportEmail:value})));
      await expect(auth.oracleWeeklyReportPreference('old-session')).rejects.toThrow('invalid');
      await expect(auth.oracleSetWeeklyReportPreference(false,'old-session')).rejects.toThrow('invalid');
    }
    vi.stubGlobal('fetch',vi.fn(async()=>success({weeklyReportEmail:false})));
    await expect(auth.oracleWeeklyReportPreference('old-session')).resolves.toBe(false);
  });
});
it('verified owner token rejects stale queue ownership after a direct OTP switch', async()=>{const auth=await import('../src/lib/oracleAuth');vi.stubGlobal('fetch',vi.fn(async()=>login()));await auth.verifyEmailOtp('new@example.test','123456');const network=vi.fn(async()=>success({}));vi.stubGlobal('fetch',network);await expect(auth.oracleSessionTokenForOwner('old')).rejects.toThrow('account changed');await expect(auth.oracleSessionTokenForOwner('new')).resolves.toBe('new-session');expect(network).not.toHaveBeenCalled();});
it('unknown stored token verifies its owner once and refuses a mismatched owner',async()=>{const auth=await import('../src/lib/oracleAuth');const network=vi.fn(async()=>success({user:{id:'old',email:'old@example.test'}}));vi.stubGlobal('fetch',network);await expect(auth.oracleSessionTokenForOwner('new')).rejects.toThrow('account changed');await expect(auth.oracleSessionTokenForOwner('old')).resolves.toBe('old-session');expect(network).toHaveBeenCalledTimes(1);});
it('aborted scanner request while session storage waits never dispatches fetch',async()=>{const auth=await import('../src/lib/oracleAuth');let finish!:(token:string)=>void;state.read.mockImplementationOnce(()=>new Promise<string>(resolve=>{finish=resolve;}));const controller=new AbortController();const network=vi.fn(async()=>success({ok:true}));vi.stubGlobal('fetch',network);const pending=auth.oracleScannerRequest('/scanner/photo',{},controller.signal).catch(error=>error);await vi.waitFor(()=>expect(finish).toBeDefined());controller.abort();finish('old-session');expect(await pending).toMatchObject({message:expect.stringContaining('timed out')});expect(network).not.toHaveBeenCalled();});
