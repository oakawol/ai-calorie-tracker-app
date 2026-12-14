import React, { useEffect, useRef } from 'react';
import { Platform, StyleSheet } from 'react-native';
import type { FaceGeometry } from '../shared/faceLenses';

/**
 * VisionCamera plus ML Kit face detection, loaded lazily.
 *
 * The native modules only exist in builds made after they were added. An
 * older binary receiving this code over the air must never crash, so the
 * packages are required inside a try block and every failure simply means
 * face lenses stay hidden and the normal expo camera keeps working.
 * Static imports are forbidden here: the face detector factory creates a
 * native hybrid object at import time.
 */

export type FaceLensCameraHandle = {
  takePhoto: (flash: 'off' | 'on' | 'auto') => Promise<{ filePath: string }>;
  startVideo: (maxDurationSeconds: number, enableAudio: boolean) => Promise<void>;
  stopVideo: () => Promise<void>;
};

export type FaceLensCameraProps = {
  facing: 'front' | 'back';
  isActive: boolean;
  /** Preview size in points. Detector coordinates are scaled to this. */
  previewWidth: number;
  previewHeight: number;
  torch: boolean;
  onFaces: (faces: FaceGeometry[]) => void;
  onReady: () => void;
  onError: (message: string) => void;
  onVideoFinished: (filePath: string) => void;
  handleRef: React.MutableRefObject<FaceLensCameraHandle | null>;
};

type AnyRecord = Record<string, any>;

let cached: React.ComponentType<FaceLensCameraProps> | null | undefined;

function toFaceGeometry(raw: AnyRecord): FaceGeometry | null {
  try {
    const bounds = raw.bounds;
    if (!bounds || !(bounds.width > 4) || !(bounds.height > 4)) return null;
    const lm = raw.landmarks ?? {};
    const point = (p: any) =>
      p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : undefined;
    return {
      bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
      landmarks: {
        leftEye: point(lm.LEFT_EYE),
        rightEye: point(lm.RIGHT_EYE),
        noseBase: point(lm.NOSE_BASE),
        mouthLeft: point(lm.MOUTH_LEFT),
        mouthRight: point(lm.MOUTH_RIGHT),
        mouthBottom: point(lm.MOUTH_BOTTOM),
        leftEar: point(lm.LEFT_EAR),
        rightEar: point(lm.RIGHT_EAR),
        leftCheek: point(lm.LEFT_CHEEK),
        rightCheek: point(lm.RIGHT_CHEEK),
      },
      rollAngle: Number.isFinite(raw.rollAngle) ? raw.rollAngle : 0,
      yawAngle: Number.isFinite(raw.yawAngle) ? raw.yawAngle : 0,
      pitchAngle: Number.isFinite(raw.pitchAngle) ? raw.pitchAngle : 0,
    };
  } catch {
    return null;
  }
}

function buildComponent(): React.ComponentType<FaceLensCameraProps> | null {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return null;
  let vision: AnyRecord;
  let detector: AnyRecord;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    vision = require('react-native-vision-camera');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    detector = require('react-native-vision-camera-face-detector');
  } catch {
    return null;
  }
  if (!vision?.usePhotoOutput || !vision?.useVideoOutput || !detector?.Camera) return null;

  const DetectorCamera = detector.Camera as React.ComponentType<AnyRecord>;

  function FaceLensCamera(props: FaceLensCameraProps) {
    const photoOutput = vision.usePhotoOutput({ quality: 0.85, containerFormat: 'jpeg', targetResolution: { width: 1080, height: 1920 } });
    const videoOutput = vision.useVideoOutput({ enableAudio: true, fileType: 'mp4', targetResolution: { width: 1080, height: 1920 } });
    const recorderRef = useRef<AnyRecord | null>(null);
    const propsRef = useRef(props);
    propsRef.current = props;

    useEffect(() => {
      props.handleRef.current = {
        takePhoto: async (flash) => {
          const file = await photoOutput.capturePhotoToFile({ flashMode: flash }, {});
          return { filePath: file.filePath as string };
        },
        startVideo: async (maxDurationSeconds) => {
          const recorder = await videoOutput.createRecorder({ maxDuration: maxDurationSeconds });
          recorderRef.current = recorder;
          await recorder.startRecording(
            (filePath: string) => propsRef.current.onVideoFinished(filePath),
            (error: Error) => propsRef.current.onError(error?.message ?? 'Video ruk gaya.'),
          );
        },
        stopVideo: async () => {
          const recorder = recorderRef.current;
          recorderRef.current = null;
          if (recorder?.isRecording) await recorder.stopRecording();
        },
      };
      return () => {
        props.handleRef.current = null;
      };
    }, [photoOutput, videoOutput, props.handleRef]);

    return (
      <DetectorCamera
        style={StyleSheet.absoluteFill}
        device={props.facing}
        isActive={props.isActive}
        outputs={[photoOutput, videoOutput]}
        torchMode={props.torch ? 'on' : 'off'}
        resizeMode="cover"
        performanceMode="fast"
        runLandmarks
        runContours={false}
        runClassifications={false}
        trackingEnabled={false}
        minFaceSize={0.08}
        cameraFacing={props.facing}
        autoMode
        windowWidth={Math.max(1, props.previewWidth)}
        windowHeight={Math.max(1, props.previewHeight)}
        outputResolution="preview"
        onFacesDetected={(faces: AnyRecord[]) => {
          const mapped = (faces ?? [])
            .map(toFaceGeometry)
            .filter((face): face is FaceGeometry => face !== null);
          propsRef.current.onFaces(mapped);
        }}
        onPreviewStarted={() => propsRef.current.onReady()}
        onError={(error: Error) => propsRef.current.onError(error?.message ?? 'Camera atak gaya.')}
      />
    );
  }
  return FaceLensCamera;
}

/** Null on web and on binaries without the native modules. Cached. */
export function loadFaceLensCamera(): React.ComponentType<FaceLensCameraProps> | null {
  if (cached === undefined) {
    try {
      cached = buildComponent();
    } catch {
      cached = null;
    }
  }
  return cached;
}

export function faceLensesAvailable(): boolean {
  return loadFaceLensCamera() !== null;
}
