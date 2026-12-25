import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { availableChatKeyboardLayout } from '../shared/chatKeyboardLayout';
import { floatingChatHeaderClearance } from '../shared/floatingChatHeader';

const sourceText=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
const ast=ts.createSourceFile('RoomChatScreen.tsx',sourceText,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const start=sourceText.indexOf('const normalChatTopClearance =');
const end=sourceText.indexOf('const compactPinnedIndex',start);
const geometryCode=ts.transpileModule(sourceText.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
function geometry(input:{platform?:string;bodyHeight:number;width?:number;safeTop?:number;keyboardOpen?:boolean;bottom:number;fontScale?:number;pinned?:boolean;reply?:boolean;searching?:boolean;error?:boolean;mentions?:number;topAccessories?:number;bottomAccessories?:number;measuredComposer?:number}) {
  const width=input.width??320,safeTop=input.safeTop??20;
  const scope={
    floatingHeaderClearance:floatingChatHeaderClearance(width,safeTop),showRoomSearch:!!input.searching,pinnedIds:input.pinned?['p']:[],PINNED_BAR_CLEARANCE:48,error:input.error?'error':'',
    availableChatKeyboardLayout,Platform:{OS:input.platform??'ios'},chatBodySize:{width,height:input.bodyHeight},windowWidth:width,
    keyboardOpen:input.keyboardOpen??true,recording:false,voicePreview:null,composerBottomTarget:input.bottom,insets:{top:safeTop},
    fontScale:input.fontScale??1,currentComposerHeight:input.measuredComposer??66,replyTo:input.reply?{}:null,editing:null,
    mentionSuggestions:Array(input.mentions??0).fill({}),accessoryTopHeight:input.topAccessories??0,accessoryBottomHeight:input.bottomAccessories??0,
  };
  return new Function(...Object.keys(scope),geometryCode+';return {keyboardLayout,compactChatChrome,actualHeaderClearance,actualSearchClearance,actualPinClearance,chatTopClearance,topAccessoryBudget,bottomAccessoryBudget,compactDismissNeeded,composerKeyboardEscape}')(...Object.values(scope));
}
function allElements(tag:string):ts.JsxElement[] {
  const out:ts.JsxElement[]=[];
  const visit=(node:ts.Node)=>{if(ts.isJsxElement(node)&&node.openingElement.tagName.getText(ast)===tag)out.push(node);ts.forEachChild(node,visit)};
  visit(ast);return out;
}
function elementWithOpeningText(tag:string,part:string) { return allElements(tag).find(node=>node.openingElement.getText(ast).includes(part)); }
function ancestorOf(ancestor:ts.Node,child:ts.Node):boolean { for(let p:ts.Node|undefined=child.parent;p;p=p.parent)if(p===ancestor)return true;return false; }

describe('actual RoomChatScreen keyboard layout integration',()=>{
  it('uses measured native body after Android resize/padding and iOS IME inset once',()=>{
    const ios=geometry({bodyHeight:568,bottom:292,pinned:true,reply:true});
    const android=geometry({platform:'android',bodyHeight:288,bottom:12,pinned:true,reply:true});
    expect(android).toEqual(ios);
    expect(ios).toMatchObject({compactChatChrome:true,actualHeaderClearance:76,actualPinClearance:40,chatTopClearance:116});
    expect(ios.keyboardLayout).toMatchObject({composerReserve:68,replyHeight:44,replyMarginBottom:4,listBudget:44,composerFits:true});
  });
  it('uses the same centered compact header on normal phone before and after keyboard opens',()=>{
    const normal=geometry({bodyHeight:844,width:390,safeTop:47,bottom:312,pinned:true,reply:true});
    expect(normal.compactChatChrome).toBe(true);
    expect(normal.keyboardLayout.compactCenteredHeader).toBe(true);
    expect(normal.chatTopClearance).toBe(131+40);
    expect(normal.keyboardLayout.replyHeight).toBe(44);
    expect(sourceText).toContain('accessibilityLabel="Compact centered chat header"');
    expect(sourceText).toContain('RoomPeerAvatar room={activeRoom} me={me} size={floatingHeader.avatarSize}');
    const largeNormal=geometry({bodyHeight:844,width:390,safeTop:47,bottom:312,fontScale:2.5});
    expect(largeNormal.compactChatChrome).toBe(true);
    expect(largeNormal.keyboardLayout.compactCenteredHeader).toBe(true);
    expect(largeNormal.keyboardLayout.composerMaxHeight).toBe(75);
    expect(sourceText).toContain('inputMaxHeight={keyboardLayout.composerMaxHeight}');
    const closed=geometry({bodyHeight:844,width:390,safeTop:47,bottom:14,keyboardOpen:false,pinned:true,reply:true});
    expect(closed.compactChatChrome).toBe(false);
    expect(closed.actualHeaderClearance).toBe(normal.actualHeaderClearance);
    expect(closed.chatTopClearance).toBe(normal.actualHeaderClearance+48);
  });
  it('pins, reply, accessibility font scale, and mention fallback share the budget',()=>{
    const large=geometry({bodyHeight:568,bottom:292,pinned:true,reply:true,fontScale:2.5});
    expect(large.keyboardLayout).toMatchObject({pinCollapsed:true,composerReserve:77,replyHeight:57,composerFits:true});
    const mentions=geometry({bodyHeight:568,bottom:292,pinned:true,reply:true,mentions:5});
    expect(mentions.keyboardLayout.pinCollapsed).toBe(true);
    expect(mentions.keyboardLayout.mentionMaxHeight).toBeGreaterThanOrEqual(48);
    const constrained=geometry({platform:'android',bodyHeight:180,bottom:12,pinned:true,reply:true,mentions:5,fontScale:2.5,topAccessories:100,bottomAccessories:100});
    expect(constrained).toMatchObject({compactChatChrome:true,compactDismissNeeded:true,topAccessoryBudget:0,bottomAccessoryBudget:0});
    expect(constrained.keyboardLayout).toMatchObject({mentionOverlay:true,composerFits:true});
    const extremelyShort=geometry({platform:'android',bodyHeight:144,width:320,safeTop:44,bottom:12,pinned:true,reply:true,mentions:5,fontScale:2.5});
    expect(extremelyShort).toMatchObject({composerKeyboardEscape:true});
    expect(sourceText).toContain('onPress={keyboardDismissOnly ? Keyboard.dismiss : onAttach}');
    expect(sourceText).toContain('keyboardDismissOnly={composerKeyboardEscape}');
    expect(sourceText).toContain('style={{ flexGrow: 0, maxHeight: compactChatChrome ? mentionPanelHeight : 248 }}');
    expect(sourceText).toContain('onPress={jumpCompactPin} onLongPress={() => unpinChatMessage(compactPinnedId)}');
    expect(sourceText).toContain('Show mentions by hiding keyboard');
    expect(sourceText).toContain('compactHeight={compactChatChrome ? keyboardLayout.replyHeight : undefined}');
  });
  it('grants a bounded measurement probe without spending a permanent blank accessory spacer',()=>{
    const small=geometry({bodyHeight:568,bottom:292,pinned:true,reply:true});
    expect(small).toMatchObject({topAccessoryBudget:1,bottomAccessoryBudget:1});
    const known=geometry({bodyHeight:568,bottom:292,pinned:true,reply:true,topAccessories:120});
    expect(known.topAccessoryBudget).toBeGreaterThan(0);
    expect(known.topAccessoryBudget).toBeLessThanOrEqual(known.keyboardLayout.upperBudget);
  });
  it('drops stale opening measurement callbacks and ignores clipped-zero while retaining natural height',()=>{
    const from=sourceText.indexOf('const updateAccessoryHeight ='),to=sourceText.indexOf('const compactDismissNeeded',from);
    const code=ts.transpileModule(sourceText.slice(from,to),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
    let currentToken=1;
    let measurement:{token:number;height:number}|null=null;
    const setter=(f:(old:typeof measurement)=>typeof measurement)=>{measurement=f(measurement);};
    const make=(token:number)=>new Function('composerRoomCurrent','renderedOpeningToken',code+';return updateAccessoryHeight')(()=>currentToken===token,token);
    const old=make(1);old(setter,120,1);expect(measurement).toEqual({token:1,height:120});
    old(setter,0,0);expect(measurement).toEqual({token:1,height:120});
    currentToken=2;old(setter,200,44);expect(measurement).toEqual({token:1,height:120});
    const live=make(2);live(setter,0,1);expect(measurement).toEqual({token:2,height:0});
    live(setter,64,1);expect(measurement).toEqual({token:2,height:64});
    live(setter,64.4,44);expect(measurement).toEqual({token:2,height:64});
  });
  it('keeps one stable measured body, bounded upper container and sibling composer',()=>{
    const body=elementWithOpeningText('View','setChatBodySize');
    const upper=elementWithOpeningText('View',"compactChatChrome ? { overflow: 'hidden' as const }");
    expect(body).toBeDefined();expect(upper).toBeDefined();
    expect(ancestorOf(body!,upper!)).toBe(true);
    let composer:ts.JsxSelfClosingElement|undefined,flat:ts.JsxSelfClosingElement|undefined;
    const visit=(node:ts.Node)=>{
      if(ts.isJsxSelfClosingElement(node)){
        const tag=node.tagName.getText(ast);
        if(tag==='RoomComposer')composer=node;
        if(tag==='FlatList'&&node.getText(ast).includes('renderedOpeningToken'))flat=node;
      }
      ts.forEachChild(node,visit);
    };visit(ast);
    expect(composer).toBeDefined(); expect(flat).toBeDefined();
    expect(ancestorOf(body!,composer!)).toBe(true);expect(ancestorOf(upper!,composer!)).toBe(false);
    expect(ancestorOf(upper!,flat!)).toBe(true);
    expect(composer!.getText(ast)).toContain('inputMaxHeight={keyboardLayout.composerMaxHeight}');
  });
});

describe('same-frame accessory native view renewal',()=>{
  it('explicit post-commit measure renews a new token even without onLayout; stale result cannot replace current native geometry',()=>{
    const from=sourceText.indexOf('  useLayoutEffect(() => {\n    if (!activeRoomId || !screenFocused || showAiChat) return;');
    const to=sourceText.indexOf('  const openingHidden',from);
    const code=ts.transpileModule(sourceText.slice(from,to),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
    let top:{token:number;height:number}|null={token:1,height:37},bottom:{token:number;height:number}|null={token:1,height:0};
    const pending:((x:number,y:number,width:number,height:number)=>void)[]=[];
    const nativeNode={measure:(fn:(x:number,y:number,width:number,height:number)=>void)=>{pending.push(fn)}};
    const openRoomTokenRef={current:1},activeRoomRef={current:'a'},screenFocusedRef={current:true};
    let owner='A';
    const ref={current:nativeNode};let cleanup:undefined|(()=>void);
    function effect(token:number,roomId:string) {
      const scope={
        useLayoutEffect:(fn:()=>undefined|(()=>void))=>{cleanup=fn()},activeRoomId:roomId,screenFocused:true,showAiChat:false,
        renderedOpeningToken:token,openRoomTokenRef,activeRoomRef,screenFocusedRef,
        captureAccount:()=>({owner}),isCapturedAccountCurrent:(captured:{owner:string})=>captured.owner===owner,
        accessoryTopRef:ref,accessoryBottomRef:ref,
        setAccessoryTopMeasure:(f:(v:typeof top)=>typeof top)=>{top=f(top)},setAccessoryBottomMeasure:(f:(v:typeof bottom)=>typeof bottom)=>{bottom=f(bottom)},
      };
      new Function(...Object.keys(scope),code)(...Object.values(scope));
    }
    effect(1,'a');cleanup?.();
    activeRoomRef.current='b';openRoomTokenRef.current=2;effect(2,'b');
    pending[0]!(0,0,390,200);expect(top).toEqual({token:1,height:37}); // old callback
    pending[2]!(0,0,390,37);expect(top).toEqual({token:2,height:37}); // native frame unchanged
    bottom={token:2,height:12}; // real onLayout already landed ahead of fallback
    pending[3]!(0,0,390,0);expect(bottom).toEqual({token:2,height:12});
    const oldOwner=top;openRoomTokenRef.current=3;effect(3,'b');owner='B';
    pending[4]!(0,0,390,120);expect(top).toEqual(oldOwner);
    openRoomTokenRef.current=4;effect(4,'b');
    pending[6]!(0,0,390,0);expect(top).toEqual(oldOwner); // cap zero stays unknown for token 4
    const without=geometry({bodyHeight:330,platform:'android',width:390,safeTop:47,bottom:12,pinned:true});
    const renewed=geometry({bodyHeight:330,platform:'android',width:390,safeTop:47,bottom:12,pinned:true,topAccessories:37});
    expect(without.compactChatChrome).toBe(true);
    expect(without.keyboardLayout.compactCenteredHeader).toBe(true);
    expect(renewed.compactChatChrome).toBe(true);
    expect(renewed.keyboardLayout.compactCenteredHeader).toBe(true);
    expect(renewed.actualHeaderClearance).toBe(without.actualHeaderClearance);
    expect(renewed.keyboardLayout.listBudget).toBe(without.keyboardLayout.listBudget-37);
  });
});
