import React, { memo } from 'react';
import Svg, { Circle, Defs, LinearGradient, Path, Polygon, RadialGradient, Rect, Stop } from 'react-native-svg';
import type { ChatThemeSpec } from '../shared/chatThemes';

// Deterministic geometry. No random numbers, timers, images, per-frame
// allocations or network assets. The entire illustration is one SVG.
const W = 360;
const H = 740;
const ribbon = 'M-70 383 C29 361 87 213 214 180 C294 160 347 83 432 -33 L432 67 C377 154 317 225 229 247 C106 279 51 430 -70 461Z';
const ribbon2 = 'M-60 574 C67 544 77 397 227 358 C319 335 345 278 425 235 L425 342 C344 368 326 433 236 449 C98 478 72 590 -60 644Z';
const haze = 'M-55 542 C13 510 34 348 128 295 C231 234 303 281 417 113 L417 259 C320 408 227 343 153 405 C72 472 51 613 -55 661Z';
const aurora = 'M-70 396 C-8 399 34 289 104 286 C214 281 271 175 429 68 L429 173 C323 257 278 358 143 353 C51 350 22 486 -70 480Z';
const aurora2 = 'M-54 651 C54 628 99 492 210 469 C306 451 330 309 421 290 L421 390 C346 415 331 549 227 566 C101 589 78 718 -54 734Z';
const trees = Array.from({length: 21},(_,i)=>({ x: i * 21 - 24, y: 647 + (i * 17 % 52), h: 75 + (i * 37 % 127) }));
const stars = Array.from({length: 62},(_,i)=>({ x: 10 + ((i * 97 + 13) % 341), y: 7 + ((i * 137 + 31) % 718), r: i % 13 === 0 ? 1.75 : i % 4 === 0 ? 1.1 : 0.55, alpha: 0.30 + (i * 7 % 5) * 0.13 }));
const drops = Array.from({length: 39},(_,i)=>({ x: 10 + ((i * 73 + 17) % 340), y: 10 + ((i * 131 + 43) % 718), r: 2.3 + (i * 7 % 8) * 0.7 }));
const treePath = (x:number,y:number,h:number)=>`M${x} ${y-h} L${x+h*.13} ${y-h*.71} L${x+h*.06} ${y-h*.71} L${x+h*.21} ${y-h*.4} L${x+h*.12} ${y-h*.4} L${x+h*.29} ${y-8} L${x+3} ${y-8} V${y+12} H${x-3} V${y-8} L${x-h*.29} ${y-8} L${x-h*.12} ${y-h*.4} L${x-h*.21} ${y-h*.4} L${x-h*.06} ${y-h*.71} L${x-h*.13} ${y-h*.71}Z`;

