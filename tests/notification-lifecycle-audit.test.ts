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
  getPermissions:vi.fn(async()=>({granted:true,status:'granted'})),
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
  getAllScheduledNotificationsAsync:async()=>[...mocks.pending],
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
