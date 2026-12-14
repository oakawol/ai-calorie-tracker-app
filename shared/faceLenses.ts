/**
 * Face lenses for the chat camera.
 *
 * A lens is an original vector overlay anchored to a detected face. The
 * detector (ML Kit through react-native-vision-camera-face-detector) gives
 * bounds plus landmarks in preview pixels. Everything that leaves the
 * camera is normalized to 0..1 of the preview so the server can bake the
 * same overlay into the captured photo or video at any resolution.
 *
 * Two lenses are full frame looks instead of face art. They still ride the
 * lens strip and bake through the same overlay path.
 */

export type FaceLensKind = 'face' | 'look';

export type FaceLens = {
  id: string;
  label: string;
  kind: FaceLensKind;
  /** Swatch colour for the strip chip. */
  swatch: string;
};

export const FACE_LENSES: readonly FaceLens[] = [
  { id: 'none', label: 'No Lens', kind: 'face', swatch: '#E8E2D6' },
  { id: 'bald-takla', label: 'Takla', kind: 'face', swatch: '#F2C49B' },
  { id: 'black-hair', label: 'Black Hair', kind: 'face', swatch: '#1C1A24' },
  { id: 'blonde-wig', label: 'Blonde Wig', kind: 'face', swatch: '#F2D06B' },
  { id: 'beard', label: 'Beard', kind: 'face', swatch: '#3A2A20' },
  { id: 'moustache', label: 'Moustache', kind: 'face', swatch: '#241A14' },
  { id: 'glasses', label: 'Glasses', kind: 'face', swatch: '#2E4A6B' },
  { id: 'sunglasses', label: 'Sunglasses', kind: 'face', swatch: '#101014' },
  { id: 'cat-ears', label: 'Cat Ears', kind: 'face', swatch: '#F2A7C3' },
  { id: 'dog-ears', label: 'Dog Ears', kind: 'face', swatch: '#A9743F' },
  { id: 'flower-crown', label: 'Flower Crown', kind: 'face', swatch: '#E86AA8' },
  { id: 'cap', label: 'Cap', kind: 'face', swatch: '#D64541' },
  { id: 'clown-nose', label: 'Clown Nose', kind: 'face', swatch: '#E5322D' },
  { id: 'star-eyes', label: 'Star Eyes', kind: 'face', swatch: '#FFC93C' },
  { id: 'dark-cinematic', label: 'Dark Cinema', kind: 'look', swatch: '#14161F' },
  { id: 'golden-glow', label: 'Golden Glow', kind: 'look', swatch: '#FFB03A' },
];

export function faceLensById(id?: string | null): FaceLens {
  const fallback = FACE_LENSES[0] as FaceLens;
  if (!id) return fallback;
  return FACE_LENSES.find((lens) => lens.id === id) ?? fallback;
}

export type FacePoint = { x: number; y: number };

export type FaceLandmarks = {
  leftEye?: FacePoint;
  rightEye?: FacePoint;
  noseBase?: FacePoint;
  mouthLeft?: FacePoint;
  mouthRight?: FacePoint;
  mouthBottom?: FacePoint;
  leftEar?: FacePoint;
  rightEar?: FacePoint;
  leftCheek?: FacePoint;
  rightCheek?: FacePoint;
};

/** One detected face. Coordinates are preview pixels unless normalized. */
export type FaceGeometry = {
  bounds: { x: number; y: number; width: number; height: number };
  landmarks: FaceLandmarks;
  /** Head roll in degrees. Positive tilts clockwise on screen. */
  rollAngle: number;
  yawAngle: number;
  pitchAngle: number;
};

/** Overlay spec sent with a capture. All coordinates are 0..1 of frame. */
export type FaceLensSpec = {
  lensId: string;
  /** True when the preview was mirrored (front camera selfie view). */
  mirrored: boolean;
  faces: FaceGeometry[];
};

export type FaceTrackSample = {
  /** Milliseconds from recording start. */
  tMs: number;
  faces: FaceGeometry[];
};

