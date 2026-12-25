// Emit actual integrated helper parameters for Yoga's independent flex solver.
const fs=require('node:fs'),ts=require('typescript'),assert=require('node:assert/strict');
const code=ts.transpileModule(fs.readFileSync('shared/coachKeyboardLayout.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const {availableCoachKeyboardLayout}=new Function('exports',code+';return exports;')({});
const screen=fs.readFileSync('client/screens/AiChatScreen.tsx','utf8');
assert(screen.includes('behavior="padding">\n      <View style={{ flex: 1, minHeight: 0 }} onLayout'));
assert(screen.includes("overflow: compactHeight ? 'hidden' : 'visible'"));
assert(screen.includes('flexShrink: 0, paddingHorizontal: compactChat ? 8 : 12, paddingTop: keyboardOpen ? 4 : 8, paddingBottom: compactHeight ? 8 : composerPadding'));
assert(screen.includes('inputMaxHeight={coachLayout.inputMaxHeight}'));
assert(screen.includes('height: coachLayout.photoHeight - 4'));
const geometry=ts.transpileModule(screen.slice(screen.indexOf('const coachMeasureKey ='), screen.indexOf('const headerTextColor =')),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const cases=[
 ['ios-320-keyboard-photo-tools',320,568,340,20,0,1,true,true,true,false],
 ['android-320-native-resize',320,228,0,20,0,1,true,true,true,false],
 ['android-320-residual-padding',320,568,340,20,0,1,true,true,true,false],
 ['small-scaled-font',320,568,280,20,0,2,true,true,true,true],
 ['normal-390-premium',390,844,300,47,34,1,true,true,true,false],
 ['normal-keyboard-hidden',320,568,0,20,0,1,false,true,true,false],
 ['small-keyboard-no-photo',320,568,340,20,0,1,true,false,true,true],
 ['landscape-font2',844,390,210,0,0,2,true,true,true,true],
 ['extreme-safe-area',320,180,0,47,34,2.5,true,true,true,true],
 ['smart-warning-compact',320,568,340,20,0,1,true,true,true,true,true],
 ['large-font-normal',390,844,240,47,34,2.5,true,false,false,false],
];
for(const [name,width,root,padding,safeTop,safeBottom,fontScale,keyboardOpen,photo,tools,voice,smart] of cases){
 const body=root-padding;
 const scope={windowWidth:width,fontScale,keyboardOpen,insets:{top:safeTop,bottom:safeBottom},photo:photo?{}:null,voiceNote:voice?'note':'',coachNormalMeasure:null,coachBodySize:{width,height:body},
  availableCoachKeyboardLayout,mode:smart?'smart':'fast',smartAvailable:false,coachMeasureOwnerRef:{current:null}};
 const actual=new Function(...Object.keys(scope),geometry+';return {coachLayout,compactHeight,dismissKeyboardTool}')(...Object.values(scope));
 const k=actual.coachLayout;
 const outerTop=keyboardOpen?4:8,outerBottom=keyboardOpen?8:Math.max(14,safeBottom+8);
 const normalTools=tools&&!k.toolsOverlay?Math.max(17,Math.ceil(17*fontScale))+16+12+8+1:0;
 console.log([name,width,root,padding,body,k.headerHeight,k.smartHintHeight,outerTop,outerBottom,k.photoHeight,k.voiceNoteHeight,normalTools,k.inputMaxHeight,+actual.compactHeight,+k.composerFits,+actual.dismissKeyboardTool].join(' '));
}
