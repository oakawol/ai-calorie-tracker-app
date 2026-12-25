import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {describe,expect,it,vi} from 'vitest';
import ts from 'typescript';
import {chatCalendarDateLabel,chatClockLabel,chatDayLabel,localDate,sameChatTimestampMinute} from '../shared/dates';
import {diaryDateFor} from '../shared/appSettingsLogic';
import {socialRowPropsEqual} from '../shared/socialRowMemo';
const room=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
const coach=readFileSync('client/screens/AiChatScreen.tsx','utf8');
const store=readFileSync('src/store.tsx','utf8');
const between=(s:string,a:string,b:string)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
function run(source:string,result:string,scope:Record<string,unknown>,jsx=false){
 return new Function(...Object.keys(scope),ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,...(jsx?{jsx:ts.JsxEmit.React}:{})}}).outputText+';return '+result)(...Object.values(scope));
}
describe('stable local calendar formatting across live timezone changes',()=>{
 it('warms real formatter caches in UTC then changes timezone without reloading module',()=>{
   const compiled=ts.transpileModule(readFileSync('shared/dates.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
   const script=`const assert=require('node:assert/strict');const exports={};${compiled}
     process.env.TZ='UTC';const now=new Date('2026-12-10T12:00:00Z');
     const warm=Date.parse('2026-11-20T22:30:00Z');
     exports.chatDayLabel(warm,'weekday',now);exports.chatDayLabel(warm,'plain',now);exports.chatTimeLabel(warm,now);exports.formatDate('2026-11-20');
     for(const tz of ['Asia/Kolkata','Pacific/Kiritimati','America/Los_Angeles','UTC']){
       process.env.TZ=tz;
       const at=Date.parse('2026-11-22T22:30:00Z'),date=new Date(at);
       assert.equal(exports.chatDayLabel(at,'weekday',now),date.toLocaleDateString([],{weekday:'short',day:'numeric',month:'short',year:'numeric'}),tz);
       assert.equal(exports.chatDayLabel(at,'plain',now),date.toLocaleDateString([],{day:'numeric',month:'short',year:'numeric'}),tz);
       assert.equal(exports.chatTimeLabel(at,now),date.toLocaleDateString([],{day:'numeric',month:'short'}),tz);
       assert.equal(exports.chatCalendarDateLabel(at),date.toLocaleDateString([],{day:'numeric',month:'short',year:'numeric'}),tz);
       assert.equal(exports.formatDate('2026-11-23'),'Nov 23',tz);
       assert.equal(exports.chatClockLabel(at),date.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true}).toLowerCase().replace(/\\s+/g,' '),tz);
     }
     process.env.TZ='America/Phoenix';
     const winterAt=Date.parse('2026-12-25T12:00:00Z'),summerAt=Date.parse('2026-07-02T06:30:00Z');
     const phoenix=exports.deviceCalendarTimeZone(),phoenixOffset=new Date(winterAt).getTimezoneOffset(),phoenixDay=exports.localDate(new Date(summerAt));
     process.env.TZ='America/Denver';
     assert.equal(new Date(winterAt).getTimezoneOffset(),phoenixOffset);
     assert.notEqual(exports.deviceCalendarTimeZone(),phoenix);
     assert.notEqual(exports.localDate(new Date(summerAt)),phoenixDay);
     `;
   const result=spawnSync(process.execPath,['-e',script],{env:{...process.env,TZ:'UTC'},encoding:'utf8'});
   expect(result.stderr).toBe('');expect(result.status).toBe(0);
 });
});
describe('chat calendar subscriptions and real memo rollover',()=>{
 it('existing rollDate updates true calendar at midnight with diary cutoff preserved, and no same-day change',()=>{
   vi.useFakeTimers();
   try{
     vi.setSystemTime(new Date(2026,11,24,23,59));
     let calendar=localDate(),offset=new Date().getTimezoneOffset(),today=diaryDateFor(new Date(),4),zone='America/Phoenix',detectedZone=zone,changes=0;
     const todayRef={current:today},setToday=vi.fn((value:string)=>{today=value});
     const roller=run(between(store,'const rollDate =','const activation = createActivationTracker'),'rollDate',{
       localDate,diaryDateFor,deviceCalendarTimeZone:()=>detectedZone,todayRef,dataRef:{current:{appSettings:{dayCutoffHour:4}}},
       setCalendarDate:(f:(value:string)=>string)=>{const n=f(calendar);if(n!==calendar)changes++;calendar=n},
       setCalendarTimezoneOffset:(f:(value:number)=>number)=>{const n=f(offset);if(n!==offset)changes++;offset=n},
       setCalendarTimezoneId:(f:(value:string)=>string)=>{const n=f(zone);if(n!==zone)changes++;zone=n},
       setSelectedDate:vi.fn(),setToday});
     roller();expect(changes).toBe(0);
     vi.setSystemTime(new Date(2026,11,25,0,1));roller();expect(calendar).toBe('2026-12-25');expect(today).toBe('2026-12-24');expect(changes).toBe(1);
     roller();expect(changes).toBe(1);expect(setToday).not.toHaveBeenCalled();
     detectedZone='America/Denver';roller();expect(zone).toBe('America/Denver');expect(changes).toBe(2);roller();expect(changes).toBe(2);
     expect(store).toContain('const calendarTimer = setInterval(rollDate, 30000)');
     expect(store).toContain('if (activation.observe(state)) { rollDate();');
   }finally{vi.useRealTimers()}
 });
 it('actual Room and Coach memo callbacks invalidate relative labels at calendar midnight while message references stay stable',()=>{
   const messages=[{id:'m',kind:'text',userId:'me',createdAt:new Date(2026,11,24,23,30).getTime()}];
   let now=new Date(2026,11,24,23,59);
   for(const isRoom of [true,false]){
     const source=isRoom?between(room,'const displayItems = useMemo','const roomLargeAlbum'):between(coach,'const messageItems = useMemo','const isInverted');
     let deps:unknown[]|undefined,cached:unknown;
     const useMemo=(cb:()=>unknown,next:unknown[])=>{if(!deps||deps.some((value,i)=>!Object.is(value,next[i]))||deps.length!==next.length){deps=next;cached=cb()}return cached};
     const scope={useMemo,messages,visibleMessages:messages,unreadAnchor:null,activeRoomId:'r',roomSearch:'',me:'me',
       mediaBatchIdentity:()=>null,sameChatTimestampMinute,sameMinuteChatRun:()=>false,dayLabel:(at:number)=>chatDayLabel(at,isRoom?'weekday':'plain',now)};
     now=new Date(2026,11,24,23,59);let zone='America/Phoenix';
     const render=()=>run(source,isRoom?'displayItems':'messageItems',{...scope,chatCalendarKey:localDate(now)+':'+now.getTimezoneOffset()+':'+zone});
     const before=render();expect(before[0].day).toBe('Today');expect(render()).toBe(before);
     now=new Date(2026,11,25,0,1);const midnight=render();expect(midnight[0].day).toBe('Yesterday');
     expect(render()).toBe(midnight);zone='America/Denver';expect(render()).not.toBe(midnight);
   }
 });
 it('calendar key invalidates memoized Social rows but unchanged key does not',()=>{
   const base={room:{},index:0,actionsOpen:false,typers:null,recorders:null,me:'me',colors:{},dm:{},busy:false,notificationBusy:false,renderRowRef:{},calendarKey:'2026-12-24:-330'};
   expect(socialRowPropsEqual(base,{...base})).toBe(true);expect(socialRowPropsEqual(base,{...base,calendarKey:'2026-12-25:-330'})).toBe(false);
   expect(room).toContain('const chatRowContextKey = [chatCalendarKey,');
   expect(coach).toContain('spriteId, themeMode, chatCalendarKey]);');
 });
});
describe('system stack dates without changing grouped row identity',()=>{
 it('actual collapsed and expanded JSX contains range and distinct absolute dates across days; same day keeps clocks only',()=>{
   const source=between(room,"  if (item.kind === 'stack') {\n    const group = item.messages;","  const message = item.message;");
   const React={createElement:(type:unknown,props:unknown,...children:unknown[])=>({type,props,children})};
   function texts(node:any):string[]{if(node==null||node===false)return [];if(typeof node==='string'||typeof node==='number')return [String(node)];if(Array.isArray(node))return node.flatMap(texts);return texts(node.children);}
   const scope={React,View:'View',Text:'Text',FeedbackPressable:'FeedbackPressable',styles:{},dm:{},activeTheme:null,wallpaperContrast:false,WALLPAPER_CONTRAST:{},expandedStacks:new Set(['stack']),setExpandedStacks:vi.fn(),highlightId:null,localDate,chatCalendarDateLabel,chatClockLabel};
   const entry=(id:string,day:number)=>({id,text:'System event',createdAt:new Date(2026,11,day,19).getTime()});
   const render=(messages:unknown[])=>texts(run('function render(item){'+source+'}','render',{...scope},true)({kind:'stack',key:'stack',messages,day:'Today',showDay:false})).join('');
   const first=entry('a',24),second=entry('b',25);
   const across=render([first,second]);expect(across).toContain(chatCalendarDateLabel(first.createdAt)+' – '+chatCalendarDateLabel(second.createdAt));
   expect(across).toContain(chatCalendarDateLabel(first.createdAt)+' · 7:00 pm');expect(across).toContain(chatCalendarDateLabel(second.createdAt)+' · 7:00 pm');
   const same=render([first,entry('b',24)]);expect(same).not.toContain(chatCalendarDateLabel(first.createdAt));expect(same).toContain('7:00 pm');
   expect(room).toContain("if (last?.kind === 'stack') last.messages.push(message);");
 });
});
