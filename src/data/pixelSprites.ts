export type AvatarSpriteId = 'male-01';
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
];
export const FEMALE_AVATAR_SPRITES: PixelSpriteMeta[] = [
  { id: 'male-01', label: '', accent: '#14919B', sex: 'male' },
];
export const AVATAR_SPRITES: PixelSpriteMeta[] = [...MALE_AVATAR_SPRITES];
export const PIXEL_SPRITES: PixelSpriteMeta[] = AVATAR_SPRITES;
export const ALL_PIXEL_SPRITES: PixelSpriteMeta[] = AVATAR_SPRITES;

export function avatarSpritesForSex(_sex: AvatarSex): PixelSpriteMeta[] {
  return MALE_AVATAR_SPRITES;
}

/**
 * Sprite choosing is gone. Every old sprite id maps to the one kept
 * companion so saved profiles and old chat data still render.
 */
export function normalizeAvatarSpriteId(value: string | undefined): AvatarSpriteId | undefined {
  if (!value) return undefined;
  if (value === 'male-01') return 'male-01';
  if (/^(male|female)-\d{2}$/.test(value)) return 'male-01';
  if (['sprout', 'chick', 'cat', 'panda', 'slime', 'chef'].includes(value)) return 'male-01';
  return undefined;
}

export function isAvatarSpriteId(value: string | undefined): value is AvatarSpriteId {
  return !!normalizeAvatarSpriteId(value);
}

export function isPixelSpriteId(value: string | undefined): value is PixelSpriteId {
  return value === 'male-01';
}

export function pickDefaultSprite(_seed: string): PixelSpriteId {
  return 'male-01';
}
