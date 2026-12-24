import React, { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import FastImage from './FastImage';
import { profileInitials, profilePhotoUpdatedAtFromAvatarRef } from '../shared/profilePhoto';
import { cachedAvatarUriSync, hasExactCachedAvatar, loadCachedAvatarUri } from '../src/lib/avatarCache';
import { oracleDownloadProfilePhotoBytes } from '../src/lib/oracleAuth';
import { C } from './ui';

function ProfileAvatar({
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
  const identity = userId || '';
  // First frame comes from the phone file cache. No blank lazy load.
  const [shown, setShown] = useState<{ identity: string; uri: string | null }>(() => ({
    identity,
    uri: localPhotoUri ?? cachedAvatarUriSync('profile', userId, updatedAt),
  }));
  // If the server removes the photo, never paint the previous one for
  // one frame while the effect clears state. Keep the existing versioned
  // cache fallback only when there is a real current photo reference.
  const uri = localPhotoUri ?? (!userId || !updatedAt ? null : shown.identity === identity
    ? shown.uri ?? cachedAvatarUriSync('profile', userId, updatedAt)
    : cachedAvatarUriSync('profile', userId, updatedAt));
  const [failedPhoto, setFailedPhoto] = useState<{ identity: string; uri: string; version: number | null | undefined } | null>(null);
  const photoFailed = failedPhoto?.identity === identity && failedPhoto.uri === uri && failedPhoto.version === updatedAt;
  const currentPhotoRef = useRef({ identity, uri, version: updatedAt });
  currentPhotoRef.current = { identity, uri, version: updatedAt };

  useEffect(() => {
    let live = true;
    if (localPhotoUri) {
      // Same identity and uri returns current state, so mounting with
      // the local photo already shown does not render a second time.
      setShown(current => (current.identity === identity && current.uri === localPhotoUri ? current : { identity, uri: localPhotoUri }));
      return () => { live = false; };
    }
    if (!userId || !updatedAt) {
      setShown(current => (current.identity === identity && current.uri === null ? current : { identity, uri: null }));
      return () => { live = false; };
    }
    const stored = cachedAvatarUriSync('profile', userId, updatedAt);
    if (stored) setShown(current => (
      current.identity === identity && current.uri === stored ? current : { identity, uri: stored }
    ));
    if (hasExactCachedAvatar('profile', userId, updatedAt)) return () => { live = false; };
    // A newer photo downloads behind the stored older photo.
    // The visible avatar swaps only when the new file is ready.
    void loadCachedAvatarUri('profile', userId, updatedAt, () => oracleDownloadProfilePhotoBytes(userId, updatedAt))
      .then(next => { if (live) setShown(current => (current.identity === identity && current.uri === next ? current : { identity, uri: next })); })
      .catch(() => { if (live && !stored) setShown(current => (current.identity === identity && current.uri === null ? current : { identity, uri: null })); });
    return () => { live = false; };
  }, [identity, localPhotoUri, updatedAt, userId]);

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
      {uri && !photoFailed ? (
        <FastImage uri={uri} resizeMode="cover" style={{ width: size, height: size }} onError={() => {
          const current = currentPhotoRef.current;
          if (current.identity === identity && current.uri === uri && current.version === updatedAt) setFailedPhoto({ identity, uri, version: updatedAt });
        }} />
      ) : (
        <Text style={{ color: C.coral, fontSize: Math.max(11, Math.round(size * 0.34)), lineHeight: Math.max(14, Math.round(size * 0.42)), fontWeight: '900', includeFontPadding: true }}>
          {profileInitials(name)}
        </Text>
      )}
    </View>
  );
}

export default React.memo(ProfileAvatar);
