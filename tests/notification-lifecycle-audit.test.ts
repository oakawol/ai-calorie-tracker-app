import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reminderPlan } from '../shared/appSettingsLogic';
import { sha256 } from '../shared/sha256';

const mocks = vi.hoisted(() => ({
  os:'android',
  pending:[] as {identifier:string;trigger:unknown;content?:unknown}[],
  handler:undefined as undefined|{handleNotification:(notification:any)=>Promise<any>},
  setHandler:vi.fn(),
  addListener:vi.fn(),
  cancel:vi.fn(),
  schedule:vi.fn(),
  getScheduled:vi.fn<()=>Promise<{identifier:string;trigger:unknown;content?:unknown}[]>>(),
  getPermissions:vi.fn(async()=>({granted:true,status:'granted'})),requestPermissions:vi.fn(async()=>({granted:true,status:'granted'})),
  storage:new Map<string,string>(),
}));
vi.mock('react-native',()=>({Platform:{get OS(){return mocks.os;}}}));
vi.mock('expo-constants',()=>({default:{}}));
vi.mock('../src/lib/oracleAuth',()=>({CALORIE_API_URL:'https://example.test',onOracleSessionExpired:()=>undefined,oracleSessionToken:async()=>null}));
vi.mock('../src/services/chatDeliveredTask',()=>({ackDeliveredPayload:async()=>false,clearPendingDeliveredAcks:async()=>undefined,ensureChatDeliveredTask:async()=>undefined,flushPendingDeliveredAcks:async()=>undefined,CHAT_DELIVERED_TASK:'test'}));
vi.mock('@react-native-async-storage/async-storage',()=>({default:{getItem:async(key:string)=>mocks.storage.get(key)??null,setItem:async(key:string,value:string)=>{mocks.storage.set(key,value);}}}));
vi.mock('expo-notifications',()=>({
  setNotificationHandler:mocks.setHandler,
  addNotificationReceivedListener:mocks.addListener,
  getPermissionsAsync:mocks.getPermissions,
  requestPermissionsAsync:mocks.requestPermissions,
  getAllScheduledNotificationsAsync:mocks.getScheduled,
  cancelScheduledNotificationAsync:mocks.cancel,
  scheduleNotificationAsync:mocks.schedule,
  setNotificationCategoryAsync:async()=>undefined,
  setNotificationChannelAsync:async()=>undefined,
  IosAuthorizationStatus:{AUTHORIZED:2,PROVISIONAL:3,EPHEMERAL:4,DENIED:1},
  AndroidImportance:{DEFAULT:3,MAX:5},AndroidNotificationVisibility:{PUBLIC:1},
  SchedulableTriggerInputTypes:{DAILY:'daily'},
}));
const owner='owner', scope=sha256(owner).slice(0,24);
const prefix=`reshape.reminder.v1.${scope}.`;
const settings={wakingTime:'8:00 AM',sleepingTime:'11:00 PM',reminderFrequency:3};
const plan=reminderPlan(settings.wakingTime,settings.reminderFrequency,settings.sleepingTime);
beforeEach(()=>{
  vi.resetModules(); vi.clearAllMocks(); mocks.os='android';
  mocks.getScheduled.mockReset().mockImplementation(async()=>[...mocks.pending]);
  mocks.getPermissions.mockReset().mockResolvedValue({granted:true,status:'granted'});
  mocks.requestPermissions.mockReset().mockResolvedValue({granted:true,status:'granted'});
  mocks.storage.clear(); mocks.storage.set(`@reshape/reminders/${scope}/v1`,'true');
  mocks.pending=plan.map(item=>({identifier:prefix+item.key,trigger:{type:'daily',hour:item.hour,minute:item.minute}}));
  mocks.setHandler.mockImplementation(handler=>{mocks.handler=handler;});
  mocks.cancel.mockImplementation(async id=>{mocks.pending=mocks.pending.filter(item=>item.identifier!==id);});
  mocks.schedule.mockImplementation(async item=>{mocks.pending.push(item); return item.identifier;});
});
describe('reminder schedule and notification ownership',()=>{
  it('wrong trigger time with the correct count is not a valid schedule',async()=>{
    mocks.pending[0]!.trigger={type:'daily',hour:2,minute:0};
    const reminders=await import('../src/services/notifications');
    expect((await reminders.getReminderSettings(owner,settings)).enabled).toBe(false);
  });
  it('unchanged daily schedules stay scheduled instead of cancelling and recreating the entire plan',async()=>{
    const reminders=await import('../src/services/notifications');
    expect((await reminders.activateReminderAccount(owner,settings)).enabled).toBe(true);
    expect(mocks.cancel).not.toHaveBeenCalled();
    expect(mocks.schedule).not.toHaveBeenCalled();
  });
  it('iOS repeating calendar trigger is recognized and wrong key is rejected',async()=>{
    mocks.os='ios';
    mocks.pending=plan.map(item=>({identifier:prefix+item.key,trigger:{type:'calendar',repeats:true,dateComponents:{hour:item.hour,minute:item.minute}}}));
    const reminders=await import('../src/services/notifications');
    expect((await reminders.getReminderSettings(owner,settings)).enabled).toBe(true);
    mocks.pending[0]!.identifier=prefix+'wrong';
    expect((await reminders.getReminderSettings(owner,settings)).enabled).toBe(false);
  });
  it('loading reminders after chat cannot override secret chat suppression',async()=>{
    const chat=await import('../src/services/chatNotifications');
    await chat.ensureNotificationChannels();
    chat.setActiveChatRoom('secret-room',true);
    const reminders=await import('../src/services/notifications');
    await reminders.getReminderSettings(owner,settings);
    expect(mocks.setHandler).toHaveBeenCalledTimes(1);
    const behavior=await mocks.handler?.handleNotification({request:{content:{data:{secret:true}}}});
    expect(behavior?.shouldShowBanner).toBe(false);
    const reminder=await mocks.handler?.handleNotification({request:{content:{data:{reshapeReminder:true}}}});
    expect(reminder?.shouldShowBanner).toBe(true);
  });
});

