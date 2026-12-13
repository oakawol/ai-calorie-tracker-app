export type LegacyPixelSpriteId = 'sprout' | 'chick' | 'cat' | 'panda' | 'slime' | 'chef';
export type AvatarSpriteId =
  | 'male-01' | 'male-02' | 'male-03' | 'male-04' | 'male-05' | 'male-06'
  | 'male-07' | 'male-08' | 'male-09' | 'male-10' | 'male-11' | 'male-12'
  | 'female-01' | 'female-02' | 'female-03' | 'female-04' | 'female-05' | 'female-06'
  | 'female-07' | 'female-08' | 'female-09' | 'female-10' | 'female-11' | 'female-12';
export type PixelSpriteId = LegacyPixelSpriteId | AvatarSpriteId;
export type AvatarSex = 'male' | 'female';

export interface PixelSpriteMeta {
  id: PixelSpriteId;
  label: string;
  accent: string;
  sex?: AvatarSex;
}

export const PIXEL_SPRITES: PixelSpriteMeta[] = [
  { id: 'sprout', label: 'Junimo Sprout', accent: '#4ADE80' },
  { id: 'chick', label: 'Golden Chick', accent: '#FBBF24' },
  { id: 'cat', label: 'Starry Cat', accent: '#A78BFA' },
  { id: 'panda', label: 'Cozy Panda', accent: '#E2E8F0' },
  { id: 'slime', label: 'Berry Slime', accent: '#F472B6' },
  { id: 'chef', label: 'Pixel Chef', accent: '#FF6B4A' },
];

type HairStyle = 'crop' | 'spiky' | 'curly' | 'long' | 'bun' | 'bob' | 'pony' | 'bald' | 'cap' | 'turban' | 'braid' | 'wave';
interface AvatarSpec {
  label: string;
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
  { label: 'Arjun', skin: '#C68642', hair: '#1F130E', top: '#2F7D4F', bottom: '#334155', shoes: '#5B3A24', width: 3, hairStyle: 'crop' },
  { label: 'Kabir', skin: '#8D5524', hair: '#120B08', top: '#E76F51', bottom: '#1E3A5F', shoes: '#F8FAFC', width: 4, hairStyle: 'curly', beard: true },
  { label: 'Rohan', skin: '#F1C27D', hair: '#3B2416', top: '#3A86FF', bottom: '#263238', shoes: '#111827', width: 2, hairStyle: 'spiky' },
  { label: 'Dev', skin: '#E0AC69', hair: '#0F0F0F', top: '#F4C542', bottom: '#6B4226', shoes: '#7C2D12', width: 5, hairStyle: 'crop', glasses: true },
  { label: 'Aman', skin: '#A0662C', hair: '#241611', top: '#7C3AED', bottom: '#111827', shoes: '#F8FAFC', width: 3, hairStyle: 'wave' },
  { label: 'Vikram', skin: '#6B4423', hair: '#0B0B0B', top: '#0E7490', bottom: '#78350F', shoes: '#292524', width: 4, hairStyle: 'bald', beard: true },
  { label: 'Nikhil', skin: '#FFDBAC', hair: '#5B3A1E', top: '#DC2626', bottom: '#1F2937', shoes: '#F8FAFC', width: 2, hairStyle: 'cap' },
  { label: 'Harpreet', skin: '#C68642', hair: '#7C2D12', top: '#F97316', bottom: '#365314', shoes: '#44403C', width: 4, hairStyle: 'turban', beard: true },
  { label: 'Imran', skin: '#8D5524', hair: '#111111', top: '#F8FAFC', bottom: '#0F766E', shoes: '#78350F', width: 3, hairStyle: 'crop', beard: true },
  { label: 'Surya', skin: '#5C3836', hair: '#090909', top: '#16A34A', bottom: '#7C2D12', shoes: '#FDE68A', width: 5, hairStyle: 'curly' },
  { label: 'Yash', skin: '#E8B88A', hair: '#2D1B0E', top: '#EC4899', bottom: '#312E81', shoes: '#111827', width: 3, hairStyle: 'long', glasses: true },
  { label: 'Mohan', skin: '#B07A45', hair: '#4A2E18', top: '#65A30D', bottom: '#57534E', shoes: '#292524', width: 6, hairStyle: 'wave' },
];

