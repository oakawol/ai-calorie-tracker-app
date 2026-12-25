import { readFileSync } from 'node:fs';
import { it,expect,vi } from 'vitest';
import ts from 'typescript';
const s=readFileSync('client/RoomProfile.tsx','utf8');
const code=ts.transpileModule(s.slice(s.indexOf('  const saveNickname ='),s.indexOf('  const openDocument =')),{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
const deferred=()=>{let resolve!:(v:any)=>void,reject!:(v:any)=>void;const promise=new Promise((r,j)=>{resolve=r;reject=j});return {promise,resolve,reject};};
function fixture(){
 const old=deferred(),fresh=deferred();
 const roomIdRef={current:'r1'},savingNicknameRef={current:''},nicknameSaveOperationRef={current:null as object|null};
 const nicknameOpeningSeqRef={current:1},nicknameOwnerSessionRef={current:{me:'a'}},ownerRef={current:'a'};
 const onToast=vi.fn(),setNicknameDrafts=vi.fn(),onNicknameSaved=vi.fn(),setSavingNickname=vi.fn();
 const scope={roomIdRef,savingNicknameRef,nicknameSaveOperationRef,nicknameOpeningSeqRef,nicknameOwnerSessionRef,ownerRef,onToast,setNicknameDrafts,onNicknameSaved,setSavingNickname,visibleRef:{current:true},mountedRef:{current:true},me:'a',activeChatMediaCacheAccount:()=> 'a',nicknameBaseRef:{current:{}},nicknameDrafts:{peer:'new'},normalizeNickname:(n?:string)=>n||'',setRoomNickname:(roomId:string)=>roomId==='r1'?old.promise:fresh.promise,hapticButtonPress:vi.fn()};
 const build=(roomId:string)=>new Function(...Object.keys(scope),'room',code+';return saveNickname')(...Object.values(scope),{id:roomId});
 const member={userId:'peer',nickname:'base'};
 return {scope,old,fresh,start:()=>build('r1')(member),switchRoom:()=>{roomIdRef.current='r2';nicknameOpeningSeqRef.current++;nicknameSaveOperationRef.current=null;savingNicknameRef.current='';return build('r2')(member)},reopen:()=>{nicknameOpeningSeqRef.current+=2}};
}
it('old room completion cannot clear a different room save lock for the same participant',async()=>{
 const f=fixture();const first=f.start();const second=f.switchRoom();const secondToken=f.scope.nicknameSaveOperationRef.current;
 f.old.resolve({members:[{userId:'peer',nickname:'old'}],room:{id:'r1'}});await first;
 expect(f.scope.nicknameSaveOperationRef.current).toBe(secondToken);expect(f.scope.savingNicknameRef.current).toBe('peer');
 expect(f.scope.onToast).not.toHaveBeenCalled();expect(f.scope.onNicknameSaved).toHaveBeenCalledOnce();
 f.fresh.resolve({members:[{userId:'peer',nickname:'new'}],room:{id:'r2'}});await second;
 expect(f.scope.savingNicknameRef.current).toBe('');expect(f.scope.onToast).toHaveBeenCalledOnce();
});
it('failed save from before closing and reopening the same profile does not restore obsolete draft or toast',async()=>{
 const f=fixture();const first=f.start();f.reopen();f.old.reject(Error('old failed'));await first;
 expect(f.scope.setNicknameDrafts).not.toHaveBeenCalled();expect(f.scope.onToast).not.toHaveBeenCalled();expect(f.scope.savingNicknameRef.current).toBe('');
});
