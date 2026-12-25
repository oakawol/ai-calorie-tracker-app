import { describe, expect, it } from 'vitest';
import { adoptMigratedDiaryPhotos } from '../shared/diaryPhotoMigration';
import type { DiaryData } from '../shared/diaryMerge';
import type { Food, FoodLog, Profile } from '../shared/types';

const old = 'data:image/jpeg;base64,AAAA';
const other = 'data:image/jpeg;base64,BBBB';
const newer = 'data:image/jpeg;base64,CCCC';
const photo = (id: string, image?: string, photoId?: string): Food => ({
  id, image, photoId, name: 'Oats', serving: '1 bowl', source: 'manual',
  macros: { calories: 100, protein: 4, carbs: 15, fat: 2 },
});
const log = (id: string, image?: string, photoId?: string): FoodLog => ({
  ...photo(id, image, photoId), date: '2026-12-25', meal: 'breakfast', createdAt: '2026-12-25T07:00:00Z',
});
const profile = { displayName: 'You', profilePhotoUpdatedAt: 1, profilePhotoDataUri: old } as Profile;
const diary = (patch: Partial<DiaryData> = {}): DiaryData => ({
  logs: [], foodHistory: [], savedFoods: [], progressPhotos: [], profile, ...patch,
} as DiaryData);
const routine = (id: string, image?: string, photoId?: string) => ({
  id, name: 'Oats', foods: [photo('same-history-id', image, photoId)], meal: 'breakfast' as const,
  createdAt: '', updatedAt: '',
});

describe('audit round 2: upload migration never overwrites a newer local image', () => {
  it('only adopts matching source images; preserves removed, replaced and already uploaded photos', () => {
    const source = diary({ logs: ['keep', 'remove', 'replace', 'uploaded', 'deleted'].map(id => log(id, old)) });
    const migrated = diary({ logs: source.logs.map(entry => log(entry.id, undefined, 'cloud-old')) });
    const current = diary({ logs: [
      { ...log('keep', old), name: 'Renamed while uploading' },
      log('remove'), log('replace', newer), log('uploaded', undefined, 'cloud-new'),
    ] });
    const merged = adoptMigratedDiaryPhotos(current, source, migrated);
    expect(merged.logs).toEqual([
      { ...current.logs[0], image: undefined, photoId: 'cloud-old' },
      ...current.logs.slice(1),
    ]);
    expect(merged.logs[1]).toBe(current.logs[1]);
    expect(merged.logs[2]).toBe(current.logs[2]);
    expect(merged.logs).toHaveLength(4);
  });

  it('does not conflate distinct saved package photos with identical food history IDs', () => {
    const source = diary({ savedFoods: [routine('one', old), routine('two', other)] });
    const migrated = diary({ savedFoods: [routine('one', undefined, 'cloud-old'), routine('two', undefined, 'cloud-other')] });
    const current = diary({ savedFoods: [routine('two', other), routine('one', old), routine('new', newer)] });
    expect(adoptMigratedDiaryPhotos(current, source, migrated).savedFoods.map(r => r.foods[0]?.photoId))
      .toEqual(['cloud-other', 'cloud-old', undefined]);
  });

  it('leaves a newer profile photo untouched and preserves unrelated edits while adopting', () => {
    const source = diary();
    const migrated = diary({ profile: { ...profile, profilePhotoUpdatedAt: 2, profilePhotoDataUri: undefined } });
    const changed = diary({ profile: { ...profile, profilePhotoUpdatedAt: 3, profilePhotoDataUri: newer } });
    const unchanged = diary({ profile: { ...profile, displayName: 'New name' } });
    expect(adoptMigratedDiaryPhotos(changed, source, migrated).profile).toBe(changed.profile);
    expect(adoptMigratedDiaryPhotos(unchanged, source, migrated).profile).toMatchObject({
      displayName: 'New name', profilePhotoUpdatedAt: 2, profilePhotoDataUri: undefined,
    });
    const removed = diary({ profile: { ...profile, profilePhotoUpdatedAt: undefined, profilePhotoDataUri: undefined } });
    expect(adoptMigratedDiaryPhotos(removed, source, migrated).profile).toBe(removed.profile);
  });
});
