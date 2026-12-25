import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import ts from 'typescript';
import {createChatMediaSession} from '../client/chatMediaSession';
const coach=readFileSync('client/screens/AiChatScreen.tsx','utf8');
const camera=readFileSync('client/ChatCamera.tsx','utf8');
const between=(s:string,a:string,b:string)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
function run(source:string,result:string,scope:Record<string,unknown>){
 return new Function(...Object.keys(scope),ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return '+result)(...Object.values(scope));
}
const tick=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
describe('ChatCamera Settings foreground permission refresh',()=>{
 it('silently refreshes once on inactive→active, skips hidden/busy, and fences stale completion',async()=>{
   const prefix='  useEffect(() => {\n    const wasActive = previousCameraActive.current;';
   const source=between(camera,prefix,'  const openCameraSettings =');
   const previousCameraActive={current:true},session=createChatMediaSession(true),setMessage=vi.fn();
   let finish!:(v:{granted:boolean})=>void;
   const refreshCameraPermission=vi.fn(()=>new Promise(r=>{finish=r}));
   const scope={useEffect:(fn:()=>void)=>fn(),previousCameraActive,session,setMessage,refreshCameraPermission};
   const invoke=(cameraActive:boolean,visible=true)=>run(source,'undefined',{...scope,cameraActive,visible});
   invoke(true);invoke(false);invoke(true);
   expect(refreshCameraPermission).toHaveBeenCalledOnce();expect(session.busy()).toBe(true);
   invoke(false);invoke(true);expect(refreshCameraPermission).toHaveBeenCalledOnce();
   finish({granted:true});await tick();expect(session.busy()).toBe(false);expect(setMessage).toHaveBeenCalledWith(null);
   invoke(false);invoke(true,false);expect(refreshCameraPermission).toHaveBeenCalledOnce();
   invoke(false);invoke(true);expect(refreshCameraPermission).toHaveBeenCalledTimes(2);
   session.close();session.open();setMessage.mockClear();finish({granted:true});await tick();expect(setMessage).not.toHaveBeenCalled();
 });
 it('explicit Settings button is present and failure cannot mutate a reopened camera session',async()=>{
   expect(camera).toContain('accessibilityLabel="Open Settings"');
   const session=createChatMediaSession(true);let reject!:(e:Error)=>void;
   const setMessage=vi.fn(),openSettings=vi.fn(()=>new Promise((_r,j)=>{reject=j}));
   const open=run(between(camera,'const openCameraSettings =','const pulseShutter ='),'openCameraSettings',{useCallback:(f:unknown)=>f,session,setMessage,Linking:{openSettings}});
   const first=open();session.close();session.open();reject(new Error('old'));await first;expect(setMessage).not.toHaveBeenCalled();
   const next=open();reject(new Error('new'));await next;expect(setMessage).toHaveBeenCalledOnce();
 });
});
describe('Coach surface read and mutation epochs',()=>{
 function fixture(){
   let owner='A',rows=[{id:'a',title:'initial'}],memories=[{id:'m',text:'initial'}],smart:boolean|null=null;
   const listJobs:{resolve:(v:unknown)=>void;reject:(e:Error)=>void}[]=[],memoryJobs:typeof listJobs=[];
   const conversationListEpochRef={current:0},memoryListEpochRef={current:0};
   const state={conversationListEpochRef,memoryListEpochRef,ownerRef:{get current(){return owner}},
     setConversations:(f:(v:typeof rows)=>typeof rows)=>{rows=f(rows)},setMemories:(f:(v:typeof memories)=>typeof memories)=>{memories=f(memories)},setSmartAvailable:(v:boolean)=>{smart=v},plainValuesEqual:()=>false,useCallback:(f:unknown)=>f,
     oracleChatConversations:()=>new Promise((resolve,reject)=>listJobs.push({resolve,reject})),oracleListCoachMemories:()=>new Promise((resolve,reject)=>memoryJobs.push({resolve,reject}))};
   const callbacks=run(between(coach,'const refreshConversations =','const openConversation ='),'({refreshConversations,refreshMemories})',state);
   return {...callbacks,state,listJobs,memoryJobs,rows:()=>rows,memories:()=>memories,smart:()=>smart,setOwner:(v:string)=>{owner=v}};
 }
 it('older list and memory snapshots cannot overwrite newer force results or smart mode',async()=>{
   const f=fixture();const old=f.refreshConversations(),fresh=f.refreshConversations(true),oldMemory=f.refreshMemories(),freshMemory=f.refreshMemories(true);
   f.listJobs[1]!.resolve({conversations:[{id:'a',title:'fresh'}],smartAvailable:true});f.memoryJobs[1]!.resolve([{id:'m',text:'fresh'}]);await fresh;await freshMemory;
   f.listJobs[0]!.resolve({conversations:[{id:'a',title:'old'}],smartAvailable:false});f.memoryJobs[0]!.resolve([{id:'m',text:'old'}]);
   expect(await old).toEqual([]);expect(await oldMemory).toEqual([]);expect(f.rows()[0]?.title).toBe('fresh');expect(f.smart()).toBe(true);expect(f.memories()[0]?.text).toBe('fresh');
 });
 it('actual rename success invalidates an older outstanding list snapshot',async()=>{
   const f=fixture(),old=f.refreshConversations();
   const api=run(between(coach,'const closeCoachMenu =','// A different account'),'({openCoachMenu,changeCoachRenameDraft,saveCoachChatName})',{
     ...f.state,coachMenuSessionRef:{current:null},renameDraftRef:{current:''},renameFlightRef:{current:new Set()},setMenuFor:vi.fn(),setRenameText:vi.fn(),setRenameBusy:vi.fn(),setError:vi.fn(),
     oracleRenameChatConversation:async()=>({id:'a',title:'renamed'})});
   api.openCoachMenu({id:'a',title:'initial'});api.changeCoachRenameDraft('renamed');await api.saveCoachChatName();
   f.listJobs[0]!.resolve({conversations:[{id:'a',title:'old'}],smartAvailable:false});expect(await old).toEqual([]);
   expect(f.rows()[0]?.title).toBe('renamed');expect(f.smart()).toBeNull();
 });
 it('accepted local memory CRUD invalidates older fetch using the actual handlers',async()=>{
   const f=fixture(),old=f.refreshMemories();
   const actions=run(between(coach,'async function saveMemoryDraft()','async function handleChatAction'),'({saveMemoryDraft,deleteMemory})',{
     ...f.state,memoryDraft:'new',memoryBusy:false,editingMemory:null,memorySaveRef:{current:null},memoryDraftRevisionRef:{current:0},memoryOwnerEpochRef:{current:0},setMemoryBusy:vi.fn(),setMemoryDraft:vi.fn(),setEditingMemory:vi.fn(),setError:vi.fn(),hapticStrongSelection:vi.fn(),hapticDelete:vi.fn(),
     oracleCreateCoachMemory:async()=>({id:'new',text:'new'}),oracleDeleteCoachMemory:async()=>{}});
   await actions.saveMemoryDraft();f.memoryJobs[0]!.resolve([{id:'m',text:'old'}]);await old;
   expect(f.memories().map((m:{id:string})=>m.id)).toEqual(['new','m']);
   const prior=f.refreshMemories();await actions.deleteMemory({id:'m'});f.memoryJobs[1]!.resolve([{id:'m',text:'stale'}]);await prior;expect(f.memories().map((m:{id:string})=>m.id)).toEqual(['new']);
 });
 it('stale failures are quiet, current errors propagate, and account switch cannot apply even empty result',async()=>{
   const f=fixture(),old=f.refreshConversations(),fresh=f.refreshConversations();
   f.listJobs[0]!.reject(new Error('old'));expect(await old).toEqual([]);
   f.listJobs[1]!.reject(new Error('current'));await expect(fresh).rejects.toThrow('current');
   const pending=f.refreshConversations();f.setOwner('B');f.listJobs[2]!.resolve({conversations:[],smartAvailable:false});expect(await pending).toEqual([]);expect(f.rows()).toHaveLength(1);expect(f.smart()).toBeNull();
 });
 it('focus auto-open ignores a list that was superseded before its consumer runs',async()=>{
   const start=coach.lastIndexOf('    if (signedIn) {',coach.indexOf('const listIntent = conversationIntentRef.current;'));
   const source=coach.slice(start,coach.indexOf('    return () => { active = false; };',start));
   const conversationListEpochRef={current:0};let finish!:(v:unknown)=>void;
   const openConversation=vi.fn(),setLoading=vi.fn(),setError=vi.fn();
   run(source,'undefined',{signedIn:true,active:true,conversationIntentRef:{current:0},conversationListEpochRef,ownerRef:{current:'A'},activeIdRef:{current:null},
     setLoading,setError,openConversation,refreshMemories:async()=>[],refreshConversations:()=>{conversationListEpochRef.current++;return new Promise(r=>{finish=r})}});
   finish([{id:'old'}]);conversationListEpochRef.current++;await tick();expect(openConversation).not.toHaveBeenCalled();expect(setError).not.toHaveBeenCalled();expect(setLoading).toHaveBeenLastCalledWith(false);
 });
});
describe('Coach delete selected pending history',()=>{
 function fixture(active:string){
   const target={id:'a'},session={id:'a',owner:'A'},activeIdRef={current:active},ownerRef={current:'A'},conversationIntentRef={current:1},
     loadingMoreTokenRef={current:1},loadingMoreRef={current:true},coachAtBottomRef={current:false},conversationListEpochRef={current:0};
   let loading=true,loadingMore=true,confirm!:()=>void,resolveDelete!:()=>void;
   const setLoading=vi.fn((v:boolean)=>{loading=v}),setLoadingMore=vi.fn((v:boolean)=>{loadingMore=v}),cancelCoachScroll=vi.fn();
   const source=between(coach,'<FeedbackPressable accessibilityLabel="Delete chat" onPress={',' style={{ backgroundColor: C.cardInner, borderRadius: 999, paddingVertical: 14');
   const code=source.slice(source.indexOf('onPress={')+'onPress={'.length,-1);
   const press=run('const press='+code,'press',{menuFor:target,coachMenuSessionRef:{current:session},ownerRef,Alert:{alert:(_a:string,_b:string,actions:{onPress?:()=>void}[])=>{confirm=actions[1]!.onPress!}},
     oracleDeleteChatConversation:()=>new Promise<void>(r=>{resolveDelete=r}),localMessagesRef:{current:new Map()},conversationDraftsRef:{current:new Map()},hapticDelete:vi.fn(),
     conversationListEpochRef,setConversations:vi.fn(),activeIdRef,invalidateCoachComposer:()=>{conversationIntentRef.current++},cancelCoachScroll,coachAtBottomRef,
     setLoading,loadingMoreTokenRef,loadingMoreRef,setLoadingMore,setPhoto:vi.fn(),switchCoachDraft:vi.fn(),setActiveId:vi.fn(),setMessages:vi.fn(),setActionCards:vi.fn(),setVoiceActionMessageId:vi.fn(),setHasMoreHistory:vi.fn(),setFailedSend:vi.fn(),closeCoachMenu:vi.fn(),setError:vi.fn()});
   press();confirm();return {finish:async()=>{resolveDelete();await tick()},activeIdRef,conversationIntentRef,loadingMoreTokenRef,loadingMoreRef,coachAtBottomRef,cancelCoachScroll,loading:()=>loading,loadingMore:()=>loadingMore,setLoading,setLoadingMore,conversationListEpochRef};
 }
 it('active delete cancels history ownership, resets pagination and leaves no permanent spinner',async()=>{
   const f=fixture('a');await f.finish();expect(f.activeIdRef.current).toBeNull();expect(f.conversationIntentRef.current).toBe(2);
   expect(f.loading()).toBe(false);expect(f.loadingMore()).toBe(false);expect(f.loadingMoreRef.current).toBe(false);expect(f.loadingMoreTokenRef.current).toBe(2);expect(f.cancelCoachScroll).toHaveBeenCalledOnce();
 });
 it('nonactive delete cannot clear a different conversation history spinner',async()=>{
   const f=fixture('b');await f.finish();expect(f.activeIdRef.current).toBe('b');expect(f.loading()).toBe(true);expect(f.loadingMore()).toBe(true);expect(f.cancelCoachScroll).not.toHaveBeenCalled();expect(f.conversationListEpochRef.current).toBe(1);
 });
});

describe('Coach memory save ownership regressions', () => {
  function fixture() {
    const ownerRef = { current: 'A' };
    const memorySaveRef = { current: null as symbol | null };
    const memoryDraftRevisionRef = { current: 0 };
    const memoryOwnerEpochRef = { current: 0 };
    const setMemoryDraft = vi.fn(), setMemoryBusy = vi.fn(), setMemories = vi.fn(), setEditingMemory = vi.fn();
    const resolve: ((v: unknown) => void)[] = [];
    const oracleCreateCoachMemory = vi.fn(() => new Promise(r => resolve.push(r)));
    const oracleDeleteCoachMemory = vi.fn(async () => {});
    const actions = run(between(coach,'async function saveMemoryDraft()','async function handleChatAction'),'({saveMemoryDraft,deleteMemory})',{
      ownerRef,memorySaveRef,memoryDraftRevisionRef,memoryOwnerEpochRef,memoryListEpochRef:{current:0},
      memoryDraft:'draft',memoryBusy:false,editingMemory:null,
      setMemoryDraft,setMemoryBusy,setMemories,setEditingMemory,setError:vi.fn(),hapticStrongSelection:vi.fn(),hapticDelete:vi.fn(),
      oracleCreateCoachMemory,oracleDeleteCoachMemory,
    });
    return {...actions,ownerRef,memorySaveRef,memoryDraftRevisionRef,memoryOwnerEpochRef,resolve,setMemoryDraft,setMemoryBusy,setMemories,setEditingMemory,oracleCreateCoachMemory,oracleDeleteCoachMemory};
  }
  it('blocks rapid duplicate saves and keeps text typed while save is pending',async()=>{
    const f=fixture();const pending=f.saveMemoryDraft();await f.saveMemoryDraft();
    expect(f.oracleCreateCoachMemory).toHaveBeenCalledOnce();
    f.memoryDraftRevisionRef.current++;
    f.resolve[0]!({id:'m',text:'draft'});await pending;
    expect(f.setMemories).toHaveBeenCalledOnce();
    expect(f.setMemoryDraft).not.toHaveBeenCalled();
    expect(f.setEditingMemory).not.toHaveBeenCalled();
    expect(f.memorySaveRef.current).toBeNull();
  });
  it('old save cannot clear a newer owner flight even after A→B→A',async()=>{
    const f=fixture();const old=f.saveMemoryDraft();
    f.memoryOwnerEpochRef.current+=2;
    f.memorySaveRef.current=null;
    const fresh=f.saveMemoryDraft();const token=f.memorySaveRef.current;
    f.resolve[0]!({id:'old',text:'draft'});await old;
    expect(f.memorySaveRef.current).toBe(token);
    expect(f.setMemories).not.toHaveBeenCalled();
    expect(f.setMemoryBusy).not.toHaveBeenCalledWith(false);
    f.resolve[1]!({id:'new',text:'draft'});await fresh;
    expect(f.memorySaveRef.current).toBeNull();
  });
  it('stale delete confirmation does not call the service after account switch',async()=>{
    const f=fixture();f.memoryOwnerEpochRef.current++;
    await f.deleteMemory({id:'m'},'A',0);
    expect(f.oracleDeleteCoachMemory).not.toHaveBeenCalled();
  });
});
