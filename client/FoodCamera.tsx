import { useStableAnimatedValue } from './useStableAnimatedValue';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Animated,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  StyleSheet,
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
import { FeedbackPressable, useReducedMotion } from './Motion';
import { useMotionAppState } from './motionEnvironment';
import { createFoodCameraSession, jpegPreviewDimensions, openFoodGallery } from './foodCameraSession';
import { chatKeyboardBehavior } from '../shared/chatKeyboard';

type CapturedPhoto = { uri: string; base64: string; dataUri: string; width?: number; height?: number };

function makeCapturedPhoto(base64: string, width?: number, height?: number): CapturedPhoto {
  const dimensions = jpegPreviewDimensions(base64) ?? { width, height };
  const uri = 'data:image/jpeg;base64,' + base64;
  return { uri, base64, dataUri: uri, ...dimensions };
}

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
  const [permission, requestPermission, refreshPermission] = useCameraPermissions();
  const [session] = useState(() => createFoodCameraSession(visible));
  const reducedMotion = useReducedMotion();
  const appState = useMotionAppState();
  const cameraActive = appState === 'active' || appState === 'unknown';
  const previousCameraActive = useRef(cameraActive);
  const cameraRef = useRef<CameraView | null>(null);
  const cameraReadyRef = useRef(false);
  const [cameraReady, setCameraReady] = useState(false);
  const permissionRequested = useRef(false);
  const permissionPending = useRef<number | null>(null);
  const permissionGeneration = useRef(0);
  const initialGalleryPending = useRef(initialGallery);
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [zoom, setZoom] = useState(0);
  const zoomRef = useRef(0);
  const [captured, setCaptured] = useState<CapturedPhoto | null>(null);
  const selectedPhoto = useRef<CapturedPhoto | null>(null);
  const [lastThumb, setLastThumb] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>(null);
  const [autofocus, setAutofocus] = useState<'off' | 'on'>('off');
  // Gallery first opens must not ask for camera permission, even after a
  // successful photo pick; only a return to the camera requests it.
  const [galleryFirst, setGalleryFirst] = useState(initialGallery);
  // Native ready/error events refer to one mounted view. A callback
  // queued before a flip or foreground restart must not update the
  // replacement camera, even when it faces the same direction again.
  const previewing = captured !== null;
  const cameraInstance = useMemo(() => ({ visible, cameraActive, facing, previewing, galleryFirst, granted: permission?.granted }),
    [visible, cameraActive, facing, previewing, galleryFirst, permission?.granted]);
  const cameraBindingRef = useRef<typeof cameraInstance | null>(null);
  const bindCamera = useCallback((camera: CameraView | null) => {
    if (!camera && cameraBindingRef.current !== cameraInstance) return;
    cameraBindingRef.current = camera ? cameraInstance : null;
    cameraRef.current = camera;
    cameraReadyRef.current = false;
    if (camera) setCameraReady(false);
  }, [cameraInstance]);
  const focusScale = useStableAnimatedValue(1.35);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinchDistance = useRef<number | null>(null);
  const pinchZoom = useRef(0);
  const zoomFrame = useRef<number | null>(null);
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
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;

  const resetPreviewTransform = (animated = true) => {
    previewScaleValue.current = 1;
    previewTranslateValue.current = { x: 0, y: 0 };
    setPreviewZoomed(false);
    setPreviewPinching(false);
    previewScale.stopAnimation();
    previewTranslateX.stopAnimation();
    previewTranslateY.stopAnimation();
    if (!animated || reducedMotionRef.current) {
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

  const stopCameraMotion = () => {
    if (focusTimer.current) {
      clearTimeout(focusTimer.current);
      focusTimer.current = null;
    }
    if (zoomFrame.current !== null) {
      cancelAnimationFrame(zoomFrame.current);
      zoomFrame.current = null;
    }
    focusScale.stopAnimation();
    previewScale.stopAnimation();
    previewTranslateX.stopAnimation();
    previewTranslateY.stopAnimation();
    pinchDistance.current = null;
    previewPinchDistance.current = null;
    previewLastTap.current = 0;
  };

  useEffect(() => {
    if (!visible) {
      session.close();
      selectedPhoto.current = null;
      setCaptured(null);
      setLastThumb(null);
      setBusy(false);
      setPreparing(false);
      return;
    }
    session.open();
    permissionRequested.current = false;
    permissionPending.current = null;
    initialGalleryPending.current = initialGallery;
    selectedPhoto.current = null;
    setCaptured(null);
    setLastThumb(null);
    setBusy(false);
    setPreparing(false);
    resetPreviewTransform(false);
    setError('');
    setFocusPoint(null);
    setAutofocus('off');
    setGalleryFirst(initialGallery);
    return () => {
      session.close();
      selectedPhoto.current = null;
      permissionGeneration.current += 1;
      permissionPending.current = null;
      stopCameraMotion();
    };
    // Each modal presentation has its own camera/picker session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, session]);

  useEffect(() => {
    if (!visible || !cameraActive || captured || galleryFirst) {
      if (focusTimer.current) {
        clearTimeout(focusTimer.current);
        focusTimer.current = null;
      }
      if (zoomFrame.current !== null) {
        cancelAnimationFrame(zoomFrame.current);
        zoomFrame.current = null;
      }
      focusScale.stopAnimation();
      setFocusPoint(null);
      setAutofocus('off');
    }
  }, [visible, cameraActive, captured, galleryFirst, focusScale]);

  useEffect(() => {
    const wasActive = previousCameraActive.current;
    previousCameraActive.current = cameraActive;
    if (!visible) return;
    if (!cameraActive && session.interruptCapture()) {
      setBusy(false);
      setPreparing(false);
    }
    if (!wasActive && cameraActive && !galleryFirst && !captured && permissionPending.current === null) {
      // useCameraPermissions fetches once on mount. Settings changes require
      // a silent refresh, not a second permission prompt.
      void refreshPermission().catch(() => undefined);
    }
  }, [cameraActive, captured, galleryFirst, refreshPermission, session, visible]);

  const requestCameraAccess = useCallback(async () => {
    if (!session.isOpen() || permissionPending.current !== null || session.busy()) return;
    const generation = ++permissionGeneration.current;
    permissionPending.current = generation;
    try {
      await requestPermission();
    } catch {
      if (session.isOpen() && permissionGeneration.current === generation) {
        setError('Could not request camera access. You can use Settings or choose a photo.');
      }
    } finally {
      if (permissionPending.current === generation) permissionPending.current = null;
    }
  }, [requestPermission, session]);

  useEffect(() => {
    if (visible && cameraActive && !captured && !galleryFirst && !busy
      && permission && !permission.granted && permission.canAskAgain && !permissionRequested.current) {
      permissionRequested.current = true;
      void requestCameraAccess();
    }
  }, [visible, cameraActive, captured, galleryFirst, busy, permission, requestCameraAccess]);

  const tapFocus = (x: number, y: number) => {
    // Expo Camera has no focus point API. Autofocus is iOS only and
    // refocuses once. Android keeps continuous autofocus, so no fake
    // focus ring is shown there.
    if (Platform.OS !== 'ios' || !session.isOpen() || !cameraReadyRef.current || session.busy()) return;
    setFocusPoint({ x, y });
    setAutofocus('on');
    focusScale.stopAnimation();
    focusScale.setValue(1.35);
    if (reducedMotionRef.current) focusScale.setValue(1);
    else Animated.spring(focusScale, { toValue: 1, speed: 18, bounciness: 4, useNativeDriver: true }).start();
    void hapticTabSelect();
    if (focusTimer.current) clearTimeout(focusTimer.current);
    const timer = setTimeout(() => {
      if (focusTimer.current !== timer) return;
      focusTimer.current = null;
      setFocusPoint(null);
      setAutofocus('off');
    }, 2600);
    focusTimer.current = timer;
  };

  const viewfinderResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => session.isOpen() && !session.busy(),
    onMoveShouldSetPanResponder: event => session.isOpen() && !session.busy() && event.nativeEvent.touches.length === 2,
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
      if (!session.isOpen() || session.busy()) return;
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
      zoomRef.current = Math.max(0, Math.min(0.85, next));
      if (zoomFrame.current === null) {
        const frame = requestAnimationFrame(() => {
          if (zoomFrame.current !== frame) return;
          zoomFrame.current = null;
          if (session.isOpen() && cameraRef.current) setZoom(zoomRef.current);
        });
        zoomFrame.current = frame;
      }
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
        const wasZoomed = previewScaleValue.current > 1.01;
        previewScaleValue.current = next;
        previewScale.setValue(next);
        if (wasZoomed !== (next > 1.01)) setPreviewZoomed(next > 1.01);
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
    if (permissionPending.current !== null) return;
    const token = session.begin('gallery');
    if (token === null) return;
    initialGalleryPending.current = false;
    let webPickerOpen = false;
    void hapticButtonPress();
    setBusy(true);
    setError('');
    const finish = () => {
      if (session.finish(token)) {
        setBusy(false);
        setPreparing(false);
      }
    };
    const acceptPhoto = (base64: string, width?: number, height?: number) => {
      if (!session.isCurrent(token)) return;
      const photo = makeCapturedPhoto(base64, width, height);
      selectedPhoto.current = photo;
      setLastThumb(photo.uri);
      resetPreviewTransform(false);
      setCaptured(photo);
    };
    try {
      if (Platform.OS === 'web') {
        const doc = (globalThis as { document?: Document }).document;
        if (!doc) { setError('Gallery is not available here. Use the camera instead.'); return; }
        const input = doc.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.onchange = () => {
          if (!session.isCurrent(token)) return;
          const file = input.files?.[0];
          if (!file) { finish(); return; }
          void (async () => {
            setPreparing(true);
            try {
              const dataUri = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result));
                reader.onerror = () => reject(new Error('Could not read that photo.'));
                reader.readAsDataURL(file);
              });
              if (!session.isCurrent(token)) return;
              const base64 = await preparePhotoBase64(dataUri);
              acceptPhoto(base64);
            } catch (e) {
              if (session.isCurrent(token)) setError(e instanceof Error ? e.message : 'Could not read that photo.');
            } finally { finish(); }
          })();
        };
        input.oncancel = finish;
        webPickerOpen = true;
        try { input.click(); }
        catch (e) { webPickerOpen = false; throw e; }
        return;
      }
      const picked = await openFoodGallery({
        platform: Platform.OS,
        isCurrent: () => session.isCurrent(token),
        requestPermission: () => ImagePicker.requestMediaLibraryPermissionsAsync(),
        launch: () => ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          allowsMultipleSelection: false,
          quality: 0.9,
          exif: true,
          preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
        }),
      });
      if (!session.isCurrent(token) || picked.status === 'stale') return;
      if (picked.status === 'denied') {
        setError('Photo access is off. Allow it in system settings or use the camera.');
        return;
      }
      const asset = picked.result.canceled ? undefined : picked.result.assets[0];
      if (!asset) return;
      setPreparing(true);
      const base64 = await preparePhotoBase64(asset.uri, asset.width, asset.height, undefined, asset.exif);
      acceptPhoto(base64, asset.width, asset.height);
    } catch (e) {
      if (session.isCurrent(token)) setError(e instanceof Error ? e.message : 'Could not open that photo.');
    } finally { if (!webPickerOpen) finish(); }
  };

  const capture = async () => {
    if (!cameraReadyRef.current || !cameraRef.current || !cameraActive) return;
    const token = session.begin('capture');
    if (token === null) return;
    const camera = cameraRef.current;
    const canPublish = () => session.isCurrent(token) && cameraRef.current === camera
      && (AppState.currentState === 'active' || AppState.currentState === 'unknown' || AppState.currentState == null);
    void hapticStrongSelection();
    setBusy(true);
    setPreparing(true);
    setError('');
    try {
      const photo = await camera.takePictureAsync({ quality: 0.85, exif: true });
      if (!canPublish()) return;
      if (!photo?.uri) throw new Error('Unable to capture photo. Try again.');
      const base64 = await preparePhotoBase64(photo.uri, photo.width, photo.height, undefined, photo.exif);
      if (!canPublish()) return;
      const next = makeCapturedPhoto(base64, photo.width, photo.height);
      selectedPhoto.current = next;
      setLastThumb(next.uri);
      resetPreviewTransform(false);
      setCaptured(next);
    } catch (e) {
      if (canPublish()) setError(e instanceof Error ? e.message : 'Unable to capture photo. Try again.');
    } finally {
      if (session.finish(token)) {
        setBusy(false);
        setPreparing(false);
      }
    }
  };

  const analyze = () => {
    if (!captured || selectedPhoto.current !== captured) return;
    const token = session.begin('analyze');
    if (token === null) return;
    setBusy(true);
    Keyboard.dismiss();
    void hapticStrongSelection();
    try { onAnalyze(captured.base64, captured.dataUri); }
    catch {
      if (session.finish(token)) {
        setBusy(false);
        setError('Could not start analysis. Please try again.');
      }
    }
  };

  const retake = () => {
    if (session.busy()) return;
    void hapticTabSelect();
    Keyboard.dismiss();
    selectedPhoto.current = null;
    setCaptured(null);
    resetPreviewTransform(false);
    setError('');
  };

  const close = () => {
    if (!session.isOpen()) return;
    session.close();
    permissionGeneration.current += 1;
    permissionPending.current = null;
    stopCameraMotion();
    selectedPhoto.current = null;
    Keyboard.dismiss();
    void hapticTabSelect();
    setCaptured(null);
    setLastThumb(null);
    setBusy(false);
    setPreparing(false);
    resetPreviewTransform(false);
    onClose();
  };

  const darkPreview = C.bg !== '#FFFFFF';
  // Live viewfinder stays black regardless of the app's theme; the
  // preview title inherits the light/dark screen behind it.
  const chip = (
    <View style={{ flexShrink: 1, maxWidth: '66%', minWidth: 0, alignItems: 'center', paddingHorizontal: 10, paddingVertical: 8 }}>
      <Text numberOfLines={1} style={{ color: captured && !darkPreview ? '#000000' : '#FFFFFF', fontSize: 15, fontWeight: '600', textAlign: 'center' }}>{chipLabel}</Text>
    </View>
  );

  const permissionScreen = (
    <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top + 10, paddingBottom: insets.bottom + 18, paddingHorizontal: 26 }}>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel="Close camera" onPress={close}
        style={{ width: 46, height: 46, borderRadius: 999, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center' }}>
        <X size={24} color={C.text} />
      </FeedbackPressable>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
        <View style={{ width: 88, height: 88, borderRadius: 24, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center' }}>
          <Camera size={43} color={C.text} strokeWidth={1.8} />
        </View>
        <Text style={{ color: C.text, fontSize: 25, fontWeight: '700', letterSpacing: -0.55, textAlign: 'center' }}>Camera access is off</Text>
        <Text style={{ color: C.muted, fontSize: 15, lineHeight: 22, fontWeight: '600', textAlign: 'center', maxWidth: 280 }}>
          Allow camera access to take a photo of your meal.
        </Text>
        {!!error && <Text accessibilityRole="alert" style={{ color: C.red, fontSize: 13, fontWeight: '700', textAlign: 'center' }}>{error}</Text>}
        <View style={{ width: '100%', gap: 12, marginTop: 10 }}>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel={permission?.canAskAgain ? 'Allow camera' : 'Open Settings'} disabled={busy}
            onPress={() => {
              void hapticButtonPress();
              if (permission?.canAskAgain) void requestCameraAccess();
              else void Linking.openSettings().catch(() => { if (session.isOpen()) setError('Settings could not open. Allow camera access in system settings.'); });
            }}
            style={{ minHeight: 50, borderRadius: 18, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.bg, fontSize: 16, fontWeight: '700' }}>{permission?.canAskAgain ? 'Allow camera' : 'Open Settings'}</Text>
          </FeedbackPressable>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Choose from gallery" accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={() => void pickGallery()}
            style={{ minHeight: 50, borderRadius: 18, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>Choose from gallery</Text>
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
        <View style={{ width: 88, height: 88, borderRadius: 24, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center' }}>
          <Images size={43} color={C.text} strokeWidth={1.8} />
        </View>
        <Text style={{ color: C.text, fontSize: 25, fontWeight: '700', letterSpacing: -0.55, textAlign: 'center' }}>Choose a food photo</Text>
        {busy && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><ActivityIndicator color={C.text} /><Text accessibilityLiveRegion="polite" style={{ color: C.muted, fontSize: 13 }}>{preparing ? 'Preparing photo…' : 'Opening gallery…'}</Text></View>}
        {!!error && <Text accessibilityRole="alert" style={{ color: C.red, fontSize: 13, fontWeight: '700', textAlign: 'center' }}>{error}</Text>}
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Choose from gallery" accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={() => void pickGallery()}
          style={{ width: '100%', minHeight: 50, borderRadius: 18, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: C.bg, fontSize: 16, fontWeight: '700' }}>Choose from gallery</Text>
        </FeedbackPressable>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Use camera instead" disabled={busy}
          onPress={() => {
            if (!session.isOpen() || session.busy()) return;
            initialGalleryPending.current = false;
            setError('');
            setGalleryFirst(false);
          }}
          style={{ width: '100%', minHeight: 50, borderRadius: 18, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>Use camera instead</Text>
        </FeedbackPressable>
      </View>
      <Text style={{ color: C.muted, fontSize: 13, fontWeight: '800', textAlign: 'center' }}>{chipLabel}</Text>
    </View>
  );

  const previewAspect = captured?.width && captured?.height
    && Number.isFinite(captured.width) && Number.isFinite(captured.height)
    && captured.width > 0 && captured.height > 0 ? captured.width / captured.height : 3 / 4;
  const previewPhotoWidth = previewStage.width > 0 && previewStage.height > 0
    ? Math.min(previewStage.width, previewStage.height * previewAspect)
    : undefined;
  const previewPhotoHeight = previewPhotoWidth ? previewPhotoWidth / previewAspect : undefined;
  const capturePreview = captured && (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: darkPreview ? '#000000' : '#FFFFFF' }} behavior={chatKeyboardBehavior(Platform.OS)}>
      {/* One contained photo is sufficient. A second full-screen
          blurred bitmap consumed memory/compositing work without helping
          inspect the food or improving the actual scanner input. */}
      <View style={{ paddingTop: insets.top + 10, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel={galleryFirst ? 'Choose another photo' : 'Retake photo'}
          accessibilityState={{ busy, disabled: busy }} disabled={busy}
          onPress={galleryFirst ? () => void pickGallery() : retake}
          style={{ minHeight: 44, borderRadius: 999, backgroundColor: darkPreview ? 'rgba(0,0,0,0.72)' : 'rgba(255,255,255,0.92)', borderColor: darkPreview ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.14)', borderWidth: 1, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: darkPreview ? '#FFFFFF' : '#000000', fontSize: 15, fontWeight: '800' }}>{galleryFirst ? 'Choose another' : 'Retake'}</Text>
        </FeedbackPressable>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Use photo" accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={analyze}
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
        style={{ flex: 1, minHeight: 0, marginHorizontal: 14, marginVertical: 8, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}
        {...previewResponder.panHandlers}>
        <Animated.View style={{
          width: previewPhotoWidth ?? '100%',
          height: previewPhotoHeight,
          maxWidth: '100%',
          maxHeight: '100%',
          aspectRatio: previewAspect,
          borderRadius: 18,
          borderColor: darkPreview ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.10)',
          borderWidth: StyleSheet.hairlineWidth,
          overflow: 'hidden',
          backgroundColor: '#000000',
          transform: [
            { translateX: previewTranslateX },
            { translateY: previewTranslateY },
            { scale: previewScale },
          ],
        }}>
          <Image fadeDuration={0} source={{ uri: captured.uri }} resizeMode="contain" resizeMethod="scale" style={{ width: '100%', height: '100%' }} />
        </Animated.View>
        <View pointerEvents="none" style={{ position: 'absolute', bottom: 14, alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.82)', borderColor: 'rgba(255,255,255,0.38)', borderWidth: 1, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 }}>
          <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>
            {previewPinching ? 'Pinch to inspect' : previewZoomed ? 'Double tap to reset' : 'Whole photo · No crop'}
          </Text>
        </View>
      </View>
      <View style={{ backgroundColor: darkPreview ? '#000000' : '#FFFFFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 18, paddingTop: 10, paddingBottom: insets.bottom + 12, gap: 10 }}>
        <View style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 999, backgroundColor: darkPreview ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.22)' }} />
        {showHint && <>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <Text style={{ color: darkPreview ? '#FFFFFF' : '#000000', fontSize: 18, fontWeight: '700', letterSpacing: -0.3 }}>Tell AI about this food</Text>
          <Text style={{ color: darkPreview ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.55)', fontSize: 13, fontWeight: '700' }}>Optional</Text>
        </View>
        <View style={{ backgroundColor: darkPreview ? '#1B1B1F' : '#F4F4F6', borderColor: darkPreview ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)', borderWidth: 1, borderRadius: 14, paddingHorizontal: 13, paddingTop: 10, paddingBottom: 8, gap: 4 }}>
          <TextInput accessibilityLabel="Optional AI food hint"
            placeholder="Example: 2 roti, 1 bowl dal, less oil"
            placeholderTextColor={darkPreview ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.45)'}
            value={hint}
            onChangeText={value => onHintChange(value.slice(0, 300))}
            multiline
            scrollEnabled
            maxLength={300}
            style={{ color: darkPreview ? '#FFFFFF' : '#000000', fontSize: 15, lineHeight: 21, minHeight: 44, maxHeight: 84, textAlignVertical: 'top', padding: 0 }} />
          <Text style={{ color: darkPreview ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.45)', fontSize: 12, fontWeight: '700', textAlign: 'right' }}>{hint.length}/300</Text>
        </View>
        </>}
        {!!error && <Text accessibilityRole="alert" style={{ color: darkPreview ? '#FF8A8A' : '#C62828', fontSize: 13, fontWeight: '700' }}>{error}</Text>}
        <FeedbackPressable accessibilityRole="button" accessibilityLabel={actionLabel} disabled={busy} onPress={analyze}
          style={{ minHeight: 50, borderRadius: 18, backgroundColor: darkPreview ? '#FFFFFF' : '#000000', alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
          <Text style={{ color: darkPreview ? '#000000' : '#FFFFFF', fontSize: 16, fontWeight: '700' }}>{actionLabel}</Text>
        </FeedbackPressable>
      </View>
    </KeyboardAvoidingView>
  );
  const cameraScreen = (
    <View style={{ flex: 1, backgroundColor: '#000000' }}>
      <View style={{ paddingTop: insets.top + 10, paddingBottom: 12, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#000000', zIndex: 3 }}>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Close camera" onPress={close}
          style={{ width: 46, height: 46, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}>
          <X size={25} color="#FFFFFF" />
        </FeedbackPressable>
        {chip}
        <FeedbackPressable accessibilityRole="button" accessibilityLabel={flash === 'off' ? 'Flash off' : 'Flash on'} accessibilityState={{ selected: flash !== 'off' }}
          disabled={busy} onPress={() => { if (session.busy()) return; void hapticTabSelect(); setFlash(current => current === 'off' ? 'on' : 'off'); }}
          style={{ width: 46, height: 46, borderRadius: 999, backgroundColor: flash === 'off' ? 'rgba(255,255,255,0.12)' : '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
          {flash === 'off' ? <ZapOff size={23} color="#FFFFFF" /> : <Zap size={23} color="#000000" fill="#000000" />}
        </FeedbackPressable>
      </View>
      <View style={{ flex: 1, overflow: 'hidden' }} {...viewfinderResponder.panHandlers}>
        {cameraActive && <CameraView key={facing} ref={bindCamera} style={{ flex: 1 }} facing={facing} flash={flash} zoom={zoom} autofocus={autofocus}
          onCameraReady={() => {
            if (!session.isOpen() || !cameraRef.current || cameraBindingRef.current !== cameraInstance) return;
            cameraReadyRef.current = true;
            setCameraReady(true);
          }}
          onMountError={() => {
            if (!session.isOpen() || cameraBindingRef.current !== cameraInstance) return;
            cameraReadyRef.current = false;
            setCameraReady(false);
            setError('Could not start the camera. Try flipping it or choose a photo.');
          }} />}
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
          <View style={{ backgroundColor: 'rgba(0,0,0,0.74)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            {preparing && <ActivityIndicator size="small" color="#FFFFFF" />}
            <Text accessibilityLiveRegion="polite" style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '600' }}>
              {preparing ? 'Preparing photo…' : !cameraReady && !error ? 'Starting camera…' : Platform.OS === 'ios' ? 'Tap to refocus · Pinch to zoom' : 'Pinch to zoom'}
            </Text>
          </View>
        </View>
      </View>
      <View style={{ backgroundColor: '#000000', paddingTop: 12, paddingBottom: insets.bottom + 12, paddingHorizontal: 24, gap: 12 }}>
        {!!error && <Text accessibilityRole="alert" style={{ color: '#FF8A8A', fontSize: 13, fontWeight: '700', textAlign: 'center' }}>{error}</Text>}
        <View style={{ alignSelf: 'center', flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 18, padding: 3 }}>
          {([['1x', 0], ['2x', 0.35]] as const).map(([label, value]) => {
            const selected = value === 0 ? zoom < 0.18 : zoom >= 0.18;
            return (
              <FeedbackPressable key={label} accessibilityRole="button" accessibilityLabel={'Zoom ' + label} accessibilityState={{ selected }}
                disabled={busy} onPress={() => {
                  if (session.busy()) return;
                  if (zoomFrame.current !== null) cancelAnimationFrame(zoomFrame.current);
                  zoomFrame.current = null;
                  zoomRef.current = value;
                  void hapticTabSelect();
                  setZoom(value);
                }}
                style={{ minWidth: 52, minHeight: 44, borderRadius: 15, backgroundColor: selected ? '#FFFFFF' : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: selected ? '#000000' : '#FFFFFF', fontSize: 14, fontWeight: '900' }}>{label}</Text>
              </FeedbackPressable>
            );
          })}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Choose from gallery" accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={() => void pickGallery()}
            style={{ width: 54, height: 54, borderRadius: 14, overflow: 'hidden', borderColor: 'rgba(255,255,255,0.30)', borderWidth: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}>
            {lastThumb
              ? <Image fadeDuration={0} source={{ uri: lastThumb }} resizeMode="cover" resizeMethod="resize" style={{ width: '100%', height: '100%' }} />
              : <Images size={26} color="#FFFFFF" />}
          </FeedbackPressable>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Take photo" accessibilityState={{ busy, disabled: busy || !cameraReady }} disabled={busy || !cameraReady} onPress={() => void capture()}
            style={{ width: 76, height: 76, borderRadius: 999, borderColor: '#FFFFFF', borderWidth: 4, alignItems: 'center', justifyContent: 'center', opacity: busy || !cameraReady ? 0.55 : 1 }}>
            <View style={{ width: 62, height: 62, borderRadius: 999, backgroundColor: '#FFFFFF' }} />
          </FeedbackPressable>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Flip camera"
            disabled={busy}
            onPress={() => {
              if (session.busy()) return;
              cameraReadyRef.current = false;
              setCameraReady(false);
              setFocusPoint(null);
              setAutofocus('off');
              setError('');
              if (focusTimer.current) clearTimeout(focusTimer.current);
              focusTimer.current = null;
              if (zoomFrame.current !== null) cancelAnimationFrame(zoomFrame.current);
              zoomFrame.current = null;
              zoomRef.current = 0;
              setZoom(0);
              void hapticTabSelect();
              setFacing(current => current === 'back' ? 'front' : 'back');
            }}
            style={{ width: 54, height: 54, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}>
            <SwitchCamera size={27} color="#FFFFFF" />
          </FeedbackPressable>
        </View>
      </View>
    </View>
  );

  return (
    <Modal visible={visible} animationType={reducedMotion ? 'none' : 'slide'} presentationStyle="fullScreen" onRequestClose={close}
      onShow={() => {
        if (Platform.OS !== 'web' && initialGalleryPending.current) {
          initialGalleryPending.current = false;
          void pickGallery();
        }
      }}>
      {visible && (captured ? capturePreview : galleryFirst ? galleryScreen : permission === null ? <View style={{ flex: 1, backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#FFFFFF', fontWeight: '800' }}>Checking camera permission</Text></View> : permission.granted ? cameraScreen : permissionScreen)}
    </Modal>
  );
}
