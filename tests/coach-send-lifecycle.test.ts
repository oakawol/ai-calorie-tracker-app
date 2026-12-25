import {readFileSync} from 'node:fs';
import {transpileModule,ScriptTarget} from 'typescript';
import {describe,expect,it,vi} from 'vitest';
const source=readFileSync('client/screens/AiChatScreen.tsx','utf8');
function extract(startText:string,endText:string,env:Record<string,unknown>,name:string){
  const start=source.indexOf(startText),end=source.indexOf(endText,start);
  const js=transpileModule(source.slice(start,end),{compilerOptions:{target:ScriptTarget.ES2022}}).outputText;
  return new Function(...Object.keys(env),`${js};return ${name};`)(...Object.values(env));
}
type Job={task:(signal:AbortSignal)=>Promise<unknown>;onResult:(result:{messages:unknown[];reply:string;conversationId:string})=>void;onError:(error:Error)=>void};
const photoA={uri:'data:a',base64:'AAA=',mimeType:'image/jpeg'};
const photoB={uri:'data:b',base64:'BBB=',mimeType:'image/jpeg'};
function fixture(){
  let job:Job|null=null;
  let failed:unknown;
  let shownPhoto=photoA;
  const activeIdRef:{current:string|null}={current:'chat-a'};
  const conversationDraftsRef={current:new Map<string|null,string>()};
  const env={
    photo:photoA, mode:'smart', signedIn:true,
    ownerRef:{current:'user-a'}, activeIdRef, conversationIntentRef:{current:1},
    sendingRef:{current:false}, n:{appSettings:{glassSizeMl:250}},
    parseChatAction:vi.fn(()=>null),sendLocalAction:vi.fn(async()=>undefined),
    setPhoto:vi.fn((next:typeof photoA|null|((current:typeof photoA)=>typeof photoA|null))=>{ shownPhoto=(typeof next==='function'?next(shownPhoto):next) as typeof photoA; }),
    hapticButtonPress:vi.fn(),setBusy:vi.fn(),setError:vi.fn(),
    composerRef:{current:{clear:vi.fn()}},setFailedSend:vi.fn((value:unknown)=>{failed=value;}),
    newClientId:()=> 'client-id',messagePhotoThumbsRef:{current:new Map<string,string>()},
    appendLocalMessages:vi.fn(),scrollToEnd:vi.fn(),buildCurrentContext:()=> 'original context',
    aiProcessing:{startAiJob:vi.fn((input:Job)=>{job=input;return true;})},
    aiJobKey:(_:string,id:string)=>id,oracleSendChat:vi.fn(async()=>({})),
    localMessagesRef:{current:new Map()},conversationDraftsRef,
    mergeChatMessages:(a:unknown[],b:unknown[])=>[...a,...b],
    conversationListEpochRef:{current:0},refreshConversations:async()=>[],refreshMemories:async()=>[],
    setActiveId:vi.fn(),setSmartAvailable:vi.fn(),setVoiceNote:vi.fn(),setMessages:vi.fn(),
  };
  const send=(override:Record<string,unknown>={})=>extract('  async function send(text','  sendRef.current = send;', {...env,...override},'send');
  return {env,send,job:()=>job!,failed:()=>failed,shown:()=>shownPhoto,display:(value:typeof photoA)=>{shownPhoto=value;}};
}
describe('Coach retries and conversation ownership',()=>{
  it('retries exact photo A, text, mode and context even after composing photo B',async()=>{
    const f=fixture();
    await f.send()('question A');
    f.job().onError(new Error('offline'));
    const pending=f.failed();
    expect(pending).toMatchObject({photo:photoA,mode:'smart',context:'original context',content:'question A'});
    f.display(photoB);
    await f.send({photo:photoB,mode:'fast',buildCurrentContext:()=> 'different context'})('question B',pending);
    await f.job().task(new AbortController().signal);
    expect(f.env.oracleSendChat).toHaveBeenCalledWith('question A','original context','chat-a','client-id',expect.objectContaining({mode:'smart',image:{mimeType:'image/jpeg',dataBase64:'AAA='}}));
    expect(f.env.composerRef.current.clear).toHaveBeenCalledTimes(1);
    f.job().onResult({messages:[],reply:'ok',conversationId:'chat-a'});
    expect(f.shown()).toBe(photoB);
    expect(f.env.messagePhotoThumbsRef.current.get('client-id')).toBe(photoA.uri);
  });
  it('no followup is sent into a different conversation after a local memory action',async()=>{
    const f=fixture();let release!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;});
    const action=f.send({parseChatAction:()=>({kind:'remember_memory',followUp:'question'}),sendLocalAction:()=>gate})('remember something');
    f.env.activeIdRef.current='chat-b';f.env.conversationIntentRef.current+=1;
    release();await action;
    expect(f.env.aiProcessing.startAiJob).not.toHaveBeenCalled();
  });
  it('local-new draft moves to the new server conversation even when another chat is selected',async()=>{
    const f=fixture();f.env.activeIdRef.current=null;
    await f.send()('question');
    f.env.conversationDraftsRef.current.set(null,'next message for A');
    f.env.activeIdRef.current='chat-b';f.env.conversationIntentRef.current+=1;
    f.job().onResult({messages:[],reply:'ok',conversationId:'chat-a'});
    expect(f.env.conversationDraftsRef.current.get('chat-a')).toBe('next message for A');
    expect(f.env.conversationDraftsRef.current.has(null)).toBe(false);
    expect(f.env.setActiveId).not.toHaveBeenCalled();
  });
  it('drafts restore upon revisiting a chat and deletion discards the old draft',()=>{
    let text='draft A';
    const activeIdRef:{current:string|null}={current:'chat-a'};
    const conversationDraftsRef={current:new Map<string|null,string>()};
    const env={activeIdRef,conversationDraftsRef,composerRef:{current:{getDraft:()=>text,replaceDraft:(next:string)=>{text=next;}}},useCallback:(fn:unknown)=>fn};
    const switchDraft=extract('  const switchCoachDraft =','  const appliedInitialPromptRef',env,'switchCoachDraft');
    switchDraft('chat-b');activeIdRef.current='chat-b';expect(text).toBe('');
    text='draft B';switchDraft('chat-a');activeIdRef.current='chat-a';expect(text).toBe('draft A');
    switchDraft(null,true);activeIdRef.current=null;expect(text).toBe('');
    expect(conversationDraftsRef.current.has('chat-a')).toBe(false);
    switchDraft('chat-b');expect(text).toBe('draft B');
  });
});
