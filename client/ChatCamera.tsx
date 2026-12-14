import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
} from 'react-native';
import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType, type FlashMode } from 'expo-camera';
import { Camera, Grid3x3, Sparkles, SwitchCamera, Timer, Video, X, Zap, ZapOff } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CAMERA_FILTERS, filterById } from '../shared/cameraFilters';
import {
  FACE_LENSES, faceLensById, normalizeFace, smoothFaces,
  type FaceGeometry, type FaceLensSpec, type FaceLensTrack, type FaceTrackSample,
} from '../shared/faceLenses';
import { FaceLensOverlay, type FaceLensOverlayHandle } from './FaceLensOverlay';
import { loadFaceLensCamera, type FaceLensCameraHandle } from './FaceLensCamera';

export type ChatCameraPhotoResult = {
  uri: string;
  base64: string;
  mimeType: string;
  filterId: string;
  /** 0 to 1. How strongly the filter should be baked in. */
  intensity: number;
  /** Face lens id, 'none' when no lens was chosen. */
  lensId: string;
  /** Normalized face geometry at capture time, for the server bake. */
  lensSpec?: FaceLensSpec;
  /** Full frame transparent PNG of the lens art, base64. Server bakes it. */
  lensOverlayBase64?: string;
};

export type ChatCameraVideoResult = {
  uri: string;
  mimeType: string;
  durationMs: number;
  filterId: string;
  /** 0 to 1. How strongly the filter should be baked in on the server. */
  intensity: number;
  lensId: string;
  /** Timestamped normalized face geometry. Server moves the overlay. */
  lensTrack?: FaceLensTrack;
  /** Full frame transparent PNG of the lens art at record start, base64. */
  lensOverlayBase64?: string;
};

export type ChatCameraColors = {
  accent?: string;
  onAccent?: string;
  surface?: string;
  text?: string;
};

export type ChatCameraProps = {
  visible: boolean;
  onClose: () => void;
  onPhoto: (result: ChatCameraPhotoResult) => void;
  onVideo: (result: ChatCameraVideoResult) => void;
  colors?: ChatCameraColors;
};

type Mode = 'photo' | 'video';
type TimerSeconds = 0 | 3 | 10;

const FLASH_ORDER: FlashMode[] = ['off', 'on', 'auto'];
const TIMER_ORDER: TimerSeconds[] = [0, 3, 10];
const MAX_VIDEO_SECONDS = 60;
const CHIP_WIDTH = 72;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function videoMimeType(uri: string): string {
  const clean = uri.split('?')[0]?.toLowerCase() ?? '';
  if (clean.endsWith('.mov')) return 'video/quicktime';
  if (clean.endsWith('.webm')) return 'video/webm';
  if (clean.endsWith('.m4v')) return 'video/x-m4v';
  return 'video/mp4';
}

function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function TopChip({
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
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.topChip,
        active && styles.topChipActive,
        disabled && styles.dimmed,
        pressed && styles.pressed,
      ]}
    >
      {children}
      <Text style={styles.topChipLabel}>{label}</Text>
    </Pressable>
  );
}

function IntensitySlider({
  value,
  accent,
  textColor,
  onChange,
}: {
  value: number;
  accent: string;
  textColor: string;
  onChange: (next: number) => void;
}) {
  const widthRef = useRef(1);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event: GestureResponderEvent) => {
          onChangeRef.current(Math.min(1, Math.max(0, event.nativeEvent.locationX / widthRef.current)));
        },
        onPanResponderMove: (event: GestureResponderEvent) => {
          onChangeRef.current(Math.min(1, Math.max(0, event.nativeEvent.locationX / widthRef.current)));
        },
      }),
    [],
  );

  const percent = Math.round(value * 100);
  return (
    <View style={styles.sliderRow}>
      <Text style={[styles.sliderLabel, { color: textColor }]}>Intensity</Text>
      <View
        accessibilityRole="adjustable"
        accessibilityLabel="Filter intensity"
        accessibilityValue={{ min: 0, max: 100, now: percent, text: `${percent} percent` }}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'increment') onChange(Math.min(1, value + 0.05));
          if (event.nativeEvent.actionName === 'decrement') onChange(Math.max(0, value - 0.05));
        }}
        onLayout={(event) => {
          widthRef.current = Math.max(1, event.nativeEvent.layout.width);
        }}
        style={styles.sliderTrackTouch}
        {...responder.panHandlers}
      >
        <View pointerEvents="none" style={styles.sliderTrack}>
          <View style={[styles.sliderFill, { width: `${percent}%`, backgroundColor: accent }]} />
        </View>
        <View
          pointerEvents="none"
          style={[styles.sliderThumb, { left: `${percent}%`, backgroundColor: accent }]}
        />
      </View>
      <Text style={[styles.sliderValue, { color: textColor }]}>{percent}%</Text>
    </View>
  );
}

