import manifest from '../data/realistic-sprite-animations.json';

export const REALISTIC_SPRITE_ACTIVITIES = [
  'sleepWake', 'sleepStay', 'stretching', 'laptop', 'gaming', 'eating',
  'waving', 'reading', 'watering', 'fishing', 'cooking', 'drinking',
  'alert', 'brushing', 'bathing', 'yoga', 'running', 'cycling',
  'dumbbell', 'painting', 'singing', 'dancing', 'football', 'basketball',
  'skateboarding', 'knitting', 'baking', 'dishes', 'sweeping', 'guitar',
  'photography',
] as const;

export type RealisticSpriteActivity = (typeof REALISTIC_SPRITE_ACTIVITIES)[number];

export type RealisticSpriteAsset = {
  file: string;
  bytes: number;
  sha256: string;
  frames: number;
  fps: number;
  columns: number;
  rows: number;
  cell: number;
};

type Manifest = {
  version: string;
  assets: Record<string, Partial<Record<RealisticSpriteActivity, RealisticSpriteAsset>>>;
};

const DATA = manifest as Manifest;

export const REALISTIC_SPRITE_VERSION = DATA.version;

export function realisticSpriteAsset(
  spriteId: string,
  activity: RealisticSpriteActivity,
): RealisticSpriteAsset | null {
  return DATA.assets[spriteId]?.[activity] ?? null;
}

export function realisticSpriteAssetUrl(
  apiBaseUrl: string,
  spriteId: string,
  activity: RealisticSpriteActivity,
): string | null {
  const asset = realisticSpriteAsset(spriteId, activity);
  if (!asset) return null;
  return `${apiBaseUrl.replace(/\/+$/, '')}/sprite-animations/${DATA.version}/${spriteId}/${asset.file}`;
}

export function realisticSpriteCacheName(
  spriteId: string,
  activity: RealisticSpriteActivity,
): string | null {
  const asset = realisticSpriteAsset(spriteId, activity);
  if (!asset) return null;
  return `${DATA.version}-${spriteId}-${activity}-${asset.sha256.slice(0, 16)}.webp`;
}

export function realisticFrameAt(elapsedMs: number, frames: number, fps: number): number {
  if (!Number.isFinite(elapsedMs) || frames <= 0 || fps <= 0) return 0;
  return Math.floor(Math.max(0, elapsedMs) * fps / 1000) % frames;
}