describe('reminder reconciliation',()=>{
  it('removes an old account schedule while keeping the current correct schedule',async()=>{
    mocks.pending.push({identifier:'reshape.reminder.v1.other.breakfast',trigger:{type:'daily',hour:2,minute:0}});
    const reminders=await import('../src/services/notifications');
    expect((await reminders.activateReminderAccount(owner,settings)).enabled).toBe(true);
    expect(mocks.cancel).toHaveBeenCalledTimes(1);
    expect(mocks.cancel).toHaveBeenCalledWith('reshape.reminder.v1.other.breakfast');
    expect(mocks.schedule).not.toHaveBeenCalled();
  });
  it('replaces a wrong time and detects partial scheduling failures',async()=>{
    mocks.pending[0]!.trigger={type:'daily',hour:2,minute:0};
    const reminders=await import('../src/services/notifications');
    expect((await reminders.activateReminderAccount(owner,settings)).enabled).toBe(true);
    expect(mocks.schedule).toHaveBeenCalledTimes(plan.length);
    mocks.pending[0]!.trigger={type:'daily',hour:2,minute:0};
    mocks.schedule.mockRejectedValueOnce(new Error('scheduler temporarily unavailable'));
    await expect(reminders.activateReminderAccount(owner,settings)).rejects.toThrow('could not be restored');
    expect((await reminders.getReminderSettings(owner,settings)).enabled).toBe(false);
  });
});

it('an obsolete milestone does not schedule a notification after permission checking', async()=>{
  const chat=await import('../src/services/chatNotifications');
  let resolve!:(value:{granted:boolean;status:string})=>void;
  mocks.getPermissions.mockReturnValueOnce(new Promise(done=>{resolve=done;}));
  let current=true;
  const result=chat.checkStepMilestones(9000,8000,owner,()=>current);
  await vi.waitFor(()=>expect(mocks.getPermissions).toHaveBeenCalledTimes(1));
  current=false;
  resolve({granted:true,status:'granted'});
  expect(await result).toBeNull();
  expect(mocks.schedule).not.toHaveBeenCalled();
});

