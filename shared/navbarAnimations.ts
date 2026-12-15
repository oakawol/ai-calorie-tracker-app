export const NAVBAR_ANIMATIONS = [
  'shatter','glass','wood','dissolve','leaves','fireflies','ripple','sand','pixel','fold',
  'paper','melt','ice','crack','explode','confetti','spiral','shrink','bounce','curtain',
  'slideLeft','slideRight','rise','drop','zoomIn','zoomOut','rotateLeft','rotateRight','flipX','flipY',
  'wave','elastic','tiles','blinds','split','diagonal','swing','pendulum','tornado','vortex',
  'accordion','fan','domino','staircase','orbit','heartbeat','jelly','origami','waterfall','supernova',
] as const;
export type NavbarAnimation = typeof NAVBAR_ANIMATIONS[number];
export function nextNavbarAnimation(previous: NavbarAnimation | null, random = Math.random): NavbarAnimation {
  const pool = NAVBAR_ANIMATIONS.filter(item => item !== previous);
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]!;
}
export interface NavbarShardMotion { dx: number; dy: number; rotate: number; scale: number; radius: number; start: number }
export function navbarShardMotion(animation: NavbarAnimation, i: number): NavbarShardMotion {
  const idx = NAVBAR_ANIMATIONS.indexOf(animation);
  const side = i % 2 ? 1 : -1;
  const spread = ((i * 37 + idx * 11) % 100) / 100;
  const angle = (idx * 47 + i * 29) * Math.PI / 180;
  const family = idx % 10;
  const base = [
    { dx: Math.cos(angle) * 130, dy: Math.sin(angle) * 110 + 50, rotate: side * (120 + idx * 4), scale: 0.55, radius: 3 },
    { dx: side * (70 + spread * 90), dy: -70 - spread * 70, rotate: side * (200 + idx * 3), scale: 0.35, radius: 99 },
    { dx: (i - 15) * (4 + family), dy: 110 + spread * 60, rotate: side * 70, scale: 0.8, radius: 5 },
    { dx: Math.sin(i * 0.8 + idx) * 95, dy: Math.cos(i * 0.6) * 80, rotate: 300 + idx * 5, scale: 0.45, radius: 12 },
    { dx: side * (110 + spread * 60), dy: (i % 5 - 2) * 28, rotate: side * 24, scale: 1, radius: 4 },
    { dx: (spread - 0.5) * 60, dy: -120 - spread * 60, rotate: side * 160, scale: 0.25, radius: 99 },
    { dx: Math.cos(i * 0.9 + idx) * 100, dy: Math.sin(i * 0.9) * 90 - 20, rotate: 360, scale: 0.4, radius: 99 },
    { dx: (50 - ((i * 37) % 100)) * 1.1, dy: 24, rotate: 0, scale: 0.05, radius: 14 },
    { dx: side * (36 + spread * 50), dy: 130, rotate: side * 110, scale: 0.9, radius: 10 },
    { dx: side * (130 + spread * 80), dy: -50 + spread * 140, rotate: side * 280, scale: 0.65, radius: 2 },
  ][family]!;
  const stagger = [
    spread * 0.3, (i % 8) * 0.04, Math.abs(i - 15) * 0.018, (i % 12) * 0.025, (i % 6) * 0.05,
    ((i * 7) % 10) * 0.03, (i % 10) * 0.03, spread * 0.18, (i % 7) * 0.045, spread * 0.08,
  ][family]!;
  return { ...base, start: 0.04 + stagger };
}
export interface ChromeMotionPart {
  translateX: number; translateY: number; scale: number; rotate: number;
  rotateX: number; rotateY: number; skewX: number; fadeStart: number;
}
export interface HeaderNavbarMotion { header: ChromeMotionPart; navbar: ChromeMotionPart }
function chromePart(idx: number, salt: number, direction: number): ChromeMotionPart {
  const angle = (idx * 137.5 + salt * 61) * Math.PI / 180;
  const distance = 78 + ((idx + salt * 3) % 7) * 24;
  return {
    translateX: Math.round(Math.cos(angle) * distance),
    translateY: Math.round(direction * (58 + Math.abs(Math.sin(angle)) * 72) + ((idx + salt) % 5) * 7),
    scale: 0.58 + ((idx + salt * 2) % 9) * 0.055,
    rotate: ((idx * 29 + salt * 17) % 73) - 36,
    rotateX: (idx + salt) % 3 === 0 ? ((idx * 17 + salt * 11) % 79) - 39 : 0,
    rotateY: (idx + salt) % 3 === 1 ? ((idx * 19 + salt * 13) % 89) - 44 : 0,
    skewX: (idx + salt) % 4 === 2 ? ((idx * 13 + salt * 7) % 37) - 18 : 0,
    fadeStart: 0.12 + ((idx + salt * 4) % 8) * 0.045,
  };
}
export function headerNavbarMotion(animation: NavbarAnimation): HeaderNavbarMotion {
  const idx = NAVBAR_ANIMATIONS.indexOf(animation);
  return { header: chromePart(idx, 1, -1), navbar: chromePart(idx, 7, 1) };
}
export interface ChatContainerMotion {
  transform: 'none'; translateX: 0; translateY: 0; scale: 1;
  rotate: 0; rotateX: 0; rotateY: 0; skewX: 0; opacity: 1;
}
export function chatContainerMotion(_animation: NavbarAnimation): ChatContainerMotion {
  return { transform: 'none', translateX: 0, translateY: 0, scale: 1, rotate: 0, rotateX: 0, rotateY: 0, skewX: 0, opacity: 1 };
}
