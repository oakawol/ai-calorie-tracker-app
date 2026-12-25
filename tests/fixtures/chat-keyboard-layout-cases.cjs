// Emit geometry from the actual committed screen expressions and helper.
// See chat-keyboard-layout-yoga.cpp for the independent Yoga measurement.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const modules = new Map();
function load(file) {
  const resolved = path.resolve(file);
  if (modules.has(resolved)) return modules.get(resolved).exports;
  const mod = { exports: {} };
  modules.set(resolved, mod);
  const code = ts.transpileModule(fs.readFileSync(resolved, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function('exports', 'module', 'require', code)(mod.exports, mod, name =>
    name.startsWith('.') ? load(path.resolve(path.dirname(resolved), name + '.ts')) : require(name));
  return mod.exports;
}
const { availableChatKeyboardLayout } = load('shared/chatKeyboardLayout.ts');
const { floatingChatHeaderClearance } = load('shared/floatingChatHeader.ts');
const screen = fs.readFileSync('client/screens/RoomChatScreen.tsx','utf8');
const geometry = ts.transpileModule(screen.slice(screen.indexOf('const normalChatTopClearance ='),screen.indexOf('const compactPinnedIndex')), {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;
const cases = [
  { name:'ios-small-pin-reply', width:320, root:568, padding:0, platform:'ios', top:20, bottom:292, keyboard:true, pinned:true, reply:true },
  { name:'android-resize-pin-reply', width:320, root:288, padding:0, platform:'android', top:20, bottom:12, keyboard:true, pinned:true, reply:true },
  { name:'android-overlay-pin-reply', width:320, root:568, padding:280, platform:'android', top:20, bottom:12, keyboard:true, pinned:true, reply:true },
  { name:'ios-small-large-font', width:320, root:568, padding:0, platform:'ios', top:20, bottom:292, keyboard:true, pinned:true, reply:true, font:2.5 },
  { name:'android-phone-centered', width:360, root:410, padding:0, platform:'android', top:24, bottom:12, keyboard:true },
  { name:'ios-normal-premium', width:390, root:844, padding:0, platform:'ios', top:47, bottom:312, keyboard:true, pinned:true, reply:true },
  { name:'ios-normal-large-font', width:390, root:844, padding:0, platform:'ios', top:47, bottom:312, keyboard:true, font:2.5 },
  { name:'small-keyboard-closed', width:320, root:568, padding:0, platform:'android', top:20, bottom:14, keyboard:false, pinned:true, reply:true },
  { name:'small-mention-rows', width:320, root:568, padding:0, platform:'ios', top:20, bottom:292, keyboard:true, pinned:true, reply:true, mentions:5 },
  { name:'small-search-reply', width:320, root:568, padding:0, platform:'ios', top:20, bottom:292, keyboard:true, pinned:true, reply:true, searching:true, mentions:5 },
  { name:'extreme-accessories', width:320, root:180, padding:0, platform:'android', top:20, bottom:12, keyboard:true, pinned:true, reply:true, font:2.5, mentions:5, otherTop:100, otherBottom:120 },
];
for (const c of cases) {
  const font=c.font??1,body=c.root-c.padding,topAccessory=c.otherTop??0,bottomAccessory=c.otherBottom??0;
  const scope={
    floatingHeaderClearance:floatingChatHeaderClearance(c.width,c.top),showRoomSearch:!!c.searching,pinnedIds:c.pinned?['p']:[],PINNED_BAR_CLEARANCE:48,error:c.error?'error':'',
    availableChatKeyboardLayout,Platform:{OS:c.platform},chatBodySize:{width:c.width,height:body},windowWidth:c.width,keyboardOpen:c.keyboard,
    recording:false,voicePreview:null,composerBottomTarget:c.bottom,insets:{top:c.top},fontScale:font,currentComposerHeight:66,
    replyTo:c.reply?{}:null,editing:null,mentionSuggestions:Array(c.mentions??0).fill({}),accessoryTopHeight:topAccessory,accessoryBottomHeight:bottomAccessory,
  };
  const actual=new Function(...Object.keys(scope),geometry+';return {keyboardLayout,compactChatChrome,chatTopClearance,topAccessoryBudget,bottomAccessoryBudget,compactDismissNeeded,normalChatTopClearance}')(...Object.values(scope));
  const k=actual.keyboardLayout;
  const mentions=!c.searching&&c.mentions&&!k.mentionOverlay&&k.mentionMaxHeight>0?Math.min(k.mentionMaxHeight,Math.max(48,Math.ceil(17*font+18))*c.mentions)+6:0;
  const composer=k.composerMaxHeight+2;
  console.log([c.name,c.width,c.root,c.padding,k.usableHeight,c.bottom,actual.chatTopClearance,k.replyHeight+k.replyMarginBottom,mentions,actual.compactChatChrome?Math.min(topAccessory,actual.topAccessoryBudget):topAccessory,actual.compactChatChrome?Math.min(bottomAccessory,actual.bottomAccessoryBudget):bottomAccessory,composer,+actual.compactChatChrome,actual.normalChatTopClearance,+(k.composerFits)].join(' '));
}
