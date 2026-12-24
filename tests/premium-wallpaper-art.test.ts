import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {JsxEmit,ScriptTarget,transpileModule} from 'typescript';
import {ALL_ROOM_WALLPAPER_PRESET_IDS, ANIMATED_CHAT_THEMES, PREMIUM_CHAT_THEME_IDS, PREMIUM_CHAT_THEMES, findChatTheme, premiumBubbleColors, wallpaperDimOpacity} from '../shared/chatThemes';
import {contrastRatio} from '../shared/chatContrast';

const wallpaper=readFileSync('client/AnimatedChatWallpaper.tsx','utf8');
const art=readFileSync('client/PremiumWallpaperArt.tsx','utf8');
const screen=readFileSync('client/screens/RoomChatScreen.tsx','utf8');
describe('new premium wallpaper registry',()=>{
 it('contains 12 new unique versioned IDs and all 14 untouched legacy IDs',()=>{
   expect(PREMIUM_CHAT_THEMES.map(t=>t.id)).toEqual([...PREMIUM_CHAT_THEME_IDS]);
   expect(PREMIUM_CHAT_THEMES).toHaveLength(12);
   expect(new Set(PREMIUM_CHAT_THEMES.map(t=>t.premiumArt)).size).toBe(12);
   expect(new Set(ALL_ROOM_WALLPAPER_PRESET_IDS).size).toBe(26);
   expect(ANIMATED_CHAT_THEMES).toHaveLength(10);
   expect(findChatTheme('aurora')?.premiumArt).toBeUndefined();
   expect(findChatTheme('farm-night')?.id).toBe('farm-night');
   expect(findChatTheme('midnight')?.label).toBe('Midnight');
   expect(findChatTheme('premium-ocean')?.animated).toBe(false);
   expect(findChatTheme('premium-aurora')?.animated).toBe(true);
   expect(findChatTheme('unknown')).toBeNull();
   expect(findChatTheme('constructor')).toBeNull();
 });
 it('all actual bubble fills, foreground, gradient endpoints and quote colors exceed WCAG AA',()=>{
   for(const theme of PREMIUM_CHAT_THEMES){
     for(const own of [false,true]){
       const palette=premiumBubbleColors(theme,own)!;
       for(const fg of [palette.text,palette.secondary,palette.link]) expect(contrastRatio(fg,palette.background),theme.id).toBeGreaterThanOrEqual(4.5);
       expect(contrastRatio(palette.quoteText,palette.quoteBackground)).toBeGreaterThanOrEqual(4.5);
       expect(contrastRatio(palette.quoteAccent,palette.quoteBackground)).toBeGreaterThanOrEqual(4.5);
     }
     for(const fill of theme.txGrad) expect(contrastRatio(theme.txText!,fill),theme.id).toBeGreaterThanOrEqual(4.5);
     expect(wallpaperDimOpacity(theme,0)).toBe(theme.minimumDimness);
     expect(wallpaperDimOpacity(theme,0.5)).toBeGreaterThan(wallpaperDimOpacity(theme,0));
     expect(wallpaperDimOpacity(theme,2)).toBeCloseTo(0.82);
     expect(wallpaperDimOpacity(theme,1,true)).toBe(0);
     expect(wallpaperDimOpacity(theme,NaN)).toBe(theme.minimumDimness);
   }
   expect(premiumBubbleColors(findChatTheme('aurora'),true)).toBeNull();
   expect(premiumBubbleColors(null,true)).toBeNull();
   expect(screen).toContain('premium?.text ?? (own ? dm.ownText : dm.otherText)');
   expect(screen).toContain('premiumText?.quoteBackground');
   expect(screen).toContain('premium?.background ?? (own ? dm.own : dm.other)');
   expect(screen).toContain('metaOnScrim ? WALLPAPER_CONTRAST.pillBackground');
 });
});
type Element={type:string;props:Record<string,unknown>|null;children:unknown[]};
const React={createElement:(type:string,props:Record<string,unknown>|null,...children:unknown[]):Element=>({type,props,children}),Fragment:'Fragment',useMemo:(work:()=>unknown)=>work()};
function compiled(source:string,name:string,bindings:Record<string,unknown>){
 const js=transpileModule(source,{compilerOptions:{jsx:JsxEmit.React,target:ScriptTarget.ES2022}}).outputText;
 return new Function(...Object.keys(bindings),js+';return '+name)(...Object.values(bindings));
}
describe('actual premium artwork and selected animation',()=>{
 it('renders 12 distinct native SVG trees without live hooks or external assets',()=>{
   const render=compiled(art.slice(art.indexOf('const W ='),art.indexOf('export default memo')),'PremiumWallpaperArt',
     {React,...Object.fromEntries(['Svg','Circle','Defs','LinearGradient','Path','Polygon','RadialGradient','Rect','Stop'].map(k=>[k,k]))});
   const outputs=PREMIUM_CHAT_THEMES.map(theme=>JSON.stringify(render({theme})));
   expect(new Set(outputs).size).toBe(12);
   for (let i=0;i<outputs.length;i++){
     expect(outputs[i]).toContain(PREMIUM_CHAT_THEMES[i]!.id+'-base');
     expect(outputs[i]).toContain('"type":"Svg"');
   }
   expect(art).not.toMatch(/Math\.random|useEffect|setInterval|https?:\/\//);
   const staticSource=wallpaper.slice(wallpaper.indexOf('export const ChatWallpaperArtwork'),wallpaper.indexOf('function PremiumAnimatedWallpaper'));
   expect(staticSource).not.toMatch(/useState|useEffect|useStableAnimatedValue|AppState|useIsFocused/);
 });
 function animationFixture({paused=false,focused=true,active=true,reduced=false}={}){
   const cleanup:(()=>void)[]=[];
   const starts:((result:{finished:boolean})=>void)[]=[];
   const stop=vi.fn();
   const timing=vi.fn((_phase:unknown,_opts:unknown)=>({start:(cb:(r:{finished:boolean})=>void)=>starts.push(cb),stop}));
   const phase={stopAnimation:vi.fn((cb?:(n:number)=>void)=>cb?.(0.4)),interpolate:vi.fn()};
   const remove=vi.fn();
   const bindings={React,useReducedMotion:()=>reduced,useIsFocused:()=>focused,useState:()=>[active,vi.fn()],useStableAnimatedValue:()=>phase,useRef:(current:unknown)=>({current}),
     useEffect:(work:()=>void|(()=>void))=>{const value=work();if(value)cleanup.push(value);},
     AppState:{addEventListener:vi.fn(()=>({remove}))},Animated:{timing,View:'Animated.View'},Easing:{inOut:()=>0,sin:()=>0},
     StyleSheet:{absoluteFill:{}},View:'View',PremiumWallpaperArt:'Art',WallpaperDim:'Dim'};
   const render=compiled(wallpaper.slice(wallpaper.indexOf('function PremiumAnimatedWallpaper'),wallpaper.indexOf('export default memo(function AnimatedChatWallpaper')), 'PremiumAnimatedWallpaper',bindings);
   render({theme:findChatTheme('premium-aurora'),paused});
   return {timing,phase,starts,stop,remove,cleanup};
 }
 it('selected animation is one native non-interaction driver and resumes from measured phase',()=>{
   const f=animationFixture();
   expect(f.timing).toHaveBeenCalledExactlyOnceWith(f.phase,expect.objectContaining({toValue:1,duration:8400,useNativeDriver:true,isInteraction:false}));
   f.starts[0]!({finished:true});
   expect(f.timing).toHaveBeenCalledTimes(2);
   f.cleanup.forEach(fn=>fn());
   expect(f.stop).toHaveBeenCalledOnce();expect(f.remove).toHaveBeenCalledOnce();
   f.starts[1]!({finished:true});expect(f.timing).toHaveBeenCalledTimes(2);
 });
 it('paused, blurred, backgrounded and reduced-motion never start selected animator',()=>{
   for(const flags of [{paused:true},{focused:false},{active:false},{reduced:true}]){
     const f=animationFixture(flags);expect(f.timing).not.toHaveBeenCalled();f.cleanup.forEach(fn=>fn());expect(f.remove).toHaveBeenCalledOnce();
   }
 });
});
