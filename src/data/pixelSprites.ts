export type LegacyPixelSpriteId = 'sprout' | 'chick' | 'cat' | 'panda' | 'slime' | 'chef';
export type AvatarSpriteId =
  | 'male-01' | 'male-02' | 'male-03'
  | 'female-01' | 'female-02' | 'female-03';
export type PixelSpriteId = LegacyPixelSpriteId | AvatarSpriteId;
export type AvatarSex = 'male' | 'female';

export interface PixelSpriteMeta {
  id: PixelSpriteId;
  label: string;
  accent: string;
  sex?: AvatarSex;
}

export const PIXEL_SPRITES: PixelSpriteMeta[] = [
  { id: 'sprout', label: '', accent: '#4ADE80' },
  { id: 'chick', label: '', accent: '#FBBF24' },
  { id: 'cat', label: '', accent: '#A78BFA' },
  { id: 'panda', label: '', accent: '#E2E8F0' },
  { id: 'slime', label: '', accent: '#F472B6' },
  { id: 'chef', label: '', accent: '#FF6B4A' },
];

type HairStyle = 'crop' | 'spiky' | 'curly' | 'long' | 'bun' | 'bob' | 'pony' | 'bald' | 'cap' | 'turban' | 'braid' | 'wave';
interface AvatarSpec {
  skin: string;
  hair: string;
  top: string;
  bottom: string;
  shoes: string;
  width: number;
  hairStyle: HairStyle;
  glasses?: boolean;
  beard?: boolean;
}

const MALE_SPECS: AvatarSpec[] = [
  { skin: '#C68642', hair: '#1F130E', top: '#2F7D4F', bottom: '#334155', shoes: '#5B3A24', width: 3, hairStyle: 'crop' },
  { skin: '#8D5524', hair: '#120B08', top: '#E76F51', bottom: '#1E3A5F', shoes: '#F8FAFC', width: 4, hairStyle: 'curly', beard: true },
  { skin: '#F1C27D', hair: '#3B2416', top: '#3A86FF', bottom: '#263238', shoes: '#111827', width: 2, hairStyle: 'spiky' },
  { skin: '#E0AC69', hair: '#0F0F0F', top: '#F4C542', bottom: '#6B4226', shoes: '#7C2D12', width: 5, hairStyle: 'crop', glasses: true },
  { skin: '#A0662C', hair: '#241611', top: '#7C3AED', bottom: '#111827', shoes: '#F8FAFC', width: 3, hairStyle: 'wave' },
  { skin: '#6B4423', hair: '#0B0B0B', top: '#0E7490', bottom: '#78350F', shoes: '#292524', width: 4, hairStyle: 'bald', beard: true },
  { skin: '#FFDBAC', hair: '#5B3A1E', top: '#DC2626', bottom: '#1F2937', shoes: '#F8FAFC', width: 2, hairStyle: 'cap' },
  { skin: '#C68642', hair: '#7C2D12', top: '#F97316', bottom: '#365314', shoes: '#44403C', width: 4, hairStyle: 'turban', beard: true },
  { skin: '#8D5524', hair: '#111111', top: '#F8FAFC', bottom: '#0F766E', shoes: '#78350F', width: 3, hairStyle: 'crop', beard: true },
  { skin: '#5C3836', hair: '#090909', top: '#16A34A', bottom: '#7C2D12', shoes: '#FDE68A', width: 5, hairStyle: 'curly' },
  { skin: '#E8B88A', hair: '#2D1B0E', top: '#EC4899', bottom: '#312E81', shoes: '#111827', width: 3, hairStyle: 'long', glasses: true },
  { skin: '#B07A45', hair: '#4A2E18', top: '#65A30D', bottom: '#57534E', shoes: '#292524', width: 6, hairStyle: 'wave' },
];