function PremiumWallpaperArt({ theme }: { theme: ChatThemeSpec }) {
  const art = theme.premiumArt;
  // SVG definition IDs are scoped per theme even on web, where the
  // picker renders all thumbnails together in one DOM.
  const definition = (name: string) => `${theme.id}-${name}`;
  const paint = (name: string) => `url(#${definition(name)})`;
  const colors = theme.artColors ?? theme.bgColors;
  const gray = art === 'monochrome';
  const green = art === 'northern-lights';
  const ember = art === 'ember';
  const ribbonArt = art === 'midnight-glass' || gray || ember || art === 'violet-haze';
  const primary = ember ? '#FF7933' : gray ? '#F5F5F5' : art === 'violet-haze' ? '#CC93ED' : '#CED7F5';
  const secondary = ember ? '#AA2F10' : gray ? '#454850' : art === 'violet-haze' ? '#8E5BB9' : '#536078';
  return (
    <Svg pointerEvents="none" width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice">
      <Defs>
        <LinearGradient id={definition('base')} x1="0" y1="0" x2={art === 'sunset' ? '0' : '1'} y2="1">
          {colors.map((color,i)=><Stop key={i} offset={i/(colors.length-1)} stopColor={color} />)}
        </LinearGradient>
        <LinearGradient id={definition('ribbon')} x1="0" y1="0" x2="0.72" y2="1">
          <Stop offset="0" stopColor={primary} stopOpacity={0} />
          <Stop offset="0.32" stopColor={primary} stopOpacity={0.70} />
          <Stop offset="0.46" stopColor={secondary} stopOpacity={0.15} />
          <Stop offset="0.84" stopColor="#050810" stopOpacity={0.72} />
          <Stop offset="1" stopColor={secondary} stopOpacity={0.05} />
        </LinearGradient>
        <LinearGradient id={definition('skyRibbon')} x1="0" x2="0.65" y1="1" y2="0">
          <Stop offset="0" stopColor={green?'#00BF83':'#16B6A0'} stopOpacity={0.02}/>
          <Stop offset="0.28" stopColor={green?'#12D18D':'#13C8B0'} stopOpacity={0.58}/>
          <Stop offset="0.50" stopColor={green?'#96FFD1':'#30E1BE'} stopOpacity={0.74}/>
          <Stop offset="0.72" stopColor={green?'#079E71':'#267AAB'} stopOpacity={0.30}/>
          <Stop offset="1" stopColor={green?'#0A8F73':'#821CC1'} stopOpacity={0}/>
        </LinearGradient>
        <RadialGradient id={definition('halo')} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={green?'#1BC68C':art==='starfield'?'#6A64CD':ember?'#FB6326':art==='sunset'?'#FFD08D':'#4F58B8'} stopOpacity={0.48}/>
          <Stop offset="0.46" stopColor={green?'#1BC68C':art==='starfield'?'#5147A6':ember?'#C54316':art==='sunset'?'#FAA06F':'#633BB8'} stopOpacity={0.20}/>
          <Stop offset="1" stopColor="#102032" stopOpacity={0}/>
        </RadialGradient>
        <LinearGradient id={definition('wave')} x1="0" x2="0" y1="0" y2="1">
          <Stop offset="0" stopColor="#6BAAC6" stopOpacity={0.40}/><Stop offset="0.20" stopColor="#174D6D" stopOpacity={0.70}/>
          <Stop offset="1" stopColor="#061723" stopOpacity={0.92}/>
        </LinearGradient>
        <LinearGradient id={definition('vignette')} x1="0" x2="0" y1="0" y2="1">
          <Stop offset="0" stopColor="#000000" stopOpacity={0.16}/><Stop offset="0.35" stopColor="#000000" stopOpacity={0}/>
          <Stop offset="0.75" stopColor="#000000" stopOpacity={0}/><Stop offset="1" stopColor="#000000" stopOpacity={0.42}/>
        </LinearGradient>
      </Defs>
      <Rect width={W} height={H} fill={paint('base')}/>
      {ribbonArt && <>
        <Circle cx={ember?270:190} cy={ember?500:235} r={240} fill={paint('halo')}/>
        <Path d={ribbon} fill={paint('ribbon')} opacity={gray?0.98:0.78}/>
        <Path d={ribbon2} fill={paint('ribbon')} opacity={gray?0.92:0.68}/>
        <Path d={haze} fill={paint('ribbon')} opacity={art==='violet-haze'?0.54:0.22}/>
        <Path d="M-20 397 C38 358 82 240 211 210 C300 189 350 114 390 55" stroke={primary} strokeWidth={1.2} opacity={ember?0.65:0.38} fill="none"/>
        <Path d="M-25 588 C66 547 97 409 236 390 C310 378 345 315 392 282" stroke={primary} strokeWidth={ember?1.9:0.8} opacity={0.42} fill="none"/>
      </>}
      {(art==='aurora'||green) && <>
        <Circle cx={75} cy={235} r={200} fill={paint('halo')} />
        <Circle cx={295} cy={440} r={195} fill={paint('halo')} opacity={0.8}/>
        <Path d={haze} fill={green?'#145A50':'#7430A9'} opacity={0.20}/>
        <Path d={aurora} fill={paint('skyRibbon')} opacity={0.32}/>
        <Path d={aurora} fill={paint('skyRibbon')} transform="translate(0 25) scale(1 .90)" opacity={0.64}/>
        <Path d={aurora2} fill={paint('skyRibbon')} opacity={0.60}/>
        <Path d={aurora2} fill={paint('skyRibbon')} transform="translate(15 -28) scale(.97 1)" opacity={0.35}/>
        <Path d="M-20 423 C54 417 70 320 129 323 C235 321 275 224 391 132" stroke={green?'#65F7BC':'#59E2C9'} strokeWidth={9} opacity={0.14} fill="none"/>
        {green&&<><Path d="M0 670 L72 592 105 622 157 562 214 633 249 593 360 667 V740H0Z" fill="#0C262B"/><Path d="M0 705L88 660 153 691 253 644 360 704V740H0Z" fill="#06191F"/></>}
      </>}
      {art==='ocean' && <>
        {Array.from({length:8},(_,i)=>{const y=105+i*83;return <Path key={i} d={`M-20 ${y} Q57 ${y-36} 144 ${y+3} T380 ${y-24} L380 ${y+100} Q256 ${y+105} 142 ${y+81} T-20 ${y+100}Z`} fill={paint('wave')} opacity={0.89}/>;})}
        {Array.from({length:12},(_,i)=>{const y=132+i*50;return <Path key={i} d={`M-12 ${y} Q80 ${y-35} 176 ${y+1} T374 ${y-20}`} fill="none" stroke={i%3===0?'#9AD2E6':'#4A9ABB'} strokeWidth={i%3===0?1.3:0.65} opacity={0.26}/>;})}
      </>}
      {art==='sunset' && <>
        <Circle cx={194} cy={421} r={190} fill={paint('halo')} />
        <Path d="M0 350 Q89 322 180 345T360 332M0 382Q110 362 220 384T360 372M0 430Q120 416 260 437T360 425" stroke="#FFE0B1" strokeWidth={3} opacity={0.22} fill="none"/>
        <Path d="M0 520L70 480 121 493 183 463 238 495 293 469 360 493V740H0Z" fill="#69485F" opacity={0.9}/>
        <Path d="M0 567L48 540 112 548 170 523 234 552 304 525 360 550V740H0Z" fill="#453347"/>
        <Path d="M0 610L77 578 130 603 204 567 270 595 360 573V740H0Z" fill="#1A182B"/>
      </>}
      {art==='rose-quartz' && <>
        {[
          '0,0 119,0 72,132 0,244','119,0 268,0 213,148 72,132','268,0 360,0 360,211 213,148',
          '0,244 72,132 213,148 146,310 0,378','213,148 360,211 286,339 146,310',
          '0,378 146,310 126,514 0,605','146,310 286,339 360,478 126,514',
          '126,514 360,478 360,740 222,740','0,605 126,514 222,740 0,740',
        ].map((p,i)=><Polygon key={p} points={p} fill={i%3===0?'#FFF2F3':i%3===1?'#E8ACBD':'#8E526D'} opacity={0.20+i%4*.07} stroke="#FFF1F4" strokeWidth={0.8} strokeOpacity={0.20}/>)}
        <Path d="M-15 136 L90 170 142 286 235 335 282 471 367 544 M39 -10L102 119 188 129 231 242 361 252" fill="none" stroke="#FBE3EA" strokeWidth={2} opacity={0.35}/>
      </>}
      {art==='forest' && <>
        <Circle cx={159} cy={286} r={210} fill="#ABD2AF" opacity={0.07}/>
        <Path d="M0 337 L75 247 135 295 209 190 360 368 V740H0Z" fill="#486C57" opacity={0.74}/>
        <Path d="M0 420 L101 324 174 383 275 298 360 414 V740H0Z" fill="#294B39"/>
        {trees.map((tree,i)=><Path key={i} d={treePath(tree.x,tree.y-130,tree.h*.76)} fill="#1D392B" opacity={0.86}/>)}
        <Path d="M0 588Q96 557 173 580T360 570V740H0Z" fill="#122A20"/>
        {trees.filter((_,i)=>i%2===0).map((tree,i)=><Path key={i} d={treePath(tree.x,tree.y+60,tree.h*1.18)} fill="#0C2119"/>)}
      </>}
      {art==='starfield' && <>
        <Circle cx={200} cy={398} r={208} fill={paint('halo')}/>
        {stars.map((star,i)=><Circle key={i} cx={star.x} cy={star.y} r={star.r} fill={i%4===0?'#B7B8FF':'#FFFFFF'} opacity={star.alpha}/>)}
      </>}
      {art==='rain' && <>
        <Circle cx={97} cy={478} r={84} fill="#FFBC6B" opacity={0.08}/>
        <Circle cx={97} cy={478} r={24} fill="#FFC478" opacity={0.20}/>
        <Circle cx={292} cy={244} r={64} fill="#91D5FA" opacity={0.08}/>
        {drops.map((drop,i)=><Circle key={i} cx={drop.x} cy={drop.y} r={drop.r} fill="#061728" fillOpacity={0.28} stroke="#B8DDF0" strokeWidth={0.7} strokeOpacity={0.40}/>)}
        {drops.filter((_,i)=>i%2===0).map((drop,i)=><Circle key={i} cx={drop.x-drop.r*.34} cy={drop.y-drop.r*.36} r={drop.r*.22} fill="#E1F5FF" opacity={0.54}/>)}
      </>}
      <Rect width={W} height={H} fill={paint('vignette')}/>
    </Svg>
  );
}
export default memo(PremiumWallpaperArt);
