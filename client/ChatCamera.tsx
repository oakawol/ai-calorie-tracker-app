import { useStableAnimatedValue } from './useStableAnimatedValue';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
} from 'react-native';
import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType, type FlashMode } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { VideoView, useVideoPlayer } from 'expo-video';
import Camera from 'lucide-react-native/icons/camera';
import ImageIcon from 'lucide-react-native/icons/image';
import RotateCcw from 'lucide-react-native/icons/rotate-ccw';
import Send from 'lucide-react-native/icons/send';
import Sun from 'lucide-react-native/icons/sun';
import SwitchCamera from 'lucide-react-native/icons/switch-camera';
import X from 'lucide-react-native/icons/x';
import Zap from 'lucide-react-native/icons/zap';
import ZapOff from 'lucide-react-native/icons/zap-off';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hapticButtonPress, hapticStrongSelection, hapticTabSelect } from '../src/utils/haptics';
import { orientedPhotoDisplayUri } from '../src/services/preparePhoto';
import { FeedbackPressable } from './Motion';
import { chatKeyboardBehavior } from '../shared/chatKeyboard';
import { localDate } from '../shared/dates';
import { classifyRoomMediaFile, ROOM_MEDIA_LIMITS } from '../shared/roomMediaFormats';
import { roomImageMimeType } from '../shared/roomImage';
import { withSystemPicker } from '../shared/systemPicker';
import { createChatMediaSession } from './chatMediaSession';
import { useMotionAppState } from './motionEnvironment';

export type ChatCameraMediaMeta = {
  width?: number;
  height?: number;
  fileSize?: number;
  fileName?: string;
};

export type ChatCameraPhotoResult = ChatCameraMediaMeta & {
  uri: string;
  mimeType: string;
  caption: string;
  createdAt?: string;
};

export type ChatCameraVideoResult = ChatCameraMediaMeta & {
  uri: string;
  mimeType: string;
  durationMs: number;
  caption: string;
};

export type ChatCameraColors = {
  accent?: string;
  onAccent?: string;
  surface?: string;
  text?: string;
};

export type ChatCameraProps = {
  visible: boolean;
  initialCaption?: string;
  roomName?: string;
  onClose: () => void;
  onPhoto: (result: ChatCameraPhotoResult) => void;
  onVideo: (result: ChatCameraVideoResult) => void;
  onText?: (text: string) => void;
  onPhotos?: (results: ChatCameraPhotoResult[]) => void;
  colors?: ChatCameraColors;
};

type Mode = 'photo' | 'video';
type CaptureMode = 'normal' | 'create' | 'boomerang' | 'layout' | 'handsfree';
type TimerSeconds = 0 | 3 | 10;
type Preview =
  | ({ kind: 'photo'; uri: string; displayUri?: string; mimeType: string; createdAt?: string } & ChatCameraMediaMeta)
  | ({ kind: 'video'; uri: string; mimeType: string; durationMs: number } & ChatCameraMediaMeta)
  | { kind: 'text'; text: string; background: string }
  | { kind: 'layout'; photos: ({ uri: string; displayUri?: string; mimeType: string; createdAt?: string } & ChatCameraMediaMeta)[] };

const FLASH_ORDER: FlashMode[] = ['off', 'on', 'auto'];
const TIMER_ORDER: TimerSeconds[] = [0, 3, 10];
const MAX_VIDEO_SECONDS = 60;

export function photoDateFromExif(exif: Record<string, unknown> | null | undefined): string | undefined {
  if (!exif) return undefined;
  for (const key of ['DateTimeOriginal', 'CreateDate', 'DateTimeDigitized', 'DateTime', 'datetimeoriginal', 'createdate']) {
    const value = exif[key];
    if (typeof value !== 'string') continue;
    const match = value.match(/^(\d{4})[:\/-](\d{2})[:\/-](\d{2})/);
    if (!match) continue;
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    return `${match[1]}-${match[2]}-${match[3]}`;
  }
  return undefined;
}

async function galleryAssetCreationDate(asset: ImagePicker.ImagePickerAsset): Promise<string | undefined> {
  if (asset.assetId) {
    try {
      const mediaLibrary = await import('expo-media-library').catch(() => null) as unknown as {
        getAssetInfoAsync?: (assetId: string) => Promise<{ creationTime?: number }>;
      } | null;
      const info = mediaLibrary?.getAssetInfoAsync
        ? await mediaLibrary.getAssetInfoAsync(asset.assetId).catch(() => null)
        : null;
      const creationTime = info?.creationTime;
      if (creationTime && Number.isFinite(creationTime) && creationTime > 0) {
        const millis = creationTime < 100000000000 ? creationTime * 1000 : creationTime;
        return localDate(new Date(millis));
      }
    } catch {
      return photoDateFromExif(asset.exif as Record<string, unknown> | null | undefined);
    }
  }
  return photoDateFromExif(asset.exif as Record<string, unknown> | null | undefined);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function videoMimeType(uri: string): string {
  const clean = uri.split('?')[0]?.toLowerCase() ?? '';
  if (clean.endsWith('.mov')) return 'video/quicktime';
  if (clean.endsWith('.webm')) return 'video/webm';
  if (clean.endsWith('.m4v')) return 'video/x-m4v';
  if (clean.endsWith('.mkv')) return 'video/x-matroska';
  if (clean.endsWith('.avi')) return 'video/x-msvideo';
  if (clean.endsWith('.3gp') || clean.endsWith('.3gpp')) return 'video/3gpp';
  return 'video/mp4';
}

const MAX_GALLERY_VIDEO_MS = 10 * 60 * 1000;

function cleanDimension(value: number | null | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : undefined;
}

function cleanFileSize(value: number | null | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : undefined;
}

// The extension must match the real mime type. A HEIC original named
// camera.jpg makes later format checks read the wrong format, while
// the original base name is worth keeping when the gallery gave one.
export function correctChatCameraFileName(
  fileName: string | null | undefined,
  extension: string,
  fallbackBase: string,
): string {
  const raw = String(fileName || '').split(/[\\/]/).pop()?.trim() || '';
  const base = raw.replace(/\.[^.]+$/, '').trim() || fallbackBase;
  return `${base}.${extension}`;
}

export function chatCameraPhotoProblem(meta: {
  mimeType: string;
  width?: number;
  height?: number;
  fileSize?: number;
}): string | null {
  const format = classifyRoomMediaFile(meta.mimeType, null);
  if (!format || format.kind !== 'image') {
    return 'This photo format is not supported. Please choose another photo.';
  }
  if (meta.fileSize !== undefined && meta.fileSize > ROOM_MEDIA_LIMITS.image) {
    return 'This photo is larger than 25 MB. Please choose a smaller photo.';
  }
  const width = cleanDimension(meta.width);
  const height = cleanDimension(meta.height);
  if ((width && width > 20000) || (height && height > 20000)
    || (width && height && width * height > 100000000)) {
    return 'This photo is too large to preview safely. Please choose another photo.';
  }
  return null;
}

export function chatCameraVideoProblem(meta: {
  mimeType: string;
  durationMs: number;
  fileSize?: number;
}): string | null {
  const format = classifyRoomMediaFile(meta.mimeType, null);
  if (!format || format.kind !== 'video') {
    return 'This video format is not supported. Please choose another video.';
  }
  if (meta.fileSize !== undefined && meta.fileSize > ROOM_MEDIA_LIMITS.video) {
    return 'This video is larger than 500 MB. Please send a smaller video.';
  }
  if (meta.durationMs > MAX_GALLERY_VIDEO_MS) {
    return 'This video is longer than 10 minutes. Please send a shorter video.';
  }
  return null;
}

async function localFileSize(uri: string): Promise<number | undefined> {
  try {
    const fileSystem = await import('expo-file-system') as unknown as {
      File?: new (uri: string) => { exists?: boolean; size?: number | null };
    };
    if (!fileSystem.File) return undefined;
    const file = new fileSystem.File(uri);
    return file.exists === false ? undefined : cleanFileSize(file.size);
  } catch {
    return undefined;
  }
}

function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function TopControl({
  label,
  active,
  disabled,
  onPress,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <FeedbackPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      disabled={disabled}
      hitSlop={6}
      onPress={() => {
        void hapticTabSelect();
        onPress();
      }}
      style={({ pressed }) => [styles.topControl, disabled && styles.dimmed, pressed && styles.pressed]}
    >
      {children}
    </FeedbackPressable>
  );
}

function CapturedVideo({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = true;
    instance.play();
  });
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls />;
}

