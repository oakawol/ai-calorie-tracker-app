export type PixelSpriteId = 'sprout' | 'chick' | 'cat' | 'panda' | 'slime' | 'chef';

export interface PixelSpriteMeta {
  id: PixelSpriteId;
  label: string;
  accent: string;
}

export const PIXEL_SPRITES: PixelSpriteMeta[] = [
  { id: 'sprout', label: 'Junimo Sprout', accent: '#4ADE80' },
  { id: 'chick', label: 'Golden Chick', accent: '#FBBF24' },
  { id: 'cat', label: 'Starry Cat', accent: '#A78BFA' },
  { id: 'panda', label: 'Cozy Panda', accent: '#E2E8F0' },
  { id: 'slime', label: 'Berry Slime', accent: '#F472B6' },
  { id: 'chef', label: 'Pixel Chef', accent: '#FF6B4A' },
];

export const PIXEL_GRIDS: Record<PixelSpriteId, { palette: Record<string, string>; rows: string[] }> = {
  sprout: {
    palette: { g: '#4ADE80', d: '#166534', e: '#0F172A', l: '#86EFAC', c: '#FF6B4A' },
    rows: [
      '.....dg.....',
      '....dggd....',
      '.....dd.....',
      '...gggggg...',
      '..gggggggg..',
      '.gglgggglgg.',
      '.ggeggggegg.',
      '.ggcggggcgg.',
      '..gggggggg..',
      '...gg..gg...',
      '...dd..dd...',
      '............',
    ],
  },
  chick: {
    palette: { y: '#FBBF24', o: '#F97316', e: '#0F172A', l: '#FEF08A' },
    rows: [
      '....yyyy....',
      '...yyyyyy...',
      '..yylyyyly..',
      '..yyeyyyey..',
      '..yyyyooyy..',
      '..yyyyyyyy..',
      '...yyyyyy...',
      '...yyyyyy...',
      '....o..o....',
      '...oo..oo...',
      '............',
      '............',
    ],
  },
  cat: {
    palette: { p: '#A78BFA', d: '#6D28D9', e: '#0F172A', w: '#F8FAFC', n: '#F472B6' },
    rows: [
      '..pp....pp..',
      '..pdp..pdp..',
      '..pppppppp..',
      '.pppppppppp.',
      '.ppepppppep.',
      '.pppnwwnppp.',
      '..ppwwwwpp..',
      '..pppppppp..',
      '...pp..pp...',
      '...ww..ww...',
      '............',
      '............',
    ],
  },
  panda: {
    palette: { w: '#F8FAFC', b: '#1E293B', e: '#0F172A', g: '#4ADE80' },
    rows: [
      '..bb....bb..',
      '..bbwwwwbb..',
      '..wwwwwwww..',
      '.wwbbwwbbww.',
      '.wwbewwebww.',
      '.wwwwbbwwww.',
      '..wwwwwwww..',
      '..bbwwwwbb..',
      '...bb..bb...',
      '...bb..bb...',
      '............',
      '............',
    ],
  },
  slime: {
    palette: { s: '#F472B6', l: '#FBCFE8', d: '#BE185D', e: '#0F172A' },
    rows: [
      '.....ss.....',
      '....ssss....',
      '...ssllss...',
      '..ssssssss..',
      '.ssessssess.',
      '.ssssssssss.',
      '.ssddddddss.',
      '..dddddddd..',
      '............',
      '............',
      '............',
      '............',
    ],
  },
  chef: {
    palette: { w: '#F8FAFC', s: '#FDBA74', e: '#0F172A', c: '#FF6B4A', b: '#334155' },
    rows: [
      '...wwwwww...',
      '..wwwwwwww..',
      '..wwwwwwww..',
      '...ssssss...',
      '..sseessse..',
      '..ssssssss..',
      '...cccccc...',
      '..cccccccc..',
      '...bb..bb...',
      '...bb..bb...',
      '............',
      '............',
    ],
  },
};

export function pickDefaultSprite(seed: string): PixelSpriteId {
  const clean = seed.trim() || 'reshape-user';
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  return PIXEL_SPRITES[hash % PIXEL_SPRITES.length]!.id;
}