export type FaceLensTrack = {
  lensId: string;
  mirrored: boolean;
  samples: FaceTrackSample[];
};

const clamp01 = (value: number) => Math.min(1.25, Math.max(-0.25, value));

function cleanPoint(point: unknown): FacePoint | undefined {
  if (!point || typeof point !== 'object') return undefined;
  const { x, y } = point as Record<string, unknown>;
  if (typeof x !== 'number' || typeof y !== 'number') return undefined;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  return { x: clamp01(x), y: clamp01(y) };
}

const LANDMARK_KEYS = [
  'leftEye', 'rightEye', 'noseBase', 'mouthLeft', 'mouthRight',
  'mouthBottom', 'leftEar', 'rightEar', 'leftCheek', 'rightCheek',
] as const;

/**
 * Validate an untrusted normalized face. Returns null for anything that
 * cannot anchor an overlay, so a stale or hostile spec never reaches a
 * baker. Bounds may spill slightly outside the frame (ears, hair) but the
 * face itself must overlap the frame.
 */
export function cleanFaceGeometry(value: unknown): FaceGeometry | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const bounds = raw.bounds as Record<string, unknown> | undefined;
  if (!bounds) return null;
  const nums = [bounds.x, bounds.y, bounds.width, bounds.height];
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const [x = 0, y = 0, width = 0, height = 0] = nums as number[];
  if (width < 0.03 || width > 1.4 || height < 0.03 || height > 1.4) return null;
  if (x > 1 || y > 1 || x + width < 0 || y + height < 0) return null;
  const rawLandmarks = (raw.landmarks ?? {}) as Record<string, unknown>;
  const landmarks: FaceLandmarks = {};
  for (const key of LANDMARK_KEYS) {
    const point = cleanPoint(rawLandmarks[key]);
    if (point) landmarks[key] = point;
  }
  const angle = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(180, Math.max(-180, v)) : 0;
  return {
    bounds: { x: clamp01(x), y: clamp01(y), width, height },
    landmarks,
    rollAngle: angle(raw.rollAngle),
    yawAngle: angle(raw.yawAngle),
    pitchAngle: angle(raw.pitchAngle),
  };
}

export function cleanFaceLensSpec(value: unknown): FaceLensSpec | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const lens = faceLensById(typeof raw.lensId === 'string' ? raw.lensId : null);
  if (lens.id === 'none') return null;
  const faces = Array.isArray(raw.faces)
    ? raw.faces.map(cleanFaceGeometry).filter((f): f is FaceGeometry => f !== null).slice(0, 6)
    : [];
  if (lens.kind === 'face' && faces.length === 0) return null;
  return { lensId: lens.id, mirrored: raw.mirrored === true, faces };
}

export function cleanFaceLensTrack(value: unknown, maxDurationMs = 600_000): FaceLensTrack | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const lens = faceLensById(typeof raw.lensId === 'string' ? raw.lensId : null);
  if (lens.id === 'none') return null;
  const samples: FaceTrackSample[] = [];
  if (Array.isArray(raw.samples)) {
    for (const entry of raw.samples.slice(0, 900)) {
      if (!entry || typeof entry !== 'object') continue;
      const sample = entry as Record<string, unknown>;
      const tMs = typeof sample.tMs === 'number' && Number.isFinite(sample.tMs)
        ? Math.min(maxDurationMs, Math.max(0, Math.round(sample.tMs)))
        : null;
      if (tMs === null) continue;
      const faces = Array.isArray(sample.faces)
        ? sample.faces.map(cleanFaceGeometry).filter((f): f is FaceGeometry => f !== null).slice(0, 6)
        : [];
      samples.push({ tMs, faces });
    }
  }
  samples.sort((a, b) => a.tMs - b.tMs);
  if (lens.kind === 'face' && !samples.some((s) => s.faces.length > 0)) return null;
  return { lensId: lens.id, mirrored: raw.mirrored === true, samples };
}

