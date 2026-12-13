import type { Food } from './types';

export const MEAL_PHOTO_MAX_SIDE = 1280;
export const MEAL_PHOTO_JPEG_QUALITY = 0.72;

export function mealPhotoResize(width: number, height: number, maxSide = MEAL_PHOTO_MAX_SIDE): { width: number; height: number } | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const longest = Math.max(width, height);
  if (longest <= maxSide) return null;
  const scale = maxSide / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function inlinePhotoBase64(image: string | undefined): string | null {
  if (!image) return null;
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(image.trim());
  return match ? match[1]! : null;
}

export interface PhotoCollections {
  logs: readonly Food[];
  foodHistory: readonly Food[];
  savedFoods: readonly { foods: readonly Food[] }[];
}

export function referencedPhotoIds(data: PhotoCollections): Set<string> {
  const ids = new Set<string>();
  const add = (food: Food) => { if (food.photoId) ids.add(food.photoId); };
  data.logs.forEach(add);
  data.foodHistory.forEach(add);
  data.savedFoods.forEach(routine => routine.foods.forEach(add));
  return ids;
}

export function orphanedPhotoIds(before: PhotoCollections, after: PhotoCollections): string[] {
  const stillUsed = referencedPhotoIds(after);
  return [...referencedPhotoIds(before)].filter(id => !stillUsed.has(id));
}

export function hasInlineMealPhoto(data: PhotoCollections): boolean {
  const check = (food: Food) => inlinePhotoBase64(food.image) !== null;
  return data.logs.some(check) || data.foodHistory.some(check) || data.savedFoods.some(r => r.foods.some(check));
}
