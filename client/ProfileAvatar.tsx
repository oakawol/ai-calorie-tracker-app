import React, { useEffect, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { profileInitials, profilePhotoUpdatedAtFromAvatarRef } from '../shared/profilePhoto';
import { oracleDownloadProfilePhotoDataUri } from '../src/lib/oracleAuth';
import { C } from './ui';

const cache = new Map<string, string>();

export default function ProfileAvatar({
  name,
  userId,
  photoUpdatedAt,
  avatarRef,
  localPhotoUri,
  size = 44,
}: {
  name?: string | null;
  userId?: string | null;
  photoUpdatedAt?: number | null;
  avatarRef?: string | null;
  localPhotoUri?: string | null;
  size?: number;
}) {
  const updatedAt = photoUpdatedAt ?? profilePhotoUpdatedAtFromAvatarRef(avatarRef);
  const key = userId && updatedAt ? `${userId}:${updatedAt}` : '';
  const [uri, setUri] = useState<string | null>(() => localPhotoUri ?? (key ? cache.get(key) ?? null : null));

  useEffect(() => {
    let live = true;
    if (localPhotoUri) {
      setUri(localPhotoUri);
      return () => { live = false; };
    }
    if (!userId || !updatedAt) {
      setUri(null);
      return () => { live = false; };
    }
    const cached = cache.get(key);
    if (cached) {
      setUri(cached);
      return () => { live = false; };
    }
    setUri(null);
    void oracleDownloadProfilePhotoDataUri(userId, updatedAt)
      .then(next => {
        cache.set(key, next);
        if (live) setUri(next);
      })
      .catch(() => { if (live) setUri(null); });
    return () => { live = false; };
  }, [key, localPhotoUri, updatedAt, userId]);

  return (
    <View
      accessibilityLabel={`${name || 'Profile'} photo`}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: C.cardInner,
        borderWidth: Math.max(1, Math.round(size / 36)),
        borderColor: '#737373',
      }}
    >
      {uri ? (
        <Image source={{ uri }} resizeMode="cover" style={{ width: size, height: size }} />
      ) : (
        <Text style={{ color: C.coral, fontSize: Math.max(11, Math.round(size * 0.34)), lineHeight: Math.max(14, Math.round(size * 0.42)), fontWeight: '900', includeFontPadding: true }}>
          {profileInitials(name)}
        </Text>
      )}
    </View>
  );
}
