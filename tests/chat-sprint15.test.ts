import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { subscribeChatFullBleed, subscribeChatImmersive, setChatFullBleed, setChatImmersive } from '../shared/chatImmersive';
const screen=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
function run(source:string,scope:Record<string,unknown>) {
  return new Function(...Object.keys(scope),ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText)(...Object.values(scope));
}
describe('secret cleanup global chrome ownership',()=>{
  it('hidden Coach expiry clears local room without switching other tab chrome',()=>{
    const cleanup=screen.indexOf('secretHideCleanupRef.current =');
    const start=screen.indexOf('    activeRoomRef.current = null;',cleanup);
    const end=screen.indexOf('    setLeavingChat(false);',start);
    const activeRoomRef={current:'secret'},secretActiveRoomRef={current:true},screenFocusedRef={current:false},showAiChatRef={current:true},setActiveRoomId=vi.fn(),setActiveChatRoom=vi.fn();
    const calls:boolean[][]=[[],[]];
    setChatImmersive(false);setChatFullBleed(false);
    const unsubI=subscribeChatImmersive(v=>calls[0]!.push(v)),unsubB=subscribeChatFullBleed(v=>calls[1]!.push(v));
    try {
      run(screen.slice(start,end),{activeRoomRef,secretActiveRoomRef,screenFocusedRef,showAiChatRef,setActiveRoomId,setActiveChatRoom,setChatImmersive,setChatFullBleed});
      expect(activeRoomRef.current).toBeNull();expect(secretActiveRoomRef.current).toBe(false);expect(setActiveRoomId).toHaveBeenCalledWith(null);
      expect(setActiveChatRoom).not.toHaveBeenCalled();expect(calls).toEqual([[false],[false]]);
      screenFocusedRef.current=true;
      run(screen.slice(start,end),{activeRoomRef,secretActiveRoomRef,screenFocusedRef,showAiChatRef,setActiveRoomId,setActiveChatRoom,setChatImmersive,setChatFullBleed});
      expect(setActiveChatRoom).toHaveBeenCalledWith(null);expect(calls).toEqual([[false,true],[false,true]]);
      showAiChatRef.current=false;
      run(screen.slice(start,end),{activeRoomRef,secretActiveRoomRef,screenFocusedRef,showAiChatRef,setActiveRoomId,setActiveChatRoom,setChatImmersive,setChatFullBleed});
      expect(calls).toEqual([[false,true,false],[false,true,false]]);
    } finally { unsubI();unsubB();setChatImmersive(false);setChatFullBleed(false); }
  });
  it('a late hidden secret room update starts/keeps grace instead of clearing it',()=>{
    const start=screen.indexOf('useEffect(() => {\n    if (!activeRoomId || !activeRoom?.secret) return;');
    const end=screen.indexOf('useEffect(() => () => { setChatImmersive',start);
    const clear=vi.fn(),schedule=vi.fn();
    const scope={useEffect:(f:()=>void)=>f(),activeRoomId:'r',activeRoom:{secret:true},showAiChat:false,screenFocused:false,clearSecretHideTimer:clear,scheduleSecretHide:schedule};
    run(screen.slice(start,end),scope);
    expect(schedule).toHaveBeenCalledTimes(1);expect(clear).not.toHaveBeenCalled();
    run(screen.slice(start,end),{...scope,screenFocused:true});
    expect(clear).toHaveBeenCalledTimes(1);
  });
});
