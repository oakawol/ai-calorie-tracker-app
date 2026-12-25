import {readFileSync} from 'node:fs';
import {describe,it,expect,vi} from 'vitest';
import {transpileModule,ScriptTarget} from 'typescript';
const source=readFileSync('client/AiCoachVoiceModal.tsx','utf8');
const js=(s:string)=>transpileModule(s,{compilerOptions:{target:ScriptTarget.ES2022}}).outputText;
describe('live coach socket lifecycle',()=>{
 it('handles a native send throw without discarding a typed draft',()=>{
  const block=source.slice(source.indexOf('  const sendSocket ='),source.indexOf('  const flushMic ='));
  const socket={readyState:1,send:vi.fn(()=>{throw Error('gone');})};
  const send=new Function('socketRef','WebSocket','useCallback',js(block)+';return sendSocket')({current:socket},{OPEN:1},(f:unknown)=>f);
  expect(send({type:'text',text:'keep draft'})).toBe(false);
 });
 it('ignores malformed frames and an old owner even before cleanup runs',()=>{
  const start=source.indexOf('      if (generation',source.indexOf('socket.onmessage ='));
  const end=source.indexOf("      if (type === 'connecting'",start);
  const socket={}, owner={current:'A'}, generation={current:1};
  const handler=new Function('accountRef','ownerAtConnect','socket','socketRef','generation','socketGenerationRef',js('return function(event: {data:unknown}) {'+source.slice(start,end)+'return type;}'))(owner,'A',socket,{current:socket},1,generation);
  for(const data of ['null','[]','string','true','invalid']) expect(handler({data})).toBeUndefined();
  expect(handler({data:'{"type":"ready"}'})).toBe('ready');
  owner.current='B';expect(handler({data:'{"type":"ready"}'})).toBeUndefined();
  expect(source).toContain('accountId: ownerAtConnect');
  expect(source).toContain('try { bytes = base64ToBytes(payload.data); } catch { return; }');
 });
});

import {cleanCoachVoiceConversation,cleanCoachVoiceMessages,isCoachVoiceState} from '../shared/coachVoice';
describe('voice socket payload validation',()=>{
  it('filters corrupt and duplicate messages, preserving valid entries from mixed arrays',()=>{
    const valid={id:'good',role:'assistant',content:'hello',createdAt:123,conversationId:'chat'};
    expect(cleanCoachVoiceMessages([null,{},valid,{...valid},{...valid,id:'previous'},
      {...valid,id:'wrong',conversationId:'other'},{...valid,id:'bad',content:null}],['previous'],'chat')).toEqual([valid]);
    expect(cleanCoachVoiceMessages({not:'array'},[])).toEqual([]);
    expect(source).toContain('const incoming = cleanCoachVoiceMessages(payload.messages');
  });
  it('rejects corrupt or wrong conversation snapshots and unknown states',()=>{
    const valid={id:'chat',title:'Coach',createdAt:1,updatedAt:2,messageCount:1,lastMessage:'Hi'};
    expect(cleanCoachVoiceConversation(valid,'chat')).toEqual(valid);
    for(const malformed of [null,{},'chat',{...valid,title:123},{...valid,updatedAt:Infinity},{...valid,id:'other'}]){
      expect(cleanCoachVoiceConversation(malformed,'chat')).toBeNull();
    }
    expect(isCoachVoiceState('listening')).toBe(true);
    expect(isCoachVoiceState('unknown')).toBe(false);
  });
});

describe('voice socket construction failure',()=>{
  it('handles constructor throw in detached reconnect instead of leaking an unhandled rejection',async()=>{
    const block=source.slice(source.indexOf('  const connect ='),source.indexOf('    socket.onopen ='));
    const code=block+'\n  }, []);';
    const state=vi.fn(),setError=vi.fn(),stopNative=vi.fn();
    const refs={socketGenerationRef:{current:0},accountRef:{current:'A'},manualCloseRef:{current:false},
      fatalRef:{current:false},reconnectTimerRef:{current:null},reconnectsRef:{current:10},readyRef:{current:false},
      micBufferRef:{current:[]},micBytesRef:{current:0},scheduleReconnectRef:{current:null},
      socketRef:{current:null},connectTimerRef:{current:null}};
    const scope={...refs,useCallback:(f:unknown)=>f,canRunVoice:()=>true,oracleSessionToken:async()=> 'token',
      stopNative,setState:state,setError,CALORIE_API_URL:'https://example.test',
      WebSocket:class {constructor(){throw new Error('native setup failed');}}};
    const connect=new Function(...Object.keys(scope),js(code)+';return connect;')(...Object.values(scope));
    await expect(connect(true)).resolves.toBeUndefined();
    expect(stopNative).toHaveBeenCalledOnce();
    expect(state).toHaveBeenLastCalledWith('error');
    expect(setError).toHaveBeenLastCalledWith(expect.stringContaining('tap Retry'));
    expect(refs.socketRef.current).toBeNull();
  });
});

describe('voice retry and settings opening scope',()=>{
  it('an old Retry waiting on native startup may not close or start a reopened call',async()=>{
    const block=source.slice(source.indexOf('  const retry = async () =>'),source.indexOf('  const applySettingsOnce ='));
    let resolve!:()=>void;const promise=new Promise<void>(r=>resolve=r);
    const photoOpeningRef={current:1},accountRef={current:'A'},stopNative=vi.fn(),runStart=vi.fn();
    const socket={close:vi.fn()};
    const refs={lifecycleBusyRef:{current:false},visibleRef:{current:true},focusedRef:{current:true},photoOpeningRef,accountRef,
      startRunRef:{current:{promise}},interruptedRef:{current:false},startGenerationRef:{current:0},socketGenerationRef:{current:0},socketRef:{current:socket}};
    const scope={...refs,AppState:{currentState:'active'},stopNative,runStart};
    const retry=new Function(...Object.keys(scope),js(block)+';return retry;')(...Object.values(scope));
    const old=retry();photoOpeningRef.current++;resolve();await old;
    expect(socket.close).not.toHaveBeenCalled();expect(stopNative).not.toHaveBeenCalled();expect(runStart).not.toHaveBeenCalled();
  });
  it('settings apply after a close and reopen does not initiate reconnect',()=>{
    expect(source).toContain('photoOpeningRef.current === openingAtStart');
    expect(source).toMatch(/if \(!currentOpening\(\)\) return;\s*await startRunRef.current\?\.promise.catch\(\(\) => undefined\);\s*if \(!currentOpening\(\)\) return;/);
  });
});