/**
 * Chat camera with the familiar phone camera layout.
 * Captured media stays untouched until the user confirms it in preview.
 */
export function ChatCamera({ visible, initialCaption = '', roomName = 'room', onClose, onPhoto, onVideo, onText, onPhotos, colors }: ChatCameraProps) {
  const insets = useSafeAreaInsets();
  void colors;

  const [cameraPermission, requestCameraPermission, refreshCameraPermission] = useCameraPermissions();
  const appState = useMotionAppState();
  const cameraActive = appState !== 'background';
  const previousCameraActive = useRef(cameraActive);
  const [micPermission, requestMicPermission] = useMicrophonePermissions();

  const cameraRef = useRef<CameraView | null>(null);
  const recordingCameraRef = useRef<CameraView | null>(null);
  const cameraReadyRef = useRef(false);
  const [session] = useState(() => createChatMediaSession(visible));
  const countdownCancelRef = useRef(false);
  const recordingRef = useRef(false);
  const recordStartRef = useRef(0);
  const returnToPhotoAfterRecordRef = useRef(false);
  const suppressVideoRef = useRef(false);
  const pinchStartDistanceRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef(0);
  const zoomRafRef = useRef<number | null>(null);
  const pendingZoomRef = useRef<number | null>(null);
  const exposureRafRef = useRef<number | null>(null);
  const pendingExposureRef = useRef<number | null>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shutterFlash = useStableAnimatedValue(0);
  const shutterScale = useStableAnimatedValue(1);
  const focusScale = useStableAnimatedValue(1.35);

  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [timerSeconds, setTimerSeconds] = useState<TimerSeconds>(0);
  const [mode, setMode] = useState<Mode>('photo');
  const [layoutPhotos, setLayoutPhotos] = useState<({ uri: string; mimeType: string; createdAt?: string } & ChatCameraMediaMeta)[]>([]);
  const longVideoRef = useRef(false);
  const pendingLongVideoRef = useRef(false);
  const sendingPreviewRef = useRef(false);
  const [sendingPreview, setSendingPreview] = useState(false);
  const [zoom, setZoom] = useState(0.02);
  const [availableLenses, setAvailableLenses] = useState<string[]>([]);
  const [selectedLens, setSelectedLens] = useState<string | undefined>(undefined);
  const [cameraReady, setCameraReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [caption, setCaption] = useState(initialCaption);
  const [lastCaptureUri, setLastCaptureUri] = useState<string | null>(null);
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>(null);
  const [exposure, setExposure] = useState(0);
  const [autofocus, setAutofocus] = useState<'off' | 'on'>('off');

  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const selectedLensRef = useRef(selectedLens);
  selectedLensRef.current = selectedLens;

  // Keep the actual recording camera through ref detachment on unmount.
  const stopRecordingForExit = useCallback(() => {
    suppressVideoRef.current = true;
    const camera = recordingCameraRef.current;
    recordingCameraRef.current = null;
    recordingRef.current = false;
    try { camera?.stopRecording(); } catch { /* camera already stopped */ }
  }, []);

  const cancelGestureRafs = useCallback(() => {
    if (zoomRafRef.current !== null) {
      cancelAnimationFrame(zoomRafRef.current);
      zoomRafRef.current = null;
    }
    pendingZoomRef.current = null;
    if (exposureRafRef.current !== null) {
      cancelAnimationFrame(exposureRafRef.current);
      exposureRafRef.current = null;
    }
    pendingExposureRef.current = null;
  }, []);

  const resetCameraMotion = useCallback(() => {
    if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
    focusTimerRef.current = null;
    cancelGestureRafs();
    shutterFlash.stopAnimation();
    shutterScale.stopAnimation();
    focusScale.stopAnimation();
  }, [cancelGestureRafs, focusScale, shutterFlash, shutterScale]);

  useLayoutEffect(() => {
    if (!visible) {
      session.close();
      cameraReadyRef.current = false;
      setCameraReady(false);
      setCountdown(null);
      setPreview(null);
      setBusy(false);
      setRecording(false);
      return;
    }
    session.open();
    countdownCancelRef.current = false;
    suppressVideoRef.current = false;
    returnToPhotoAfterRecordRef.current = false;
    sendingPreviewRef.current = false;
    setSendingPreview(false);
    setCaption(initialCaption);
    setPreview(null);
    setMessage(null);
    setFocusPoint(null);
    setExposure(0);
    return () => {
      session.close();
      countdownCancelRef.current = true;
      cameraReadyRef.current = false;
      longVideoRef.current = false;
      pendingLongVideoRef.current = false;
      stopRecordingForExit();
      resetCameraMotion();
    };
    // Caption belongs to one open camera session; changing a parent draft
    // while a camera is already open must not discard the captured preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, session, resetCameraMotion, stopRecordingForExit]);

  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => {
      const next = Math.floor((Date.now() - recordStartRef.current) / 1000);
      setRecordSeconds(current => current === next ? current : next);
    }, 250);
    return () => clearInterval(id);
  }, [recording]);

  const safeClose = useCallback(() => {
    try {
      onClose();
    } catch {
      // A parent close handler must never crash the camera.
    }
  }, [onClose]);

  const handleClose = useCallback(() => {
    if (!session.isOpen()) return;
    // Native stopRecording can be slow or fail to settle. Invalidate before
    // closing so late permission/capture/metadata callbacks cannot reopen it.
    session.close();
    void hapticButtonPress();
    countdownCancelRef.current = true;
    longVideoRef.current = false;
    pendingLongVideoRef.current = false;
    stopRecordingForExit();
    resetCameraMotion();
    setCountdown(null);
    setBusy(false);
    setRecording(false);
    safeClose();
  }, [resetCameraMotion, safeClose, session, stopRecordingForExit]);

  const askCameraPermission = useCallback(async () => {
    const token = session.begin();
    if (token === null) return;
    try {
      const result = await withSystemPicker(() => requestCameraPermission());
      if (session.isCurrent(token)) setMessage(result.granted ? null : 'Allow camera permission to take photos and videos.');
    } catch {
      if (session.isCurrent(token)) setMessage('The permission button got stuck. Please try again.');
    } finally { session.finish(token); }
  }, [requestCameraPermission, session]);

  useEffect(() => {
    const wasActive = previousCameraActive.current;
    previousCameraActive.current = cameraActive;
    if (!cameraActive) {
      cameraReadyRef.current = false;
      setCameraReady(false);
      pendingLongVideoRef.current = false;
      if (visible && recordingRef.current) {
        countdownCancelRef.current = true;
        longVideoRef.current = false;
        stopRecordingForExit();
        setCountdown(null);
        setRecording(false);
        setBusy(false);
      }
      return;
    }
    // SDK permission hooks read once on mount. Returning from Settings
    // must silently refresh, never prompt again or race a native picker.
    if (!visible || wasActive || !cameraActive || !session.isOpen() || session.busy()) return;
    const token = session.begin();
    if (token === null) return;
    void refreshCameraPermission().then(result => {
      if (session.isCurrent(token) && result.granted) setMessage(null);
    }).catch(() => undefined).finally(() => { session.finish(token); });
  }, [cameraActive, refreshCameraPermission, session, stopRecordingForExit, visible]);

  const openCameraSettings = useCallback(async () => {
    if (!session.isOpen() || session.busy()) return;
    const generation = session.generation();
    try {
      await Linking.openSettings();
    } catch {
      if (session.isOpen() && session.generation() === generation) setMessage('Settings could not open. Allow camera access in system settings.');
    }
  }, [session]);

  const pulseShutter = useCallback(() => {
    shutterFlash.setValue(0.82);
    Animated.timing(shutterFlash, { toValue: 0, duration: 180, useNativeDriver: true }).start();
    Animated.sequence([
      Animated.timing(shutterScale, { toValue: 0.9, duration: 70, useNativeDriver: true }),
      Animated.spring(shutterScale, { toValue: 1, speed: 24, bounciness: 5, useNativeDriver: true }),
    ]).start();
  }, [shutterFlash, shutterScale]);

  const showFocus = useCallback((x: number, y: number) => {
    // Expo Camera has no focus point API. Autofocus is iOS only.
    // Android keeps continuous autofocus with no fake focus ring.
    if (Platform.OS !== 'ios' || !session.isOpen() || !cameraReadyRef.current) return;
    setFocusPoint({ x, y });
    setExposure(0);
    setAutofocus('on');
    focusScale.setValue(1.35);
    Animated.spring(focusScale, { toValue: 1, speed: 18, bounciness: 4, useNativeDriver: true }).start();
    void hapticTabSelect();
    if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
    focusTimerRef.current = setTimeout(() => {
      setFocusPoint(null);
      setAutofocus('off');
    }, 2600);
  }, [focusScale, session]);

  const chooseMode = useCallback((next: Mode) => {
    if (session.busy() || recordingRef.current || mode === next) return;
    void hapticTabSelect();
    cameraReadyRef.current = false;
    setMode(next);
    setCameraReady(false);
  }, [mode, session]);

  const viewfinderResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dx) > 8 || Math.abs(gesture.dy) > 8,
        onPanResponderGrant: (event: GestureResponderEvent) => {
          const touches = event.nativeEvent.touches;
          if (touches.length === 2) {
            const first = touches[0];
            const second = touches[1];
            if (first && second) {
              pinchStartDistanceRef.current = Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY);
              pinchStartZoomRef.current = zoomRef.current;
            }
          }
        },
        onPanResponderMove: (event: GestureResponderEvent) => {
          const touches = event.nativeEvent.touches;
          if (touches.length !== 2 || !pinchStartDistanceRef.current) return;
          const first = touches[0];
          const second = touches[1];
          if (!first || !second) return;
          const distance = Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY);
          const next = Math.min(0.72, Math.max(0, pinchStartZoomRef.current + (distance / pinchStartDistanceRef.current - 1) * 0.28));
          zoomRef.current = next;
          pendingZoomRef.current = next;
          if (zoomRafRef.current === null) {
            zoomRafRef.current = requestAnimationFrame(() => {
              zoomRafRef.current = null;
              const value = pendingZoomRef.current;
              pendingZoomRef.current = null;
              if (value !== null) setZoom(value);
            });
          }
          if (selectedLensRef.current !== undefined) setSelectedLens(undefined);
        },
        onPanResponderRelease: (event: GestureResponderEvent, gesture) => {
          const wasPinching = pinchStartDistanceRef.current !== null;
          pinchStartDistanceRef.current = null;
          if (zoomRafRef.current !== null) {
            cancelAnimationFrame(zoomRafRef.current);
            zoomRafRef.current = null;
          }
          const pendingZoom = pendingZoomRef.current;
          pendingZoomRef.current = null;
          if (pendingZoom !== null) setZoom(pendingZoom);
          if (wasPinching) return;
          if (Math.abs(gesture.dx) > 72 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4) {
            chooseMode(gesture.dx < 0 ? 'video' : 'photo');
            return;
          }
          if (Math.abs(gesture.dx) < 10 && Math.abs(gesture.dy) < 10) {
            showFocus(event.nativeEvent.locationX, event.nativeEvent.locationY);
          }
        },
        onPanResponderTerminate: () => {
          pinchStartDistanceRef.current = null;
          if (zoomRafRef.current !== null) {
            cancelAnimationFrame(zoomRafRef.current);
            zoomRafRef.current = null;
          }
          const pendingZoom = pendingZoomRef.current;
          pendingZoomRef.current = null;
          if (pendingZoom !== null) setZoom(pendingZoom);
        },
      }),
    [chooseMode, showFocus],
  );

  const exposureResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderMove: (_event, gesture) => {
          const next = Math.min(1, Math.max(-1, -gesture.dy / 110));
          pendingExposureRef.current = next;
          if (exposureRafRef.current === null) {
            exposureRafRef.current = requestAnimationFrame(() => {
              exposureRafRef.current = null;
              const value = pendingExposureRef.current;
              pendingExposureRef.current = null;
              if (value !== null) setExposure(value);
            });
          }
          if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
          focusTimerRef.current = setTimeout(() => {
            setFocusPoint(null);
            setAutofocus('off');
          }, 2600);
        },
        onPanResponderRelease: () => {
          if (exposureRafRef.current !== null) {
            cancelAnimationFrame(exposureRafRef.current);
            exposureRafRef.current = null;
          }
          const pendingExposure = pendingExposureRef.current;
          pendingExposureRef.current = null;
          if (pendingExposure !== null) setExposure(pendingExposure);
        },
        onPanResponderTerminate: () => {
          if (exposureRafRef.current !== null) {
            cancelAnimationFrame(exposureRafRef.current);
            exposureRafRef.current = null;
          }
          const pendingExposure = pendingExposureRef.current;
          pendingExposureRef.current = null;
          if (pendingExposure !== null) setExposure(pendingExposure);
        },
      }),
    [],
  );

  const capturePhoto = useCallback(async () => {
    if (countdown !== null) {
      countdownCancelRef.current = true;
      setCountdown(null);
      return;
    }
    if (recordingRef.current || preview || !cameraReadyRef.current) return;
    const token = session.begin();
    if (token === null) return;
    setBusy(true);
    setMessage(null);
    try {
      if (timerSeconds > 0) {
        countdownCancelRef.current = false;
        for (let left = timerSeconds; left > 0; left -= 1) {
          if (countdownCancelRef.current || !session.isCurrent(token)) return;
          setCountdown(left);
          void hapticTabSelect();
          await sleep(1000);
        }
        if (countdownCancelRef.current || !session.isCurrent(token)) return;
        setCountdown(null);
      }
      if (!cameraRef.current || !cameraReadyRef.current) {
        setMessage('Camera is not ready yet. Please wait a moment.');
        return;
      }
      pulseShutter();
      void hapticStrongSelection();
      const photo = await cameraRef.current.takePictureAsync({ quality: 1, exif: true });
      if (!session.isCurrent(token)) return;
      if (!photo?.uri) {
        setMessage('Photo could not be taken. Press the shutter again.');
        return;
      }
      const mimeType = photo.format === 'png' ? 'image/png' : 'image/jpeg';
      const meta: ChatCameraMediaMeta = {
        width: cleanDimension(photo.width),
        height: cleanDimension(photo.height),
        fileSize: await localFileSize(photo.uri),
        fileName: correctChatCameraFileName(null, classifyRoomMediaFile(mimeType, null)?.extension || 'jpg', 'camera'),
      };
      if (!session.isCurrent(token)) return;
      const problem = chatCameraPhotoProblem({ mimeType, ...meta });
      if (problem) {
        setMessage(problem);
        return;
      }
      const displayUri = await orientedPhotoDisplayUri(photo.uri, { exif: photo.exif, maxSide: 2048, quality: 0.94 }).catch(() => photo.uri);
      if (!session.isCurrent(token)) return;
      setLastCaptureUri(displayUri);
      // Send the untouched original uri. displayUri is preview only.
      const captured = { uri: photo.uri, displayUri, mimeType, createdAt: localDate(), ...meta };
      if (false) {
        const next = [...layoutPhotos, captured].slice(0, 4);
        setLayoutPhotos(next);
        if (next.length === 4) setPreview({ kind: 'layout', photos: next });
        else setMessage(`${next.length} of 4 photos. Take ${4 - next.length} more.`);
      } else {
        setPreview({ kind: 'photo', ...captured });
      }
    } catch {
      if (session.isCurrent(token)) setMessage('Photo could not be taken. Press the shutter again.');
    } finally {
      if (session.finish(token)) {
        setCountdown(null);
        setBusy(false);
      }
    }
  }, [countdown, layoutPhotos, preview, pulseShutter, session, timerSeconds]);

  const stopVideo = useCallback(() => {
    void hapticStrongSelection();
    try {
      recordingCameraRef.current?.stopRecording();
    } catch {
      setMessage('Video got stuck while stopping. Press again.');
    }
  }, []);

  const startVideo = useCallback(async () => {
    if (recordingRef.current || preview || !cameraReadyRef.current) return;
    const token = session.begin();
    if (token === null) return;
    const fromLongHold = longVideoRef.current;
    setBusy(true);
    setMessage(null);
    try {
      let micGranted = !!micPermission?.granted;
      if (!micGranted) {
        try {
          const result = await withSystemPicker(() => requestMicPermission());
          if (!session.isCurrent(token)) return;
          micGranted = result.granted;
          if (micGranted) await sleep(80);
          else setMessage('Mic is off, so the video will have no sound.');
        } catch {
          if (session.isCurrent(token)) setMessage('Mic is off, so the video will have no sound.');
        }
      }
      if (!session.isCurrent(token) || (fromLongHold && !longVideoRef.current)) return;
      if (!cameraRef.current || !cameraReadyRef.current) {
        setMessage('Camera is not ready yet. Please wait a moment.');
        return;
      }
      suppressVideoRef.current = false;
      recordingRef.current = true;
      recordingCameraRef.current = cameraRef.current;
      recordStartRef.current = Date.now();
      setRecordSeconds(0);
      setRecording(true);
      void hapticStrongSelection();
      const video = await cameraRef.current.recordAsync({ maxDuration: MAX_VIDEO_SECONDS });
      const durationMs = Math.max(0, Date.now() - recordStartRef.current);
      if (suppressVideoRef.current || !session.isCurrent(token)) return;
      if (!video?.uri) {
        setMessage('Video could not be recorded. Please record again.');
        return;
      }
      const mimeType = videoMimeType(video.uri);
      const meta: ChatCameraMediaMeta = {
        fileSize: await localFileSize(video.uri),
        fileName: correctChatCameraFileName(null, classifyRoomMediaFile(mimeType, null)?.extension || 'mp4', 'video'),
      };
      if (!session.isCurrent(token)) return;
      const problem = chatCameraVideoProblem({ mimeType, durationMs, fileSize: meta.fileSize });
      if (problem) {
        setMessage(problem);
        return;
      }
      setLastCaptureUri(video.uri);
      setPreview({
        kind: 'video',
        uri: video.uri,
        mimeType,
        durationMs,
        ...meta,
      });
    } catch {
      if (!suppressVideoRef.current && session.isCurrent(token)) setMessage('Video could not be recorded. Please record again.');
    } finally {
      if (session.finish(token)) {
        recordingRef.current = false;
        recordingCameraRef.current = null;
        setRecording(false);
        setBusy(false);
        if (returnToPhotoAfterRecordRef.current) {
          returnToPhotoAfterRecordRef.current = false;
          cameraReadyRef.current = false;
          setCameraReady(false);
          setMode('photo');
        }
      }
    }
  }, [micPermission?.granted, preview, requestMicPermission, session]);

  const onShutter = useCallback(() => {
    if (mode === 'photo') void capturePhoto();
    else if (recordingRef.current) stopVideo();
    else void startVideo();
  }, [capturePhoto, mode, startVideo, stopVideo]);

  const cycleFlash = useCallback(() => {
    if (session.busy() && !recordingRef.current) return;
    setFlash((current) => FLASH_ORDER[(FLASH_ORDER.indexOf(current) + 1) % FLASH_ORDER.length] ?? 'off');
  }, [session]);


  const flipCamera = useCallback(() => {
    if (session.busy() || recordingRef.current) return;
    void hapticTabSelect();
    cameraReadyRef.current = false;
    setCameraReady(false);
    setSelectedLens(undefined);
    setFacing((current) => (current === 'back' ? 'front' : 'back'));
  }, [session]);


  const openGallery = useCallback(async () => {
    if (recordingRef.current) return;
    const token = session.begin();
    if (token === null) return;
    setBusy(true);
    void hapticButtonPress();
    try {
      const picked = await withSystemPicker(async () => {
        // Android's system picker grants selected-asset URI access without
        // broad gallery permission. Keep permission handling on other platforms.
        if (Platform.OS !== 'android') {
          const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!permission.granted) return null;
        }
        if (!session.isCurrent(token)) return null;
        return ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images', 'videos'],
          quality: 1,
          allowsEditing: false,
          allowsMultipleSelection: false,
          selectionLimit: 1,
          exif: true,
          // Current keeps the original file, for example HEIC stays HEIC
          // instead of becoming a converted copy with a wrong name.
          preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
        });
      });
      if (!session.isCurrent(token)) return;
      if (!picked) {
        setMessage('Allow gallery permission to choose a photo or video.');
        return;
      }
      const asset = picked.assets?.[0];
      if (picked.canceled || !asset) return;
      const isVideo = asset.type === 'video' || asset.type === 'pairedVideo';
      const fileSize = cleanFileSize(asset.fileSize) ?? await localFileSize(asset.uri);
      if (!session.isCurrent(token)) return;
      const dimensions: ChatCameraMediaMeta = {
        width: cleanDimension(asset.width),
        height: cleanDimension(asset.height),
        fileSize,
      };
      if (isVideo) {
        const format = classifyRoomMediaFile(asset.mimeType, asset.fileName || asset.uri);
        const mimeType = format?.kind === 'video' ? format.mimeType : videoMimeType(asset.uri);
        const durationMs = Math.max(0, Math.round(asset.duration ?? 0));
        const problem = chatCameraVideoProblem({ mimeType, durationMs, fileSize });
        if (problem) {
          setMessage(problem);
          return;
        }
        setLastCaptureUri(asset.uri);
        setPreview({
          kind: 'video',
          uri: asset.uri,
          mimeType,
          durationMs,
          ...dimensions,
          fileName: correctChatCameraFileName(asset.fileName, format?.extension || classifyRoomMediaFile(mimeType, null)?.extension || 'mp4', 'video'),
        });
      } else {
        const mimeType = roomImageMimeType(asset.mimeType, asset.fileName || asset.uri);
        if (!mimeType) {
          setMessage('This photo format is not supported. Please choose another photo.');
          return;
        }
        const problem = chatCameraPhotoProblem({ mimeType, ...dimensions });
        if (problem) {
          setMessage(problem);
          return;
        }
        const displayUri = await orientedPhotoDisplayUri(asset.uri, { exif: asset.exif, maxSide: 2048, quality: 0.94 }).catch(() => asset.uri);
        if (!session.isCurrent(token)) return;
        const createdAt = await galleryAssetCreationDate(asset);
        if (!session.isCurrent(token)) return;
        setLastCaptureUri(displayUri);
        setPreview({
          kind: 'photo',
          uri: asset.uri,
          displayUri,
          mimeType,
          ...dimensions,
          fileName: correctChatCameraFileName(asset.fileName, classifyRoomMediaFile(mimeType, null)?.extension || 'jpg', 'photo'),
          ...(createdAt ? { createdAt } : {}),
        });
      }
    } catch {
      if (session.isCurrent(token)) setMessage('Gallery got stuck while opening. Please try again.');
    } finally { if (session.finish(token)) setBusy(false); }
  }, [session]);

  const sendPreview = useCallback(() => {
    if (!session.isOpen() || !preview || sendingPreviewRef.current) return;
    sendingPreviewRef.current = true;
    setSendingPreview(true);
    void hapticStrongSelection();
    try {
      if (preview.kind === 'text') {
        if (onText) onText(preview.text);
        else onPhoto({ uri: '', mimeType: 'image/jpeg', caption: preview.text });
      } else if (preview.kind === 'layout') {
        const results = preview.photos.map((photo, index) => {
          const { displayUri: _displayUri, ...original } = photo;
          return { ...original, caption: index === 0 ? caption.trim() : '' };
        });
        if (onPhotos) onPhotos(results);
        else results.forEach(onPhoto);
      } else if (preview.kind === 'photo') {
        onPhoto({
          uri: preview.uri,
          mimeType: preview.mimeType,
          caption: caption.trim(),
          width: preview.width,
          height: preview.height,
          fileSize: preview.fileSize,
          fileName: preview.fileName,
          ...(preview.createdAt ? { createdAt: preview.createdAt } : {}),
        });
      } else {
        onVideo({
          uri: preview.uri,
          mimeType: preview.mimeType,
          durationMs: preview.durationMs,
          caption: caption.trim(),
          width: preview.width,
          height: preview.height,
          fileSize: preview.fileSize,
          fileName: preview.fileName,
        });
      }
    } catch {
      sendingPreviewRef.current = false;
      setSendingPreview(false);
      setMessage('Media got stuck while sending. Please try again.');
    }
  }, [caption, onPhoto, onPhotos, onText, onVideo, preview, session]);

  const flashLabel = flash === 'on' ? 'Flash on' : flash === 'auto' ? 'Flash auto' : 'Flash off';
  const exposureOverlay = exposure === 0
    ? null
    : {
        backgroundColor: exposure > 0 ? '#FFFFFF' : '#000000',
        opacity: Math.abs(exposure) * 0.16,
      };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={handleClose}>
      <View style={styles.root}>
        {!cameraPermission ? (
          <View style={[styles.centerCard, { paddingTop: insets.top + 24 }]}>
            <ActivityIndicator color="#FFFFFF" />
            <Text style={styles.centerTitle}>Camera</Text>
          </View>
        ) : !cameraPermission.granted ? (
          <View style={[styles.centerCard, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
            <View style={styles.permissionIcon}>
              <Camera size={34} color="#000000" />
            </View>
            <Text style={styles.centerTitle}>Camera permission needed</Text>
            <Text style={styles.centerSub}>Turn on the camera to take photos and videos.</Text>
            {cameraPermission.canAskAgain ? (
              <FeedbackPressable
                accessibilityRole="button"
                accessibilityLabel="Allow camera permission"
                onPress={() => void askCameraPermission()}
                style={({ pressed }) => [styles.permissionButton, pressed && styles.pressed]}
              >
                <Text style={styles.permissionButtonText}>Allow permission</Text>
              </FeedbackPressable>
            ) : (
              <>
                <Text style={styles.centerSub}>Turn on the camera in Settings, then come back.</Text>
                <FeedbackPressable accessibilityRole="button" accessibilityLabel="Open Settings"
                  onPress={() => void openCameraSettings()}
                  style={({ pressed }) => [styles.permissionButton, pressed && styles.pressed]}>
                  <Text style={styles.permissionButtonText}>Open Settings</Text>
                </FeedbackPressable>
              </>
            )}
            {message ? <Text style={styles.centerMessage}>{message}</Text> : null}
            <FeedbackPressable
              accessibilityRole="button"
              accessibilityLabel="Close camera"
              onPress={handleClose}
              style={({ pressed }) => [styles.closeTextButton, pressed && styles.pressed]}
            >
              <Text style={styles.closeText}>Close</Text>
            </FeedbackPressable>
          </View>
        ) : preview ? (
          <KeyboardAvoidingView
            style={styles.root}
            behavior={chatKeyboardBehavior(Platform.OS)}
          >
            <View style={[styles.previewMedia, { marginTop: insets.top + 8 }]}>
              {preview.kind === 'photo' ? (
                <Image fadeDuration={0} source={{ uri: preview.displayUri ?? preview.uri }} style={StyleSheet.absoluteFill} resizeMode="contain" />
              ) : preview.kind === 'video' ? (
                <CapturedVideo uri={preview.uri} />
              ) : preview.kind === 'text' ? (
                <View style={[StyleSheet.absoluteFill, styles.createCanvas, { backgroundColor: preview.background }]}>
                  <Text style={styles.createPreviewText}>{preview.text}</Text>
                </View>
              ) : (
                <View style={styles.layoutGrid}>
                  {preview.photos.map((photo) => <Image fadeDuration={0} key={photo.uri} source={{ uri: photo.displayUri ?? photo.uri }} style={styles.layoutCell} resizeMode="cover" />)}
                </View>
              )}
              <View style={[styles.previewTop, { paddingTop: 14 }]}>
                <FeedbackPressable
                  accessibilityRole="button"
                  accessibilityLabel="Retake"
                  onPress={() => {
                    void hapticButtonPress();
                    setPreview(null);
                    if (preview.kind === 'layout') setLayoutPhotos([]);
                    cameraReadyRef.current = false;
                    setCameraReady(false);
                  }}
                  style={({ pressed }) => [styles.retakeButton, pressed && styles.pressed]}
                >
                  <RotateCcw size={18} color="#FFFFFF" />
                  <Text style={styles.retakeText}>Retake</Text>
                </FeedbackPressable>
                <FeedbackPressable
                  accessibilityRole="button"
                  accessibilityLabel="Close camera"
                  onPress={handleClose}
                  style={({ pressed }) => [styles.topControl, pressed && styles.pressed]}
                >
                  <X size={21} color="#FFFFFF" />
                </FeedbackPressable>
              </View>
            </View>
            <View style={[styles.captionBar, { paddingBottom: insets.bottom + 14 }]}>
              {message ? <Text style={styles.previewMessage}>{message}</Text> : null}
              <View style={styles.captionRow}>
                <TextInput
                  accessibilityLabel="Caption"
                  value={caption}
                  onChangeText={setCaption}
                  placeholder="Caption"
                  placeholderTextColor="rgba(255,255,255,0.55)"
                  selectionColor="#FFFFFF"
                  multiline
                  maxLength={2000}
                  style={styles.captionInput}
                />
                <FeedbackPressable
                  accessibilityRole="button"
                  accessibilityLabel="Send media"
                  disabled={sendingPreview}
                  onPress={sendPreview}
                  style={({ pressed }) => [styles.sendButton, sendingPreview && styles.dimmed, pressed && styles.pressed]}
                >
                  <Send size={21} color="#000000" />
                </FeedbackPressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        ) : (
          <>
            <View style={[styles.viewfinder, { marginTop: insets.top + 8 }]}>
              {visible && cameraActive && <CameraView
                key={`${facing}:${mode}`}
                ref={cameraRef}
                style={StyleSheet.absoluteFill}
                facing={facing}
                flash={flash}
                autofocus={autofocus}
                zoom={zoom}
                selectedLens={selectedLens}
                mode={mode === 'video' ? 'video' : 'picture'}
                mute={!micPermission?.granted}
                enableTorch={(mode === 'video') && flash === 'on'}
                videoQuality="1080p"
                videoStabilizationMode="auto"
                onAvailableLensesChanged={(event) => setAvailableLenses(event.lenses)}
                onCameraReady={() => {
                  if (!session.isOpen() || !cameraRef.current) return;
                  cameraReadyRef.current = true;
                  setCameraReady(true);
                  if (pendingLongVideoRef.current) {
                    pendingLongVideoRef.current = false;
                    if (longVideoRef.current && !recordingRef.current) {
                      void startVideo();
                    }
                  }
                }}
                onMountError={() => {
                  if (!session.isOpen()) return;
                  cameraReadyRef.current = false;
                  setCameraReady(false);
                  pendingLongVideoRef.current = false;
                  setMessage('Camera got stuck while opening. Close it and open it again.');
                }}
              />}
              <View style={StyleSheet.absoluteFill} {...viewfinderResponder.panHandlers} />
              {exposureOverlay ? (
                <View pointerEvents="none" style={[StyleSheet.absoluteFill, exposureOverlay]} />
              ) : null}
              <Animated.View pointerEvents="none" style={[styles.shutterFlash, { opacity: shutterFlash }]} />

              <View style={styles.messageStrip}><Text numberOfLines={1} style={styles.messageStripText}>Message <Text style={styles.messageStripName}>{roomName}</Text></Text></View>
              <View style={[styles.topBar, { paddingTop: 58 }]}>
                <View style={{ width: 44 }} />
                <TopControl label={flashLabel} active={flash !== 'off'} onPress={cycleFlash}>
                  {flash === 'off' ? <ZapOff size={30} color="#FFFFFF" /> : <Zap size={30} color="#FFFFFF" />}
                  {flash === 'auto' ? <Text style={styles.topTinyLabel}>A</Text> : null}
                </TopControl>
                <TopControl label="Close camera" onPress={handleClose}><X size={34} color="#FFFFFF" /></TopControl>
              </View>
              {recording ? (
                <View pointerEvents="none" style={[styles.recordBadgeWrap, { top: 108 }]}>
                  <View style={styles.recordBadge}>
                    <View style={[styles.recordDot, { opacity: recordSeconds % 2 === 0 ? 1 : 0.35 }]} />
                    <Text style={styles.recordText}>{formatClock(recordSeconds)}</Text>
                  </View>
                </View>
              ) : null}

              {countdown !== null ? (
                <View pointerEvents="none" style={styles.countdownWrap}>
                  <Text style={styles.countdownText}>{countdown}</Text>
                </View>
              ) : null}

              {focusPoint ? (
                <Animated.View
                  pointerEvents="box-none"
                  style={[
                    styles.focusWrap,
                    {
                      left: focusPoint.x - 42,
                      top: focusPoint.y - 42,
                      transform: [{ scale: focusScale }],
                    },
                  ]}
                >
                  <View pointerEvents="none" style={styles.focusSquare} />
                  <View style={styles.exposureControl} {...exposureResponder.panHandlers}>
                    <Sun size={15} color="#FFFFFF" />
                    <View pointerEvents="none" style={styles.exposureTrack}>
                      <View
                        style={[
                          styles.exposureThumb,
                          { bottom: `${((exposure + 1) / 2) * 100}%` },
                        ]}
                      />
                    </View>
                  </View>
                </Animated.View>
              ) : null}
            </View>

            <View style={[styles.bottomPanel, { paddingBottom: insets.bottom + 16 }]}>
              {message ? (
                <FeedbackPressable
                  accessibilityRole="button"
                  accessibilityLabel="Dismiss message"
                  onPress={() => setMessage(null)}
                  style={styles.messageBar}
                >
                  <Text style={styles.messageText}>{message}</Text>
                  <X size={15} color="#FFFFFF" />
                </FeedbackPressable>
              ) : null}

              <View style={styles.shutterRow}>
                <FeedbackPressable
                  accessibilityRole="button"
                  accessibilityLabel="Open gallery"
                  accessibilityState={{ disabled: recording || busy }}
                  disabled={recording || busy}
                  onPress={() => void openGallery()}
                  style={({ pressed }) => [styles.galleryButton, (recording || busy) && styles.dimmed, pressed && styles.pressed]}
                >
                  {lastCaptureUri ? (
                    <Image fadeDuration={0} source={{ uri: lastCaptureUri }} style={styles.galleryThumb} resizeMode="cover" />
                  ) : (
                    <ImageIcon size={23} color="#FFFFFF" />
                  )}
                </FeedbackPressable>

                <Animated.View style={{ transform: [{ scale: shutterScale }] }}>
                  <FeedbackPressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      mode === 'photo'
                        ? countdown !== null ? 'Stop timer' : 'Take photo'
                        : recording ? 'Stop video' : 'Record video'
                    }
                    accessibilityState={{ disabled: !cameraReady && !recording && !longVideoRef.current }}
                    disabled={!cameraReady && !recording && !longVideoRef.current}
                    onPress={onShutter}
                    onLongPress={() => {
                      if (!session.busy() && !recordingRef.current && cameraReadyRef.current) {
                        longVideoRef.current = true;
                        if (mode === 'video') {
                          void startVideo();
                        } else {
                          pendingLongVideoRef.current = true;
                          cameraReadyRef.current = false;
                          setCameraReady(false);
                          setMode('video');
                        }
                      }
                    }}
                    onPressOut={() => {
                      if (longVideoRef.current) {
                        longVideoRef.current = false;
                        pendingLongVideoRef.current = false;
                        if (recordingRef.current) {
                          // Keep native CameraView in video mode until stop completes.
                          returnToPhotoAfterRecordRef.current = true;
                          stopVideo();
                        } else if (mode !== 'photo') {
                          cameraReadyRef.current = false;
                          setCameraReady(false);
                          setMode('photo');
                        } else {
                          // A release before the mode update commits leaves the already-ready photo view.
                          cameraReadyRef.current = true;
                          setCameraReady(true);
                          setMode('photo');
                        }
                      }
                    }}
                    delayLongPress={350}
                    style={({ pressed }) => [
                      styles.shutterOuter,
                      recording && styles.shutterOuterRecording,
                      !cameraReady && !recording && styles.dimmed,
                      pressed && styles.shutterPressed,
                    ]}
                  >
                    {recording ? (
                      <View style={styles.stopSquare} />
                    ) : (
                      <View style={[styles.shutterInner, mode === 'video' && styles.shutterInnerVideo]} />
                    )}
                  </FeedbackPressable>
                </Animated.View>

                <FeedbackPressable
                  accessibilityRole="button"
                  accessibilityLabel="Flip camera"
                  accessibilityState={{ disabled: recording || busy }}
                  disabled={recording || busy}
                  onPress={flipCamera}
                  style={({ pressed }) => [styles.flipButton, (recording || busy) && styles.dimmed, pressed && styles.pressed]}
                >
                  <SwitchCamera size={27} color="#FFFFFF" />
                </FeedbackPressable>
              </View>
            </View>
          </>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  viewfinder: { flex: 1, marginHorizontal: 10, borderRadius: 30, backgroundColor: '#000000', overflow: 'hidden' },
  topBar: { zIndex: 6,
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sideTools: { position: 'absolute', right: 14, top: 150, flexDirection: 'column', alignItems: 'center', gap: 12 },
  topControl: {
    minWidth: 40,
    height: 40,
    paddingHorizontal: 9,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    backgroundColor: 'transparent',
  },
  topTinyLabel: { color: '#FFFFFF', fontSize: 10, fontWeight: '900' },
  hdrText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900', letterSpacing: 0.4 },
  hdrTextActive: { color: '#FFFFFF' },
  gridLineV: { position: 'absolute', top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.42)' },
  gridLineH: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.42)' },
  shutterFlash: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#FFFFFF' },
  recordBadgeWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  recordBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.58)',
  },
  recordDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF3B30' },
  recordText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },
  countdownWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countdownText: {
    color: '#FFFFFF',
    fontSize: 112,
    fontWeight: '300',
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowOffset: { width: 0, height: 3 },
    textShadowRadius: 16,
  },
  focusWrap: { position: 'absolute', width: 84, height: 84 },
  focusSquare: {
    position: 'absolute',
    left: 6,
    top: 6,
    width: 72,
    height: 72,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    borderRadius: 18,
  },
  exposureControl: {
    position: 'absolute',
    right: -24,
    top: 0,
    width: 34,
    height: 84,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  exposureTrack: { width: 2, height: 52, borderRadius: 1, backgroundColor: 'rgba(255,214,10,0.45)' },
  exposureThumb: {
    position: 'absolute',
    left: -5,
    width: 12,
    height: 12,
    marginBottom: -6,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
  },
  bottomPanel: { backgroundColor: '#000000', paddingTop: 10, paddingHorizontal: 22, gap: 13 },
  messageBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.13)',
  },
  messageText: { flex: 1, color: '#FFFFFF', fontSize: 13, lineHeight: 18, fontWeight: '600' },
  zoomRow: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 7 },
  zoomButton: {
    minWidth: 38,
    height: 38,
    paddingHorizontal: 8,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  zoomButtonSelected: { backgroundColor: '#FFFFFF' },
  zoomText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  zoomTextSelected: { color: '#000000' },
  modeRow: { flexDirection: 'row', alignSelf: 'center', alignItems: 'center', gap: 30 },
  modeButton: { paddingHorizontal: 4, paddingVertical: 4 },
  modeText: { color: 'rgba(255,255,255,0.72)', fontSize: 13, fontWeight: '700', letterSpacing: 0.8 },
  modeTextSelected: { color: '#FFFFFF' },
  shutterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  galleryButton: {
    width: 48,
    height: 48,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.55)',
  },
  galleryThumb: { width: '100%', height: '100%' },
  shutterOuter: { marginTop: -54,
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  shutterOuterRecording: { borderColor: '#FFFFFF' },
  shutterInner: { width: 62, height: 62, borderRadius: 31, backgroundColor: '#FFFFFF' },
  shutterInnerVideo: { backgroundColor: '#FF3B30' },
  stopSquare: { width: 29, height: 29, borderRadius: 6, backgroundColor: '#FF3B30' },
  flipButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  previewMedia: { flex: 1, marginHorizontal: 10, marginTop: 8, borderRadius: 30, backgroundColor: '#000000', overflow: 'hidden' },
  previewTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  retakeButton: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(0,0,0,0.42)',
  },
  retakeText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  messageStrip: { position: 'absolute', top: 0, left: 0, right: 0, height: 46, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.28)', zIndex: 5 },
  messageStripText: { color: '#FFFFFF', fontSize: 17 },
  messageStripName: { fontWeight: '800' },
  leftModes: { position: 'absolute', left: 18, top: '34%', gap: 30, zIndex: 5 },
  leftMode: { flexDirection: 'row', alignItems: 'center', gap: 22, minHeight: 44 },
  leftModeText: { color: '#FFFFFF', fontSize: 17, fontWeight: '600', textShadowColor: 'rgba(0,0,0,0.45)', textShadowRadius: 6 },
  leftModeSelected: { textDecorationLine: 'underline', fontWeight: '900' },
  aaText: { color: '#FFFFFF', fontSize: 34, fontWeight: '500', width: 38, textAlign: 'center' },
  handsIcon: { width: 34, height: 34, borderRadius: 17, borderWidth: 2.5, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  createCanvas: { alignItems: 'center', justifyContent: 'center', padding: 34, zIndex: 4 },
  createInput: { color: '#FFFFFF', fontSize: 38, fontWeight: '800', textAlign: 'center', width: '100%', minHeight: 160 },
  createPreviewText: { color: '#FFFFFF', fontSize: 38, fontWeight: '800', textAlign: 'center' },
  createColors: { position: 'absolute', bottom: 118, flexDirection: 'row', gap: 12 },
  createColor: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: 'rgba(255,255,255,0.65)' },
  createColorSelected: { borderColor: '#FFFFFF', borderWidth: 4 },
  layoutGrid: { flex: 1, flexDirection: 'row', flexWrap: 'wrap' },
  layoutCell: { width: '50%', height: '50%' },
  layoutProgress: { position: 'absolute', right: 16, bottom: 118, flexDirection: 'row', gap: 6, zIndex: 5 },
  layoutThumb: { width: 42, height: 56, borderRadius: 8, borderWidth: 2, borderColor: '#FFFFFF' },
  captionBar: { backgroundColor: '#000000', paddingTop: 12, paddingHorizontal: 16, gap: 10 },
  previewMessage: { color: '#FFFFFF', fontSize: 13, fontWeight: '700', textAlign: 'center' },
  captionRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  captionInput: {
    flex: 1,
    minHeight: 48,
    maxHeight: 110,
    paddingHorizontal: 17,
    paddingVertical: 13,
    borderRadius: 24,
    color: '#FFFFFF',
    backgroundColor: 'rgba(255,255,255,0.14)',
    fontSize: 16,
  },
  sendButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  centerCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 34,
    gap: 14,
    backgroundColor: '#000000',
  },
  permissionIcon: {
    width: 82,
    height: 82,
    borderRadius: 41,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    marginBottom: 4,
  },
  centerTitle: { color: '#FFFFFF', fontSize: 24, fontWeight: '800', textAlign: 'center' },
  centerSub: { color: 'rgba(255,255,255,0.68)', fontSize: 14, lineHeight: 21, textAlign: 'center' },
  centerMessage: { color: '#FFFFFF', fontSize: 13, lineHeight: 19, textAlign: 'center', fontWeight: '700' },
  permissionButton: { paddingHorizontal: 28, paddingVertical: 15, borderRadius: 999, marginTop: 6, backgroundColor: '#FFFFFF' },
  permissionButtonText: { color: '#000000', fontSize: 15, fontWeight: '800' },
  closeTextButton: { paddingHorizontal: 28, paddingVertical: 13, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)' },
  closeText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  dimmed: { opacity: 0.38 },
  pressed: { opacity: 0.72 },
  shutterPressed: { transform: [{ scale: 0.96 }] },
});
