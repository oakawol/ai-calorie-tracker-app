import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import ts from 'typescript';
import {availableCoachKeyboardLayout} from '../shared/coachKeyboardLayout';
const screen=readFileSync('client/screens/AiChatScreen.tsx','utf8');
const base={bodyHeight:544,keyboardOpen:true,safeTop:47,safeBottom:34,hasPhoto:true,fontScale:1};
describe('Coach measured keyboard layout budget',()=>{
 it('keeps normal portrait and no-keyboard geometry unchanged',()=>{
   expect(availableCoachKeyboardLayout(base)).toMatchObject({compact:false,inputMaxHeight:74,photoHeight:62,toolsOverlay:false});
   expect(availableCoachKeyboardLayout({...base,bodyHeight:568,keyboardOpen:false})).toMatchObject({compact:false,inputMaxHeight:104,photoHeight:62});
   expect(availableCoachKeyboardLayout({...base,bodyHeight:0})).toMatchObject({compact:false,toolsOverlay:false});
 });
 it('fits composer on constrained iOS and Android post-padding body, including scaled text',()=>{
   for(const bodyHeight of [228,288])for(const fontScale of [1,2,2.5]){
     const v=availableCoachKeyboardLayout({...base,bodyHeight,fontScale,safeTop:20,hasVoiceNote:true});
     expect(v.compact).toBe(true);expect(v.toolsOverlay).toBe(true);expect(v.inputMaxHeight).toBeGreaterThanOrEqual(22*fontScale+18);
     expect(v.composerFits).toBe(true);expect(v.listBudget).toBeGreaterThanOrEqual(0);expect(v.composerReserve+v.headerHeight).toBeLessThanOrEqual(bodyHeight);
   }
 });
 it('folds optional previews only when needed, and identifies severe upper-region clipping',()=>{
   const v=availableCoachKeyboardLayout({...base,bodyHeight:180,safeTop:0,fontScale:2,hasVoiceNote:true});
   expect(v.compact&&v.composerFits).toBe(true);expect(v.photoOverlay||v.voiceNoteOverlay).toBe(true);
   const extreme=availableCoachKeyboardLayout({...base,bodyHeight:180,safeTop:47,fontScale:2.5,hasVoiceNote:true});
   expect(extreme.upperBudget).toBeLessThan(extreme.headerHeight);
   expect(availableCoachKeyboardLayout({...base,bodyHeight:20}).composerFits).toBe(false);
 });
 it('preserves independently measured normal geometry and never changes threshold just for tool disclosure',()=>{
   const a=availableCoachKeyboardLayout({...base,bodyHeight:323,normalPhotoHeight:120});
   expect(a.compact).toBe(true);expect(a.photoHeight).toBeLessThan(120);
   expect(availableCoachKeyboardLayout({...base,bodyHeight:323,normalPhotoHeight:120})).toEqual(a);
   expect(screen).toContain('if (compactHeight || coachMeasureOwnerRef.current.compact || coachMeasureOwnerRef.current.key !== coachMeasureKey');
   expect(screen).toContain('bodyHeight: Math.abs(coachBodySize.width - windowWidth) < 2 ? coachBodySize.height : 0');
   expect(screen).toContain('compactHeight && (!coachLayout.composerFits || coachLayout.upperBudget < coachLayout.headerHeight)');
 });
 it('keeps input and control budget finite over seeded width/height/accessibility inputs',()=>{
   for(let bodyHeight=100;bodyHeight<=900;bodyHeight+=8)for(const fontScale of [1,1.5,2,2.5,3]){
     const v=availableCoachKeyboardLayout({...base,bodyHeight,fontScale,safeTop:20,hasVoiceNote:true});
     expect(v.listBudget).toBeGreaterThanOrEqual(0);expect(v.upperBudget).toBeGreaterThanOrEqual(0);expect(v.inputMaxHeight).toBeGreaterThanOrEqual(22*fontScale+18);
     expect(v.composerFits).toBe(v.composerReserve<=bodyHeight);
     if(v.photoOverlay)expect(v.photoHeight).toBe(0);
     if(v.voiceNoteOverlay)expect(v.voiceNoteHeight).toBe(0);
   }
 });
 it('wires a stable measured body, upper scroll region and composer sibling, rather than remounting on compact transition',()=>{
   expect(screen).toContain('behavior="padding">\n      <View style={{ flex: 1, minHeight: 0 }} onLayout');
   expect(screen).toContain("overflow: compactHeight ? 'hidden' : 'visible'");
   expect(screen).toContain('paddingBottom: compactHeight ? 8 : composerPadding');
   expect(screen).toContain('<CoachComposer\n            key={owner ?? \'guest\'}');
   expect(screen).toContain('inputMaxHeight={coachLayout.inputMaxHeight}');
   expect(screen).toContain('compactTools={coachLayout.toolsOverlay}');
   expect(screen).toContain('dismissKeyboardTool={dismissKeyboardTool}');
   expect(screen).toContain('Hide keyboard to access more tools');
   expect(screen).toContain("defaultValue=\"\"");
 });
});
describe('compact Coach tools retain draft and action ownership',()=>{
 function setup(hasPhoto:boolean) {
   const start=screen.indexOf('const pasteMessage ='),end=screen.indexOf('  return (',start);
   const code=ts.transpileModule(screen.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
   type Action={text:string;onPress?:()=>void};
   let actions:Action[]=[],generation=0,resolve!:(v:string)=>void;
   const draftRef={current:'existing'},draftGenerationRef={get current(){return generation}},setToolsOpen=vi.fn(),onRemovePhoto=vi.fn(),onAttachPress=vi.fn(),onPasteEmpty=vi.fn(),dismiss=vi.fn(),applyText=vi.fn();
   const scope={draftRef,draftGenerationRef,setToolsOpen,onRemovePhoto,onAttachPress,onPasteEmpty,applyText,hasPhoto,canUseTools:()=>true,compactToolsDetail:'Photo status and full note',
     pasteClipboardText:()=>new Promise<string>(r=>{resolve=r}),Keyboard:{dismiss},Alert:{alert:(_title:string,_message:string,items:Action[])=>{actions=items}}};
   const open=new Function(...Object.keys(scope),code+';return openCompactTools;')(...Object.values(scope));
   return {open,actions:()=>actions,resolvePaste:(v:string)=>resolve(v),invalidate:()=>{generation++},onRemovePhoto,onAttachPress,onPasteEmpty,dismiss,applyText};
 }
 it('compact Photo options exposes replace/remove and does not erase draft',()=>{
   const f=setup(true);f.open();expect(f.actions().map(a=>a.text)).toEqual(['Photo options','Paste','Hide keyboard']);
   f.actions()[0]!.onPress!();expect(f.actions().map(a=>a.text)).toEqual(['Cancel','Remove photo','Replace photo']);
   f.actions()[1]!.onPress!();expect(f.onRemovePhoto).toHaveBeenCalledOnce();expect(f.applyText).not.toHaveBeenCalled();
   f.open();f.actions()[0]!.onPress!();f.actions()[2]!.onPress!();expect(f.onAttachPress).toHaveBeenCalledOnce();
 });
 it('current Paste appends, but delayed old paste or old menu cannot affect a new draft',async()=>{
   const f=setup(false);f.open();f.actions()[1]!.onPress!();f.resolvePaste('more');await Promise.resolve();expect(f.applyText).toHaveBeenCalledWith('existing more');
   f.open();f.actions()[1]!.onPress!();f.invalidate();f.resolvePaste('old');await Promise.resolve();expect(f.applyText).toHaveBeenCalledTimes(1);
   f.open();const old=f.actions()[0]!.onPress!;f.invalidate();old();expect(f.onAttachPress).not.toHaveBeenCalled();
   f.open();f.actions()[2]!.onPress!();expect(f.dismiss).toHaveBeenCalledOnce();
 });
});
