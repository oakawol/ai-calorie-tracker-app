export type AvatarSpriteId =
  | 'male-01' | 'male-02' | 'male-03'
  | 'female-01' | 'female-02' | 'female-03';
export type PixelSpriteId = AvatarSpriteId;
export type AvatarSex = 'male' | 'female';

export interface PixelSpriteMeta {
  id: PixelSpriteId;
  label: string;
  accent: string;
  sex?: AvatarSex;
}

export const MALE_AVATAR_SPRITES: PixelSpriteMeta[] = [
  { id: 'male-01', label: '', accent: '#14919B', sex: 'male' },
  { id: 'male-02', label: '', accent: '#E9B949', sex: 'male' },
  { id: 'male-03', label: '', accent: '#9B3B4A', sex: 'male' },
];
export const FEMALE_AVATAR_SPRITES: PixelSpriteMeta[] = [
  { id: 'female-01', label: '', accent: '#F28B82', sex: 'female' },
  { id: 'female-02', label: '', accent: '#62D6B5', sex: 'female' },
  { id: 'female-03', label: '', accent: '#B79CED', sex: 'female' },
];
export const AVATAR_SPRITES: PixelSpriteMeta[] = [...MALE_AVATAR_SPRITES, ...FEMALE_AVATAR_SPRITES];
export const PIXEL_SPRITES: PixelSpriteMeta[] = AVATAR_SPRITES;
export const ALL_PIXEL_SPRITES: PixelSpriteMeta[] = AVATAR_SPRITES;

export function avatarSpritesForSex(sex: AvatarSex): PixelSpriteMeta[] {
  return sex === 'female' ? FEMALE_AVATAR_SPRITES : MALE_AVATAR_SPRITES;
}

const LEGACY_SPRITE_IDS = new Set(['sprout', 'chick', 'cat', 'panda', 'slime', 'chef']);

export function normalizeAvatarSpriteId(value: string | undefined): AvatarSpriteId | undefined {
  if (value && LEGACY_SPRITE_IDS.has(value)) return 'male-01';
  const match = value?.match(/^(male|female)-(\d{2})$/);
  if (!match) return undefined;
  const index = (Number(match[2]) - 1) % 3;
  return `${match[1]}-${String(index + 1).padStart(2, '0')}` as AvatarSpriteId;
}

export function isAvatarSpriteId(value: string | undefined): value is AvatarSpriteId {
  return !!normalizeAvatarSpriteId(value);
}

export function isPixelSpriteId(value: string | undefined): value is PixelSpriteId {
  return !!value && ALL_PIXEL_SPRITES.some(sprite => sprite.id === value);
}

export function pickDefaultSprite(seed: string): PixelSpriteId {
  const clean = seed.trim() || 'oakawol-user';
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  return PIXEL_SPRITES[hash % PIXEL_SPRITES.length]!.id;
}
