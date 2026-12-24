import { readFileSync } from 'node:fs';
import { transpileModule, ScriptTarget } from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
const screen=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
const a=screen.indexOf('  const hasOpeningMessages');
const b=screen.indexOf('  // New messages follow',a);
const js=transpileModule(screen.slice(a,b),{compilerOptions:{target:ScriptTarget.ES2022}}).outputText;
function fixture(){
 const jump=vi.fn(), bottom=vi.fn();
 let previous:unknown[]|undefined,cleanup:(()=>void)|undefined;
 const useEffect=(work:()=>void|(()=>void),deps:unknown[])=>{
   if(previous&&deps.every((dep,i)=>Object.is(dep,previous![i]))) return;
   cleanup?.(); previous=deps; cleanup=work()??undefined;
 };
 const env={activeRoomId:'room',chatListReady:true,positionedKeyRef:{current:''},chatDraggingRef:{current:false},
   openingSettleUntilRef:{current:0},openRoomTokenRef:{current:1},activeRoomRef:{current:'room'},
   atBottomRef:{current:false},trulyAtEndRef:{current:false},setChatAtBottom:vi.fn(),useEffect,
   jumpToMessageRef:{current:jump},listRef:{current:{scrollToEnd:bottom}},
 };
 const render=new Function('messages','unreadAnchor',...Object.keys(env),js);
 return {env,jump,bottom,render:(length:number,unread:boolean)=>render(Array.from({length}),unread?{roomId:'room',firstUnreadId:'id'}:null,...Object.values(env))};
}
afterEach(()=>vi.useRealTimers());
describe('chat initial scroll lifecycle',()=>{
 it('cached unread jump survives append and equivalent new anchor before timer',()=>{
   vi.useFakeTimers();const f=fixture();f.render(1,true);f.render(2,true);vi.advanceTimersByTime(100);
   expect(f.jump).toHaveBeenCalledExactlyOnceWith('id');
 });
 it('read-chat settle survives append but never jumps after a drag',()=>{
   vi.useFakeTimers();const f=fixture();f.render(1,false);f.render(2,false);vi.advanceTimersByTime(100);expect(f.bottom).toHaveBeenCalledTimes(2);
   f.env.chatDraggingRef.current=true;vi.advanceTimersByTime(500);expect(f.bottom).toHaveBeenCalledTimes(2);
 });
});