const FEMALE_SPECS: AvatarSpec[] = [
  { label: 'Ananya', skin: '#C68642', hair: '#1F130E', top: '#E76F51', bottom: '#7C3AED', shoes: '#5B3A24', width: 3, hairStyle: 'long' },
  { label: 'Priya', skin: '#8D5524', hair: '#120B08', top: '#F4C542', bottom: '#166534', shoes: '#F8FAFC', width: 4, hairStyle: 'bun' },
  { label: 'Meera', skin: '#F1C27D', hair: '#3B2416', top: '#3A86FF', bottom: '#831843', shoes: '#111827', width: 2, hairStyle: 'bob' },
  { label: 'Kavya', skin: '#E0AC69', hair: '#0F0F0F', top: '#EC4899', bottom: '#1E3A5F', shoes: '#7C2D12', width: 5, hairStyle: 'pony', glasses: true },
  { label: 'Isha', skin: '#A0662C', hair: '#241611', top: '#0E7490', bottom: '#F97316', shoes: '#F8FAFC', width: 3, hairStyle: 'curly' },
  { label: 'Divya', skin: '#6B4423', hair: '#0B0B0B', top: '#7C3AED', bottom: '#111827', shoes: '#FDE68A', width: 4, hairStyle: 'braid' },
  { label: 'Sana', skin: '#FFDBAC', hair: '#5B3A1E', top: '#16A34A', bottom: '#78350F', shoes: '#44403C', width: 2, hairStyle: 'wave' },
  { label: 'Harleen', skin: '#C68642', hair: '#7C2D12', top: '#DC2626', bottom: '#365314', shoes: '#292524', width: 4, hairStyle: 'long' },
  { label: 'Fatima', skin: '#8D5524', hair: '#111111', top: '#F8FAFC', bottom: '#0F766E', shoes: '#78350F', width: 3, hairStyle: 'bun', glasses: true },
  { label: 'Lakshmi', skin: '#5C3836', hair: '#090909', top: '#F59E0B', bottom: '#9D174D', shoes: '#F8FAFC', width: 5, hairStyle: 'braid' },
  { label: 'Riya', skin: '#E8B88A', hair: '#2D1B0E', top: '#06B6D4', bottom: '#312E81', shoes: '#111827', width: 3, hairStyle: 'pony' },
  { label: 'Kamla', skin: '#B07A45', hair: '#4A2E18', top: '#65A30D', bottom: '#57534E', shoes: '#292524', width: 6, hairStyle: 'bun' },
];

