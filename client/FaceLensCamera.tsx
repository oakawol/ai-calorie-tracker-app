import type React from 'react';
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

let cached: React.ComponentType<FaceLensCameraProps> | null | undefined;

function buildComponent(): React.ComponentType<FaceLensCameraProps> | null {
  // Face lens native modules were removed to slim the app. Colour filters
  // stay. Old queued messages keep their lens fields for compatibility.
  return null;
}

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
