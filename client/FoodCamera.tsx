import { useStableAnimatedValue } from './useStableAnimatedValue';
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
import Camera from 'lucide-react-native/icons/camera';
import Images from 'lucide-react-native/icons/images';
import SwitchCamera from 'lucide-react-native/icons/switch-camera';
import X from 'lucide-react-native/icons/x';
import Zap from 'lucide-react-native/icons/zap';
import ZapOff from 'lucide-react-native/icons/zap-off';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { preparePhotoBase64 } from '../src/services/preparePhoto';
import { hapticButtonPress, hapticStrongSelection, hapticTabSelect } from '../src/utils/haptics';
import { C } from './ui';
import { useAppTheme } from '../src/theme/ThemeContext';
import { FeedbackPressable } from './Motion';
import { chatKeyboardBehavior } from '../shared/chatKeyboard';

type CapturedPhoto = { uri: string; base64: string; dataUri: string; width?: number; height?: number };

export default function FoodCamera({ visible, initialGallery = false, chipLabel, hint, onHintChange, onClose, onAnalyze, actionLabel = 'Analyze meal', showHint = true }: {
  visible: boolean;
  initialGallery?: boolean;
  chipLabel: string;
  hint: string;
  onHintChange: (value: string) => void;
  onClose: () => void;
  onAnalyze: (base64: string, dataUri: string) => void;
  actionLabel?: string;
  showHint?: boolean;
}) {
  useAppTheme();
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
  // Gallery first opens must not ask for camera permission. The camera
  // is only requested after the gallery picker finishes or is cancelled.
  const [galleryFirst, setGalleryFirst] = useState(initialGallery);
  const focusScale = useStableAnimatedValue(1.35);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinchDistance = useRef<number | null>(null);
  const pinchZoom = useRef(0);
  const [previewStage, setPreviewStage] = useState({ width: 0, height: 0 });
  const [previewZoomed, setPreviewZoomed] = useState(false);
  const [previewPinching, setPreviewPinching] = useState(false);
  const previewScale = useStableAnimatedValue(1);
  const previewTranslateX = useStableAnimatedValue(0);
  const previewTranslateY = useStableAnimatedValue(0);
  const previewScaleValue = useRef(1);
  const previewTranslateValue = useRef({ x: 0, y: 0 });
  const previewPinchDistance = useRef<number | null>(null);
  const previewPinchScale = useRef(1);
  const previewPanStart = useRef({ x: 0, y: 0 });
  const previewLastTap = useRef(0);

  const resetPreviewTransform = (animated = true) => {
    previewScaleValue.current = 1;
    previewTranslateValue.current = { x: 0, y: 0 };
    setPreviewZoomed(false);
    setPreviewPinching(false);
    if (!animated) {
      previewScale.setValue(1);
      previewTranslateX.setValue(0);
      previewTranslateY.setValue(0);
      return;
    }
    Animated.parallel([
      Animated.spring(previewScale, { toValue: 1, speed: 18, bounciness: 3, useNativeDriver: true }),
      Animated.spring(previewTranslateX, { toValue: 0, speed: 18, bounciness: 3, useNativeDriver: true }),
      Animated.spring(previewTranslateY, { toValue: 0, speed: 18, bounciness: 3, useNativeDriver: true }),
    ]).start();
  };

  const prevVisibleRef = useRef(false);
  const pickingRef = useRef(false);

  useEffect(() => {
    if (!visible) {
      prevVisibleRef.current = false;
      if (focusTimer.current) {
        clearTimeout(focusTimer.current);
        focusTimer.current = null;
      }
      return;
    }
    const justOpened = !prevVisibleRef.current;
    prevVisibleRef.current = true;
    if (justOpened) {
      setCaptured(null);
      resetPreviewTransform(false);
      setError('');
      setFocusPoint(null);
      setGalleryFirst(initialGallery);
      if (initialGallery) {
        const timer = setTimeout(() => { void pickGallery(); }, 350);
        return () => clearTimeout(timer);
      }
    }
    if (!galleryFirst && permission && !permission.granted && permission.canAskAgain) {
      void requestPermission().catch(() => undefined);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, galleryFirst, permission?.granted, permission?.canAskAgain]);

  useEffect(() => () => {
    if (focusTimer.current) clearTimeout(focusTimer.current);
  }, []);

  const tapFocus = (x: number, y: number) => {
    // Expo Camera has no focus point API. Autofocus is iOS only and
    // refocuses once. Android keeps continuous autofocus, so no fake
    // focus ring is shown there.
    if (Platform.OS !== 'ios') return;
    setFocusPoint({ x, y });
    setAutofocus('on');
    focusScale.setValue(1.35);
    Animated.spring(focusScale, { toValue: 1, speed: 18, bounciness: 4, useNativeDriver: true }).start();
    void hapticTabSelect();
    if (focusTimer.current) clearTimeout(focusTimer.current);
    focusTimer.current = setTimeout(() => {
      setFocusPoint(null);
      setAutofocus('off');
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
      } else {
        pinchDistance.current = null;
      }
    },
    onPanResponderMove: (event: GestureResponderEvent) => {
      const touches = event.nativeEvent.touches;
      const first = touches[0];
      const second = touches[1];
      if (touches.length !== 2 || !first || !second) return;
      const distance = Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY);
      if (!pinchDistance.current) {
        pinchDistance.current = distance;
        pinchZoom.current = zoomRef.current;
        return;
      }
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

  const previewResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: event => event.nativeEvent.touches.length === 2 || previewScaleValue.current > 1.01,
    onPanResponderGrant: (event: GestureResponderEvent) => {
      const touches = event.nativeEvent.touches;
      const first = touches[0];
      const second = touches[1];
      previewPanStart.current = { ...previewTranslateValue.current };
      if (touches.length === 2 && first && second) {
        previewPinchDistance.current = Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY);
        previewPinchScale.current = previewScaleValue.current;
        setPreviewPinching(true);
      } else {
        previewPinchDistance.current = null;
      }
    },
    onPanResponderMove: (event: GestureResponderEvent, gesture) => {
      const touches = event.nativeEvent.touches;
      const first = touches[0];
      const second = touches[1];
      if (touches.length === 2 && first && second) {
        const distance = Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY);
        if (!previewPinchDistance.current) {
          previewPinchDistance.current = distance;
          previewPinchScale.current = previewScaleValue.current;
          setPreviewPinching(true);
          return;
        }
        const next = Math.max(1, Math.min(3, previewPinchScale.current * (distance / previewPinchDistance.current)));
        previewScaleValue.current = next;
        previewScale.setValue(next);
        setPreviewZoomed(next > 1.01);
        if (next <= 1.01) {
          previewTranslateValue.current = { x: 0, y: 0 };
          previewTranslateX.setValue(0);
          previewTranslateY.setValue(0);
        }
        return;
      }
      if (previewScaleValue.current > 1.01) {
        const limitX = previewStage.width * (previewScaleValue.current - 1) / 2;
        const limitY = previewStage.height * (previewScaleValue.current - 1) / 2;
        const next = {
          x: Math.max(-limitX, Math.min(limitX, previewPanStart.current.x + gesture.dx)),
          y: Math.max(-limitY, Math.min(limitY, previewPanStart.current.y + gesture.dy)),
        };
        previewTranslateValue.current = next;
        previewTranslateX.setValue(next.x);
        previewTranslateY.setValue(next.y);
      }
    },
    onPanResponderRelease: (_event, gesture) => {
      const wasPinching = previewPinchDistance.current !== null;
      previewPinchDistance.current = null;
      setPreviewPinching(false);
      if (wasPinching) {
        if (previewScaleValue.current <= 1.01) resetPreviewTransform();
        return;
      }
      if (Math.abs(gesture.dx) > 8 || Math.abs(gesture.dy) > 8) return;
      const now = Date.now();
      if (now - previewLastTap.current < 320) {
        previewLastTap.current = 0;
        void hapticTabSelect();
        resetPreviewTransform();
      } else {
        previewLastTap.current = now;
      }
    },
    onPanResponderTerminate: () => {
      previewPinchDistance.current = null;
      setPreviewPinching(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [previewStage.height, previewStage.width]);

  const pickGallery = async () => {
    if (pickingRef.current || busy) return;
    let webPickerOpen = false;
    pickingRef.current = true;
    void hapticButtonPress();
    setError('');
    try {
      if (Platform.OS === 'web') {
        const doc = (globalThis as { document?: Document }).document;
        if (!doc) { setGalleryFirst(false); setError('Gallery is not available here. Use the camera instead.'); return; }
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
              const size = await new Promise<{ width: number; height: number }>(resolve => {
                Image.getSize(dataUri, (width, height) => resolve({ width, height }), () => resolve({ width: 3, height: 4 }));
              });
              const photo = { uri: 'data:image/jpeg;base64,' + base64, base64, dataUri: 'data:image/jpeg;base64,' + base64, ...size };
              setLastThumb(photo.uri);
              resetPreviewTransform(false);
              setCaptured(photo);
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Could not read that photo.');
            } finally { pickingRef.current = false; setBusy(false); setGalleryFirst(false); }
          })();
        };
        input.oncancel = () => { pickingRef.current = false; setBusy(false); setGalleryFirst(false); };
        webPickerOpen = true;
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
        exif: true,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      const asset = picked.canceled ? undefined : picked.assets[0];
      if (!asset) return;
      setBusy(true);
      const base64 = await preparePhotoBase64(asset.uri, asset.width, asset.height, undefined, asset.exif);
      const photo = { uri: 'data:image/jpeg;base64,' + base64, base64, dataUri: 'data:image/jpeg;base64,' + base64, width: asset.width, height: asset.height };
      setLastThumb(photo.uri);
      resetPreviewTransform(false);
      setCaptured(photo);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open that photo.');
    } finally { if (!webPickerOpen) { pickingRef.current = false; setBusy(false); setGalleryFirst(false); } }
  };

  const capture = async () => {
    if (busy) return;
    void hapticStrongSelection();
    setBusy(true);
    setError('');
    try {
      const photo = await cameraRef.current?.takePictureAsync({ quality: 0.85, exif: true });
      if (!photo?.uri) throw new Error('Unable to capture photo. Try again.');
      const base64 = await preparePhotoBase64(photo.uri, photo.width, photo.height, undefined, photo.exif);
      const next = { uri: 'data:image/jpeg;base64,' + base64, base64, dataUri: 'data:image/jpeg;base64,' + base64, width: photo.width, height: photo.height };
      setLastThumb(next.uri);
      resetPreviewTransform(false);
      setCaptured(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to capture photo. Try again.');
    } finally { pickingRef.current = false; setBusy(false); }
  };

  const analyze = () => {
    if (!captured || busy) return;
    void hapticStrongSelection();
    onAnalyze(captured.base64, captured.dataUri);
  };

  const close = () => {
    void hapticTabSelect();
    setCaptured(null);
    resetPreviewTransform(false);
    onClose();
  };

  const darkPreview = C.bg !== '#FFFFFF';
  const chip = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: darkPreview ? 'rgba(0,0,0,0.72)' : 'rgba(255,255,255,0.92)', borderColor: darkPreview ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.14)', borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
      <View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: '#FF8A3D' }} />
      <Text style={{ color: darkPreview ? '#FFFFFF' : '#000000', fontSize: 13, fontWeight: '800' }}>{chipLabel}</Text>
    </View>
  );

  const permissionScreen = (
    <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top + 10, paddingBottom: insets.bottom + 18, paddingHorizontal: 26 }}>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel="Close camera" onPress={close}
        style={{ width: 46, height: 46, borderRadius: 999, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center' }}>
        <X size={24} color={C.text} />
      </FeedbackPressable>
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
          <FeedbackPressable accessibilityRole="button" accessibilityLabel={permission?.canAskAgain ? 'Allow camera' : 'Open Settings'}
            onPress={() => {
              void hapticButtonPress();
              if (permission?.canAskAgain) void requestPermission();
              else void Linking.openSettings().catch(() => setError('Settings could not open. Allow camera access in system settings.'));
            }}
            style={{ minHeight: 58, borderRadius: 999, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.bg, fontSize: 16, fontWeight: '900' }}>{permission?.canAskAgain ? 'Allow camera' : 'Open Settings'}</Text>
          </FeedbackPressable>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Choose from gallery" onPress={() => void pickGallery()}
            style={{ minHeight: 58, borderRadius: 999, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.text, fontSize: 16, fontWeight: '900' }}>Choose from gallery</Text>
          </FeedbackPressable>
        </View>
      </View>
      <Text style={{ color: C.muted, fontSize: 13, fontWeight: '800', textAlign: 'center' }}>{chipLabel}</Text>
    </View>
  );

  const galleryScreen = (
    <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top + 10, paddingBottom: insets.bottom + 18, paddingHorizontal: 26 }}>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel="Close camera" onPress={close}
        style={{ width: 46, height: 46, borderRadius: 999, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center' }}>
        <X size={24} color={C.text} />
      </FeedbackPressable>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
        <View style={{ width: 132, height: 132, borderRadius: 999, backgroundColor: C.bg === '#FFFFFF' ? '#FFE8D6' : '#2A1A0E', alignItems: 'center', justifyContent: 'center' }}>
          <Images size={62} color="#FF8A3D" />
        </View>
        <Text style={{ color: C.text, fontSize: 24, fontWeight: '900', textAlign: 'center' }}>Choose a food photo</Text>
        {!!error && <Text accessibilityRole="alert" style={{ color: C.red, fontSize: 13, fontWeight: '700', textAlign: 'center' }}>{error}</Text>}
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Choose from gallery" onPress={() => void pickGallery()}
          style={{ width: '100%', minHeight: 58, borderRadius: 999, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: C.bg, fontSize: 16, fontWeight: '900' }}>Choose from gallery</Text>
        </FeedbackPressable>
      </View>
      <Text style={{ color: C.muted, fontSize: 13, fontWeight: '800', textAlign: 'center' }}>{chipLabel}</Text>
    </View>
  );

  const previewAspect = captured?.width && captured?.height ? captured.width / captured.height : 3 / 4;
  const previewPhotoWidth = previewStage.width > 0 && previewStage.height > 0
    ? Math.min(previewStage.width, previewStage.height * previewAspect)
    : undefined;
  const previewPhotoHeight = previewPhotoWidth ? previewPhotoWidth / previewAspect : undefined;
  const capturePreview = captured && (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: darkPreview ? '#000000' : '#FFFFFF' }} behavior={chatKeyboardBehavior(Platform.OS)}>
      <Image fadeDuration={0} source={{ uri: captured.uri }} resizeMode="cover" blurRadius={28}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#000000', opacity: darkPreview ? 0.48 : 0.30 }} />
      <View style={{ paddingTop: insets.top + 10, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Retake photo"
          onPress={() => { void hapticTabSelect(); setCaptured(null); resetPreviewTransform(false); setError(''); }}
          style={{ minHeight: 44, borderRadius: 999, backgroundColor: darkPreview ? 'rgba(0,0,0,0.72)' : 'rgba(255,255,255,0.92)', borderColor: darkPreview ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.14)', borderWidth: 1, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: darkPreview ? '#FFFFFF' : '#000000', fontSize: 15, fontWeight: '800' }}>Retake</Text>
        </FeedbackPressable>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Use photo" onPress={analyze}
          style={{ minHeight: 44, borderRadius: 999, backgroundColor: darkPreview ? '#FFFFFF' : '#000000', paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: darkPreview ? '#000000' : '#FFFFFF', fontSize: 15, fontWeight: '900' }}>Use photo</Text>
        </FeedbackPressable>
      </View>
      <View style={{ alignItems: 'center', marginTop: 12 }}>{chip}</View>
      <View
        accessibilityLabel="Whole photo preview. Pinch to inspect. Double tap to reset."
        onLayout={event => {
          const { width, height } = event.nativeEvent.layout;
          if (Math.abs(width - previewStage.width) > 1 || Math.abs(height - previewStage.height) > 1) {
            setPreviewStage({ width, height });
          }
        }}
        style={{ flex: 1, marginHorizontal: 14, marginTop: 14, marginBottom: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}
        {...previewResponder.panHandlers}>
        <Animated.View style={{
          width: previewPhotoWidth ?? '100%',
          height: previewPhotoHeight,
          maxWidth: '100%',
          maxHeight: '100%',
          aspectRatio: previewAspect,
          borderRadius: 22,
          borderColor: 'rgba(255,255,255,0.92)',
          borderWidth: 2,
          overflow: 'hidden',
          backgroundColor: '#000000',
          shadowColor: '#000000',
          shadowOffset: { width: 0, height: 8 },
          shadowOpacity: 0.45,
          shadowRadius: 14,
          elevation: 8,
          transform: [
            { translateX: previewTranslateX },
            { translateY: previewTranslateY },
            { scale: previewScale },
          ],
        }}>
          <Image fadeDuration={0} source={{ uri: captured.uri }} resizeMode="contain" style={{ width: '100%', height: '100%' }} />
        </Animated.View>
        <View pointerEvents="none" style={{ position: 'absolute', bottom: 14, alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.82)', borderColor: 'rgba(255,255,255,0.38)', borderWidth: 1, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 }}>
          <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>
            {previewPinching ? 'Pinch to inspect' : previewZoomed ? 'Double tap to reset' : 'Whole photo · No crop'}
          </Text>
        </View>
      </View>
      <View style={{ backgroundColor: darkPreview ? '#000000' : '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 22, paddingTop: 12, paddingBottom: insets.bottom + 18, gap: 14 }}>
        <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 999, backgroundColor: darkPreview ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.22)' }} />
        {showHint && <>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <Text style={{ color: darkPreview ? '#FFFFFF' : '#000000', fontSize: 19, fontWeight: '900' }}>Tell AI about this food</Text>
          <Text style={{ color: darkPreview ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.55)', fontSize: 13, fontWeight: '700' }}>Optional</Text>
        </View>
        <View style={{ backgroundColor: darkPreview ? '#1B1B1F' : '#F4F4F6', borderColor: darkPreview ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)', borderWidth: 1, borderRadius: 18, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10, gap: 6 }}>
          <TextInput accessibilityLabel="Optional AI food hint"
            placeholder="Example: 2 roti, 1 bowl dal, less oil"
            placeholderTextColor={darkPreview ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.45)'}
            value={hint}
            onChangeText={value => onHintChange(value.slice(0, 300))}
            multiline
            maxLength={300}
            style={{ color: darkPreview ? '#FFFFFF' : '#000000', fontSize: 15, lineHeight: 21, minHeight: 44, textAlignVertical: 'top', padding: 0 }} />
          <Text style={{ color: darkPreview ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.45)', fontSize: 12, fontWeight: '700', textAlign: 'right' }}>{hint.length}/300</Text>
        </View>
        </>}
        {!!error && <Text accessibilityRole="alert" style={{ color: darkPreview ? '#FF8A8A' : '#C62828', fontSize: 13, fontWeight: '700' }}>{error}</Text>}
        <FeedbackPressable accessibilityRole="button" accessibilityLabel={actionLabel} disabled={busy} onPress={analyze}
          style={{ minHeight: 58, borderRadius: 999, backgroundColor: '#FF8A3D', alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
          <Text style={{ color: '#1A0E02', fontSize: 17, fontWeight: '900' }}>{actionLabel}</Text>
        </FeedbackPressable>
      </View>
    </KeyboardAvoidingView>
  );
  const cameraScreen = (
    <View style={{ flex: 1, backgroundColor: '#000000' }}>
      <View style={{ paddingTop: insets.top + 10, paddingBottom: 12, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#000000', zIndex: 3 }}>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Close camera" onPress={close}
          style={{ width: 46, height: 46, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.30)', borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
          <X size={25} color="#FFFFFF" />
        </FeedbackPressable>
        {chip}
        <FeedbackPressable accessibilityRole="button" accessibilityLabel={flash === 'off' ? 'Flash off' : 'Flash on'} accessibilityState={{ selected: flash !== 'off' }}
          onPress={() => { void hapticTabSelect(); setFlash(current => current === 'off' ? 'on' : 'off'); }}
          style={{ width: 46, height: 46, borderRadius: 999, backgroundColor: flash === 'off' ? 'rgba(255,255,255,0.12)' : 'rgba(255,138,61,0.30)', borderColor: 'rgba(255,255,255,0.30)', borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
          {flash === 'off' ? <ZapOff size={23} color="#FFFFFF" /> : <Zap size={23} color="#FFB37A" fill="#FFB37A" />}
        </FeedbackPressable>
      </View>
      <View style={{ flex: 1, overflow: 'hidden' }} {...viewfinderResponder.panHandlers}>
        <CameraView ref={cameraRef} style={{ flex: 1 }} facing={facing} flash={flash} zoom={zoom} autofocus={autofocus} />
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
          </Animated.View>
        )}
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 16, alignItems: 'center' }}>
          <View style={{ backgroundColor: 'rgba(0,0,0,0.68)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>{Platform.OS === 'ios' ? 'Tap to refocus · Pinch to zoom' : 'Pinch to zoom'}</Text>
          </View>
        </View>
      </View>
      <View style={{ backgroundColor: '#000000', paddingTop: 14, paddingBottom: insets.bottom + 16, paddingHorizontal: 26, gap: 16 }}>
        {!!error && <Text accessibilityRole="alert" style={{ color: '#FF8A8A', fontSize: 13, fontWeight: '700', textAlign: 'center' }}>{error}</Text>}
        <View style={{ alignSelf: 'center', flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 999, padding: 4 }}>
          {([['1x', 0], ['2x', 0.35]] as const).map(([label, value]) => {
            const selected = value === 0 ? zoom < 0.18 : zoom >= 0.18;
            return (
              <FeedbackPressable key={label} accessibilityRole="button" accessibilityLabel={'Zoom ' + label} accessibilityState={{ selected }}
                onPress={() => { void hapticTabSelect(); setZoom(value); }}
                style={{ minWidth: 52, minHeight: 38, borderRadius: 999, backgroundColor: selected ? '#FFFFFF' : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: selected ? '#000000' : '#FFFFFF', fontSize: 14, fontWeight: '900' }}>{label}</Text>
              </FeedbackPressable>
            );
          })}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Choose from gallery" onPress={() => void pickGallery()}
            style={{ width: 54, height: 54, borderRadius: 14, overflow: 'hidden', borderColor: '#FFFFFF', borderWidth: 2, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}>
            {lastThumb
              ? <Image fadeDuration={0} source={{ uri: lastThumb }} resizeMode="cover" style={{ width: '100%', height: '100%' }} />
              : <Images size={26} color="#FFFFFF" />}
          </FeedbackPressable>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Take photo" disabled={busy} onPress={() => void capture()}
            style={{ width: 82, height: 82, borderRadius: 999, borderColor: '#FFFFFF', borderWidth: 5, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
            <View style={{ width: 66, height: 66, borderRadius: 999, backgroundColor: '#FFFFFF' }} />
          </FeedbackPressable>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Flip camera"
            onPress={() => { void hapticTabSelect(); setFacing(current => current === 'back' ? 'front' : 'back'); }}
            style={{ width: 54, height: 54, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)', borderColor: 'rgba(255,255,255,0.30)', borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
            <SwitchCamera size={27} color="#FFFFFF" />
          </FeedbackPressable>
        </View>
      </View>
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      {captured ? capturePreview : galleryFirst ? galleryScreen : permission === null ? <View style={{ flex: 1, backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#FFFFFF', fontWeight: '800' }}>Checking camera permission</Text></View> : permission.granted ? cameraScreen : permissionScreen}
    </Modal>
  );
}