function avatarGrid(spec: AvatarSpec, sex: AvatarSex): { palette: Record<string, string>; rows: string[] } {
  const size = 16;
  const cells: string[][] = Array.from({ length: size }, () => Array.from({ length: size }, () => '.'));
  const put = (x: number, y: number, ch: string) => {
    if (x >= 0 && x < size && y >= 0 && y < size) cells[y]![x] = ch;
  };
  const span = (y: number, from: number, to: number, ch: string) => {
    for (let x = from; x <= to; x++) put(x, y, ch);
  };
  const half = spec.width;
  const left = 8 - half;
  const right = 7 + half;
  span(1, 5, 10, 'h');
  span(2, 4, 11, 'h');
  if (spec.hairStyle === 'spiky') { put(5, 0, 'h'); put(8, 0, 'h'); put(10, 0, 'h'); }
  if (spec.hairStyle === 'curly') { span(0, 5, 10, 'h'); put(4, 1, 'h'); put(11, 1, 'h'); }
  if (spec.hairStyle === 'bun') { span(0, 7, 8, 'h'); }
  if (spec.hairStyle === 'cap') { span(1, 4, 11, 't'); span(2, 3, 12, 't'); }
  if (spec.hairStyle === 'turban') { span(0, 5, 10, 't'); span(1, 4, 11, 't'); span(2, 4, 11, 't'); }
  if (spec.hairStyle === 'bald') { span(1, 5, 10, 's'); span(2, 5, 10, 's'); }
  for (let y = 3; y <= 6; y++) span(y, 5, 10, 's');
  if (sex === 'female' && (spec.hairStyle === 'long' || spec.hairStyle === 'wave')) {
    for (let y = 2; y <= 8; y++) { put(4, y, 'h'); put(11, y, 'h'); }
  }
  if (spec.hairStyle === 'bob') {
    for (let y = 2; y <= 6; y++) { put(4, y, 'h'); put(11, y, 'h'); }
  }
  if (spec.hairStyle === 'pony') {
    for (let y = 2; y <= 8; y++) put(11, y, 'h');
    put(12, 3, 'h'); put(12, 4, 'h');
  }
  if (spec.hairStyle === 'braid') {
    for (let y = 3; y <= 9; y++) put(11, y, y % 2 ? 'h' : 't');
  }
  if (sex === 'male' && spec.hairStyle === 'long') {
    for (let y = 2; y <= 7; y++) { put(4, y, 'h'); put(11, y, 'h'); }
  }
  put(6, 4, 'e'); put(9, 4, 'e');
  put(5, 5, 'c'); put(10, 5, 'c');
  span(6, 7, 8, 'm');
  if (spec.glasses) { span(4, 5, 7, 'g'); span(4, 8, 10, 'g'); put(6, 4, 'e'); put(9, 4, 'e'); }
  if (spec.beard) { span(6, 5, 10, 'h'); span(7, 6, 9, 'h'); put(7, 6, 'm'); put(8, 6, 'm'); }
  span(7, 7, 8, 's');
  for (let y = 8; y <= 11; y++) span(y, left, right, 't');
  span(8, left, right, 't');
  put(left - 1, 9, 's'); put(right + 1, 9, 's');
  put(left - 1, 10, 's'); put(right + 1, 10, 's');
  if (sex === 'female') span(11, left - 1, right + 1, 't');
  for (let y = 12; y <= 14; y++) {
    span(y, 8 - Math.max(2, half - 1), 6, 'b');
    span(y, 9, 7 + Math.max(2, half - 1), 'b');
  }
  span(15, 4, 6, 'o');
  span(15, 9, 11, 'o');
  return {
    palette: { s: spec.skin, h: spec.hair, t: spec.top, b: spec.bottom, o: spec.shoes, e: '#14100D', c: '#F2A65A', m: '#9C4A2F', g: '#1F2937' },
    rows: cells.map(row => row.join('')),
  };
}

const avatarId = (sex: AvatarSex, index: number): AvatarSpriteId =>
  `${sex}-${String(index + 1).padStart(2, '0')}` as AvatarSpriteId;

export const MALE_AVATAR_SPRITES: PixelSpriteMeta[] = MALE_SPECS.map((spec, index) => ({
  id: avatarId('male', index), label: spec.label, accent: spec.top, sex: 'male',
}));
export const FEMALE_AVATAR_SPRITES: PixelSpriteMeta[] = FEMALE_SPECS.map((spec, index) => ({
  id: avatarId('female', index), label: spec.label, accent: spec.top, sex: 'female',
}));
export const AVATAR_SPRITES: PixelSpriteMeta[] = [...MALE_AVATAR_SPRITES, ...FEMALE_AVATAR_SPRITES];
export const ALL_PIXEL_SPRITES: PixelSpriteMeta[] = [...PIXEL_SPRITES, ...AVATAR_SPRITES];

