import { readFileSync } from 'node:fs';
import { describe,it,expect,vi } from 'vitest';
import ts from 'typescript';
const s=readFileSync('client/RoomProfile.tsx','utf8');
const compile=(code:string)=>ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
describe('profile tombstones',()=>{
 it('a document deleted while native sharing support resolves cannot be handed off',async()=>{
  let alive=true;
  let resolveAvailability!:(v:boolean)=>void;
  const shareAsync=vi.fn(), downloadRoomDocument=vi.fn(async()=> 'file:///p.pdf');
  const Sharing={shareAsync,isAvailableAsync:()=>new Promise<boolean>(r=>{resolveAvailability=r})};
  const code=s.slice(s.indexOf('  const openDocument ='),s.indexOf('  const openVideo =')).replace("import('expo-sharing')","load()");
  const scope={messageAvailable:()=>alive,visibleRef:{current:true},mountedRef:{current:true},openingDocumentRef:{current:''},room:{id:'r'},documentOpenSeqRef:{current:0},activeChatMediaCacheAccount:()=> 'a',setOpeningDocument:vi.fn(),ownerRef:{current:'a'},me:'a',roomIdRef:{current:'r'},downloadRoomDocument,load:async()=>Sharing,Platform:{OS:'ios'},Share:{share:vi.fn()},onToast:vi.fn()};
  const run=new Function(...Object.keys(scope),compile(code)+';return openDocument')(...Object.values(scope));
  const job=run({id:'d'});await vi.waitFor(()=>expect(resolveAvailability).toBeTypeOf('function'));
  alive=false;resolveAvailability(true);await job;
  expect(shareAsync).not.toHaveBeenCalled();expect(scope.Share.share).not.toHaveBeenCalled();
  await run({id:'d'});expect(downloadRoomDocument).toHaveBeenCalledOnce();
 });
 it('filters tombstones before warming media and closes deleted nested video',()=>{
  expect(s).toContain('const available = result.items.filter(item => !item.deleted && isMessageAvailableRef.current(item.id))');
  expect(s).toContain('primeRoomMediaCache(targetRoomId, available)');
  expect(s).toContain('const videoMessage = videoSelection && messageAvailable(videoSelection) ? videoSelection : null');
  const room=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
  expect(room).toContain('isMessageAvailable={messageId => !searchDeletedIds(activeRoom.id)?.has(messageId)');
 });
});
