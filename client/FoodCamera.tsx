import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
} from 'react-native';
import { CameraView, useCameraPermissions, type CameraType, type FlashMode } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { Camera, Images, Sun, SwitchCamera, X, Zap, ZapOff } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { preparePhotoBase64 } from '../src/services/preparePhoto';
import { hapticButtonPress, hapticStrongSelection, hapticTabSelect } from '../src/utils/haptics';
import { C } from './ui';

type CapturedPhoto = { uri: string; base64: string; dataUri: string };

export default function FoodCamera({ visible, initialGallery = false, chipLabel, hint, onHintChange, onClose, onAnalyze }: {
  visible: boolean;
  initialGallery?: boolean;
  chipLabel: string;
  hint: string;
  onHintChange: (value: string) => void;
  onClose: () => void;
  onAnalyze: (base64: string, dataUri: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [zoom, setZoom] = useState(0);
  const zoomRef = useRef(0);
  zoomRef.current = zoom;
  const [captured, setCaptured] = useState<CapturedPhoto | null>(null);
  const [lastThumb, setLastThumb] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>(null);
  const [autofocus, setAutofocus] = useState<'off' | 'on'>('off');
  const [exposure, setExposure] = useState(0);
  const focusScale = useRef(new Animated.Value(1.35)).current;
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinchDistance = useRef<number | null>(null);
  const pinchZoom = useRef(0);
  const exposureStart = useRef(0);

  useEffect(() => {
    if (!visible) return;
    setCaptured(null);
    setError('');
    setExposure(0);
    setFocusPoint(null);
    if (permission && !permission.granted && permission.canAskAgain) {
      void requestPermission();
    }
    if (initialGallery) {
      const timer = setTimeout(() => { void pickGallery(); }, 350);
      return () => clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  useEffect(() => () => {
    if (focusTimer.current) clearTimeout(focusTimer.current);
  }, []);

  const tapFocus = (x: number, y: number) => {
    setFocusPoint({ x, y });
    setAutofocus('on');
    focusScale.setValue(1.35);
    Animated.spring(focusScale, { toValue: 1, speed: 18, bounciness: 4, useNativeDriver: true }).start();
    void hapticTabSelect();
    if (focusTimer.current) clearTimeout(focusTimer.current);
    focusTimer.current = setTimeout(() => {
      setFocusPoint(null);
      setAutofocus('off');
      setExposure(0);
    }, 2600);
  };

  const viewfinderResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: event => event.nativeEvent.touches.length === 2,
    onPanResponderGrant: (event: GestureResponderEvent) => {
      const touches = event.nativeEvent.touches;
      const first = touches[0];
      const second = touches[1];
      if (touches.length === 2 && first && second) {
        pinchDistance.current = Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY);
        pinchZoom.current = zoomRef.current;
      }
    },
    onPanResponderMove: (event: GestureResponderEvent) => {
      const touches = event.nativeEvent.touches;
      const first = touches[0];
      const second = touches[1];
      if (touches.length !== 2 || !pinchDistance.current || !first || !second) return;
      const distance = Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY);
      const next = pinchZoom.current + (distance / pinchDistance.current - 1) * 0.28;
      setZoom(Math.max(0, Math.min(0.85, next)));
    },
    onPanResponderRelease: (event: GestureResponderEvent) => {
      const wasPinching = pinchDistance.current !== null;
      pinchDistance.current = null;
      if (wasPinching) return;
      tapFocus(event.nativeEvent.locationX, event.nativeEvent.locationY);
    },
    onPanResponderTerminate: () => { pinchDistance.current = null; },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);

  const exposureResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { exposureStart.current = exposure; },
    onPanResponderMove: (_event, gesture) => {
      setExposure(Math.max(-1, Math.min(1, exposureStart.current - gesture.dy / 110)));
      if (focusTimer.current) clearTimeout(focusTimer.current);
      focusTimer.current = setTimeout(() => {
        setFocusPoint(null);
        setAutofocus('off');
        setExposure(0);
      }, 2600);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [exposure]);

  const pickGallery = async () => {
    void hapticButtonPress();
    setError('');
    try {
      if (Platform.OS === 'web') {
        const doc = (globalThis as { document?: Document }).document;
        if (!doc) { setError('Gallery is not available here. Use the camera instead.'); return; }
        const input = doc.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.onchange = () => {
          const file = input.files?.[0];
          if (!file) return;
          void (async () => {
            setBusy(true);
            try {
              const dataUri = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result));
                reader.onerror = () => reject(new Error('Could not read that photo.'));
                reader.readAsDataURL(file);
              });
              const base64 = await preparePhotoBase64(dataUri);
              const photo = { uri: dataUri, base64, dataUri: 'data:image/jpeg;base64,' + base64 };
              setLastThumb(photo.uri);
              setCaptured(photo);
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Could not read that photo.');
            } finally { setBusy(false); }
          })();
        };
        input.click();
        return;
      }
      const mediaPermission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!mediaPermission.granted) {
        setError('Photo access is off. Allow it in system settings or use the camera.');
        return;
      }
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: false,
        quality: 0.9,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      const asset = picked.canceled ? undefined : picked.assets[0];
      if (!asset) return;
      setBusy(true);
      const base64 = await preparePhotoBase64(asset.uri, asset.width, asset.height);
      const photo = { uri: asset.uri, base64, dataUri: 'data:image/jpeg;base64,' + base64 };
      setLastThumb(photo.uri);
      setCaptured(photo);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open that photo.');
    } finally { setBusy(false); }
  };

  const capture = async () => {
    if (busy) return;
    void hapticStrongSelection();
    setBusy(true);
    setError('');
    try {
      const photo = await cameraRef.current?.takePictureAsync({ quality: 0.85 });
      if (!photo?.uri) throw new Error('Unable to capture photo. Try again.');
      const base64 = await preparePhotoBase64(photo.uri, photo.width, photo.height);
      const next = { uri: photo.uri, base64, dataUri: 'data:image/jpeg;base64,' + base64 };
      setLastThumb(next.uri);
      setCaptured(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to capture photo. Try again.');
    } finally { setBusy(false); }
  };

  const analyze = () => {
    if (!captured || busy) return;
    void hapticStrongSelection();
    onAnalyze(captured.base64, captured.dataUri);
  };

  const close = () => {
    void hapticTabSelect();
    setCaptured(null);
    onClose();
  };

  const chip = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(0,0,0,0.72)', borderColor: 'rgba(255,255,255,0.28)', borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
      <View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: '#FF8A3D' }} />
      <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>{chipLabel}</Text>
    </View>
  );

  const permissionScreen = (
    <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top + 10, paddingBottom: insets.bottom + 18, paddingHorizontal: 26 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close camera" onPress={close}
        style={{ width: 46, height: 46, borderRadius: 999, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center' }}>
        <X size={24} color={C.text} />
      </Pressable>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
        <View style={{ width: 132, height: 132, borderRadius: 999, backgroundColor: C.bg === '#FFFFFF' ? '#FFE8D6' : '#2A1A0E', alignItems: 'center', justifyContent: 'center' }}>
          <Camera size={62} color="#FF8A3D" fill="#FF8A3D" />
        </View>
        <Text style={{ color: C.text, fontSize: 24, fontWeight: '900', textAlign: 'center' }}>Camera access is off</Text>
        <Text style={{ color: C.muted, fontSize: 15, lineHeight: 22, fontWeight: '600', textAlign: 'center', maxWidth: 280 }}>
          Allow camera access to take a photo of your meal.
        </Text>
        {!!error && <Text accessibilityRole="alert" style={{ color: C.red, fontSize: 13, fontWeight: '700', textAlign: 'center' }}>{error}</Text>}
        <View style={{ width: '100%', gap: 12, marginTop: 10 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={permission?.canAskAgain ? 'Allow camera' : 'Open Settings'}
            onPress={() => {
              void hapticButtonPress();
              if (permission?.canAskAgain) void requestPermission();
              else void Linking.openSettings().catch(() => setError('Settings could not open. Allow camera access in system settings.'));
            }}
            style={{ minHeight: 58, borderRadius: 999, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.bg, fontSize: 16, fontWeight: '900' }}>{permission?.canAskAgain ? 'Allow camera' : 'Open Settings'}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Choose from gallery" onPress={() => void pickGallery()}
            style={{ minHeight: 58, borderRadius: 999, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.text, fontSize: 16, fontWeight: '900' }}>Choose from gallery</Text>
          </Pressable>
        </View>
      </View>
      <Text style={{ color: C.muted, fontSize: 13, fontWeight: '800', textAlign: 'center' }}>{chipLabel}</Text>
    </View>
  );

  const capturePreview = captured && (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#000000' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Image source={{ uri: captured.uri }} resizeMode="cover" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <View style={{ paddingTop: insets.top + 10, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Retake photo"
          onPress={() => { void hapticTabSelect(); setCaptured(null); setError(''); }}
          style={{ minHeight: 44, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.72)', borderColor: 'rgba(255,255,255,0.35)', borderWidth: 1, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '800' }}>Retake</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Use photo" onPress={analyze}
          style={{ minHeight: 44, borderRadius: 999, backgroundColor: '#FFFFFF', paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#000000', fontSize: 15, fontWeight: '900' }}>Use photo</Text>
        </Pressable>
      </View>
      <View style={{ alignItems: 'center', marginTop: 12 }}>{chip}</View>
      <View style={{ flex: 1 }} />
      <View style={{ backgroundColor: '#0B0B0D', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 22, paddingTop: 12, paddingBottom: insets.bottom + 18, gap: 14 }}>
        <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.35)' }} />
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <Text style={{ color: '#FFFFFF', fontSize: 19, fontWeight: '900' }}>Tell AI about this food</Text>
          <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 13, fontWeight: '700' }}>Optional</Text>
        </View>
        <View style={{ backgroundColor: '#1B1B1F', borderColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderRadius: 18, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10, gap: 6 }}>
          <TextInput accessibilityLabel="Optional AI food hint"
            placeholder="Example: 2 roti, 1 bowl dal, less oil"
            placeholderTextColor="rgba(255,255,255,0.45)"
            value={hint}
            onChangeText={value => onHintChange(value.slice(0, 300))}
            multiline
            maxLength={300}
            style={{ color: '#FFFFFF', fontSize: 15, lineHeight: 21, minHeight: 44, textAlignVertical: 'top', padding: 0 }} />
          <Text style={{ color: 'rgba(255,255,255,0.45)', fontSize: 12, fontWeight: '700', textAlign: 'right' }}>{hint.length}/300</Text>
        </View>
        {!!error && <Text accessibilityRole="alert" style={{ color: '#FF8A8A', fontSize: 13, fontWeight: '700' }}>{error}</Text>}
        <Pressable accessibilityRole="button" accessibilityLabel="Analyze meal" disabled={busy} onPress={analyze}
          style={{ minHeight: 58, borderRadius: 999, backgroundColor: '#FF8A3D', alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
          <Text style={{ color: '#1A0E02', fontSize: 17, fontWeight: '900' }}>Analyze meal</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );

  const cameraScreen = (
    <View style={{ flex: 1, backgroundColor: '#000000' }}>
      <View style={{ paddingTop: insets.top + 10, paddingBottom: 12, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#000000', zIndex: 3 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close camera" onPress={close}
          style={{ width: 46, height: 46, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.30)', borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
          <X size={25} color="#FFFFFF" />
        </Pressable>
        {chip}
        <Pressable accessibilityRole="button" accessibilityLabel={flash === 'off' ? 'Flash off' : 'Flash on'} accessibilityState={{ selected: flash !== 'off' }}
          onPress={() => { void hapticTabSelect(); setFlash(current => current === 'off' ? 'on' : 'off'); }}
          style={{ width: 46, height: 46, borderRadius: 999, backgroundColor: flash === 'off' ? 'rgba(255,255,255,0.12)' : 'rgba(255,138,61,0.30)', borderColor: 'rgba(255,255,255,0.30)', borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
          {flash === 'off' ? <ZapOff size={23} color="#FFFFFF" /> : <Zap size={23} color="#FFB37A" fill="#FFB37A" />}
        </Pressable>
      </View>
      <View style={{ flex: 1, overflow: 'hidden' }} {...viewfinderResponder.panHandlers}>
        <CameraView ref={cameraRef} style={{ flex: 1 }} facing={facing} flash={flash} zoom={zoom} autofocus={autofocus} />
        {exposure !== 0 && (
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: exposure > 0 ? '#FFFFFF' : '#000000', opacity: Math.abs(exposure) * 0.18 }} />
        )}
        {focusPoint && (
          <Animated.View pointerEvents="box-none" style={{
            position: 'absolute',
            left: focusPoint.x - 42,
            top: focusPoint.y - 42,
            width: 84,
            height: 84,
            transform: [{ scale: focusScale }],
          }}>
            {([
              { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3 },
              { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3 },
              { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3 },
              { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3 },
            ] as const).map((corner, index) => (
              <View key={index} pointerEvents="none" style={{ position: 'absolute', width: 24, height: 24, borderColor: '#FFD60A', ...corner }} />
            ))}
            <View {...exposureResponder.panHandlers} accessibilityRole="adjustable" accessibilityLabel="Exposure"
              style={{ position: 'absolute', right: -34, top: 6, width: 28, height: 72, alignItems: 'center', justifyContent: 'center' }}>
              <Sun size={16} color="#FFD60A" />
              <View style={{ width: 3, height: 44, borderRadius: 999, backgroundColor: 'rgba(255,214,10,0.55)', marginTop: 4, justifyContent: 'flex-end' }}>
                <View style={{ width: 3, height: Math.max(3, ((exposure + 1) / 2) * 44), borderRadius: 999, backgroundColor: '#FFD60A' }} />
              </View>
            </View>
          </Animated.View>
        )}
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 16, alignItems: 'center' }}>
          <View style={{ backgroundColor: 'rgba(0,0,0,0.68)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>Tap to focus · Pinch to zoom</Text>
          </View>
        </View>
      </View>
      <View style={{ backgroundColor: '#000000', paddingTop: 14, paddingBottom: insets.bottom + 16, paddingHorizontal: 26, gap: 16 }}>
        {!!error && <Text accessibilityRole="alert" style={{ color: '#FF8A8A', fontSize: 13, fontWeight: '700', textAlign: 'center' }}>{error}</Text>}
        <View style={{ alignSelf: 'center', flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 999, padding: 4 }}>
          {([['1x', 0], ['2x', 0.35]] as const).map(([label, value]) => {
            const selected = value === 0 ? zoom < 0.18 : zoom >= 0.18;
            return (
              <Pressable key={label} accessibilityRole="button" accessibilityLabel={'Zoom ' + label} accessibilityState={{ selected }}
                onPress={() => { void hapticTabSelect(); setZoom(value); }}
                style={{ minWidth: 52, minHeight: 38, borderRadius: 999, backgroundColor: selected ? '#FFFFFF' : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: selected ? '#000000' : '#FFFFFF', fontSize: 14, fontWeight: '900' }}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Choose from gallery" onPress={() => void pickGallery()}
            style={{ width: 54, height: 54, borderRadius: 14, overflow: 'hidden', borderColor: '#FFFFFF', borderWidth: 2, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}>
            {lastThumb
              ? <Image source={{ uri: lastThumb }} resizeMode="cover" style={{ width: '100%', height: '100%' }} />
              : <Images size={26} color="#FFFFFF" />}
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Take photo" disabled={busy} onPress={() => void capture()}
            style={{ width: 82, height: 82, borderRadius: 999, borderColor: '#FFFFFF', borderWidth: 5, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
            <View style={{ width: 66, height: 66, borderRadius: 999, backgroundColor: '#FFFFFF' }} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Flip camera"
            onPress={() => { void hapticTabSelect(); setFacing(current => current === 'back' ? 'front' : 'back'); }}
            style={{ width: 54, height: 54, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)', borderColor: 'rgba(255,255,255,0.30)', borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
            <SwitchCamera size={27} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      {captured ? capturePreview : permission?.granted ? cameraScreen : permissionScreen}
    </Modal>
  );
}
