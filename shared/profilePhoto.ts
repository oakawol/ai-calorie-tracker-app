import type { Profile } from './types';

export const COMPANION_SPRITE_ID = 'male-01' as const;

export function profileInitials(name: string | null | undefined): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'O';
  return parts.slice(0, 2).map(part => part[0]!.toUpperCase()).join('');
}

export function profilePhotoAvatarRef(updatedAt: number | null | undefined): string | undefined {
  return typeof updatedAt === 'number' && Number.isFinite(updatedAt) && updatedAt > 0
    ? `photo:${Math.floor(updatedAt)}`
    : undefined;
}

export function profilePhotoUpdatedAtFromAvatarRef(value: string | null | undefined): number | undefined {
  const match = /^photo:(\d{10,16})$/.exec(String(value || ''));
  if (!match) return undefined;
  const updatedAt = Number(match[1]);
  return Number.isSafeInteger(updatedAt) && updatedAt > 0 ? updatedAt : undefined;
}

export function migrateProfileAvatar(profile: Profile): Profile {
  const profilePhotoUpdatedAt = typeof profile.profilePhotoUpdatedAt === 'number'
    && Number.isFinite(profile.profilePhotoUpdatedAt)
    && profile.profilePhotoUpdatedAt > 0
    ? Math.floor(profile.profilePhotoUpdatedAt)
    : undefined;
  const profilePhotoDataUri = typeof profile.profilePhotoDataUri === 'string'
    && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(profile.profilePhotoDataUri)
    ? profile.profilePhotoDataUri
    : undefined;
  return {
    ...profile,
    avatarId: COMPANION_SPRITE_ID,
    profilePhotoUpdatedAt,
    profilePhotoDataUri,
  };
}