const FEMALE_SPECS: AvatarSpec[] = [
  { skin: '#C68642', hair: '#1F130E', top: '#E76F51', bottom: '#7C3AED', shoes: '#5B3A24', width: 3, hairStyle: 'long' },
  { skin: '#8D5524', hair: '#120B08', top: '#F4C542', bottom: '#166534', shoes: '#F8FAFC', width: 4, hairStyle: 'bun' },
  { skin: '#F1C27D', hair: '#3B2416', top: '#3A86FF', bottom: '#831843', shoes: '#111827', width: 2, hairStyle: 'bob' },
  { skin: '#E0AC69', hair: '#0F0F0F', top: '#EC4899', bottom: '#1E3A5F', shoes: '#7C2D12', width: 5, hairStyle: 'pony', glasses: true },
  { skin: '#A0662C', hair: '#241611', top: '#0E7490', bottom: '#F97316', shoes: '#F8FAFC', width: 3, hairStyle: 'curly' },
  { skin: '#6B4423', hair: '#0B0B0B', top: '#7C3AED', bottom: '#111827', shoes: '#FDE68A', width: 4, hairStyle: 'braid' },
  { skin: '#FFDBAC', hair: '#5B3A1E', top: '#16A34A', bottom: '#78350F', shoes: '#44403C', width: 2, hairStyle: 'wave' },
  { skin: '#C68642', hair: '#7C2D12', top: '#DC2626', bottom: '#365314', shoes: '#292524', width: 4, hairStyle: 'long' },
  { skin: '#8D5524', hair: '#111111', top: '#F8FAFC', bottom: '#0F766E', shoes: '#78350F', width: 3, hairStyle: 'bun', glasses: true },
  { skin: '#5C3836', hair: '#090909', top: '#F59E0B', bottom: '#9D174D', shoes: '#F8FAFC', width: 5, hairStyle: 'braid' },
  { skin: '#E8B88A', hair: '#2D1B0E', top: '#06B6D4', bottom: '#312E81', shoes: '#111827', width: 3, hairStyle: 'pony' },
  { skin: '#B07A45', hair: '#4A2E18', top: '#65A30D', bottom: '#57534E', shoes: '#292524', width: 6, hairStyle: 'bun' },
];

