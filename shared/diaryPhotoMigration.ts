import type { DiaryData } from './diaryMerge';
import { inlinePhotoBase64 } from './mealPhoto';

/**
 * A migration converts a snapshot's inline image to an uploaded photo ID.
 * Merge only that exact original image into the latest diary. Entry IDs
 * alone are unsafe: edits can replace/clear a photo without replacing the
 * entry, and two saved foods can share a history ID with different photos.
 */
export function adoptMigratedDiaryPhotos(current: DiaryData, source: DiaryData, migrated: DiaryData): DiaryData {
  type Photo = { image?: string; photoId?: string };
  const replacements = new Map<string, string>();
  const gather = (before: readonly Photo[], after: readonly Photo[]) => {
    before.forEach((photo, index) => {
      const converted = after[index];
      if (photo.image && !photo.photoId && inlinePhotoBase64(photo.image)
        && converted?.photoId && !converted.image) {
        replacements.set(photo.image, converted.photoId);
      }
    });
  };
  gather(source.logs, migrated.logs);
  gather(source.foodHistory, migrated.foodHistory);
  source.savedFoods.forEach((routine, index) => {
    const converted = migrated.savedFoods[index];
    if (converted?.id === routine.id) gather(routine.foods, converted.foods);
  });
  gather(source.progressPhotos, migrated.progressPhotos);

  const replace = <T extends Photo>(photo: T): T => {
    if (!photo.image || photo.photoId) return photo;
    const photoId = replacements.get(photo.image);
    return photoId ? { ...photo, image: undefined, photoId } : photo;
  };
  const mapChanged = <T>(items: T[], mapper: (item: T) => T): T[] => {
    const mapped = items.map(mapper);
    return mapped.some((item, index) => item !== items[index]) ? mapped : items;
  };

  const profile = source.profile.profilePhotoDataUri
    && current.profile.profilePhotoDataUri === source.profile.profilePhotoDataUri
    && current.profile.profilePhotoUpdatedAt === source.profile.profilePhotoUpdatedAt
    && migrated.profile.profilePhotoUpdatedAt
    && migrated.profile.profilePhotoDataUri === undefined
    ? { ...current.profile, profilePhotoUpdatedAt: migrated.profile.profilePhotoUpdatedAt, profilePhotoDataUri: undefined }
    : current.profile;
  return {
    ...current,
    profile,
    logs: mapChanged(current.logs, replace),
    foodHistory: mapChanged(current.foodHistory, replace),
    savedFoods: mapChanged(current.savedFoods, routine => {
      const foods = mapChanged(routine.foods, replace);
      return foods === routine.foods ? routine : { ...routine, foods };
    }),
    progressPhotos: mapChanged(current.progressPhotos, replace),
  };
}
