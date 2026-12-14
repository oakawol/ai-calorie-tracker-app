export const NAVBAR_ANIMATIONS = [
  'shatter', 'glass', 'wood', 'dissolve', 'leaves', 'fireflies', 'ripple', 'sand', 'pixel', 'fold',
  'paper', 'melt', 'ice', 'crack', 'explode', 'confetti', 'spiral', 'shrink', 'bounce', 'curtain',
] as const;
export type NavbarAnimation = typeof NAVBAR_ANIMATIONS[number];
export function nextNavbarAnimation(previous: NavbarAnimation | null, random = Math.random): NavbarAnimation {
  const pool = NAVBAR_ANIMATIONS.filter(item => item !== previous);
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]!;
}
export interface NavbarShardMotion { dx: number; dy: number; rotate: number; scale: number; radius: number; start: number }
export function navbarShardMotion(animation: NavbarAnimation, i: number): NavbarShardMotion {
  const side = i % 2 ? 1 : -1;
  const spread = ((i * 37) % 100) / 100;
  switch (animation) {
    case 'glass': return { dx: side * (30 + spread * 70), dy: 90 + spread * 80, rotate: side * 160, scale: 0.7, radius: 2, start: 0.28 + spread * 0.1 };
    case 'wood': return { dx: side * 24, dy: 110 + spread * 60, rotate: side * 70, scale: 1, radius: 4, start: 0.3 + (i % 6) * 0.03 };
    case 'dissolve': return { dx: side * 10, dy: -50 - spread * 50, rotate: 0, scale: 0.1, radius: 12, start: 0.25 + spread * 0.35 };
    case 'leaves': return { dx: side * (50 + spread * 60), dy: 40 + spread * 40, rotate: side * 260, scale: 0.9, radius: 14, start: 0.25 + spread * 0.25 };
    case 'fireflies': return { dx: side * (20 + spread * 80), dy: -90 - spread * 70, rotate: side * 40, scale: 0.35, radius: 99, start: 0.22 + spread * 0.3 };
    case 'ripple': return { dx: side * (40 + spread * 90), dy: Math.sin(i) * 26, rotate: 0, scale: 1.8, radius: 99, start: 0.3 + Math.abs(i - 15) * 0.012 };
    case 'sand': return { dx: side * 8, dy: 130 + spread * 50, rotate: side * 20, scale: 0.25, radius: 99, start: 0.3 + spread * 0.3 };
    case 'pixel': return { dx: side * (16 + (i % 5) * 18), dy: (i % 4) * 34, rotate: 0, scale: 0.55, radius: 0, start: 0.28 + (i % 8) * 0.035 };
    case 'fold': return { dx: side * 18, dy: 26, rotate: side * 88, scale: 0.2, radius: 3, start: 0.3 + (i % 10) * 0.025 };
    case 'paper': return { dx: side * (36 + spread * 50), dy: -30 + spread * 90, rotate: side * 190, scale: 0.85, radius: 2, start: 0.26 + spread * 0.22 };
    case 'melt': return { dx: 0, dy: 95 + spread * 45, rotate: 0, scale: 0.45, radius: 16, start: 0.3 + spread * 0.28 };
    case 'ice': return { dx: side * (44 + spread * 66), dy: 70 + spread * 70, rotate: side * 130, scale: 0.75, radius: 3, start: 0.27 + spread * 0.12 };
    case 'crack': return { dx: side * (12 + spread * 30), dy: 58 + spread * 54, rotate: side * 48, scale: 0.92, radius: 1, start: 0.3 + Math.abs(i - 15) * 0.014 };
    case 'explode': return { dx: side * (70 + spread * 110), dy: -40 + spread * 130, rotate: side * 300, scale: 0.6, radius: 6, start: 0.3 + spread * 0.06 };
    case 'confetti': return { dx: side * (30 + spread * 90), dy: -70 + spread * 150, rotate: side * 360, scale: 0.7, radius: 3, start: 0.26 + spread * 0.18 };
    case 'spiral': return { dx: Math.cos(i * 0.9) * 86, dy: Math.sin(i * 0.9) * 76 - 24, rotate: 320, scale: 0.4, radius: 99, start: 0.25 + (i % 12) * 0.02 };
    case 'shrink': return { dx: (50 - ((i * 37) % 100)) * 0.7, dy: 18, rotate: 0, scale: 0.05, radius: 12, start: 0.3 + spread * 0.16 };
    case 'bounce': return { dx: side * 26, dy: 120, rotate: side * 90, scale: 0.9, radius: 10, start: 0.28 + (i % 7) * 0.03 };
    case 'curtain': return { dx: side * (90 + spread * 60), dy: 8, rotate: side * 12, scale: 1, radius: 5, start: 0.3 + Math.abs(i - 15) * 0.016 };
    default: return { dx: side * (24 + spread * 52), dy: 84 + spread * 78, rotate: side * 150, scale: 0.8, radius: 4, start: 0.3 + (i % 10) * 0.025 };
  }
}
