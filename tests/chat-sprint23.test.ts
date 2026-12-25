import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import ts from 'typescript';
import {mergeRoomMessageReceiptState} from '../shared/roomChatLogic';
const screen=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
const ast=ts.createSourceFile('RoomChatScreen.tsx',screen,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const between=(s:string,a:string,b:string)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
function run(source:string,result:string,scope:Record<string,unknown>){
 return new Function(...Object.keys(scope),ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return '+result)(...Object.values(scope));
}
function effects(name:string){
 let functionNode:ts.FunctionDeclaration|undefined;
 function find(n:ts.Node){if(ts.isFunctionDeclaration(n)&&n.name?.text===name)functionNode=n;ts.forEachChild(n,find);}
 find(ast);if(!functionNode)throw new Error(name+' missing');
 const result:string[]=[];
 function visit(n:ts.Node){if(ts.isCallExpression(n)&&n.expression.getText(ast)==='useEffect')result.push(n.arguments[0]!.getText(ast));ts.forEachChild(n,visit);}
 visit(functionNode);return result;
}
describe('presence layout and reduced motion',()=>{
 it('100 drag hold toggles after a settled typing lane do not start new JS timings',()=>{
   const lastLaneTargetRef={current:44},settledLaneHeightRef:{current:number|null}={current:null},pendingExpansionSettleRef={current:undefined};
   const timing=vi.fn((_value:unknown,_cfg:unknown)=>({start:(cb:(v:{finished:boolean})=>void)=>cb({finished:true}),stop:vi.fn()}));
   const settle=vi.fn(),capture=vi.fn(()=>settle),setShown=vi.fn();
   const scope={shown:true,reducedMotion:false,animatedHeight:{},lastLaneTargetRef,settledLaneHeightRef,
     pendingExpansionSettleRef,expansionFollowRef:{current:capture},Animated:{timing},Easing:{out:()=>null,cubic:null},setShown};
   const code=ts.transpileModule('const effect='+effects('ChatPresenceLane')[0]+';', {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
   const execute=new Function(...Object.keys(scope),'active','holdRemoval','laneHeight',code+';return effect()');
   const mount=(holdRemoval:boolean,laneHeight=44,active=true)=>execute(...Object.values(scope),active,holdRemoval,laneHeight);
   let cleanup=mount(false);expect(timing).toHaveBeenCalledTimes(1);expect(settle).toHaveBeenCalledTimes(1);
   for(let i=0;i<100;i++){cleanup?.();cleanup=mount(i%2===0);}
   expect(timing).toHaveBeenCalledTimes(1);
   cleanup?.();mount(false,76);expect(timing).toHaveBeenCalledTimes(2);expect(settle).toHaveBeenCalledTimes(2);
   mount(true,44);expect(timing).toHaveBeenCalledTimes(2);mount(false,44);expect(timing).toHaveBeenCalledTimes(3);
   mount(false,44,false);expect(setShown).toHaveBeenCalledWith(false);expect(settledLaneHeightRef.current).toBe(0);
 });
 it('reduced-motion typing and recording effects render static levels without starting loops/timings',()=>{
   const value=()=>({setValue:vi.fn(),stopAnimation:vi.fn()});
   const pulse=value(),dots=[value(),value(),value()],anim=value(),Animated={loop:vi.fn(),timing:vi.fn(),sequence:vi.fn(),delay:vi.fn()};
   const typers=[{userId:'peer'}],setShown=vi.fn();
   run('const effect='+effects('RecordingMicPulse')[0]+';','effect()',{active:true,reducedMotion:true,pulse,Animated});
   const [typingAppearance,typingDots]=effects('TypingBubble');
   run('const effect='+typingAppearance+';','effect()',{reducedMotion:true,anim,typers,previousTyperCount:{current:0},setShown,Animated,typersVisibleEqual:()=>false});
   run('const effect='+typingDots+';','effect()',{active:true,reducedMotion:true,shown:typers,dots,Animated});
   expect(pulse.setValue).toHaveBeenCalledWith(0.5);expect(anim.setValue).toHaveBeenCalledWith(1);
   for(const dot of dots)expect(dot.setValue).toHaveBeenCalledWith(0.5);
   expect(Animated.loop).not.toHaveBeenCalled();expect(Animated.timing).not.toHaveBeenCalled();
 });
});
describe('optimistic game HTTP lock',()=>{
 it('publishes busy for optimistic action until HTTP settles even after newer socket version',async()=>{
   const original={id:'g',roomId:'r',kind:'game',game:{version:1},deleted:false};
   let rows=[original],busy=new Set<string>(),resolve!:(v:unknown)=>void;
   const send=vi.fn(()=>new Promise(r=>{resolve=r})),setError=vi.fn();
   const handler=run(between(screen,'const handleGameAction =','const sendStickerEmoji'),'handleGameAction',{useCallback:(f:unknown)=>f,me:'me',gameInFlightRef:{current:new Set()},captureAccount:()=>({}),isCapturedAccountCurrent:()=>true,activeRoomRef:{current:'r'},
     optimisticChatGameAction:()=>({version:2}),shouldApplyGameHttpUpdate:(current:number,incoming:number)=>incoming>=current,setMessages:(f:(v:typeof rows)=>typeof rows)=>{rows=f(rows)},
     setGameBusyIds:(f:(v:Set<string>)=>Set<string>)=>{busy=f(busy)},setError,actOnRoomGame:send,mergeRoomMessageReceiptState});
   const one=handler(original,{});expect(busy.has('g')).toBe(true);expect(rows[0]?.game.version).toBe(2);
   rows=[{...original,game:{version:3}}];
   // The card sees the newer board but remains disabled while parent busy.
   expect(busy.has('g')).toBe(true);await handler(rows[0],{});expect(send).toHaveBeenCalledOnce();
   resolve({...original,game:{version:2}});await one;expect(busy.has('g')).toBe(false);expect(rows[0]?.game.version).toBe(3);
   const next=handler(rows[0],{});expect(send).toHaveBeenCalledTimes(2);resolve({...original,game:{version:4}});await next;expect(busy.has('g')).toBe(false);
 });
});
describe('search and new-message viewport ownership',()=>{
 function below(){
   const code=between(screen,'{showBelowPill && (','</FeedbackPressable>');
   const callback=between(code,'onPress={() => {','          style=').trim().slice('onPress={'.length,-1);
   const chatCoveredRef={current:false},showRoomSearchRef={current:false},chatDraggingRef={current:false},newBelowIdsRef={current:new Set(['one','two'])};
   const anchor=vi.fn(),limit=vi.fn(),count=vi.fn(),offset=vi.fn(),frames:(()=>void)[]=[];
   const press=run('const callback='+callback,'callback',{activeRoom:{id:'r'},activeRoomRef:{current:'r'},renderedOpeningToken:1,openRoomTokenRef:{current:1},
     manualJumpRequestRef:{current:1},chatCoveredRef,showRoomSearchRef,chatDraggingRef,AppState:{currentState:'active'},hapticButtonPress:vi.fn(),
     trulyAtEndRef:{current:false},newBelowIdsRef,setNewBelowCount:count,latestHeavyHeadRef:{current:'old'},setHeavyAnchorKey:anchor,setHeavyDisplayLimit:limit,
     cancelComposerFollow:vi.fn(),requestAnimationFrame:(f:()=>void)=>frames.push(f),listRef:{current:{scrollToOffset:offset}},listContentHeightRef:{current:1000},listLayoutHeightRef:{current:400}});
   return {press,chatCoveredRef,showRoomSearchRef,chatDraggingRef,newBelowIdsRef,anchor,limit,count,offset,frames};
 }
 it('stale press while search covered changes neither badge nor heavy window',()=>{
   const f=below();f.chatCoveredRef.current=true;f.showRoomSearchRef.current=true;f.press();
   expect(f.frames).toHaveLength(0);expect(f.anchor).not.toHaveBeenCalled();expect(f.limit).not.toHaveBeenCalled();expect(f.count).not.toHaveBeenCalled();expect(f.newBelowIdsRef.current.size).toBe(2);
 });
 it('ordinary latest jump opens newest window, but only actual scroll observation consumes unread',()=>{
   const f=below();f.press();f.frames.shift()!();f.frames.shift()!();
   expect(f.offset).toHaveBeenCalledWith({offset:600,animated:true});expect(f.anchor).toHaveBeenCalledWith(null);
   expect(f.count).not.toHaveBeenCalled();expect(f.newBelowIdsRef.current.size).toBe(2);
   const blocked=below();blocked.press();blocked.frames.shift()!();blocked.chatCoveredRef.current=true;blocked.frames.shift()!();
   expect(blocked.offset).not.toHaveBeenCalled();expect(blocked.count).not.toHaveBeenCalled();expect(blocked.newBelowIdsRef.current.size).toBe(2);
 });
 it('search result callbacks and close-restore echoes never replace genuine last viewability or mark search-only messages',()=>{
   const normal={kind:'message',message:{id:'normal'}},match={kind:'message',message:{id:'search-only'}};
   const list={viewableItems:[{item:normal}]},search={viewableItems:[{item:match}]};
   const showRoomSearchRef={current:true},searchViewportRef:{current:{restoring:boolean}|null}={current:{restoring:false}},chatCoveredRef={current:true};
   const lastViewableRef={current:{roomId:'r',info:list}},viewedIdsRef={current:new Set<string>()},applyViewedChange=vi.fn();
   const handler=run(between(screen,'const handleViewableItems = useRef','const viewabilityConfigCallbackPairs'),'handleViewableItems',{
     useRef:(current:unknown)=>({current}),activeRoomRef:{current:'r'},openRoomTokenRef:{current:1},revealedOpeningRef:{current:1},showRoomSearchRef,searchViewportRef,chatCoveredRef,
     lastViewableRef,viewableBySourceRef:{current:null},chatDisplayItemKey:(item:typeof normal)=>item.message.id,
     displayOrderRef:{current:null},displayItemsRef:{current:[normal]},sortChatViewableByDisplayOrder:(items:unknown[])=>items,
     AppState:{currentState:'active'},requestOpeningPosition:vi.fn(),setUnreadDividerVisible:vi.fn(),viewedIdsRef,heavyChatRef:{current:false},primeRoomMediaCache:vi.fn(),applyViewedChange});
   handler(search);expect(lastViewableRef.current.info).toBe(list);expect(viewedIdsRef.current.size).toBe(0);
   showRoomSearchRef.current=false;chatCoveredRef.current=false;searchViewportRef.current={restoring:true};handler(search);
   expect(lastViewableRef.current.info).toBe(list);expect(applyViewedChange).not.toHaveBeenCalled();
   searchViewportRef.current=null;handler(list);expect([...viewedIdsRef.current]).toEqual(['normal']);expect(applyViewedChange).toHaveBeenCalledOnce();
 });
});