it('late permission approval cannot schedule the earlier account’s reminders after a switch', async()=>{
  const reminders=await import('../src/services/notifications');
  await reminders.activateReminderAccount(owner, settings);
  mocks.pending=[];
  mocks.getPermissions.mockResolvedValueOnce({granted:false,status:'undetermined'});
  let approve!:(v:{granted:boolean;status:string})=>void;
  mocks.requestPermissions.mockImplementationOnce(()=>new Promise(done=>{approve=done;}));
  const old=reminders.setRemindersEnabled(true,owner,settings);
  const rejected=expect(old).rejects.toThrow('account changed');
  await vi.waitFor(()=>expect(approve).toBeDefined());
  const switched=reminders.activateReminderAccount('new-owner',settings);
  approve({granted:true,status:'granted'});
  await rejected;
  await switched;
  expect(mocks.schedule).not.toHaveBeenCalled();
  expect(mocks.storage.get("@reshape/reminders/"+scope+"/v1")).toBe('true');
  await expect(reminders.setRemindersEnabled(true,owner,settings)).rejects.toThrow('account changed');
});
it('switch during an in-progress schedule stops old-owner creation and restores current owner',async()=>{
  const reminders=await import('../src/services/notifications');
  await reminders.activateReminderAccount(owner,settings);
  mocks.pending=[];
  const newScope=sha256('new-owner').slice(0,24);
  mocks.storage.set("@reshape/reminders/"+newScope+"/v1",'true');
  let finish!:()=>void;
  mocks.schedule.mockImplementationOnce(async item=>{
    await new Promise<void>(done=>{finish=done;});
    mocks.pending.push(item); return item.identifier;
  });
  const old=reminders.setRemindersEnabled(true,owner,settings);
  const rejected=expect(old).rejects.toThrow('account changed');
  await vi.waitFor(()=>expect(finish).toBeDefined());
  const switched=reminders.activateReminderAccount('new-owner',settings);
  finish();
  await rejected;
  expect((await switched).enabled).toBe(true);
  expect(mocks.pending.every(item=>item.identifier.startsWith("reshape.reminder.v1."+newScope+"."))).toBe(true);
  expect(mocks.schedule.mock.calls.filter(([item])=>item.identifier.startsWith(prefix))).toHaveLength(1);
});

it('local chat, game and music notifications cannot leak old account content after permission read', async()=>{
  const api=await import('../src/services/chatNotifications');
  api.setNtfyCompanionOwner(owner);
  let resolve!:(v:{granted:boolean;status:string})=>void;
  const pendingPermission=new Promise<{granted:boolean;status:string}>(done=>{resolve=done;});
  mocks.getPermissions.mockReturnValue(pendingPermission);
  const message={roomId:'shared-room',id:'message-1',userId:'peer',senderName:'Private peer',kind:'text',text:'Private message'};
  const invite={id:'invite-1',hostUserId:'peer',hostName:'Private peer',title:'Private song',accepted:[],declined:[]};
  const jobs=[
    api.notifyChatMessage('Private room',message as never,owner),
    api.notifyMusicInvite('shared-room',invite as never,owner),
    api.notifyGameMove('Private room','shared-room','game-1',{text:'Private game',version:1}),
  ];
  await vi.waitFor(()=>expect(mocks.getPermissions).toHaveBeenCalledTimes(3));
  api.setNtfyCompanionOwner('new-owner');
  resolve({granted:true,status:'granted'});
  await Promise.all(jobs);
  expect(mocks.schedule).not.toHaveBeenCalled();
  // Same shared chat ID is valid for the new member, but the old
  // account's in-flight events must not claim its dedupe key.
  await api.notifyChatMessage('Shared room',message as never,'new-owner');
  expect(mocks.schedule).toHaveBeenCalledTimes(1);
});