/** Preview pixels to normalized 0..1 geometry. */
export function normalizeFace(face: FaceGeometry, frameWidth: number, frameHeight: number): FaceGeometry {
  const w = Math.max(1, frameWidth);
  const h = Math.max(1, frameHeight);
  const point = (p?: FacePoint) => (p ? { x: p.x / w, y: p.y / h } : undefined);
  const landmarks: FaceLandmarks = {};
  for (const key of LANDMARK_KEYS) {
    const p = point(face.landmarks[key]);
    if (p) landmarks[key] = p;
  }
  return {
    bounds: {
      x: face.bounds.x / w,
      y: face.bounds.y / h,
      width: face.bounds.width / w,
      height: face.bounds.height / h,
    },
    landmarks,
    rollAngle: face.rollAngle,
    yawAngle: face.yawAngle,
    pitchAngle: face.pitchAngle,
  };
}

/**
 * Exponential smoothing so the overlay glides instead of jittering with
 * every detector frame. Faces are matched by nearest centre.
 */
export function smoothFaces(
  previous: FaceGeometry[],
  next: FaceGeometry[],
  alpha = 0.45,
): FaceGeometry[] {
  if (previous.length === 0 || next.length === 0) return next;
  const used = new Set<number>();
  return next.map((face) => {
    const cx = face.bounds.x + face.bounds.width / 2;
    const cy = face.bounds.y + face.bounds.height / 2;
    let best = -1;
    let bestDist = Infinity;
    previous.forEach((old, index) => {
      if (used.has(index)) return;
      const dx = old.bounds.x + old.bounds.width / 2 - cx;
      const dy = old.bounds.y + old.bounds.height / 2 - cy;
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) { bestDist = dist; best = index; }
    });
    const old = best >= 0 ? previous[best] : undefined;
    if (!old || bestDist > (face.bounds.width * 1.5) ** 2) return face;
    used.add(best);
    const mix = (a: number, b: number) => a + (b - a) * alpha;
    const landmarks: FaceLandmarks = {};
    for (const key of LANDMARK_KEYS) {
      const p = face.landmarks[key];
      const o = old.landmarks[key];
      if (p && o) landmarks[key] = { x: mix(o.x, p.x), y: mix(o.y, p.y) };
      else if (p) landmarks[key] = p;
    }
    return {
      bounds: {
        x: mix(old.bounds.x, face.bounds.x),
        y: mix(old.bounds.y, face.bounds.y),
        width: mix(old.bounds.width, face.bounds.width),
        height: mix(old.bounds.height, face.bounds.height),
      },
      landmarks,
      rollAngle: mix(old.rollAngle, face.rollAngle),
      yawAngle: face.yawAngle,
      pitchAngle: face.pitchAngle,
    };
  });
}

/**
 * Anchor points derived from bounds when a landmark is missing, so every
 * lens still sits sensibly on a bounds only detection.
 */
export function faceAnchors(face: FaceGeometry) {
  const { x, y, width: w, height: h } = face.bounds;
  const lm = face.landmarks;
  const at = (fx: number, fy: number): FacePoint => ({ x: x + w * fx, y: y + h * fy });
  return {
    center: at(0.5, 0.5),
    top: at(0.5, 0),
    chin: lm.mouthBottom ? { x: lm.mouthBottom.x, y: Math.max(y + h, lm.mouthBottom.y + h * 0.16) } : at(0.5, 1),
    leftEye: lm.leftEye ?? at(0.32, 0.42),
    rightEye: lm.rightEye ?? at(0.68, 0.42),
    nose: lm.noseBase ?? at(0.5, 0.62),
    mouthLeft: lm.mouthLeft ?? at(0.36, 0.78),
    mouthRight: lm.mouthRight ?? at(0.64, 0.78),
    mouthBottom: lm.mouthBottom ?? at(0.5, 0.84),
    leftEar: lm.leftEar ?? at(0.02, 0.48),
    rightEar: lm.rightEar ?? at(0.98, 0.48),
    leftCheek: lm.leftCheek ?? at(0.22, 0.66),
    rightCheek: lm.rightCheek ?? at(0.78, 0.66),
  };
}