function shadeColor(hex: string, amount: number): string {
  const value = hex.replace('#', '');
  const channel = (start: number) => {
    const base = parseInt(value.slice(start, start + 2), 16);
    const mixed = amount >= 0 ? base + (255 - base) * amount : base * (1 + amount);
    return Math.max(0, Math.min(255, Math.round(mixed))).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(2)}${channel(4)}`.toUpperCase();
}

function avatarGrid(spec: AvatarSpec, sex: AvatarSex, index = 0): { palette: Record<string, string>; rows: string[] } {
  const size = 16;
  const cells: string[][] = Array.from({ length: size }, () => Array.from({ length: size }, () => '.'));
  const put = (x: number, y: number, ch: string) => {
    if (x >= 0 && x < size && y >= 0 && y < size) cells[y]![x] = ch;
  };
  const span = (y: number, from: number, to: number, ch: string) => {
    for (let x = from; x <= to; x++) put(x, y, ch);
  };
  const half = spec.width;
  const left = 9 - half;
  const right = 6 + half;
  span(0, 6, 9, 'h');
  span(1, 4, 11, 'h');
  span(2, 3, 12, 'h');
  put(6, 1, 'w'); put(7, 1, 'w');
  if (spec.hairStyle === 'spiky') { put(5, 0, 'h'); put(8, 0, 'h'); put(10, 0, 'h'); }
  if (spec.hairStyle === 'curly') { span(0, 5, 10, 'h'); put(4, 1, 'h'); put(11, 1, 'h'); }
  if (spec.hairStyle === 'bun') { span(0, 7, 8, 'h'); }
  if (spec.hairStyle === 'cap') { span(0, 6, 9, 't'); span(1, 4, 11, 't'); span(2, 2, 13, 't'); put(7, 1, 'a'); put(8, 1, 'a'); }
  if (spec.hairStyle === 'turban') { span(0, 5, 10, 't'); span(1, 4, 11, 't'); span(2, 3, 12, 't'); put(10, 1, 'a'); }
  if (spec.hairStyle === 'bald') { span(0, 6, 9, 's'); span(1, 4, 11, 's'); span(2, 3, 12, 's'); }
  span(3, 3, 12, 's');
  for (let y = 4; y <= 6; y++) span(y, 4, 11, 's');
  span(7, 5, 10, 's');
  const accessory = index % 4;
  if (spec.hairStyle !== 'cap' && spec.hairStyle !== 'turban' && spec.hairStyle !== 'bald') {
    if (accessory === 0) { put(11, 1, 'c'); put(12, 1, 'c'); put(11, 2, 'a'); put(12, 2, 'c'); }
    if (accessory === 1) { span(1, 10, 12, 'a'); put(11, 0, 'a'); }
    if (accessory === 2) { put(3, 1, 'c'); put(4, 1, 'a'); put(3, 2, 'a'); put(4, 2, 'c'); }
    if (accessory === 3) { put(11, 0, 'l'); put(12, 1, 'l'); put(11, 1, 'a'); }
  }
  if (sex === 'female' && (spec.hairStyle === 'long' || spec.hairStyle === 'wave')) {
    for (let y = 2; y <= 8; y++) { put(3, y, 'h'); put(12, y, 'h'); }
  }
  if (spec.hairStyle === 'bob') {
    for (let y = 2; y <= 6; y++) { put(3, y, 'h'); put(12, y, 'h'); }
  }
  if (spec.hairStyle === 'pony') {
    for (let y = 2; y <= 8; y++) put(12, y, 'h');
    put(13, 3, 'h'); put(13, 4, 'h');
  }
  if (spec.hairStyle === 'braid') {
    for (let y = 3; y <= 9; y++) put(12, y, y % 2 ? 'h' : 't');
  }
  if (sex === 'male' && spec.hairStyle === 'long') {
    for (let y = 2; y <= 7; y++) { put(3, y, 'h'); put(12, y, 'h'); }
  }
  span(4, 5, 6, 'e'); span(5, 5, 6, 'e');
  span(4, 9, 10, 'e'); span(5, 9, 10, 'e');
  put(5, 4, 'w'); put(9, 4, 'w');
  put(6, 5, 'w'); put(10, 5, 'w');
  span(6, 4, 5, 'c'); span(6, 10, 11, 'c');
  put(7, 6, 'm'); put(8, 6, 'm');
  if (spec.glasses) { span(3, 5, 7, 'g'); span(3, 8, 10, 'g'); put(5, 4, 'w'); put(9, 4, 'w'); }
  if (spec.beard) { span(7, 5, 10, 'h'); span(8, 6, 9, 'h'); put(7, 6, 'm'); put(8, 6, 'm'); span(6, 4, 5, 'c'); span(6, 10, 11, 'c'); }
  span(7, 7, 8, 's');
  for (let y = 8; y <= 11; y++) span(y, left, right, 't');
  span(8, left, right, 't');
  put(left - 1, 9, 's'); put(right + 1, 9, 's');
  put(left - 1, 10, 's'); put(right + 1, 10, 's');
  const clothing = index % 4;
  if (clothing === 0) {
    span(9, left, right, 'a');
    span(11, left, right, 'w');
  } else if (clothing === 1) {
    put(6, 8, 'w'); put(9, 8, 'w');
    put(6, 9, 'w'); put(9, 9, 'w');
    span(11, 6, 9, 'a');
  } else if (clothing === 2) {
    span(8, 7, 8, 'w');
    put(7, 9, 'a'); put(8, 10, 'a'); put(7, 11, 'a');
    span(12, left, right, 't');
  } else {
    span(8, 7, 8, 'c');
    put(left + 1, 10, 'a'); put(right - 1, 10, 'a');
    if (sex === 'female') { span(10, left - 1, right + 1, 't'); span(11, left - 2, right + 2, 't'); span(11, left - 2, right + 2, 'a'); }
  }
  if (sex === 'female' && clothing !== 3) span(11, left - 1, right + 1, 't');
  for (let y = 12; y <= 14; y++) {
    span(y, 8 - Math.max(2, half - 1), 6, 'b');
    span(y, 9, 7 + Math.max(2, half - 1), 'b');
  }
  span(15, 4, 6, 'o');
  span(15, 9, 11, 'o');
  put(4, 15, 'w'); put(9, 15, 'w');
  // Design A cozy farm detail. Original detailed shading, farm clothes,
  // straps, buttons, pockets, plaid, leaf patches and boot cuffs.
  for (let y = 8; y <= 11; y++) {
    put(left, y, 'T');
    put(right, y, 'T');
    if (y % 2 === 0) span(y, left + 1, right - 1, cells[y]![left + 1] === 't' ? 'T' : cells[y]![left + 1]!);
  }
  put(left + 1, 8, 'b'); put(right - 1, 8, 'b');
  put(left + 1, 9, 'b'); put(right - 1, 9, 'b');
  put(left + 1, 10, 'a'); put(right - 1, 10, 'a');
  span(11, left, right, 'o');
  put(7, 11, 'a'); put(8, 11, 'a');
  if (index % 3 === 0) { put(left + 1, 10, 'l'); put(right - 1, 10, 'l'); }
  if (index % 3 === 1) { span(10, 7, 8, 'w'); put(7, 9, 'a'); put(8, 9, 'a'); }
  if (index % 3 === 2) { put(6, 9, 'T'); put(9, 9, 'T'); put(6, 10, 'T'); put(9, 10, 'T'); }
  for (let y = 12; y <= 14; y++) {
    put(8 - Math.max(2, half - 1), y, 'B');
    put(7 + Math.max(2, half - 1), y, 'B');
  }
  span(14, 4, 6, 'O'); span(14, 9, 11, 'O');
  span(15, 4, 6, 'O'); span(15, 9, 11, 'O');
  put(4, 14, 'w'); put(9, 14, 'w');
  // Hair strands, face shade and freckles.
  put(5, 1, 'H'); put(6, 2, 'H'); put(10, 1, 'H'); put(11, 2, 'H');
  for (let y = 3; y <= 6; y++) if (cells[y]![11] === 's') put(11, y, 'S');
  put(6, 6, 'S'); put(9, 6, 'S');
  // Dark warm outline around the silhouette.
  const filled = cells.map(row => [...row]);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (filled[y]![x] !== '.') continue;
      const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => filled[y + dy!]?.[x + dx!] && filled[y + dy!]![x + dx!] !== '.');
      if (near) cells[y]![x] = 'k';
    }
  }
  return {
    palette: {
      s: spec.skin, S: shadeColor(spec.skin, -0.18),
      h: spec.hair, H: shadeColor(spec.hair, 0.28),
      t: spec.top, T: shadeColor(spec.top, -0.22),
      b: spec.bottom, B: shadeColor(spec.bottom, -0.25),
      o: spec.shoes, O: shadeColor(spec.shoes, -0.28),
      e: '#14100D', c: '#F7A8B8', m: '#9C4A2F', g: '#1F2937',
      w: '#FFF7E6', a: '#F5B841', l: '#4ADE80', k: '#2B1A12',
    },
    rows: cells.map(row => row.join('')),
  };
}

const avatarId = (sex: AvatarSex, index: number): AvatarSpriteId =>
  `${sex}-${String(index + 1).padStart(2, '0')}` as AvatarSpriteId;

export const MALE_AVATAR_SPRITES: PixelSpriteMeta[] = MALE_SPECS.slice(0, 3).map((spec, index) => ({
  id: avatarId('male', index), label: `Sprite ${index + 1}`, accent: spec.top, sex: 'male',
}));
export const FEMALE_AVATAR_SPRITES: PixelSpriteMeta[] = FEMALE_SPECS.slice(0, 3).map((spec, index) => ({
  id: avatarId('female', index), label: `Sprite ${index + 1}`, accent: spec.top, sex: 'female',
}));
export const AVATAR_SPRITES: PixelSpriteMeta[] = [...MALE_AVATAR_SPRITES, ...FEMALE_AVATAR_SPRITES];
export const ALL_PIXEL_SPRITES: PixelSpriteMeta[] = [...PIXEL_SPRITES, ...AVATAR_SPRITES];

export function avatarSpritesForSex(sex: AvatarSex): PixelSpriteMeta[] {
  return sex === 'female' ? FEMALE_AVATAR_SPRITES : MALE_AVATAR_SPRITES;
}

export function normalizeAvatarSpriteId(value: string | undefined): AvatarSpriteId | undefined {
  const match = value?.match(/^(male|female)-(\d{2})$/);
  if (!match) return undefined;
  const index = (Number(match[2]) - 1) % 3;
  return avatarId(match[1] as AvatarSex, index);
}

export function isAvatarSpriteId(value: string | undefined): value is AvatarSpriteId {
  return !!normalizeAvatarSpriteId(value);
}

export function isPixelSpriteId(value: string | undefined): value is PixelSpriteId {
  return !!value && ALL_PIXEL_SPRITES.some(sprite => sprite.id === value);
}

const LEGACY_GRIDS: Record<LegacyPixelSpriteId, { palette: Record<string, string>; rows: string[] }> = {
  sprout: {
    palette: { g: '#4ADE80', d: '#166534', e: '#0F172A', l: '#86EFAC', c: '#F7A8B8', w: '#FFF7E6' },
    rows: ['.....dg.....', '....dggd....', '.....dd.....', '...gggggg...', '..gggggggg..', '.gglgggglgg.', '.gwgeggwgeg.', '.gccggggccg.', '..gggggggg..', '...gg..gg...', '...dd..dd...', '............'],
  },
  chick: {
    palette: { y: '#FBBF24', o: '#F97316', e: '#0F172A', l: '#FEF08A', c: '#F7A8B8', w: '#FFF7E6' },
    rows: ['....yyyy....', '...yyyyyy...', '..yylyyyly..', '..yweyyywey.', '..ccyyooycc.', '..yyyyyyyy..', '...yyyyyy...', '...yyyyyy...', '....o..o....', '...oo..oo...', '............', '............'],
  },
  cat: {
    palette: { p: '#A78BFA', d: '#6D28D9', e: '#0F172A', w: '#F8FAFC', n: '#F472B6', c: '#F7A8B8' },
    rows: ['..pp....pp..', '..pdp..pdp..', '..pppppppp..', '.pppppppppp.', '.ppwepppwep.', '.ccpnwwnpcc.', '..ppwwwwpp..', '..pppppppp..', '...pp..pp...', '...ww..ww...', '............', '............'],
  },
  panda: {
    palette: { w: '#F8FAFC', b: '#1E293B', e: '#0F172A', g: '#4ADE80', c: '#F7A8B8' },
    rows: ['..bb....bb..', '..bbwwwwbb..', '..wwwwwwww..', '.wwbbwwbbww.', '.wwbewwebww.', '.ccwwbbwwcc.', '..wwwwwwww..', '..bbwwwwbb..', '...bb..bb...', '...bb..bb...', '............', '............'],
  },
  slime: {
    palette: { s: '#F472B6', l: '#FBCFE8', d: '#BE185D', e: '#0F172A', c: '#F7A8B8', w: '#FFF7E6' },
    rows: ['.....ss.....', '....ssss....', '...ssllss...', '..ssssssss..', '.swesssswes.', '.ccsssssscc.', '.ssddddddss.', '..dddddddd..', '............', '............', '............', '............'],
  },
  chef: {
    palette: { w: '#F8FAFC', s: '#FDBA74', e: '#0F172A', c: '#F7A8B8', b: '#334155', r: '#FF6B4A' },
    rows: ['...wwwwww...', '..wwwwwwww..', '..wwwwwwww..', '...ssssss...', '..sweesswes.', '..ccsssscc..', '...rrrrrr...', '..rrrrrrrr..', '...bb..bb...', '...bb..bb...', '............', '............'],
  },
};

export const PIXEL_GRIDS: Record<PixelSpriteId, { palette: Record<string, string>; rows: string[] }> = {
  ...LEGACY_GRIDS,
  ...Object.fromEntries(MALE_SPECS.slice(0, 3).map((spec, index) => [avatarId('male', index), avatarGrid(spec, 'male', index)])),
  ...Object.fromEntries(FEMALE_SPECS.slice(0, 3).map((spec, index) => [avatarId('female', index), avatarGrid(spec, 'female', index + 2)])),
} as Record<PixelSpriteId, { palette: Record<string, string>; rows: string[] }>;

export function pickDefaultSprite(seed: string): PixelSpriteId {
  const clean = seed.trim() || 'oakawol-user';
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  return PIXEL_SPRITES[hash % PIXEL_SPRITES.length]!.id;
}