export function avatarSpritesForSex(sex: AvatarSex): PixelSpriteMeta[] {
  return sex === 'female' ? FEMALE_AVATAR_SPRITES : MALE_AVATAR_SPRITES;
}

export function isAvatarSpriteId(value: string | undefined): value is AvatarSpriteId {
  return !!value && AVATAR_SPRITES.some(sprite => sprite.id === value);
}

export function isPixelSpriteId(value: string | undefined): value is PixelSpriteId {
  return !!value && ALL_PIXEL_SPRITES.some(sprite => sprite.id === value);
}

const LEGACY_GRIDS: Record<LegacyPixelSpriteId, { palette: Record<string, string>; rows: string[] }> = {
  sprout: {
    palette: { g: '#4ADE80', d: '#166534', e: '#0F172A', l: '#86EFAC', c: '#FF6B4A' },
    rows: ['.....dg.....', '....dggd....', '.....dd.....', '...gggggg...', '..gggggggg..', '.gglgggglgg.', '.ggeggggegg.', '.ggcggggcgg.', '..gggggggg..', '...gg..gg...', '...dd..dd...', '............'],
  },
  chick: {
    palette: { y: '#FBBF24', o: '#F97316', e: '#0F172A', l: '#FEF08A' },
    rows: ['....yyyy....', '...yyyyyy...', '..yylyyyly..', '..yyeyyyey..', '..yyyyooyy..', '..yyyyyyyy..', '...yyyyyy...', '...yyyyyy...', '....o..o....', '...oo..oo...', '............', '............'],
  },
  cat: {
    palette: { p: '#A78BFA', d: '#6D28D9', e: '#0F172A', w: '#F8FAFC', n: '#F472B6' },
    rows: ['..pp....pp..', '..pdp..pdp..', '..pppppppp..', '.pppppppppp.', '.ppepppppep.', '.pppnwwnppp.', '..ppwwwwpp..', '..pppppppp..', '...pp..pp...', '...ww..ww...', '............', '............'],
  },
  panda: {
    palette: { w: '#F8FAFC', b: '#1E293B', e: '#0F172A', g: '#4ADE80' },
    rows: ['..bb....bb..', '..bbwwwwbb..', '..wwwwwwww..', '.wwbbwwbbww.', '.wwbewwebww.', '.wwwwbbwwww.', '..wwwwwwww..', '..bbwwwwbb..', '...bb..bb...', '...bb..bb...', '............', '............'],
  },
  slime: {
    palette: { s: '#F472B6', l: '#FBCFE8', d: '#BE185D', e: '#0F172A' },
    rows: ['.....ss.....', '....ssss....', '...ssllss...', '..ssssssss..', '.ssessssess.', '.ssssssssss.', '.ssddddddss.', '..dddddddd..', '............', '............', '............', '............'],
  },
  chef: {
    palette: { w: '#F8FAFC', s: '#FDBA74', e: '#0F172A', c: '#FF6B4A', b: '#334155' },
    rows: ['...wwwwww...', '..wwwwwwww..', '..wwwwwwww..', '...ssssss...', '..sseessse..', '..ssssssss..', '...cccccc...', '..cccccccc..', '...bb..bb...', '...bb..bb...', '............', '............'],
  },
};

export const PIXEL_GRIDS: Record<PixelSpriteId, { palette: Record<string, string>; rows: string[] }> = {
  ...LEGACY_GRIDS,
  ...Object.fromEntries(MALE_SPECS.map((spec, index) => [avatarId('male', index), avatarGrid(spec, 'male')])),
  ...Object.fromEntries(FEMALE_SPECS.map((spec, index) => [avatarId('female', index), avatarGrid(spec, 'female')])),
} as Record<PixelSpriteId, { palette: Record<string, string>; rows: string[] }>;

export function pickDefaultSprite(seed: string): PixelSpriteId {
  const clean = seed.trim() || 'oakawol-user';
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  return PIXEL_SPRITES[hash % PIXEL_SPRITES.length]!.id;
}
