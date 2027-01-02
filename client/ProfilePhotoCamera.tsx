import React, { useEffect, useRef, useState } from 'react';
import { AppState, Image, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { CameraView, type CameraCapturedPicture, type CameraType } from 'expo-camera';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import SwitchCamera from 'lucide-react-native/icons/switch-camera';
import X from 'lucide-react-native/icons/x';
import { discardManipulatedPhoto } from '../src/services/preparePhoto';
import { useMotionAppState } from './motionEnvironment';

const dispose = (photo: CameraCapturedPicture) => void discardManipulatedPhoto(photo.uri, '');

function LiveCamera({ facing, size, onSwitch, onPhoto }: {
  facing: CameraType; size: number; onSwitch: () => void; onPhoto: (photo: CameraCapturedPicture) => void;
}) {
  const camera = useRef<CameraView>(null);
  const taking = useRef(false);
  const readyRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const capture = async () => {
    const instance = camera.current;
    if (!instance || !readyRef.current || taking.current) return;
    taking.current = true;
    setBusy(true);
    setError('');
    try {
      // Expo writes the front mirror into the processed image itself. No extra
      // pixel flip or preview transform: either would reverse it a second time.
      const photo = await instance.takePictureAsync({ quality: 0.92, exif: false, skipProcessing: false });
      if (camera.current !== instance || AppState.currentState === 'background' || AppState.currentState === 'inactive') {
        if (photo?.uri) dispose(photo);
        return;
      }
      if (!photo?.uri) throw new Error('No photo captured.');
      onPhoto(photo);
    } catch {
      if (camera.current === instance) setError('Could not take photo. Try again.');
    } finally {
      if (camera.current === instance) {
        taking.current = false;
        setBusy(false);
      }
    }
  };

  return (
    <>
      <View style={[styles.square, { width: size, height: size }]}>
        <CameraView
          ref={camera}
          style={StyleSheet.absoluteFill}
          facing={facing}
          mirror={facing === 'front'}
          mode="picture"
          onCameraReady={() => {
            if (!camera.current) return;
            readyRef.current = true;
            setReady(true);
          }}
          onMountError={() => {
            if (!camera.current) return;
            readyRef.current = false;
            setReady(false);
            setError('Camera could not open. Try switching cameras.');
          }}
        />
      </View>
      <Text accessibilityRole="alert" style={styles.hint}>{error || (facing === 'front' ? 'Selfie matches the mirror preview' : 'Rear camera')}</Text>
      <View style={styles.controls}>
        <View style={{ width: 54 }} />
        <Pressable accessibilityRole="button" accessibilityLabel="Capture profile photo" accessibilityState={{ disabled: !ready || busy }} disabled={!ready || busy} onPress={() => void capture()} style={[styles.shutter, (!ready || busy) && styles.dim]}>
          <View style={styles.shutterCenter} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Switch camera" disabled={busy} onPress={() => {
          if (taking.current) return;
          readyRef.current = false;
          onSwitch();
        }} style={styles.control}>
          <SwitchCamera color="#fff" size={25} />
        </Pressable>
      </View>
    </>
  );
}

export default function ProfilePhotoCamera({ onFinish }: {
  onFinish: (photo: CameraCapturedPicture | null) => void;
}) {
  const [facing, setFacing] = useState<CameraType>('front');
  const [photo, setPhoto] = useState<CameraCapturedPicture | null>(null);
  const owned = useRef<CameraCapturedPicture | null>(null);
  const closed = useRef(false);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const appState = useMotionAppState();
  const active = appState === 'active' || appState === 'unknown';
  const size = Math.max(1, Math.min(width - 32, height - insets.top - insets.bottom - 175));

  useEffect(() => () => {
    const pending = owned.current;
    owned.current = null;
    if (pending) dispose(pending);
  }, []);

  const finish = (usePhoto: boolean) => {
    if (closed.current) return;
    closed.current = true;
    const captured = owned.current;
    owned.current = null;
    if (!usePhoto && captured) dispose(captured);
    onFinish(usePhoto ? captured : null);
  };

  const accept = (captured: CameraCapturedPicture) => {
    if (closed.current || owned.current) {
      dispose(captured);
      return;
    }
    owned.current = captured;
    setPhoto(captured);
  };

  const retake = () => {
    if (closed.current) return;
    const captured = owned.current;
    owned.current = null;
    if (captured) dispose(captured);
    setPhoto(null);
  };

  return (
    <Modal visible animationType="none" presentationStyle="fullScreen" onRequestClose={() => finish(false)}>
      <View style={[styles.screen, { paddingTop: insets.top + 4, paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel profile camera" onPress={() => finish(false)} style={styles.control}>
            <X color="#fff" size={24} />
          </Pressable>
          <Text style={styles.title}>Profile photo</Text>
          <View style={{ width: 54 }} />
        </View>
        <View style={styles.body}>
          {photo ? (
            <>
              <View style={[styles.square, { width: size, height: size }]}>
                <Image accessibilityLabel="Profile photo crop preview" source={{ uri: photo.uri }} resizeMode="cover" style={StyleSheet.absoluteFill} />
              </View>
              <Text style={styles.hint}>Square crop preview</Text>
              <View style={styles.previewControls}>
                <Pressable accessibilityRole="button" accessibilityLabel="Retake profile photo" onPress={retake} style={styles.secondary}>
                  <Text style={styles.secondaryText}>Retake</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Use profile photo" onPress={() => finish(true)} style={styles.primary}>
                  <Text style={styles.primaryText}>Use photo</Text>
                </Pressable>
              </View>
            </>
          ) : active ? (
            <LiveCamera key={facing} facing={facing} size={size} onSwitch={() => setFacing(value => value === 'front' ? 'back' : 'front')} onPhoto={accept} />
          ) : (
            <View style={[styles.square, { width: size, height: size }]} />
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000', paddingHorizontal: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: '#fff', fontSize: 18, fontWeight: '700' },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  square: { backgroundColor: '#151515', borderRadius: 22, overflow: 'hidden' },
  hint: { color: '#aaa', fontSize: 14, textAlign: 'center', minHeight: 20 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '84%' },
  control: { width: 54, height: 48, alignItems: 'center', justifyContent: 'center' },
  shutter: { width: 72, height: 72, borderRadius: 36, borderWidth: 3, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterCenter: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#fff' },
  dim: { opacity: 0.35 },
  previewControls: { flexDirection: 'row', gap: 12, width: '100%' },
  secondary: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 50, borderRadius: 15, backgroundColor: '#252525' },
  primary: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 50, borderRadius: 15, backgroundColor: '#fff' },
  secondaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  primaryText: { color: '#000', fontSize: 16, fontWeight: '700' },
});
