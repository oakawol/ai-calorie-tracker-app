import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import ts from 'typescript';
const screen=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
const lib=readFileSync('src/lib/roomChat.ts','utf8');
const media=readFileSync('src/lib/roomImageActions.ts','utf8');
function run(source:string,result:string,scope:Record<string,unknown>) {
 return new Function(...Object.keys(scope),ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return '+result)(...Object.values(scope));
}
const between=(s:string,a:string,b:string)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
const tick=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
function panel() {
 let rendered:string|null=null;
 const create=run(between(screen,'function useRoomListPanel()','export default function RoomChatScreen'),'useRoomListPanel',{
   useState:(value:string|null)=>[value,(v:string|null)=>{rendered=v}],useRef:(current:unknown)=>({current}),useCallback:(fn:unknown)=>fn});
 const [,setId,closeFor]=create();return {setId,closeFor,rendered:()=>rendered};
}
describe('list panel session ownership',()=>{
 for(const panelName of ['expanded','notification']) it(panelName+' old menu completion cannot close another room or a new same-room session',()=>{
   const f=panel();f.setId('a');const closeA=f.closeFor('a');f.setId('b');closeA();expect(f.rendered()).toBe('b');
   const closeB=f.closeFor('b');f.setId(null);f.setId('b');closeB();expect(f.rendered()).toBe('b');
   f.closeFor('b')();expect(f.rendered()).toBeNull();
 });
 it('actual room and Coach transitions clear both list-only panels',()=>{
   const notification=panel(),expanded=panel();notification.setId('a');expanded.setId('a');
   const scope={captureAccount:()=>({}),roomNavigationIntentRef:{current:0},showAiChatRef:{current:true},setShowAiChat:vi.fn(),setAiInitialPrompt:vi.fn(),setLeavingChat:vi.fn(),
     setNotificationRoomId:notification.setId,setExpandedRoomActionsId:expanded.setId,scheduleSecretHide:vi.fn(),useCallback:(fn:unknown)=>fn};
   const openPrefix=between(screen,'    const captured = captureAccount();\n    roomNavigationIntentRef.current += 1;','    flushRoomMessageCache();');
   run(openPrefix,'undefined',scope);
   expect(notification.rendered()).toBeNull();expect(expanded.rendered()).toBeNull();
   notification.setId('b');expanded.setId('b');
   const openCoach=run(between(screen,'const openAiCoach = useCallback','const routeParams'),'openAiCoach',scope);
   openCoach();expect(notification.rendered()).toBeNull();expect(expanded.rendered()).toBeNull();
 });
 it('all actual async menu call sites capture the close callback before operation',()=>{
   expect(screen).toContain('toggleRoomPin(room, closeExpandedRoomActions(room.id))');
   expect(screen).toContain('toggleRoomPin(room, closeNotificationRoom(room.id))');
   expect(screen).toContain('const close = closeExpandedRoomActions(room.id); Alert.alert');
   expect(screen).toContain('const close = closeNotificationRoom(room.id); Alert.alert');
   expect(screen.match(/if \(await leaveRoomAndClean\(room.id\)\) close\(\);/g)).toHaveLength(2);
 });
});
describe('image action UI ownership',()=>{
 function fixture(queued=false){
   const msg={id:'m',roomId:'a',mimeType:'image/jpeg',queued,localUri:queued?'file:///queued.jpg':undefined};
   const activeRoomRef={current:'a'},openRoomTokenRef={current:1},screenFocusedRef={current:true},showAiChatRef={current:false},AppState={currentState:'active'};let valid=true,live=true,complete!:(v:boolean)=>void;
   const copyRoomImage=vi.fn(()=>new Promise<boolean>(r=>{complete=r})),shareRoomImage=vi.fn(async()=>{}),showToast=vi.fn();let work:Promise<void>|undefined;
   const fn=run(between(screen,'const runImageAction =','const visibleRooms ='),'runImageAction',{
     activeRoom:{id:'a'},activeRoomRef,openRoomTokenRef,screenFocusedRef,showAiChatRef,AppState,captureAccount:()=>({}),isCapturedAccountCurrent:()=>valid,
     latestLiveMessage:()=>live?msg:null,setActionFor:vi.fn(),handleDeletedMessage:vi.fn(),act:(callback:()=>Promise<void>)=>{work=callback()},
     roomImageFileInfo:async()=>({uri:'file:///p.jpg'}),roomImageLocalInfo:async()=>({uri:'file:///queued.jpg'}),resolveRoomImageMimeType:()=> 'image/jpeg',
     roomImageBase64:async()=> 'bytes',roomImageLocalBase64:async()=> 'bytes',copyRoomImage,shareRoomImage,showToast,removeRoomDownloadsForMessage:vi.fn()});
   fn(msg,'copy');
   return {activeRoomRef,openRoomTokenRef,screenFocusedRef,showAiChatRef,AppState,copyRoomImage,shareRoomImage,showToast,changeOwner:()=>{valid=false},remove:()=>{live=false},
     settle:async(copied:boolean)=>{await tick();complete(copied);await work}};
 }
 for(const queued of [false,true]) for(const change of ['room','reopen','focus','account','deleted','coach','background']) it('suppresses stale native fallback '+change+' queued='+queued,async()=>{
   const f=fixture(queued);await tick();expect(f.copyRoomImage).toHaveBeenCalledOnce();
   if(change==='room')f.activeRoomRef.current='b';else if(change==='reopen')f.openRoomTokenRef.current++;else if(change==='focus')f.screenFocusedRef.current=false;else if(change==='account')f.changeOwner();else if(change==='coach')f.showAiChatRef.current=true;else if(change==='background')f.AppState.currentState='background';else f.remove();
   await f.settle(false);expect(f.shareRoomImage).not.toHaveBeenCalled();expect(f.showToast).not.toHaveBeenCalled();
 });
 it('keeps current native copy fallback and completion',async()=>{
   const f=fixture();await f.settle(false);expect(f.shareRoomImage).toHaveBeenCalledOnce();expect(f.showToast).toHaveBeenCalledOnce();
   const copied=fixture();await copied.settle(true);expect(copied.shareRoomImage).not.toHaveBeenCalled();expect(copied.showToast).toHaveBeenCalledWith('Photo copied 🐣');
 });
 it('rechecks native availability and module import before opening share or clipboard',async()=>{
   let current=true,availability!:(v:boolean)=>void,loadCopy!:(v:unknown)=>void;
   const shareAsync=vi.fn(),setImageAsync=vi.fn();
   const code=between(media,'export async function shareRoomImage','export async function copyRoomText').replaceAll('export async function','async function').replace("import('expo-sharing')","loadShare()").replace("import('expo-clipboard')","loadClipboard()");
   const {shareRoomImage,copyRoomImage}=run(code,'({shareRoomImage,copyRoomImage})',{hasNativeModule:()=>true,Platform:{OS:'android'},Share:{share:vi.fn()},loadShare:async()=>({shareAsync,isAvailableAsync:()=>new Promise(r=>{availability=r})}),loadClipboard:()=>new Promise(r=>{loadCopy=r})});
   const share=shareRoomImage('file:///p','image/jpeg',()=>current);await tick();current=false;availability(true);await share;expect(shareAsync).not.toHaveBeenCalled();
   current=true;const copy=copyRoomImage('bytes',()=>current);current=false;loadCopy({setImageAsync});await expect(copy).resolves.toBe(false);expect(setImageAsync).not.toHaveBeenCalled();
 });
});
describe('wallpaper photo in-flight coalescing',()=>{
 it('alternating room/version/account loads share only outstanding identical requests and settle without retained data',async()=>{
   const jobs=new Map<string,Promise<string>>(), pending:{resolve:(s:string)=>void;reject:(e:Error)=>void}[]=[];
   let owner={accountId:'A',generation:1};let cleanup:(()=>void)|undefined;
   const setWallpaperPhoto=vi.fn();
   const photo=vi.fn((_room:string,_guard:()=>boolean)=>new Promise<string>((resolve,reject)=>pending.push({resolve,reject})));
   const effect=between(screen,'  useEffect(() => {\n    let alive = true;\n    const captured = captureAccount();\n    if (showSharedWallpaper','  const queuedToMessage');
   function open(room:string,updatedAt=1){
     cleanup?.();run(effect,'undefined',{useEffect:(f:()=>()=>void)=>{cleanup=f()},captureAccount:()=>({...owner}),isCapturedAccountCurrent:(c:typeof owner)=>c.accountId===owner.accountId&&c.generation===owner.generation,
       accountId:owner.accountId,showSharedWallpaper:true,activeRoom:{id:room,wallpaper:{kind:'photo',updatedAt}},runAfterInteractions:(f:()=>void)=>{f();return()=>{}},
       wallpaperPhotoJobsRef:{current:jobs},roomWallpaperDataUri:photo,setWallpaperPhoto});
   }
   for(let i=0;i<10;i++)open(i%2?'b':'a');
   expect(photo).toHaveBeenCalledTimes(2);expect(jobs.size).toBe(2);
   pending[0]!.resolve('a-photo');pending[1]!.resolve('b-photo');await tick();
   expect(jobs.size).toBe(0);expect(setWallpaperPhoto).toHaveBeenLastCalledWith({roomId:'b',updatedAt:1,uri:'b-photo'});
   open('b',2);owner={accountId:'B',generation:2};open('b',2);expect(photo).toHaveBeenCalledTimes(4);
   pending[2]!.resolve('old-owner');pending[3]!.reject(new Error('failed'));await tick();
   expect(jobs.size).toBe(0);expect(setWallpaperPhoto).toHaveBeenLastCalledWith(null);
   open('b',2);expect(photo).toHaveBeenCalledTimes(5);pending[4]!.resolve('retry');await tick();expect(jobs.size).toBe(0);
 });
 it('old owner lookup cannot send wallpaper request with a replacement token',async()=>{
   const code=between(lib,'async function roomPhotoBytes','export async function roomIconDataUri').replace('export async function roomWallpaperDataUri','async function roomWallpaperDataUri');
   let current=true,resolve!:(s:string)=>void;
   const fetch=vi.fn();
   const load=run(code,'roomWallpaperDataUri',{oracleSessionToken:()=>new Promise(r=>{resolve=r}),fetchBytesWithTimeout:fetch,CALORIE_API_URL:'https://example.invalid',bytesToBase64:()=>''});
   const pending=load('room',()=>current);current=false;resolve('new-token');await expect(pending).rejects.toThrow('Sign in again.');expect(fetch).not.toHaveBeenCalled();
 });
});