it('a stale failed native banner cannot remove the active account’s dedupe claim',async()=>{
  const api=await import('../src/services/chatNotifications');
  api.setNtfyCompanionOwner(owner);
  let fail!:(e:Error)=>void;
  mocks.schedule.mockImplementationOnce(()=>new Promise((_resolve,reject)=>{fail=reject;}));
  const message={roomId:'shared-room',id:'message-1',userId:'peer',senderName:'Peer',kind:'text',text:'Shared message'};
  const old=api.notifyChatMessage('Room',message as never,owner);
  await vi.waitFor(()=>expect(fail).toBeDefined());
  api.setNtfyCompanionOwner('new-owner');
  await api.notifyChatMessage('Room',message as never,'new-owner');
  fail(new Error('Native notification failed'));
  await old;
  await api.notifyChatMessage('Room',message as never,'new-owner');
  expect(mocks.schedule).toHaveBeenCalledTimes(2);
});

it('step milestone permission and queue reads crossing local midnight cannot consume next day',async()=>{
  const chat=await import('../src/services/chatNotifications');
  vi.useFakeTimers({toFake:['Date']});
  try {
    vi.setSystemTime(new Date(2026,11,25,23,59,59));
    let resolve!:(v:{granted:boolean;status:string})=>void;
    mocks.getPermissions.mockReturnValueOnce(new Promise(done=>{resolve=done;}));
    const first=chat.checkStepMilestones(9000,8000,owner);
    await vi.waitFor(()=>expect(mocks.getPermissions).toHaveBeenCalledTimes(1));
    const second=chat.checkStepMilestones(10000,8000,owner);
    vi.setSystemTime(new Date(2026,11,26,0,0,1));
    resolve({granted:true,status:'granted'});
    expect(await Promise.all([first,second])).toEqual([null,null]);
    expect(mocks.schedule).not.toHaveBeenCalled();
    expect(await chat.checkStepMilestones(3000,8000,owner)).not.toBeNull();
    expect(mocks.schedule).toHaveBeenCalledTimes(1);
    expect(mocks.storage.has('@oakawol/step-milestones/'+owner+'/2026-12-26')).toBe(true);
    expect(mocks.storage.has('@oakawol/step-milestones/'+owner+'/2026-12-25')).toBe(false);
  }finally{vi.useRealTimers();}
});

it('a passive settings read retries an old native snapshot after a toggle completes', async()=>{
  const reminders=await import('../src/services/notifications');
  await reminders.activateReminderAccount(owner,settings);
  const oldSchedule=[...mocks.pending];
  let release!:(items:typeof oldSchedule)=>void;
  mocks.getScheduled.mockImplementationOnce(()=>new Promise(done=>{release=done;}));
  const reading=reminders.getReminderSettings(owner,settings);
  await vi.waitFor(()=>expect(release).toBeDefined());
  expect((await reminders.setRemindersEnabled(false,owner,settings)).enabled).toBe(false);
  release(oldSchedule);
  // The first Promise.all read sampled the previously enabled opt-in;
  // returning that obsolete result used to overwrite the newly disabled flag.
  expect((await reading).enabled).toBe(false);
});
it('a passive settings read cannot resolve into a new account using an old permission snapshot',async()=>{
  const reminders=await import('../src/services/notifications');
  await reminders.activateReminderAccount(owner,settings);
  let release!:(items:typeof mocks.pending)=>void;
  mocks.getScheduled.mockImplementationOnce(()=>new Promise(done=>{release=done;}));
  const reading=reminders.getReminderSettings(owner,settings);
  const rejected=expect(reading).rejects.toThrow('account changed');
  await vi.waitFor(()=>expect(release).toBeDefined());
  await reminders.activateReminderAccount('next',settings);
  release([]);
  await rejected;
});
