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
