import React, { useRef, useState } from 'react';
import { Alert, Platform, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { Camera, Crop, Images, Trash2 } from 'lucide-react-native';
import { useNutritionPick } from '../src/store';
import { oracleDeleteProfilePhoto, oracleUploadProfilePhoto } from '../src/lib/oracleAuth';
import { hapticStrongSelection } from '../src/utils/haptics';
import ProfileAvatar from './ProfileAvatar';
import { prepareOrientedPhoto } from '../src/services/preparePhoto';
import { C, Card, s } from './ui';
import { useAppTheme } from '../src/theme/ThemeContext';
import { FeedbackPressable } from './Motion';

export default function ProfilePhotoEditor({ compact = false, embedded = false }: { compact?: boolean; embedded?: boolean }) {
  useAppTheme();
  const n = useNutritionPick(['profile', 'updateProfile', 'user']);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const userRef = useRef(n.user?.id);
  userRef.current = n.user?.id;
  const messageAccountRef = useRef(n.user?.id);
  React.useEffect(() => {
    if (messageAccountRef.current === n.user?.id) return;
    messageAccountRef.current = n.user?.id;
    setMessage('');
    setBusy(false);
  }, [n.user?.id]);
  const hasPhoto = Boolean(n.profile.profilePhotoDataUri || n.profile.profilePhotoUpdatedAt);

  const saveAsset = async (asset: ImagePicker.ImagePickerAsset) => {
    const owner = n.user?.id;
    const oriented = await prepareOrientedPhoto(asset.uri, { exif: asset.exif, quality: 0.92, maxSide: 1024, width: asset.width, height: asset.height });
    const side = Math.min(oriented.width, oriented.height);
    const cropped = await manipulateAsync(
      oriented.uri,
      [
        { crop: { originX: Math.max(0, (oriented.width - side) / 2), originY: Math.max(0, (oriented.height - side) / 2), width: side, height: side } },
        { resize: { width: 512, height: 512 } },
      ],
      { compress: 0.82, format: SaveFormat.JPEG, base64: true },
    );
    if (!cropped.base64) throw new Error('That photo could not be prepared. Try another photo.');
    if (owner) {
      const updatedAt = await oracleUploadProfilePhoto(cropped.base64);
      if (userRef.current !== owner) throw new Error('Account changed. Your photo was not applied to the new account.');
      await n.updateProfile({ profilePhotoUpdatedAt: updatedAt, profilePhotoDataUri: undefined });
      setMessage('Profile photo saved to your private account.');
    } else {
      if (userRef.current !== owner) throw new Error('Account changed. Your photo was not applied to the new account.');
      await n.updateProfile({
        profilePhotoUpdatedAt: undefined,
        profilePhotoDataUri: `data:image/jpeg;base64,${cropped.base64}`,
      });
      setMessage('Profile photo saved on this device. It will sync to your account when you sign in.');
    }
    void hapticStrongSelection();
  };

  const choose = async (source: 'camera' | 'gallery') => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const permission = source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) throw new Error(source === 'camera' ? 'Camera permission is off.' : 'Photo permission is off.');
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.92,
        exif: true,
      };
      const result = source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (!result.canceled && result.assets[0]) await saveAsset(result.assets[0]);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Your profile photo could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (busy || !hasPhoto) return;
    const owner = n.user?.id;
    setBusy(true);
    setMessage('');
    try {
      if (owner && n.profile.profilePhotoUpdatedAt) await oracleDeleteProfilePhoto();
      if (userRef.current !== owner) throw new Error('Account changed. Photo removal was not applied to the new account.');
      await n.updateProfile({ profilePhotoUpdatedAt: undefined, profilePhotoDataUri: undefined });
      setMessage('Profile photo removed.');
      void hapticStrongSelection();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Your profile photo could not be removed.');
    } finally {
      setBusy(false);
    }
  };

  const confirmRemove = () => {
    if (Platform.OS === 'web') {
      void remove();
      return;
    }
    Alert.alert('Remove profile photo?', 'Your initials will show instead.', [
      { text: 'Keep photo', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void remove() },
    ]);
  };

  if (embedded) {
    return (
      <View style={{ gap: 13 }}>
        <View style={{ alignItems: 'center', gap: 8, paddingTop: 2 }}>
          <View style={{ width: 112, height: 112, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ borderWidth: 3, borderColor: C.orange, borderRadius: 56, padding: 2 }}>
              <ProfileAvatar
                name={n.profile.displayName}
                userId={n.user?.id}
                photoUpdatedAt={n.profile.profilePhotoUpdatedAt}
                localPhotoUri={n.profile.profilePhotoDataUri}
                size={100}
              />
            </View>
            <FeedbackPressable
              accessibilityRole="button"
              accessibilityLabel="Take profile photo"
              disabled={busy}
              onPress={() => void choose('camera')}
              style={({ pressed }) => ({
                position: 'absolute',
                right: 0,
                bottom: 0,
                width: 40,
                height: 40,
                borderRadius: 20,
                backgroundColor: C.orange,
                borderWidth: 3,
                borderColor: C.card,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: busy ? 0.55 : pressed ? 0.82 : 1,
                transform: [{ scale: pressed ? 0.94 : 1 }],
              })}
            >
              <Camera color={C.onAccent} size={19} strokeWidth={2.6} />
            </FeedbackPressable>
          </View>
          <Text style={[s.sub, { textAlign: 'center' }]}>Shows in header, chat and reports</Text>
          <Text style={[s.sub, { fontSize: 11, textAlign: 'center' }]}>{n.user ? 'Private account storage. Chat members can see your profile photo.' : 'Your guest photo stays on this device.'}</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Take profile photo" disabled={busy} onPress={() => void choose('camera')} style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: 52, borderRadius: 16, backgroundColor: C.orange, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, opacity: busy ? 0.55 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] })}>
            <Camera color={C.onAccent} size={19} />
            <Text numberOfLines={1} style={{ color: C.onAccent, fontWeight: '900', fontSize: 14 }}>{busy ? 'Saving' : 'Take photo'}</Text>
          </FeedbackPressable>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Choose profile photo from gallery" disabled={busy} onPress={() => void choose('gallery')} style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: 52, borderRadius: 16, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, opacity: busy ? 0.55 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] })}>
            <Images color={C.text} size={19} />
            <Text numberOfLines={1} style={{ color: C.text, fontWeight: '900', fontSize: 14 }}>Gallery</Text>
          </FeedbackPressable>
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Change profile photo" disabled={busy} onPress={() => void choose('gallery')} style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: 48, borderRadius: 16, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.55 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] })}>
            <Text numberOfLines={1} style={{ color: C.text, fontWeight: '900', fontSize: 13.5 }}>Change photo</Text>
          </FeedbackPressable>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Remove profile photo" disabled={busy || !hasPhoto} onPress={confirmRemove} style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: 48, borderRadius: 16, borderWidth: 1.5, borderColor: C.danger, backgroundColor: C.dangerSurface, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7, opacity: busy || !hasPhoto ? 0.45 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] })}>
            <Trash2 color={C.danger} size={16} />
            <Text numberOfLines={1} style={{ color: C.danger, fontWeight: '900', fontSize: 13.5 }}>Remove</Text>
          </FeedbackPressable>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.line, borderRadius: 16, padding: 13, backgroundColor: C.cardInner }}>
          <View style={{ width: 52, height: 52, flexShrink: 0, borderRadius: 14, backgroundColor: C.card, borderWidth: 1, borderColor: C.orange, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            <ProfileAvatar name={n.profile.displayName} userId={n.user?.id} photoUpdatedAt={n.profile.profilePhotoUpdatedAt} localPhotoUri={n.profile.profilePhotoDataUri} size={48} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
              <Crop color={C.orange} size={16} />
              <Text style={{ color: C.text, fontWeight: '900', fontSize: 14 }}>Square crop preview</Text>
            </View>
            <Text style={s.sub}>Drag and zoom, then save.</Text>
          </View>
        </View>
        {!!message && <Text accessibilityRole="alert" style={[s.sub, { color: C.text }]}>{message}</Text>}
      </View>
    );
  }

  const Wrapper = Card;
  return (
    <Wrapper style={{ gap: 13 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <ProfileAvatar
          name={n.profile.displayName}
          userId={n.user?.id}
          photoUpdatedAt={n.profile.profilePhotoUpdatedAt}
          localPhotoUri={n.profile.profilePhotoDataUri}
          size={compact ? 64 : 78}
        />
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={s.label}>Your profile photo</Text>
          <Text style={s.sub}>{hasPhoto ? 'This photo will show in the header, Social and chat.' : 'Add your photo. Without one, your name initials will show.'}</Text>
          <Text style={[s.sub, { fontSize: 11 }]}>{n.user ? 'Private account storage. Chat members can see your profile photo.' : 'Your guest photo stays on this device.'}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 9 }}>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Take profile photo" disabled={busy} onPress={() => void choose('camera')} style={{ flex: 1, flexBasis: '46%', minWidth: 132, minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: C.blue, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, opacity: busy ? 0.55 : 1 }}>
          <Camera color={C.blue} size={19} />
          <Text style={{ color: C.text, fontWeight: '900', fontSize: 13 }}>{busy ? 'Saving' : 'Camera'}</Text>
        </FeedbackPressable>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Choose profile photo from gallery" disabled={busy} onPress={() => void choose('gallery')} style={{ flex: 1, flexBasis: '46%', minWidth: 132, minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: C.purple, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, opacity: busy ? 0.55 : 1 }}>
          <Images color={C.purple} size={19} />
          <Text style={{ color: C.text, fontWeight: '900', fontSize: 13 }}>Gallery</Text>
        </FeedbackPressable>
      </View>
      {hasPhoto && (
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Remove profile photo" disabled={busy} onPress={confirmRemove} style={{ minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: C.danger, backgroundColor: C.dangerSurface, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, opacity: busy ? 0.55 : 1 }}>
          <Trash2 color={C.danger} size={17} />
          <Text style={{ color: C.danger, fontWeight: '900', fontSize: 13 }}>Remove photo</Text>
        </FeedbackPressable>
      )}
      {!!message && <Text accessibilityRole="alert" style={[s.sub, { color: C.text }]}>{message}</Text>}
    </Wrapper>
  );
}
