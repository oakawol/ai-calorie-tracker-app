import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import ts from 'typescript';

const screen=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
const fn=screen.slice(screen.indexOf('const sendAlbumDraft ='),screen.indexOf('// Cancel file cleanup:'));
const code=ts.transpileModule(fn,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
type Draft={id:number;roomToken:number;accountId:string;generation:number;roomId:string;caption:string;sourceDraft:string;replyToId:string;photos:{uri:string}[]};
const makeDraft=(id:number,roomId='a',roomToken=1,accountId='A',generation=1):Draft=>({id,roomId,roomToken,accountId,generation,caption:'/silent',sourceDraft:'draft',replyToId:'reply',photos:[{uri:'file:1'},{uri:'file:2'}]});
function harness() {
 const old=makeDraft(1), albumDraftRef:{current:Draft|null}={current:old}, albumDraftSequenceRef={current:1},
   activeRoomRef={current:'a'},openRoomTokenRef={current:1},owner={accountId:'A',generation:1};
 const lock=new Set<number>(), commands: {resolve:(v:boolean)=>void;reject:(v:Error)=>void}[]=[];
 const queued=vi.fn(async (_entries:unknown,_owner:unknown)=>{}), setError=vi.fn(),setDraft=vi.fn(),setReplyTo=vi.fn();
 let id=10;
 const scope={albumDraftRef,albumDraftSequenceRef,activeRoomRef,openRoomTokenRef,albumSendingRef:{current:lock},busyRef:{current:false},
  markAlbumSending:(id:number,sending:boolean)=>{if(sending)lock.add(id);else lock.delete(id);},
  isCapturedAccountCurrent:(captured:typeof owner)=>captured.accountId===owner.accountId&&captured.generation===owner.generation,
  setAlbumDraft:(next:Draft|null|((current:Draft|null)=>Draft|null))=>{albumDraftRef.current=typeof next==='function'?next(albumDraftRef.current):next;},
  runChatToggleCommand:()=>new Promise<boolean>((resolve,reject)=>commands.push({resolve,reject})),
  newClientMessageId:()=>String(++id),draftRef:{current:'draft'},setDraft,setReplyTo,hapticButtonPress:vi.fn(),
  setError,enqueueAlbum:queued,setActiveAlbumUpload:vi.fn(),setUploadFailedAlbumIds:vi.fn()};
 const send=(albumDraft:Draft)=>new Function('albumDraft',...Object.keys(scope),code+';return sendAlbumDraft;')(albumDraft,...Object.values(scope))() as Promise<void>;
 function switchTo(next:Draft){albumDraftRef.current=next;activeRoomRef.current=next.roomId;openRoomTokenRef.current=next.roomToken;owner.accountId=next.accountId;owner.generation=next.generation;albumDraftSequenceRef.current=next.id;}
 return {old,albumDraftRef,commands,queued,setError,setDraft,setReplyTo,scope,send,switchTo,lock};
}
describe('album command/queue completion ownership',()=>{
 for(const room of ['a','b']) it('preserves new same-account sheet on '+room+' reopen while old send targets original room',async()=>{
   const h=harness(), first=h.send(h.old); await h.send(h.old);
   const next=makeDraft(2,room,2); h.switchTo(next);
   const second=h.send(next);
   expect(h.commands).toHaveLength(2);
   h.commands[0]!.resolve(true); await first;
   expect(h.albumDraftRef.current).toBe(next);
   expect(h.setDraft).not.toHaveBeenCalled();expect(h.setReplyTo).not.toHaveBeenCalled();
   expect(h.lock.has(2)).toBe(true);
   expect(h.queued.mock.calls[0]![0]).toEqual([expect.objectContaining({roomId:'a',text:'',replyTo:'reply'}),expect.objectContaining({roomId:'a',text:''})]);
   h.commands[1]!.resolve(false);await second;
   expect(h.albumDraftRef.current).toBeNull();
   expect(h.queued).toHaveBeenCalledTimes(2);expect(h.lock.size).toBe(0);
 });
 it('does not enqueue or clear a different owner draft after old command settled',async()=>{
   const h=harness(),first=h.send(h.old);
   const next=makeDraft(2,'a',2,'B',2);h.switchTo(next);
   h.commands[0]!.resolve(true);await first;
   expect(h.albumDraftRef.current).toBe(next);expect(h.queued).not.toHaveBeenCalled();
 });
 it('does not show old command error or release the newer sheet lock',async()=>{
   const h=harness(),first=h.send(h.old),next=makeDraft(2,'b',2);h.switchTo(next);
   const second=h.send(next);h.commands[0]!.reject(new Error('old'));await first;
   expect(h.setError).not.toHaveBeenCalled();expect(h.lock.has(2)).toBe(true);
   h.commands[1]!.resolve(false);await second;
 });
 it('restores same current draft when durable copy fails',async()=>{
   const h=harness();h.queued.mockRejectedValueOnce(new Error('disk'));
   const first=h.send(h.old);h.commands[0]!.resolve(false);await first;
   expect(h.albumDraftRef.current).toBe(h.old);expect(h.setError).toHaveBeenCalledWith('disk');
 });
});

describe('album snapshot locks',()=>{
 const ast=ts.createSourceFile('RoomChatScreen.tsx',screen,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 function albumControl(name:string,scope:Record<string,unknown>) {
   let expression:ts.Expression|undefined;
   function visit(n:ts.Node) {
     if(ts.isJsxOpeningElement(n)||ts.isJsxSelfClosingElement(n)){
       const label=n.attributes.properties.find(a=>ts.isJsxAttribute(a)&&a.name.getText(ast)==='accessibilityLabel');
       if(label?.getText(ast).includes(name)){
         const attr=n.attributes.properties.find(a=>ts.isJsxAttribute(a)&&a.name.getText(ast)===(name==='Album caption'?'onChangeText':'onPress'));
         if(attr&&ts.isJsxAttribute(attr)&&attr.initializer&&ts.isJsxExpression(attr.initializer))expression=attr.initializer.expression;
       }
     }
     ts.forEachChild(n,visit);
   }
   visit(ast);if(!expression)throw new Error('album control missing');
   const fn=ts.transpileModule('const callback='+expression.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
   return new Function(...Object.keys(scope),fn+';return callback;')(...Object.values(scope)) as (...args:unknown[])=>void;
 }
 it('blocks an already queued remove or caption event while that draft is being sent, and allows a new sheet',async()=>{
   const h=harness(),send=h.send(h.old);
   const scope={...h.scope,albumDraft:h.old,index:1};
   albumControl('Remove photo',scope)();albumControl('Album caption',scope)('changed');
   expect(h.albumDraftRef.current).toBe(h.old);
   const next=makeDraft(2,'a',2);h.switchTo(next);
   albumControl('Remove photo',scope)();albumControl('Album caption',scope)('stale');
   expect(h.albumDraftRef.current).toBe(next);
   albumControl('Album caption',{...scope,albumDraft:next})('new title');
   expect(h.albumDraftRef.current?.caption).toBe('new title');
   h.commands[0]!.resolve(true);await send;
 });
 it('reads the latest synchronous draft rather than stale render when Send is tapped',async()=>{
   const h=harness();
   h.scope.setAlbumDraft(current=>current?{...current,caption:'latest',photos:[...current.photos,{uri:'file:3'}]}:current);
   const send=h.send(h.old);h.commands[0]!.resolve(false);await send;
   expect(h.queued.mock.calls[0]![0]).toEqual([expect.objectContaining({text:'latest'}),expect.objectContaining({text:''}),expect.objectContaining({text:''})]);
 });
 it('ignores an already-open Add photos picker if the draft starts sending',async()=>{
   const h=harness();
   const pickSource=screen.slice(screen.indexOf('const addMoreAlbumPhotos ='),screen.indexOf('const sendAlbumDraft ='));
   const pickerCode=ts.transpileModule(pickSource,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
   let finish!:(assets:unknown[])=>void;
   const scope={...h.scope,albumDraft:h.old,ROOM_ALBUM_MAX_PHOTOS:30,act:(fn:()=>Promise<void>)=>fn(),
     pickGalleryAssets:()=>new Promise<unknown[]>(resolve=>{finish=resolve;}),withAlbumDisplayUris:async (assets:unknown[])=>assets,toPickedPhoto:(asset:unknown)=>asset,
     roomsRef:{current:[{id:'a'}]},secretPickerStillOpen:()=>true};
   const picker=new Function(...Object.keys(scope),pickerCode+';return addMoreAlbumPhotos;')(...Object.values(scope)) as ()=>Promise<void>;
   const adding=picker(), sending=h.send(h.old);finish([{uri:'extra'}]);await adding;
   expect(h.albumDraftRef.current?.photos).toEqual(h.old.photos);
   h.commands[0]!.resolve(false);await sending;
   expect(h.queued.mock.calls[0]![0]).toHaveLength(2);
 });
});
