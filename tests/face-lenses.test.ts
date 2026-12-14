import { describe, expect, it } from 'vitest';
import {
  FACE_LENSES, cleanFaceLensSpec, cleanFaceLensTrack, faceAnchors,
  faceLensById, normalizeFace, smoothFaces, type FaceGeometry,
} from '../shared/faceLenses';

const face: FaceGeometry = {
  bounds: { x: 100, y: 200, width: 200, height: 260 },
  landmarks: {
    leftEye: { x: 160, y: 300 },
    rightEye: { x: 240, y: 300 },
    noseBase: { x: 200, y: 360 },
    mouthLeft: { x: 170, y: 410 },
    mouthRight: { x: 230, y: 410 },
  },
  rollAngle: 4,
  yawAngle: 0,
  pitchAngle: 0,
};

describe('face lenses', () => {
  it('has No Lens plus the fifteen named lenses', () => {
    expect(FACE_LENSES).toHaveLength(16);
    expect(FACE_LENSES.map((lens) => lens.label)).toEqual([
      'No Lens', 'Takla', 'Black Hair', 'Blonde Wig', 'Beard', 'Moustache',
      'Glasses', 'Sunglasses', 'Cat Ears', 'Dog Ears', 'Flower Crown', 'Cap',
      'Clown Nose', 'Star Eyes', 'Dark Cinema', 'Golden Glow',
    ]);
    const ids = FACE_LENSES.map((lens) => lens.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('falls back to No Lens for unknown ids', () => {
    expect(faceLensById('cat-ears').label).toBe('Cat Ears');
    expect(faceLensById('nope').id).toBe('none');
    expect(faceLensById(null).id).toBe('none');
    expect(faceLensById().id).toBe('none');
  });

  it('normalizes preview pixels to frame fractions', () => {
    const normalized = normalizeFace(face, 400, 800);
    expect(normalized.bounds).toEqual({ x: 0.25, y: 0.25, width: 0.5, height: 0.325 });
    expect(normalized.landmarks.leftEye).toEqual({ x: 0.4, y: 0.375 });
    expect(normalized.rollAngle).toBe(4);
  });

  it('derives anchors from bounds when landmarks are missing', () => {
    const anchors = faceAnchors({ ...face, landmarks: {} });
    expect(anchors.leftEye.x).toBeLessThan(anchors.rightEye.x);
    expect(anchors.nose.x).toBe(200);
    expect(anchors.chin.y).toBe(460);
  });

  it('smooths toward the new detection instead of jumping', () => {
    const moved = { ...face, bounds: { ...face.bounds, x: 140 } };
    const [smoothed] = smoothFaces([face], [moved], 0.5);
    expect(smoothed?.bounds.x).toBe(120);
    expect(smoothFaces([], [moved])).toEqual([moved]);
    expect(smoothFaces([face], [])).toEqual([]);
  });

  it('accepts a valid spec and rejects junk', () => {
    const normalized = normalizeFace(face, 400, 800);
    expect(cleanFaceLensSpec({ lensId: 'beard', mirrored: true, faces: [normalized] })?.lensId)
      .toBe('beard');
    expect(cleanFaceLensSpec({ lensId: 'none', faces: [normalized] })).toBeNull();
    expect(cleanFaceLensSpec({ lensId: 'beard', faces: [] })).toBeNull();
    expect(cleanFaceLensSpec({ lensId: 'beard', faces: [{ bounds: { x: 9, y: 9, width: 9, height: 9 } }] }))
      .toBeNull();
    expect(cleanFaceLensSpec('beard')).toBeNull();
    expect(cleanFaceLensSpec(null)).toBeNull();
  });

  it('lets look lenses through without a face', () => {
    expect(cleanFaceLensSpec({ lensId: 'golden-glow', faces: [] })?.lensId).toBe('golden-glow');
    expect(cleanFaceLensTrack({ lensId: 'dark-cinematic', samples: [{ tMs: 0, faces: [] }] })?.lensId)
      .toBe('dark-cinematic');
  });

  it('cleans and sorts a video track', () => {
    const normalized = normalizeFace(face, 400, 800);
    const track = cleanFaceLensTrack({
      lensId: 'cap',
      mirrored: false,
      samples: [
        { tMs: 400, faces: [normalized] },
        { tMs: 0, faces: [normalized] },
        { tMs: 'soon', faces: [normalized] },
        { tMs: 200, faces: [{ bounds: null }] },
      ],
    });
    expect(track?.samples.map((s) => s.tMs)).toEqual([0, 200, 400]);
    expect(track?.samples[1]?.faces).toEqual([]);
    expect(cleanFaceLensTrack({ lensId: 'cap', samples: [{ tMs: 0, faces: [] }] })).toBeNull();
  });
});