/**
 * Full screen chat camera. The live preview shows the filter as a tint wash
 * and any chosen face lens as an overlay anchored to ML Kit face landmarks.
 * The captured file itself is untouched here: the result carries filterId,
 * intensity, the lens overlay PNG and normalized face geometry, and the
 * server bakes filter plus lens into photo and video.
 *
 * Face lenses need VisionCamera native code. On binaries without it (an
 * older install receiving this over the air) face lens chips stay disabled
 * and the plain expo camera keeps working exactly as before.
 */
export function ChatCamera({ visible, onClose, onPhoto, onVideo, colors }: ChatCameraProps) {
  const insets = useSafeAreaInsets();
  const accent = colors?.accent ?? '#F5B841';
  const onAccent = colors?.onAccent ?? '#15100F';
  const surface = colors?.surface ?? '#171310';
  const textColor = colors?.text ?? '#FFF7EA';

  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();

  const cameraRef = useRef<CameraView>(null);
  const stripRef = useRef<ScrollView>(null);
  const countdownCancelRef = useRef(false);
  const recordingRef = useRef(false);
  const recordStartRef = useRef(0);
  const pendingCloseRef = useRef(false);
  const suppressVideoRef = useRef(false);

  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [grid, setGrid] = useState(false);
  const [timerSeconds, setTimerSeconds] = useState<TimerSeconds>(0);
  const [mode, setMode] = useState<Mode>('photo');
  const [filterIndex, setFilterIndex] = useState(0);
  const [lensIndex, setLensIndex] = useState(0);
  const [faces, setFaces] = useState<FaceGeometry[]>([]);
  const [previewSize, setPreviewSize] = useState<{ width: number; height: number } | null>(null);
  const [intensity, setIntensity] = useState(0.8);
  const [cameraReady, setCameraReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  const filter = CAMERA_FILTERS[filterIndex] ?? filterById('original');
  const lens = FACE_LENSES[lensIndex] ?? faceLensById('none');
  // Loaded lazily and cached. Null means this binary has no face tracking.
  const LensCamera = useMemo(() => (visible ? loadFaceLensCamera() : null), [visible]);
  const lensTracking = lens.kind === 'face' && lens.id !== 'none';
  const useLensCamera = lensTracking && LensCamera !== null && previewSize !== null;

  const filterRef = useRef(filter);
  const intensityRef = useRef(intensity);
  const lensRef = useRef(lens);
  const facesRef = useRef<FaceGeometry[]>([]);
  const facesAtRef = useRef(0);
  const previewSizeRef = useRef(previewSize);
  const overlayRef = useRef<FaceLensOverlayHandle | null>(null);
  const lensCameraHandleRef = useRef<FaceLensCameraHandle | null>(null);
  const trackSamplesRef = useRef<FaceTrackSample[]>([]);
  const trackTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const videoFinishRef = useRef<((filePath: string) => void) | null>(null);
  const useLensCameraRef = useRef(false);
  useEffect(() => {
    filterRef.current = filter;
    intensityRef.current = intensity;
    lensRef.current = lens;
    previewSizeRef.current = previewSize;
    useLensCameraRef.current = useLensCamera;
  }, [filter, intensity, lens, previewSize, useLensCamera]);

  const handleFaces = useCallback((next: FaceGeometry[]) => {
    facesAtRef.current = Date.now();
    const smoothed = smoothFaces(facesRef.current, next);
    facesRef.current = smoothed;
    setFaces(smoothed);
    setCameraReady(true);
  }, []);

  const pickLens = useCallback((index: number) => {
    const next = FACE_LENSES[index] ?? faceLensById('none');
    setLensIndex(index);
    setFaces([]);
    facesRef.current = [];
    if (next.kind === 'face' && next.id !== 'none') {
      // Selfie lenses make sense on the front camera.
      setFacing((current) => (current === 'back' ? 'front' : current));
      setCameraReady(false);
    }
  }, []);

  /** Normalized spec for the current faces, or undefined without a face. */
  const currentLensSpec = useCallback((): FaceLensSpec | undefined => {
    const size = previewSizeRef.current;
    const chosen = lensRef.current;
    if (chosen.id === 'none' || !size) return undefined;
    const fresh = Date.now() - facesAtRef.current < 1500 ? facesRef.current : [];
    if (chosen.kind === 'face' && fresh.length === 0) return undefined;
    return {
      lensId: chosen.id,
      mirrored: facing === 'front',
      faces: fresh.map((face) => normalizeFace(face, size.width, size.height)),
    };
  }, [facing]);

  /** Render the on-screen lens art to a PNG the server can composite. */
  const captureOverlayPng = useCallback((): Promise<string | undefined> => {
    if (lensRef.current.id === 'none' || !overlayRef.current) return Promise.resolve(undefined);
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(undefined), 900);
      try {
        overlayRef.current?.toDataURL((base64) => {
          clearTimeout(timer);
          resolve(base64 && base64.length > 100 ? base64 : undefined);
        });
      } catch {
        clearTimeout(timer);
        resolve(undefined);
      }
    });
  }, []);

  const stepFilter = useCallback((step: number) => {
    setFilterIndex((current) => (current + step + CAMERA_FILTERS.length) % CAMERA_FILTERS.length);
  }, []);

  const swipeResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dx) > 24 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dx <= -40) stepFilter(1);
          else if (gesture.dx >= 40) stepFilter(-1);
        },
      }),
    [stepFilter],
  );

  useEffect(() => {
    if (!visible) return;
    try {
      stripRef.current?.scrollTo({ x: Math.max(0, filterIndex * CHIP_WIDTH - CHIP_WIDTH), animated: true });
    } catch {
      // The strip is decoration. Never let it break the camera.
    }
  }, [filterIndex, visible]);

  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => {
      setRecordSeconds(Math.floor((Date.now() - recordStartRef.current) / 1000));
    }, 250);
    return () => clearInterval(id);
  }, [recording]);

  useEffect(() => {
    if (visible) return;
    countdownCancelRef.current = true;
    setCountdown(null);
    setCameraReady(false);
    if (recordingRef.current) {
      suppressVideoRef.current = true;
      try {
        if (useLensCameraRef.current) void lensCameraHandleRef.current?.stopVideo();
        else cameraRef.current?.stopRecording();
      } catch {
        // Already stopping or unmounted. Nothing to recover.
      }
    }
  }, [visible]);

  const safeClose = useCallback(() => {
    try {
      onClose();
    } catch {
      // A parent close handler must never crash the camera.
    }
  }, [onClose]);

  const handleClose = useCallback(() => {
    countdownCancelRef.current = true;
    setCountdown(null);
    if (recordingRef.current) {
      pendingCloseRef.current = true;
      try {
        if (useLensCameraRef.current) void lensCameraHandleRef.current?.stopVideo();
        else cameraRef.current?.stopRecording();
      } catch {
        pendingCloseRef.current = false;
        safeClose();
      }
      return;
    }
    safeClose();
  }, [safeClose]);

  const askCameraPermission = useCallback(async () => {
    try {
      const result = await requestCameraPermission();
      if (!result.granted) {
        setMessage('Camera abhi band hai. Permission milegi to photo mast banegi.');
      } else {
        setMessage(null);
      }
    } catch {
      setMessage('Permission wala button atak gaya. Ek baar phir try karo.');
    }
  }, [requestCameraPermission]);

  const capturePhoto = useCallback(async () => {
    if (countdown !== null) {
      countdownCancelRef.current = true;
      setCountdown(null);
      return;
    }
    if (busy || recordingRef.current) return;
    setBusy(true);
    setMessage(null);
    try {
      if (timerSeconds > 0) {
        countdownCancelRef.current = false;
        for (let left = timerSeconds; left > 0; left -= 1) {
          if (countdownCancelRef.current) return;
          setCountdown(left);
          await sleep(1000);
        }
        setCountdown(null);
        if (countdownCancelRef.current) return;
      }
      const lensSpec = currentLensSpec();
      const lensOverlayBase64 = lensSpec ? await captureOverlayPng() : undefined;
      let uri: string;
      let base64: string;
      let mimeType = 'image/jpeg';
      if (useLensCameraRef.current && lensCameraHandleRef.current) {
        const file = await lensCameraHandleRef.current.takePhoto(flash === 'screen' ? 'off' : flash);
        uri = file.filePath.startsWith('file://') ? file.filePath : `file://${file.filePath}`;
        const { File } = await import('expo-file-system');
        const bytes = new Uint8Array(await new File(uri).arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 32768) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
        }
        base64 = btoa(binary);
      } else {
        if (!cameraRef.current) {
          setMessage('Camera abhi taiyaar nahi hai. Ek pal ruko, phir try karo.');
          return;
        }
        const photo = await cameraRef.current.takePictureAsync({ quality: 0.7, base64: true });
        if (!photo?.uri || !photo.base64) {
          setMessage('Arre, photo nahi bana. Ek baar phir shutter dabao.');
          return;
        }
        uri = photo.uri;
        base64 = photo.base64;
        mimeType = photo.format === 'png' ? 'image/png' : 'image/jpeg';
      }
      try {
        onPhoto({
          uri,
          base64,
          mimeType,
          filterId: filterRef.current.id,
          intensity: intensityRef.current,
          lensId: lensRef.current.id,
          lensSpec,
          lensOverlayBase64,
        });
      } catch {
        setMessage('Photo ban gaya, par bhejne me atak gaya. Phir try karo.');
      }
    } catch {
      setMessage('Arre, photo nahi bana. Ek baar phir shutter dabao.');
    } finally {
      setCountdown(null);
      setBusy(false);
    }
  }, [busy, captureOverlayPng, countdown, currentLensSpec, flash, onPhoto, timerSeconds]);

  const stopVideo = useCallback(() => {
    try {
      if (useLensCameraRef.current && lensCameraHandleRef.current) {
        void lensCameraHandleRef.current.stopVideo();
      } else {
        cameraRef.current?.stopRecording();
      }
    } catch {
      setMessage('Video rukne me atak gaya. Ek baar phir dabao.');
    }
  }, []);

  const startVideo = useCallback(async () => {
    if (busy || recordingRef.current) return;
    setBusy(true);
    setMessage(null);
    try {
      if (!micPermission?.granted) {
        try {
          const result = await requestMicPermission();
          if (result.granted) {
            // Let the mute prop flip before recording starts.
            await sleep(80);
          } else {
            setMessage('Mic off hai, video bina awaaz banega.');
          }
        } catch {
          setMessage('Mic off hai, video bina awaaz banega.');
        }
      }
      const startedFilter = filterRef.current;
      const startedIntensity = intensityRef.current;
      const startedLens = lensRef.current;
      const startSpec = currentLensSpec();
      let lensOverlayBase64 = startSpec ? await captureOverlayPng() : undefined;
      suppressVideoRef.current = false;
      recordingRef.current = true;
      recordStartRef.current = Date.now();
      setRecordSeconds(0);
      setRecording(true);
      // Sample face geometry while recording so the server can move the
      // lens overlay with the face instead of freezing it in place.
      trackSamplesRef.current = [];
      if (startedLens.kind === 'face' && startedLens.id !== 'none') {
        const sample = () => {
          const size = previewSizeRef.current;
          if (!size || trackSamplesRef.current.length >= 600) return;
          const fresh = Date.now() - facesAtRef.current < 700 ? facesRef.current : [];
          // Face arrived after record start. Grab the overlay art now so
          // the bake still has something to composite.
          if (!lensOverlayBase64 && fresh.length > 0) {
            void captureOverlayPng().then((png) => { lensOverlayBase64 = png; });
          }
          trackSamplesRef.current.push({
            tMs: Date.now() - recordStartRef.current,
            faces: fresh.map((face) => normalizeFace(face, size.width, size.height)),
          });
        };
        sample();
        trackTimerRef.current = setInterval(sample, 200);
      }
      let videoUri: string | undefined;
      try {
        if (useLensCameraRef.current && lensCameraHandleRef.current) {
          videoUri = await new Promise<string>((resolve, reject) => {
            videoFinishRef.current = resolve;
            lensCameraHandleRef.current
              ?.startVideo(MAX_VIDEO_SECONDS, !!micPermission?.granted)
              .catch(reject);
          });
          if (!videoUri.startsWith('file://')) videoUri = `file://${videoUri}`;
        } else {
          if (!cameraRef.current) {
            setMessage('Camera abhi taiyaar nahi hai. Ek pal ruko, phir try karo.');
            return;
          }
          const video = await cameraRef.current.recordAsync({ maxDuration: MAX_VIDEO_SECONDS });
          videoUri = video?.uri;
        }
      } finally {
        if (trackTimerRef.current) {
          clearInterval(trackTimerRef.current);
          trackTimerRef.current = null;
        }
        videoFinishRef.current = null;
      }
      const durationMs = Math.max(0, Date.now() - recordStartRef.current);
      if (suppressVideoRef.current) return;
      if (!videoUri) {
        setMessage('Arre, video nahi bana. Ek baar phir record karo.');
        return;
      }
      const lensTrack: FaceLensTrack | undefined =
        startedLens.id !== 'none' && trackSamplesRef.current.length > 0
          ? { lensId: startedLens.id, mirrored: facing === 'front', samples: trackSamplesRef.current }
          : startSpec
            ? { lensId: startedLens.id, mirrored: startSpec.mirrored, samples: [{ tMs: 0, faces: startSpec.faces }] }
            : undefined;
      try {
        onVideo({
          uri: videoUri,
          mimeType: videoMimeType(videoUri),
          durationMs,
          filterId: startedFilter.id,
          intensity: startedIntensity,
          lensId: startedLens.id,
          lensTrack,
          lensOverlayBase64,
        });
      } catch {
        setMessage('Video ban gaya, par bhejne me atak gaya. Phir try karo.');
      }
    } catch {
      if (!suppressVideoRef.current) {
        setMessage('Arre, video nahi bana. Ek baar phir record karo.');
      }
    } finally {
      recordingRef.current = false;
      setRecording(false);
      setBusy(false);
      if (pendingCloseRef.current) {
        pendingCloseRef.current = false;
        safeClose();
      }
    }
  }, [busy, captureOverlayPng, currentLensSpec, facing, micPermission?.granted, onVideo, requestMicPermission, safeClose]);

  const onShutter = useCallback(() => {
    if (mode === 'photo') {
      void capturePhoto();
    } else if (recordingRef.current) {
      stopVideo();
    } else {
      void startVideo();
    }
  }, [capturePhoto, mode, startVideo, stopVideo]);

  const cycleFlash = useCallback(() => {
    setFlash((current) => FLASH_ORDER[(FLASH_ORDER.indexOf(current) + 1) % FLASH_ORDER.length] ?? 'off');
  }, []);

  const cycleTimer = useCallback(() => {
    setTimerSeconds((current) => TIMER_ORDER[(TIMER_ORDER.indexOf(current) + 1) % TIMER_ORDER.length] ?? 0);
  }, []);

  const flipCamera = useCallback(() => {
    if (recordingRef.current) return;
    setCameraReady(false);
    setFacing((current) => (current === 'back' ? 'front' : 'back'));
  }, []);

  const brightnessOverlay =
    filter.brightness > 1
      ? { backgroundColor: '#FFFFFF', opacity: (filter.brightness - 1) * 0.35 * intensity }
      : filter.brightness < 1
        ? { backgroundColor: '#000000', opacity: (1 - filter.brightness) * 0.5 * intensity }
        : null;

  const flashLabel = flash === 'on' ? 'Flash On' : flash === 'auto' ? 'Flash Auto' : 'Flash Off';
  const timerLabel = timerSeconds === 0 ? 'Timer Off' : `Timer ${timerSeconds}s`;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleClose}
    >
      <View style={[styles.root, { backgroundColor: '#000000' }]}>
        {!cameraPermission ? (
          <View style={[styles.centerCard, { paddingTop: insets.top + 24 }]}>
            <ActivityIndicator color={accent} />
            <Text style={styles.centerTitle}>Camera khul raha hai</Text>
            <Text style={styles.centerSub}>Bas ek pal.</Text>
          </View>
        ) : !cameraPermission.granted ? (
          <View style={[styles.centerCard, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
            <View style={[styles.permissionIcon, { backgroundColor: accent }]}>
              <Camera size={34} color={onAccent} />
            </View>
            <Text style={styles.centerTitle}>Camera permission chahiye</Text>
            <Text style={styles.centerSub}>
              Photo aur video ke liye camera on karna padega. Jo bhejoge wahi jayega, kuch chupke se nahi.
            </Text>
            {cameraPermission.canAskAgain ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Camera permission do"
                onPress={() => void askCameraPermission()}
                style={({ pressed }) => [styles.permissionButton, { backgroundColor: accent }, pressed && styles.pressed]}
              >
                <Text style={[styles.permissionButtonText, { color: onAccent }]}>Permission do</Text>
              </Pressable>
            ) : (
              <Text style={styles.centerSub}>Settings se camera on karo, phir wapas aao. Hum yahin milenge.</Text>
            )}
            {message ? <Text style={styles.centerMessage}>{message}</Text> : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Camera band karo"
              onPress={handleClose}
              style={({ pressed }) => [styles.closeTextButton, pressed && styles.pressed]}
            >
              <Text style={styles.closeText}>Band karo</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View
              style={styles.preview}
              onLayout={(event) => {
                const { width, height } = event.nativeEvent.layout;
                setPreviewSize((current) =>
                  current && Math.abs(current.width - width) < 1 && Math.abs(current.height - height) < 1
                    ? current
                    : { width, height },
                );
              }}
              {...swipeResponder.panHandlers}
            >
              {useLensCamera && LensCamera && previewSize ? (
                <LensCamera
                  facing={facing}
                  isActive={visible}
                  previewWidth={previewSize.width}
                  previewHeight={previewSize.height}
                  torch={mode === 'video' && flash === 'on'}
                  onFaces={handleFaces}
                  onReady={() => setCameraReady(true)}
                  onError={() => setMessage('Lens camera atak gaya. Lens band karke phir try karo.')}
                  onVideoFinished={(filePath) => videoFinishRef.current?.(filePath)}
                  handleRef={lensCameraHandleRef}
                />
              ) : (
                <CameraView
                  ref={cameraRef}
                  style={StyleSheet.absoluteFill}
                  facing={facing}
                  flash={flash}
                  mode={mode === 'video' ? 'video' : 'picture'}
                  mute={!micPermission?.granted}
                  enableTorch={mode === 'video' && flash === 'on'}
                  onCameraReady={() => setCameraReady(true)}
                  onMountError={() => setMessage('Camera khulne me atak gaya. Band karke phir kholo.')}
                />
              )}
              {previewSize && lens.id !== 'none' ? (
                <FaceLensOverlay
                  ref={overlayRef}
                  lensId={lens.id}
                  faces={lens.kind === 'face' ? faces : []}
                  width={previewSize.width}
                  height={previewSize.height}
                />
              ) : null}
              <View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: filter.tint, opacity: filter.tintOpacity * intensity },
                ]}
              />
              {brightnessOverlay ? (
                <View pointerEvents="none" style={[StyleSheet.absoluteFill, brightnessOverlay]} />
              ) : null}
              {grid ? (
                <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                  <View style={[styles.gridLineV, { left: '33.33%' }]} />
                  <View style={[styles.gridLineV, { left: '66.66%' }]} />
                  <View style={[styles.gridLineH, { top: '33.33%' }]} />
                  <View style={[styles.gridLineH, { top: '66.66%' }]} />
                </View>
              ) : null}

              <View style={[styles.topBar, { paddingTop: insets.top + 10 }]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Camera band karo"
                  onPress={handleClose}
                  style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
                >
                  <X size={22} color="#FFFFFF" />
                </Pressable>
                <View style={styles.topChips}>
                  <TopChip label={flashLabel} active={flash !== 'off'} onPress={cycleFlash}>
                    {flash === 'off' ? <ZapOff size={17} color="#FFFFFF" /> : <Zap size={17} color="#FFFFFF" />}
                  </TopChip>
                  <TopChip label="Grid" active={grid} onPress={() => setGrid((current) => !current)}>
                    <Grid3x3 size={17} color="#FFFFFF" />
                  </TopChip>
                  <TopChip label={timerLabel} active={timerSeconds !== 0} disabled={mode === 'video'} onPress={cycleTimer}>
                    <Timer size={17} color="#FFFFFF" />
                  </TopChip>
                </View>
              </View>

              {recording ? (
                <View pointerEvents="none" style={[styles.recordBadgeWrap, { top: insets.top + 64 }]}>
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

              <View pointerEvents="none" style={styles.filterBadge}>
                <Sparkles size={14} color={accent} />
                <Text style={styles.filterBadgeText}>
                  {lens.id !== 'none' ? `${lens.label} · ` : ''}{filter.label} · {Math.round(intensity * 100)}%
                </Text>
              </View>
              <Text pointerEvents="none" style={styles.swipeHint}>
                {lensTracking && faces.length === 0
                  ? 'Face camera me lao, lens khud chipak jayega'
                  : 'Swipe karke filter badlo'}
              </Text>
            </View>

            <View style={[styles.panel, { backgroundColor: surface, paddingBottom: insets.bottom + 14 }]}>
              {message ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Message band karo"
                  onPress={() => setMessage(null)}
                  style={styles.messageBar}
                >
                  <Text style={[styles.messageText, { color: textColor }]}>{message}</Text>
                  <X size={15} color={textColor} />
                </Pressable>
              ) : null}

              <View style={styles.modeRow}>
                {(['photo', 'video'] as Mode[]).map((item) => {
                  const selected = mode === item;
                  return (
                    <Pressable
                      key={item}
                      accessibilityRole="button"
                      accessibilityLabel={item === 'photo' ? 'Photo mode' : 'Video mode'}
                      accessibilityState={{ selected, disabled: recording }}
                      disabled={recording}
                      onPress={() => setMode(item)}
                      style={({ pressed }) => [
                        styles.modeButton,
                        selected && { backgroundColor: accent },
                        recording && styles.dimmed,
                        pressed && styles.pressed,
                      ]}
                    >
                      {item === 'photo' ? (
                        <Camera size={16} color={selected ? onAccent : textColor} />
                      ) : (
                        <Video size={16} color={selected ? onAccent : textColor} />
                      )}
                      <Text style={[styles.modeText, { color: selected ? onAccent : textColor }]}>
                        {item === 'photo' ? 'Photo' : 'Video'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.stripContent}
              >
                {FACE_LENSES.map((item, index) => {
                  const selected = index === lensIndex;
                  const needsNative = item.kind === 'face' && item.id !== 'none' && LensCamera === null;
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityLabel={needsNative ? `Lens ${item.label}, naye app update me milega` : `Lens ${item.label}`}
                      accessibilityState={{ selected, disabled: needsNative || recording }}
                      disabled={needsNative || recording}
                      onPress={() => pickLens(index)}
                      style={({ pressed }) => [
                        styles.filterChip,
                        (needsNative || recording) && styles.dimmed,
                        pressed && styles.pressed,
                      ]}
                    >
                      <View
                        style={[
                          styles.swatch,
                          {
                            backgroundColor: item.swatch,
                            borderColor: selected ? accent : 'rgba(127,127,127,0.35)',
                            borderWidth: selected ? 3 : 1,
                          },
                        ]}
                      >
                        {selected ? <Sparkles size={15} color="#FFFFFF" /> : null}
                      </View>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.filterChipLabel,
                          { color: textColor, opacity: selected ? 1 : 0.62, fontWeight: selected ? '800' : '600' },
                        ]}
                      >
                        {item.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <ScrollView
                ref={stripRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.stripContent}
              >
                {CAMERA_FILTERS.map((item, index) => {
                  const selected = index === filterIndex;
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Filter ${item.label}`}
                      accessibilityState={{ selected }}
                      onPress={() => setFilterIndex(index)}
                      style={({ pressed }) => [styles.filterChip, pressed && styles.pressed]}
                    >
                      <View
                        style={[
                          styles.swatch,
                          {
                            backgroundColor: item.id === 'original' ? '#E8E2D6' : item.tint,
                            borderColor: selected ? accent : 'rgba(127,127,127,0.35)',
                            borderWidth: selected ? 3 : 1,
                          },
                        ]}
                      >
                        {selected ? <Sparkles size={15} color="#FFFFFF" /> : null}
                      </View>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.filterChipLabel,
                          { color: textColor, opacity: selected ? 1 : 0.62, fontWeight: selected ? '800' : '600' },
                        ]}
                      >
                        {item.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <IntensitySlider value={intensity} accent={accent} textColor={textColor} onChange={setIntensity} />

              <View style={styles.shutterRow}>
                <View style={styles.shutterSide} />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    mode === 'photo'
                      ? countdown !== null
                        ? 'Timer roko'
                        : 'Photo lo'
                      : recording
                        ? 'Video roko'
                        : 'Video record karo'
                  }
                  accessibilityState={{ disabled: !cameraReady && !recording }}
                  disabled={!cameraReady && !recording}
                  onPress={onShutter}
                  style={({ pressed }) => [
                    styles.shutterOuter,
                    { borderColor: recording ? '#FF4D4D' : accent },
                    !cameraReady && !recording && styles.dimmed,
                    pressed && styles.shutterPressed,
                  ]}
                >
                  {recording ? (
                    <View style={styles.stopSquare} />
                  ) : (
                    <View
                      style={[
                        styles.shutterInner,
                        { backgroundColor: mode === 'video' ? '#FF4D4D' : accent },
                      ]}
                    />
                  )}
                </Pressable>
                <View style={styles.shutterSide}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Camera flip karo"
                    accessibilityState={{ disabled: recording }}
                    disabled={recording}
                    onPress={flipCamera}
                    style={({ pressed }) => [styles.flipButton, recording && styles.dimmed, pressed && styles.pressed]}
                  >
                    <SwitchCamera size={24} color={textColor} />
                  </Pressable>
                </View>
              </View>

              <Text style={[styles.noteText, { color: textColor }]}>
                {lens.id === 'none'
                  ? 'Photo filter pakka lagega. Video filter server par lagega.'
                  : mode === 'photo'
                    ? 'Lens photo me pakka chipkega. Face saaf dikhna chahiye.'
                    : 'Video me lens face ke saath chalega. Server par chipkega, thoda time lagega.'}
              </Text>
            </View>
          </>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  preview: { flex: 1, backgroundColor: '#000000', overflow: 'hidden' },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  closeButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  topChips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' },
  topChip: {
    minHeight: 42,
    paddingHorizontal: 11,
    borderRadius: 21,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  topChipActive: { backgroundColor: 'rgba(0,0,0,0.72)', borderColor: 'rgba(255,255,255,0.65)' },
  topChipLabel: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  gridLineV: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(255,255,255,0.35)' },
  gridLineH: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.35)' },
  recordBadgeWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  recordBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  recordDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF4D4D' },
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
    fontSize: 110,
    fontWeight: '900',
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowOffset: { width: 0, height: 4 },
    textShadowRadius: 18,
  },
  filterBadge: {
    position: 'absolute',
    left: 14,
    bottom: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  filterBadgeText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  swipeHint: {
    position: 'absolute',
    left: 14,
    bottom: 12,
    color: 'rgba(255,255,255,0.75)',
    fontSize: 11,
    fontWeight: '600',
  },
  panel: { paddingTop: 12, paddingHorizontal: 16, gap: 12 },
  messageBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(127,127,127,0.18)',
  },
  messageText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  modeRow: {
    alignSelf: 'center',
    flexDirection: 'row',
    padding: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(127,127,127,0.18)',
    gap: 4,
  },
  modeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 20,
    paddingVertical: 9,
    borderRadius: 999,
  },
  modeText: { fontSize: 13, fontWeight: '800' },
  stripContent: { paddingHorizontal: 2, paddingVertical: 2, gap: 4 },
  filterChip: { width: CHIP_WIDTH - 4, alignItems: 'center', gap: 6, paddingVertical: 2 },
  swatch: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChipLabel: { fontSize: 10.5, maxWidth: CHIP_WIDTH - 6, textAlign: 'center' },
  sliderRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sliderLabel: { fontSize: 12, fontWeight: '800', width: 58 },
  sliderTrackTouch: { flex: 1, height: 34, justifyContent: 'center' },
  sliderTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(127,127,127,0.35)',
    overflow: 'hidden',
  },
  sliderFill: { height: '100%', borderRadius: 3 },
  sliderThumb: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderRadius: 12,
    marginLeft: -12,
    borderWidth: 3,
    borderColor: '#FFFFFF',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 5,
    elevation: 4,
  },
  sliderValue: { fontSize: 12, fontWeight: '800', width: 40, textAlign: 'right', fontVariant: ['tabular-nums'] },
  shutterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  shutterSide: { width: 64, alignItems: 'center' },
  shutterOuter: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(127,127,127,0.12)',
  },
  shutterInner: { width: 62, height: 62, borderRadius: 31 },
  stopSquare: { width: 30, height: 30, borderRadius: 7, backgroundColor: '#FF4D4D' },
  flipButton: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(127,127,127,0.18)',
  },
  noteText: { textAlign: 'center', fontSize: 11.5, fontWeight: '600', opacity: 0.68 },
  centerCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 34,
    gap: 14,
    backgroundColor: '#100D0A',
  },
  permissionIcon: {
    width: 82,
    height: 82,
    borderRadius: 41,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  centerTitle: { color: '#FFF7EA', fontSize: 24, fontWeight: '900', textAlign: 'center' },
  centerSub: { color: 'rgba(255,247,234,0.72)', fontSize: 14, lineHeight: 21, textAlign: 'center' },
  centerMessage: { color: '#F5B841', fontSize: 13, lineHeight: 19, textAlign: 'center', fontWeight: '700' },
  permissionButton: { paddingHorizontal: 28, paddingVertical: 15, borderRadius: 999, marginTop: 6 },
  permissionButtonText: { fontSize: 15, fontWeight: '900' },
  closeTextButton: { paddingHorizontal: 18, paddingVertical: 10 },
  closeText: { color: 'rgba(255,247,234,0.8)', fontSize: 14, fontWeight: '700' },
  dimmed: { opacity: 0.4 },
  pressed: { opacity: 0.72 },
  shutterPressed: { transform: [{ scale: 0.94 }] },
});
