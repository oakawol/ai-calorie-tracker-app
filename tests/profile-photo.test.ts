import { describe, expect, it } from 'vitest';
import { COMPANION_SPRITE_ID, migrateProfileAvatar, profileInitials, profilePhotoAvatarRef, profilePhotoUpdatedAtFromAvatarRef } from '../shared/profilePhoto';
import { DEFAULT_PROFILE } from '../shared/seed';

describe('profile photo avatar', () => {
  it('uses initials when no photo exists', () => {
    expect(profileInitials('Aviral Shukla')).toBe('AS');
    expect(profileInitials('')).toBe('O');
  });

  it('round trips the chat avatar photo reference', () => {
    const ref = profilePhotoAvatarRef(1797350000000);
    expect(ref).toBe('photo:1797350000000');
    expect(profilePhotoUpdatedAtFromAvatarRef(ref)).toBe(1797350000000);
    expect(profilePhotoUpdatedAtFromAvatarRef('female-03')).toBeUndefined();
  });

  it('migrates old sprite choice to one companion', () => {
    const migrated = migrateProfileAvatar({ ...DEFAULT_PROFILE, avatarId: 'female-03', profilePhotoUpdatedAt: 1797350000000 });
    expect(migrated.avatarId).toBe(COMPANION_SPRITE_ID);
    expect(migrated.profilePhotoUpdatedAt).toBe(1797350000000);
  });
});
