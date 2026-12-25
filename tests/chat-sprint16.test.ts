import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
const parent=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
const screen=readFileSync('client/screens/AiChatScreen.tsx','utf8');
const modal=readFileSync('client/AiCoachVoiceModal.tsx','utf8');
function run(source:string,result:string,scope:Record<string,unknown>) {
  return new Function(...Object.keys(scope),ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return '+result)(...Object.values(scope));
}
describe('nested Coach receives real screen focus without taking global chrome ownership',()=>{
  it('passes focus lifecycle down to live voice guard and never clears parent DM chrome',()=>{
    expect(parent).toContain('<AiChatScreen onBack={leaveChat} initialPrompt={aiInitialPrompt} />');
    expect(screen).toContain('<AiCoachVoiceModal\n        focused={screenFocused}');
    const start=screen.indexOf('const ownsChatChrome ='),end=screen.indexOf('const closeCoachMenu',start);
    const modalStart=modal.indexOf('const canRunVoice ='),modalEnd=modal.indexOf('const accountRef',modalStart);
    const focusedRef={current:false},appState={currentState:'active'};
    const canRun=run(modal.slice(modalStart,modalEnd),'canRunVoice',{
      useCallback:(f:unknown)=>f,visibleRef:{current:true},focusedRef,interruptedRef:{current:false},manualCloseRef:{current:false},AppState:appState,
    });
    let cleanup!:()=>void;const immersive=vi.fn(),fullBleed=vi.fn();
    run(screen.slice(start,end),'undefined',{
      onBack:()=>{},useFocusEffect:(f:()=>()=>void)=>{cleanup=f()},useCallback:(f:unknown)=>f,
      focusedRef:{current:false},setScreenFocused:(v:boolean)=>{focusedRef.current=v},aiProcessing:{setAiCoachChatOpen:vi.fn()},
      setChatImmersive:immersive,setChatFullBleed:fullBleed,cancelCoachScroll:vi.fn(),setCoachScrolling:vi.fn(),coachGestureRef:{current:false},coachScrollResumeRef:{current:null},cancelDictation:vi.fn(),
    });
    expect(canRun()).toBe(true);
    appState.currentState='inactive';expect(canRun()).toBe(true);
    appState.currentState='background';expect(canRun()).toBe(false);
    appState.currentState='active';cleanup();expect(canRun()).toBe(false);
    expect(immersive).not.toHaveBeenCalled();expect(fullBleed).not.toHaveBeenCalled();
  });
});
