import type { ExerciseVariant, MovementPattern } from './types';

/**
 * Parametric articulated figure. Every movement is a set of joint
 * keyframes (head, neck, hip, shoulders, elbows, wrists, knees, ankles
 * for near and far limbs) in a 340x260 stage with the floor at y=238.
 * Poses are interpolated with easing and looped, so the figure performs
 * the actual movement instead of bobbing a generic icon. All coordinates
 * are original to this app; no copied assets.
 */
export type Pt = [number, number];

export interface Pose {
  head: Pt; neck: Pt; hip: Pt;
  sN: Pt; eN: Pt; wN: Pt; // near shoulder elbow wrist
  sF: Pt; eF: Pt; wF: Pt; // far shoulder elbow wrist
  kN: Pt; aN: Pt; kF: Pt; aF: Pt; // knees and ankles
}

const STANDING: Pose = {
  head: [170, 40], neck: [170, 64], hip: [170, 126],
  sN: [177, 70], eN: [183, 100], wN: [185, 130],
  sF: [163, 70], eF: [157, 100], wF: [155, 130],
  kN: [178, 172], aN: [180, 222], kF: [162, 172], aF: [160, 222],
};

const FRONT: Pose = {
  head: [170, 40], neck: [170, 64], hip: [170, 126],
  sN: [197, 70], eN: [205, 100], wN: [207, 130],
  sF: [143, 70], eF: [135, 100], wF: [133, 130],
  kN: [187, 172], aN: [189, 222], kF: [153, 172], aF: [151, 222],
};

function p(base: Pose, over: Partial<Pose>): Pose {
  return { ...base, ...over };
}

// Lying on a bench, head left, feet planted right.
const BENCH: Pose = {
  head: [88, 146], neck: [110, 148], hip: [176, 152],
  sN: [116, 144], eN: [118, 112], wN: [120, 82],
  sF: [108, 150], eF: [108, 118], wF: [110, 88],
  kN: [216, 176], aN: [220, 222], kF: [206, 180], aF: [208, 222],
};

// Prone plank / push up line, head left, toes right.
const PRONE: Pose = {
  head: [92, 138], neck: [114, 144], hip: [198, 162],
  sN: [120, 150], eN: [122, 190], wN: [124, 230],
  sF: [112, 146], eF: [112, 186], wF: [112, 230],
  kN: [242, 186], aN: [286, 222], kF: [236, 192], aF: [278, 226],
};

// Supine on floor, head left.
const SUPINE: Pose = {
  head: [82, 212], neck: [104, 214], hip: [176, 218],
  sN: [110, 210], eN: [122, 228], wN: [140, 232],
  sF: [102, 216], eF: [112, 232], wF: [128, 234],
  kN: [214, 182], aN: [222, 224], kF: [204, 188], aF: [210, 226],
};

// Hanging from a bar at y=42.
const HANG: Pose = {
  head: [170, 84], neck: [170, 106], hip: [170, 166],
  sN: [184, 110], eN: [196, 76], wN: [198, 44],
  sF: [156, 110], eF: [144, 76], wF: [142, 44],
  kN: [179, 202], aN: [181, 232], kF: [161, 202], aF: [159, 232],
};

// Seated on a chair or machine, facing right.
const SEATED: Pose = {
  head: [148, 66], neck: [148, 90], hip: [150, 152],
  sN: [156, 96], eN: [162, 126], wN: [164, 154],
  sF: [140, 96], eF: [134, 126], wF: [132, 154],
  kN: [198, 156], aN: [200, 222], kF: [188, 162], aF: [188, 222],
};

// All fours, head left.
const QUAD: Pose = {
  head: [92, 140], neck: [114, 146], hip: [198, 152],
  sN: [120, 152], eN: [122, 192], wN: [124, 230],
  sF: [112, 148], eF: [112, 188], wF: [112, 230],
  kN: [202, 228], aN: [238, 232], kF: [192, 230], aF: [226, 234],
};

const KEYFRAMES: Record<MovementPattern, Pose[]> = {
  'bench-press': [
    p(BENCH, { eN: [96, 140], wN: [118, 116], eF: [88, 146], wF: [108, 122] }),
    BENCH,
  ],
  'incline-press': [
    p(BENCH, { head: [84, 124], neck: [106, 130], hip: [176, 158], sN: [112, 126], eN: [94, 124], wN: [112, 96], sF: [104, 132], eF: [86, 130], wF: [102, 102] }),
    p(BENCH, { head: [84, 124], neck: [106, 130], hip: [176, 158], sN: [112, 126], eN: [114, 94], wN: [116, 62], sF: [104, 132], eF: [104, 100], wF: [106, 68] }),
  ],
  'decline-press': [
    p(BENCH, { head: [88, 164], neck: [110, 160], hip: [176, 142], sN: [116, 156], eN: [98, 150], wN: [118, 128], sF: [108, 162], eF: [90, 156], wF: [108, 134], kN: [214, 140], aN: [232, 118], kF: [204, 146], aF: [220, 124] }),
    p(BENCH, { head: [88, 164], neck: [110, 160], hip: [176, 142], sN: [116, 156], eN: [118, 124], wN: [120, 94], sF: [108, 162], eF: [108, 130], wF: [110, 100], kN: [214, 140], aN: [232, 118], kF: [204, 146], aF: [220, 124] }),
  ],
  'chest-fly': [
    p(FRONT, { eN: [238, 78], wN: [268, 84], eF: [102, 78], wF: [72, 84] }),
    p(FRONT, { eN: [216, 76], wN: [184, 96], eF: [124, 76], wF: [156, 96] }),
  ],
  'machine-press': [
    p(SEATED, { eN: [128, 118], wN: [156, 104], eF: [120, 124], wF: [146, 112] }),
    p(SEATED, { eN: [182, 100], wN: [212, 98], eF: [172, 108], wF: [200, 106] }),
  ],
  'push-up': [
    PRONE,
    p(PRONE, { head: [92, 168], neck: [114, 172], hip: [198, 186], sN: [120, 178], eN: [94, 204], sF: [112, 174], eF: [88, 200] }),
  ],
  'push-up-wide': [
    p(PRONE, { eN: [140, 188], wN: [146, 230], eF: [92, 186], wF: [86, 230] }),
    p(PRONE, { head: [92, 170], neck: [114, 174], hip: [198, 188], sN: [120, 180], eN: [152, 196], wN: [146, 230], sF: [112, 176], eF: [76, 194], wF: [86, 230] }),
  ],
  'push-up-diamond': [
    p(PRONE, { eN: [128, 192], wN: [118, 230], eF: [104, 190], wF: [112, 230] }),
    p(PRONE, { head: [92, 166], neck: [114, 170], hip: [198, 184], sN: [120, 176], eN: [100, 202], wN: [118, 230], sF: [112, 172], eF: [92, 198], wF: [112, 230] }),
  ],
  'push-up-decline': [
    p(PRONE, { hip: [198, 140], kN: [244, 150], aN: [288, 168], kF: [238, 156], aF: [280, 174] }),
    p(PRONE, { head: [92, 162], neck: [114, 166], hip: [198, 162], sN: [120, 172], eN: [94, 202], sF: [112, 168], eF: [88, 198], kN: [244, 150], aN: [288, 168], kF: [238, 156], aF: [280, 174] }),
  ],
  'push-up-incline': [
    p(PRONE, { head: [96, 104], neck: [118, 112], hip: [200, 150], sN: [124, 118], eN: [130, 146], wN: [132, 172], sF: [116, 114], eF: [120, 142], wF: [120, 172], kN: [244, 182], aN: [288, 222] }),
    p(PRONE, { head: [96, 128], neck: [118, 134], hip: [200, 162], sN: [124, 140], eN: [104, 158], wN: [132, 172], sF: [116, 136], eF: [98, 154], wF: [120, 172], kN: [244, 182], aN: [288, 222] }),
  ],
  'push-up-knee': [
    p(PRONE, { hip: [196, 168], kN: [238, 228], aN: [272, 230], kF: [230, 230], aF: [262, 232] }),
    p(PRONE, { head: [92, 166], neck: [114, 170], hip: [196, 186], sN: [120, 176], eN: [94, 204], sF: [112, 172], eF: [88, 200], kN: [238, 228], aN: [272, 230], kF: [230, 230], aF: [262, 232] }),
  ],
  'push-up-wall': [
    p(STANDING, { head: [150, 52], neck: [152, 76], hip: [176, 134], sN: [158, 82], eN: [138, 96], wN: [104, 92], sF: [146, 82], eF: [128, 102], wF: [100, 100], kN: [184, 178], aN: [192, 222], kF: [168, 178], aF: [174, 222] }),
    p(STANDING, { head: [132, 56], neck: [136, 80], hip: [176, 134], sN: [142, 86], eN: [112, 112], wN: [104, 92], sF: [132, 86], eF: [104, 116], wF: [100, 100], kN: [184, 178], aN: [192, 222], kF: [168, 178], aF: [174, 222] }),
  ],
  'pike-push-up': [
    p(PRONE, { head: [104, 150], neck: [124, 142], hip: [214, 104], sN: [130, 148], eN: [128, 190], wN: [130, 230], sF: [120, 144], eF: [118, 186], wF: [118, 230], kN: [252, 162], aN: [288, 222], kF: [244, 168], aF: [280, 226] }),
    p(PRONE, { head: [108, 196], neck: [128, 178], hip: [214, 104], sN: [134, 184], eN: [100, 208], wN: [130, 230], sF: [124, 180], eF: [94, 204], wF: [118, 230], kN: [252, 162], aN: [288, 222], kF: [244, 168], aF: [280, 226] }),
  ],
  'hindu-push-up': [
    p(PRONE, { head: [104, 150], neck: [124, 142], hip: [214, 104], sN: [130, 148], eN: [128, 190], wN: [130, 230], sF: [120, 144], eF: [118, 186], wF: [118, 230], kN: [252, 162], aN: [288, 222] }),
    p(PRONE, { head: [96, 176], neck: [118, 180], hip: [204, 176], sN: [124, 186], eN: [98, 210], wN: [130, 230], sF: [116, 182], eF: [92, 206], wF: [118, 230], kN: [246, 196], aN: [288, 222] }),
    p(PRONE, { head: [88, 128], neck: [112, 148], hip: [206, 196], sN: [118, 154], eN: [122, 194], wN: [130, 230], sF: [110, 150], eF: [114, 190], wF: [118, 230], kN: [248, 212], aN: [288, 222] }),
  ],
  'archer-push-up': [
    p(PRONE, { eN: [150, 188], wN: [168, 230], eF: [112, 186], wF: [112, 230] }),
    p(PRONE, { head: [92, 166], neck: [114, 170], hip: [198, 184], sN: [120, 176], eN: [158, 206], wN: [168, 230], sF: [112, 172], eF: [88, 200], wF: [112, 230] }),
  ],
  'clap-push-up': [
    p(PRONE, { head: [92, 168], neck: [114, 172], hip: [198, 186], sN: [120, 178], eN: [94, 204], sF: [112, 174], eF: [88, 200] }),
    p(PRONE, { head: [92, 124], neck: [114, 132], hip: [198, 152], sN: [120, 138], eN: [112, 162], wN: [118, 188], sF: [112, 134], eF: [106, 158], wF: [112, 188] }),
  ],
  'one-arm-push-up': [
    p(PRONE, { eN: [122, 190], wN: [124, 230], eF: [168, 168], wF: [206, 178], kN: [242, 182], aN: [292, 218], kF: [234, 196], aF: [276, 228] }),
    p(PRONE, { head: [92, 166], neck: [114, 170], hip: [198, 184], sN: [120, 176], eN: [94, 204], wN: [124, 230], sF: [112, 172], eF: [164, 186], wF: [204, 194], kN: [242, 182], aN: [292, 218], kF: [234, 196], aF: [276, 228] }),
  ],
  dip: [
    p(STANDING, { head: [170, 58], neck: [170, 82], hip: [172, 144], sN: [179, 88], eN: [186, 118], wN: [188, 148], sF: [161, 88], eF: [154, 118], wF: [152, 148], kN: [182, 188], aN: [176, 226], kF: [164, 188], aF: [158, 226] }),
    p(STANDING, { head: [176, 84], neck: [176, 108], hip: [178, 168], sN: [184, 114], eN: [158, 128], wN: [188, 148], sF: [168, 114], eF: [144, 128], wF: [152, 148], kN: [186, 206], aN: [178, 234], kF: [170, 206], aF: [162, 234] }),
  ],
  'bench-dip': [
    p(SEATED, { head: [140, 62], neck: [140, 86], hip: [142, 148], sN: [148, 92], eN: [154, 122], wN: [150, 150], sF: [132, 92], eF: [138, 122], wF: [134, 150], kN: [196, 168], aN: [244, 222], kF: [188, 176], aF: [234, 226] }),
    p(SEATED, { head: [140, 88], neck: [140, 112], hip: [144, 174], sN: [148, 118], eN: [124, 134], wN: [150, 150], sF: [132, 118], eF: [112, 134], wF: [134, 150], kN: [198, 190], aN: [244, 222], kF: [190, 196], aF: [234, 226] }),
  ],
  deadlift: [
    p(STANDING, { head: [196, 84], neck: [184, 102], hip: [146, 132], sN: [190, 108], eN: [196, 148], wN: [198, 188], sF: [178, 108], eF: [184, 148], wF: [186, 188], kN: [172, 182], aN: [178, 222], kF: [156, 182], aF: [160, 222] }),
    p(STANDING, { eN: [188, 102], wN: [190, 136], eF: [152, 102], wF: [150, 136] }),
  ],
  hinge: [
    p(STANDING, { eN: [188, 102], wN: [190, 138], eF: [152, 102], wF: [150, 138] }),
    p(STANDING, { head: [202, 92], neck: [190, 108], hip: [142, 128], sN: [196, 114], eN: [200, 152], wN: [202, 190], sF: [182, 114], eF: [186, 152], wF: [188, 190], kN: [164, 176], aN: [176, 222], kF: [148, 176], aF: [158, 222] }),
  ],
  'kettlebell-swing': [
    p(STANDING, { head: [198, 88], neck: [186, 104], hip: [144, 130], sN: [192, 110], eN: [184, 146], wN: [168, 178], sF: [178, 110], eF: [172, 146], wF: [158, 178], kN: [168, 180], aN: [178, 222], kF: [152, 180], aF: [160, 222] }),
    p(STANDING, { eN: [196, 92], wN: [224, 92], eF: [186, 100], wF: [214, 100] }),
  ],
  'pull-up': [
    HANG,
    p(HANG, { head: [170, 38], neck: [170, 62], hip: [170, 124], sN: [184, 68], eN: [210, 84], wN: [198, 44], sF: [156, 68], eF: [130, 84], wF: [142, 44], kN: [179, 164], aN: [181, 202], kF: [161, 164], aF: [159, 202] }),
  ],
  'lat-pulldown': [
    p(SEATED, { head: [152, 72], neck: [152, 96], hip: [152, 158], sN: [160, 102], eN: [186, 70], wN: [200, 40], sF: [144, 102], eF: [120, 70], wF: [106, 40], kN: [200, 162], aN: [202, 222], kF: [190, 168], aF: [190, 222] }),
    p(SEATED, { head: [152, 72], neck: [152, 96], hip: [152, 158], sN: [160, 102], eN: [192, 116], wN: [196, 86], sF: [144, 102], eF: [112, 116], wF: [110, 86], kN: [200, 162], aN: [202, 222], kF: [190, 168], aF: [190, 222] }),
  ],
  'barbell-row': [
    p(STANDING, { head: [206, 88], neck: [194, 104], hip: [140, 126], sN: [200, 110], eN: [202, 148], wN: [204, 186], sF: [186, 110], eF: [188, 148], wF: [190, 186], kN: [162, 174], aN: [176, 222], kF: [146, 174], aF: [158, 222] }),
    p(STANDING, { head: [206, 88], neck: [194, 104], hip: [140, 126], sN: [200, 110], eN: [168, 128], wN: [176, 156], sF: [186, 110], eF: [156, 128], wF: [164, 156], kN: [162, 174], aN: [176, 222], kF: [146, 174], aF: [158, 222] }),
  ],
  'seated-row': [
    p(SEATED, { hip: [140, 158], kN: [196, 178], aN: [238, 204], kF: [188, 186], aF: [230, 212], eN: [188, 104], wN: [220, 108], eF: [180, 114], wF: [212, 118] }),
    p(SEATED, { hip: [140, 158], kN: [196, 178], aN: [238, 204], kF: [188, 186], aF: [230, 212], eN: [128, 124], wN: [168, 138], eF: [120, 132], wF: [158, 146] }),
  ],
  'one-arm-row': [
    p(STANDING, { head: [200, 92], neck: [188, 108], hip: [142, 128], sN: [194, 114], eN: [198, 152], wN: [200, 190], sF: [180, 114], eF: [196, 140], wF: [214, 156], kN: [168, 178], aN: [180, 222], kF: [150, 170], aF: [140, 200] }),
    p(STANDING, { head: [200, 92], neck: [188, 108], hip: [142, 128], sN: [194, 114], eN: [164, 130], wN: [172, 158], sF: [180, 114], eF: [196, 140], wF: [214, 156], kN: [168, 178], aN: [180, 222], kF: [150, 170], aF: [140, 200] }),
  ],
  'inverted-row': [
    p(PRONE, { head: [96, 150], neck: [118, 156], hip: [200, 182], sN: [124, 162], eN: [128, 128], wN: [130, 96], sF: [116, 158], eF: [118, 126], wF: [118, 96], kN: [244, 202], aN: [288, 222] }),
    p(PRONE, { head: [100, 118], neck: [122, 126], hip: [200, 166], sN: [128, 132], eN: [102, 116], wN: [130, 96], sF: [120, 128], eF: [96, 114], wF: [118, 96], kN: [244, 192], aN: [288, 222] }),
  ],
  'straight-arm-pulldown': [
    p(STANDING, { head: [162, 44], neck: [164, 68], hip: [166, 130], eN: [196, 66], wN: [226, 52], eF: [188, 76], wF: [216, 62], kN: [176, 176], aN: [182, 222], kF: [158, 176], aF: [156, 222] }),
    p(STANDING, { head: [162, 44], neck: [164, 68], hip: [166, 130], eN: [192, 112], wN: [206, 142], eF: [184, 120], wF: [196, 148], kN: [176, 176], aN: [182, 222], kF: [158, 176], aF: [156, 222] }),
  ],
  superman: [
    p(PRONE, { head: [84, 196], neck: [106, 202], hip: [190, 216], sN: [112, 206], eN: [88, 196], wN: [62, 190], sF: [104, 210], eF: [82, 202], wF: [58, 198], kN: [236, 220], aN: [282, 224], kF: [230, 226], aF: [274, 230] }),
    p(PRONE, { head: [84, 168], neck: [106, 182], hip: [190, 210], sN: [112, 188], eN: [86, 172], wN: [58, 160], sF: [104, 192], eF: [80, 178], wF: [56, 168], kN: [236, 202], aN: [284, 196], kF: [230, 208], aF: [276, 204] }),
  ],
  squat: [
    p(STANDING, { eN: [196, 84], wN: [188, 62], eF: [144, 84], wF: [152, 62] }),
    p(STANDING, { head: [182, 78], neck: [180, 102], hip: [140, 160], sN: [187, 108], eN: [204, 120], wN: [196, 100], sF: [173, 108], eF: [156, 120], wF: [164, 100], kN: [196, 178], aN: [192, 222], kF: [178, 184], aF: [172, 222] }),
  ],
  'goblet-squat': [
    p(STANDING, { eN: [186, 112], wN: [178, 88], eF: [154, 112], wF: [162, 88] }),
    p(STANDING, { head: [180, 80], neck: [178, 104], hip: [142, 162], sN: [185, 110], eN: [192, 142], wN: [180, 118], sF: [171, 110], eF: [164, 142], wF: [168, 118], kN: [198, 180], aN: [194, 222], kF: [180, 186], aF: [174, 222] }),
  ],
  'leg-press': [
    p(SEATED, { head: [104, 120], neck: [120, 132], hip: [150, 168], sN: [126, 138], eN: [132, 168], wN: [140, 194], sF: [114, 142], eF: [118, 170], wF: [126, 196], kN: [212, 150], aN: [252, 168], kF: [204, 164], aF: [244, 182] }),
    p(SEATED, { head: [104, 120], neck: [120, 132], hip: [150, 168], sN: [126, 138], eN: [132, 168], wN: [140, 194], sF: [114, 142], eF: [118, 170], wF: [126, 196], kN: [196, 118], aN: [232, 150], kF: [188, 132], aF: [224, 164] }),
  ],
  'hack-squat': [
    p(STANDING, { head: [158, 52], neck: [160, 76], hip: [164, 136], eN: [186, 96], wN: [182, 72], eF: [138, 96], wF: [142, 72], kN: [176, 180], aN: [188, 222], kF: [156, 180], aF: [164, 222] }),
    p(STANDING, { head: [150, 84], neck: [152, 108], hip: [142, 166], sN: [159, 114], eN: [180, 126], wN: [174, 104], sF: [145, 114], eF: [126, 126], wF: [134, 104], kN: [196, 184], aN: [192, 222], kF: [178, 190], aF: [170, 222] }),
  ],
  'leg-extension': [
    p(SEATED, { kN: [200, 158], aN: [202, 218], kF: [190, 164], aF: [190, 218], eN: [140, 128], wN: [132, 156], eF: [126, 128], wF: [120, 156] }),
    p(SEATED, { kN: [200, 158], aN: [248, 150], kF: [190, 164], aF: [236, 160], eN: [140, 128], wN: [132, 156], eF: [126, 128], wF: [120, 156] }),
  ],
  'leg-curl': [
    p(PRONE, { head: [86, 196], neck: [108, 200], hip: [186, 208], sN: [114, 204], eN: [96, 222], wN: [76, 228], sF: [106, 208], eF: [90, 226], wF: [70, 230], kN: [232, 214], aN: [280, 218], kF: [226, 220], aF: [272, 224] }),
    p(PRONE, { head: [86, 196], neck: [108, 200], hip: [186, 208], sN: [114, 204], eN: [96, 222], wN: [76, 228], sF: [106, 208], eF: [90, 226], wF: [70, 230], kN: [232, 214], aN: [244, 168], kF: [226, 220], aF: [236, 176] }),
  ],
  lunge: [
    STANDING,
    p(STANDING, { head: [176, 66], neck: [176, 90], hip: [176, 150], sN: [183, 96], eN: [189, 126], wN: [191, 156], sF: [169, 96], eF: [163, 126], wF: [161, 156], kN: [224, 172], aN: [228, 222], kF: [140, 196], aF: [104, 222] }),
  ],
  'split-squat': [
    p(STANDING, { kN: [204, 174], aN: [212, 222], kF: [142, 182], aF: [116, 222] }),
    p(STANDING, { head: [172, 70], neck: [172, 94], hip: [170, 154], sN: [179, 100], eN: [185, 130], wN: [187, 160], sF: [165, 100], eF: [159, 130], wF: [157, 160], kN: [218, 176], aN: [212, 222], kF: [146, 206], aF: [116, 222] }),
  ],
  'step-up': [
    p(STANDING, { kN: [206, 150], aN: [216, 176], kF: [162, 172], aF: [160, 222] }),
    p(STANDING, { head: [196, 18], neck: [196, 42], hip: [196, 104], sN: [203, 48], eN: [209, 78], wN: [211, 108], sF: [189, 48], eF: [183, 78], wF: [181, 108], kN: [204, 150], aN: [216, 176], kF: [188, 146], aF: [176, 182] }),
  ],
  'glute-bridge': [
    SUPINE,
    p(SUPINE, { hip: [176, 176], kN: [216, 168], kF: [206, 174] }),
  ],
  'hip-thrust': [
    p(SUPINE, { head: [92, 150], neck: [112, 158], hip: [178, 196], sN: [118, 164], eN: [140, 188], wN: [168, 196], sF: [110, 168], eF: [130, 192], wF: [158, 200], kN: [220, 182], aN: [226, 222], kF: [210, 188], aF: [214, 222] }),
    p(SUPINE, { head: [92, 150], neck: [112, 158], hip: [178, 162], sN: [118, 164], eN: [140, 172], wN: [168, 164], sF: [110, 168], eF: [130, 176], wF: [158, 168], kN: [220, 168], aN: [226, 222], kF: [210, 174], aF: [214, 222] }),
  ],
  'calf-raise': [
    p(STANDING, { aN: [180, 226], aF: [160, 226] }),
    p(STANDING, { head: [170, 30], neck: [170, 54], hip: [170, 116], sN: [177, 60], eN: [183, 90], wN: [185, 120], sF: [163, 60], eF: [157, 90], wF: [155, 120], kN: [178, 164], aN: [182, 214], kF: [162, 164], aF: [162, 214] }),
  ],
  'seated-calf': [
    p(SEATED, { eN: [178, 140], wN: [196, 152], eF: [168, 148], wF: [186, 160], aN: [200, 226], aF: [188, 226] }),
    p(SEATED, { head: [148, 60], neck: [148, 84], hip: [150, 146], eN: [178, 134], wN: [196, 146], eF: [168, 142], wF: [186, 154], kN: [198, 150], aN: [202, 216], kF: [188, 156], aF: [190, 216] }),
  ],
  'wall-sit': [
    p(STANDING, { head: [128, 62], neck: [128, 86], hip: [130, 148], sN: [136, 92], eN: [150, 120], wN: [176, 140], sF: [120, 92], eF: [134, 120], wF: [164, 146], kN: [188, 152], aN: [190, 222], kF: [176, 158], aF: [176, 222] }),
    p(STANDING, { head: [128, 66], neck: [128, 90], hip: [130, 152], sN: [136, 96], eN: [150, 124], wN: [176, 144], sF: [120, 96], eF: [134, 124], wF: [164, 150], kN: [188, 154], aN: [190, 222], kF: [176, 160], aF: [176, 222] }),
  ],
  'jump-squat': [
    p(STANDING, { head: [180, 80], neck: [178, 104], hip: [142, 162], sN: [185, 110], eN: [168, 138], wN: [150, 158], sF: [171, 110], eF: [156, 138], wF: [140, 158], kN: [198, 180], aN: [194, 222], kF: [180, 186], aF: [174, 222] }),
    p(STANDING, { head: [170, 16], neck: [170, 40], hip: [170, 102], sN: [177, 46], eN: [192, 22], wN: [198, 2], sF: [163, 46], eF: [148, 22], wF: [142, 2], kN: [178, 148], aN: [182, 196], kF: [162, 148], aF: [158, 196] }),
  ],
  'lateral-lunge': [
    FRONT,
    p(FRONT, { head: [196, 66], neck: [196, 90], hip: [198, 150], sN: [222, 96], eN: [232, 126], wN: [234, 156], sF: [170, 96], eF: [162, 126], wF: [160, 156], kN: [248, 176], aN: [254, 222], kF: [150, 186], aF: [104, 222] }),
  ],
  'nordic-curl': [
    p(STANDING, { head: [170, 66], neck: [170, 90], hip: [170, 152], sN: [177, 96], eN: [183, 126], wN: [185, 156], sF: [163, 96], eF: [157, 126], wF: [155, 156], kN: [176, 228], aN: [216, 232], kF: [164, 228], aF: [204, 234] }),
    p(STANDING, { head: [116, 130], neck: [132, 140], hip: [168, 168], sN: [138, 146], eN: [122, 178], wN: [110, 208], sF: [128, 150], eF: [114, 180], wF: [102, 208], kN: [176, 228], aN: [216, 232], kF: [164, 228], aF: [204, 234] }),
  ],
  'donkey-kick': [
    QUAD,
    p(QUAD, { kN: [226, 168], aN: [252, 132] }),
  ],
  'fire-hydrant': [
    QUAD,
    p(QUAD, { kN: [238, 196], aN: [244, 232] }),
  ],
  'hip-abduction': [
    p(SEATED, { kN: [196, 158], aN: [200, 222], kF: [186, 164], aF: [186, 222], eN: [140, 128], wN: [134, 156], eF: [126, 128], wF: [122, 156] }),
    p(SEATED, { kN: [238, 150], aN: [242, 214], kF: [146, 156], aF: [142, 214], eN: [140, 128], wN: [134, 156], eF: [126, 128], wF: [122, 156] }),
  ],
  'cable-kickback': [
    p(STANDING, { head: [190, 56], neck: [184, 80], hip: [166, 134], eN: [196, 104], wN: [214, 122], eF: [186, 108], wF: [202, 126], kN: [176, 178], aN: [180, 222], kF: [156, 180], aF: [146, 222] }),
    p(STANDING, { head: [190, 56], neck: [184, 80], hip: [166, 134], eN: [196, 104], wN: [214, 122], eF: [186, 108], wF: [202, 126], kN: [176, 178], aN: [180, 222], kF: [132, 168], aF: [96, 190] }),
  ],
  'hamstring-slide': [
    p(SUPINE, { hip: [176, 182], kN: [216, 170], aN: [224, 224], kF: [206, 176], aF: [212, 226] }),
    p(SUPINE, { hip: [176, 190], kN: [232, 198], aN: [282, 224], kF: [224, 204], aF: [270, 226] }),
  ],
  'overhead-press': [
    p(STANDING, { eN: [190, 104], wN: [186, 74], eF: [150, 104], wF: [154, 74] }),
    p(STANDING, { eN: [188, 56], wN: [186, 24], eF: [152, 56], wF: [154, 24] }),
  ],
  'lateral-raise': [
    FRONT,
    p(FRONT, { eN: [238, 72], wN: [270, 70], eF: [102, 72], wF: [70, 70] }),
  ],
  'front-raise': [
    STANDING,
    p(STANDING, { eN: [206, 84], wN: [236, 80], eF: [196, 92], wF: [224, 88] }),
  ],
  'rear-fly': [
    p(STANDING, { head: [204, 92], neck: [192, 108], hip: [142, 128], sN: [198, 114], eN: [196, 150], wN: [194, 184], sF: [182, 114], eF: [180, 150], wF: [178, 184], kN: [164, 176], aN: [176, 222], kF: [148, 176], aF: [158, 222] }),
    p(STANDING, { head: [204, 92], neck: [192, 108], hip: [142, 128], sN: [198, 114], eN: [230, 104], wN: [260, 98], sF: [182, 114], eF: [150, 96], wF: [122, 88], kN: [164, 176], aN: [176, 222], kF: [148, 176], aF: [158, 222] }),
  ],
  'face-pull': [
    p(FRONT, { eN: [222, 84], wN: [252, 76], eF: [118, 84], wF: [88, 76] }),
    p(FRONT, { eN: [236, 66], wN: [196, 52], eF: [104, 66], wF: [144, 52] }),
  ],
  'upright-row': [
    p(STANDING, { eN: [184, 102], wN: [182, 134], eF: [156, 102], wF: [158, 134] }),
    p(STANDING, { eN: [204, 72], wN: [178, 88], eF: [136, 72], wF: [162, 88] }),
  ],
  shrug: [
    p(STANDING, { eN: [184, 104], wN: [186, 138], eF: [156, 104], wF: [154, 138] }),
    p(STANDING, { neck: [170, 70], sN: [177, 58], eN: [184, 94], wN: [186, 128], sF: [163, 58], eF: [156, 94], wF: [154, 128] }),
  ],
  'landmine-press': [
    p(STANDING, { eN: [188, 104], wN: [182, 76], kN: [196, 176], aN: [206, 222], kF: [148, 178], aF: [134, 222] }),
    p(STANDING, { eN: [202, 62], wN: [226, 36], kN: [196, 176], aN: [206, 222], kF: [148, 178], aF: [134, 222] }),
  ],
  curl: [
    p(STANDING, { eN: [184, 102], wN: [186, 134], eF: [156, 102], wF: [154, 134] }),
    p(STANDING, { eN: [184, 102], wN: [196, 74], eF: [156, 102], wF: [144, 74] }),
  ],
  'preacher-curl': [
    p(SEATED, { head: [146, 58], neck: [146, 82], hip: [148, 144], sN: [154, 88], eN: [182, 118], wN: [208, 140], sF: [138, 88], eF: [166, 122], wF: [192, 144], kN: [196, 152], aN: [198, 222], kF: [186, 158], aF: [186, 222] }),
    p(SEATED, { head: [146, 58], neck: [146, 82], hip: [148, 144], sN: [154, 88], eN: [182, 118], wN: [196, 88], sF: [138, 88], eF: [166, 122], wF: [180, 92], kN: [196, 152], aN: [198, 222], kF: [186, 158], aF: [186, 222] }),
  ],
  'concentration-curl': [
    p(SEATED, { eN: [186, 150], wN: [196, 186], eF: [140, 130], wF: [150, 158], kN: [202, 156], aN: [214, 222], kF: [178, 164], aF: [176, 222] }),
    p(SEATED, { eN: [186, 150], wN: [178, 116], eF: [140, 130], wF: [150, 158], kN: [202, 156], aN: [214, 222], kF: [178, 164], aF: [176, 222] }),
  ],
  'triceps-pushdown': [
    p(STANDING, { eN: [184, 102], wN: [196, 104], eF: [156, 102], wF: [168, 104] }),
    p(STANDING, { eN: [184, 102], wN: [188, 136], eF: [156, 102], wF: [160, 136] }),
  ],
  'overhead-extension': [
    p(STANDING, { eN: [188, 52], wN: [184, 20], eF: [152, 52], wF: [156, 20] }),
    p(STANDING, { eN: [188, 52], wN: [168, 78], eF: [152, 52], wF: [172, 78] }),
  ],
  'skull-crusher': [
    p(BENCH, { eN: [118, 112], wN: [120, 80], eF: [108, 118], wF: [110, 86] }),
    p(BENCH, { eN: [118, 112], wN: [92, 128], eF: [108, 118], wF: [84, 134] }),
  ],
  kickback: [
    p(STANDING, { head: [202, 90], neck: [190, 106], hip: [144, 128], sN: [196, 112], eN: [168, 122], wN: [166, 154], sF: [180, 112], eF: [196, 142], wF: [212, 156], kN: [166, 176], aN: [178, 222], kF: [150, 176], aF: [158, 222] }),
    p(STANDING, { head: [202, 90], neck: [190, 106], hip: [144, 128], sN: [196, 112], eN: [168, 122], wN: [140, 118], sF: [180, 112], eF: [196, 142], wF: [212, 156], kN: [166, 176], aN: [178, 222], kF: [150, 176], aF: [158, 222] }),
  ],
  plank: [
    p(PRONE, { head: [94, 146], neck: [116, 152], hip: [200, 168], sN: [122, 158], eN: [124, 198], wN: [152, 230], sF: [114, 154], eF: [114, 194], wF: [140, 230] }),
    p(PRONE, { head: [94, 150], neck: [116, 156], hip: [200, 173], sN: [122, 162], eN: [124, 200], wN: [152, 230], sF: [114, 158], eF: [114, 196], wF: [140, 230] }),
  ],
  'side-plank': [
    p(PRONE, { head: [92, 108], neck: [114, 118], hip: [198, 158], sN: [120, 124], eN: [118, 176], wN: [120, 230], sF: [112, 120], eF: [96, 84], wF: [88, 48], kN: [242, 186], aN: [288, 220], kF: [238, 194], aF: [282, 226] }),
    p(PRONE, { head: [92, 114], neck: [114, 124], hip: [198, 164], sN: [120, 130], eN: [118, 180], wN: [120, 230], sF: [112, 126], eF: [96, 90], wF: [88, 54], kN: [242, 190], aN: [288, 220], kF: [238, 198], aF: [282, 226] }),
  ],
  'shoulder-tap': [
    PRONE,
    p(PRONE, { eN: [150, 168], wN: [128, 146] }),
  ],
  'dead-bug': [
    p(SUPINE, { eN: [108, 182], wN: [106, 148], eF: [100, 186], wF: [98, 152], kN: [206, 176], aN: [232, 196], kF: [196, 182], aF: [220, 202] }),
    p(SUPINE, { eN: [84, 196], wN: [56, 208], eF: [100, 186], wF: [98, 152], kN: [206, 176], aN: [232, 196], kF: [224, 206], aF: [272, 220] }),
  ],
  'bird-dog': [
    QUAD,
    p(QUAD, { eN: [96, 140], wN: [62, 136], kF: [238, 146], aF: [284, 142] }),
  ],
  crunch: [
    p(SUPINE, { eN: [92, 196], wN: [84, 212], eF: [86, 202], wF: [78, 218] }),
    p(SUPINE, { head: [98, 182], neck: [116, 192], sN: [122, 188], eN: [104, 172], wN: [98, 188], sF: [114, 194], eF: [98, 178], wF: [92, 194] }),
  ],
  'sit-up': [
    p(SUPINE, { eN: [128, 204], wN: [150, 214], eF: [120, 210], wF: [142, 220] }),
    p(SUPINE, { head: [168, 138], neck: [168, 162], hip: [176, 218], sN: [175, 168], eN: [192, 190], wN: [206, 204], sF: [161, 168], eF: [178, 194], wF: [194, 208], kN: [214, 182], aN: [222, 224] }),
  ],
  bicycle: [
    p(SUPINE, { head: [96, 190], neck: [114, 198], sN: [120, 194], eN: [100, 178], wN: [96, 194], sF: [112, 200], eF: [94, 184], wF: [90, 200], kN: [198, 178], aN: [222, 196], kF: [238, 204], aF: [286, 214] }),
    p(SUPINE, { head: [96, 190], neck: [114, 198], sN: [120, 194], eN: [100, 178], wN: [96, 194], sF: [112, 200], eF: [94, 184], wF: [90, 200], kN: [238, 198], aN: [286, 208], kF: [198, 184], aF: [220, 202] }),
  ],
  'reverse-crunch': [
    p(SUPINE, { kN: [210, 180], aN: [238, 202], kF: [200, 186], aF: [226, 208] }),
    p(SUPINE, { hip: [172, 196], kN: [190, 162], aN: [214, 176], kF: [182, 168], aF: [204, 182] }),
  ],
  'lying-leg-raise': [
    p(SUPINE, { kN: [230, 214], aN: [284, 220], kF: [224, 220], aF: [276, 226] }),
    p(SUPINE, { kN: [184, 168], aN: [188, 114], kF: [176, 172], aF: [178, 120] }),
  ],
  'hanging-raise': [
    HANG,
    p(HANG, { hip: [170, 162], kN: [214, 160], aN: [252, 172], kF: [206, 168], aF: [242, 182] }),
  ],
  'russian-twist': [
    p(SEATED, { head: [150, 72], neck: [152, 96], hip: [156, 158], sN: [160, 102], eN: [186, 122], wN: [208, 112], sF: [144, 102], eF: [170, 128], wF: [194, 118], kN: [204, 170], aN: [238, 196], kF: [194, 178], aF: [226, 204] }),
    p(SEATED, { head: [150, 72], neck: [152, 96], hip: [156, 158], sN: [160, 102], eN: [138, 126], wN: [114, 116], sF: [144, 102], eF: [124, 132], wF: [102, 124], kN: [204, 170], aN: [238, 196], kF: [194, 178], aF: [226, 204] }),
  ],
  'mountain-climber': [
    p(PRONE, { kN: [196, 196], aN: [176, 228], kF: [240, 190], aF: [286, 222] }),
    p(PRONE, { kN: [242, 188], aN: [288, 222], kF: [194, 200], aF: [172, 228] }),
  ],
  burpee: [
    p(STANDING, { head: [170, 30], neck: [170, 54], hip: [170, 116], sN: [177, 60], eN: [192, 34], wN: [198, 8], sF: [163, 60], eF: [148, 34], wF: [142, 8], kN: [178, 162], aN: [182, 206], kF: [162, 162], aF: [158, 206] }),
    p(PRONE, { head: [92, 164], neck: [114, 168], hip: [198, 184], sN: [120, 174], eN: [96, 202], sF: [112, 170], eF: [90, 198] }),
    p(STANDING, { head: [186, 88], neck: [178, 108], hip: [150, 150], sN: [184, 114], eN: [178, 152], wN: [176, 188], sF: [170, 114], eF: [164, 152], wF: [162, 188], kN: [192, 184], aN: [196, 222], kF: [168, 188], aF: [166, 222] }),
  ],
  'hollow-hold': [
    p(SUPINE, { head: [84, 196], neck: [106, 204], hip: [178, 216], sN: [112, 200], eN: [86, 184], wN: [58, 174], sF: [104, 206], eF: [80, 192], wF: [54, 182], kN: [230, 200], aN: [284, 192], kF: [224, 206], aF: [276, 200] }),
    p(SUPINE, { head: [84, 200], neck: [106, 208], hip: [178, 218], sN: [112, 204], eN: [86, 188], wN: [58, 178], sF: [104, 210], eF: [80, 196], wF: [54, 186], kN: [230, 204], aN: [284, 196], kF: [224, 210], aF: [276, 204] }),
  ],
  'flutter-kick': [
    p(SUPINE, { head: [86, 198], neck: [108, 206], sN: [114, 202], eN: [128, 222], wN: [148, 230], kN: [230, 192], aN: [284, 180], kF: [224, 212], aF: [278, 220] }),
    p(SUPINE, { head: [86, 198], neck: [108, 206], sN: [114, 202], eN: [128, 222], wN: [148, 230], kN: [230, 214], aN: [284, 222], kF: [224, 190], aF: [278, 178] }),
  ],
  'ab-wheel': [
    p(QUAD, { head: [116, 120], neck: [132, 132], hip: [198, 168], sN: [138, 138], eN: [134, 178], wN: [132, 216], sF: [128, 142], eF: [124, 180], wF: [122, 216], kN: [202, 228], aN: [238, 232], kF: [192, 230], aF: [226, 234] }),
    p(QUAD, { head: [78, 168], neck: [100, 172], hip: [202, 196], sN: [106, 178], eN: [86, 202], wN: [66, 220], sF: [98, 182], eF: [78, 206], wF: [58, 222], kN: [206, 228], aN: [240, 232], kF: [196, 230], aF: [228, 234] }),
  ],
  woodchopper: [
    p(STANDING, { eN: [204, 70], wN: [234, 48], eF: [194, 80], wF: [222, 58], kN: [182, 174], aN: [190, 222], kF: [156, 174], aF: [148, 222] }),
    p(STANDING, { head: [176, 48], neck: [174, 72], hip: [170, 132], eN: [150, 116], wN: [122, 142], eF: [142, 106], wF: [116, 132], kN: [182, 176], aN: [190, 222], kF: [156, 176], aF: [148, 222] }),
  ],
  pallof: [
    p(STANDING, { eN: [190, 104], wN: [196, 88], eF: [180, 112], wF: [188, 96], kN: [184, 174], aN: [192, 222], kF: [154, 174], aF: [146, 222] }),
    p(STANDING, { eN: [208, 96], wN: [240, 92], eF: [200, 104], wF: [232, 100], kN: [184, 174], aN: [192, 222], kF: [154, 174], aF: [146, 222] }),
  ],
  'jumping-jack': [
    FRONT,
    p(FRONT, { head: [170, 28], neck: [170, 52], hip: [170, 114], sN: [197, 58], eN: [226, 34], wN: [244, 8], sF: [143, 58], eF: [114, 34], wF: [96, 8], kN: [202, 160], aN: [224, 206], kF: [138, 160], aF: [116, 206] }),
  ],
  'high-knees': [
    p(STANDING, { eN: [192, 96], wN: [210, 84], eF: [150, 108], wF: [138, 132], kN: [214, 140], aN: [196, 184], kF: [162, 176], aF: [160, 222] }),
    p(STANDING, { eN: [150, 108], wN: [138, 132], eF: [148, 96], wF: [130, 84], kN: [178, 176], aN: [180, 222], kF: [126, 140], aF: [144, 184] }),
  ],
  inchworm: [
    p(STANDING, { head: [198, 110], neck: [188, 122], hip: [150, 132], sN: [194, 128], eN: [196, 168], wN: [198, 206], sF: [180, 128], eF: [182, 168], wF: [184, 206], kN: [164, 178], aN: [172, 222], kF: [148, 178], aF: [154, 222] }),
    PRONE,
  ],
  'bear-crawl': [
    p(QUAD, { hip: [198, 146], kN: [204, 206], aN: [232, 228], kF: [194, 208], aF: [222, 230] }),
    p(QUAD, { hip: [198, 146], eN: [104, 188], wN: [96, 228], kF: [182, 202], aF: [206, 228], kN: [212, 210], aN: [242, 228] }),
  ],
};

export const FRONT_PATTERNS = new Set<MovementPattern>([
  'chest-fly', 'lateral-raise', 'face-pull', 'jumping-jack', 'lateral-lunge', 'hip-abduction', 'pull-up', 'lat-pulldown',
]);

const DURATIONS: Partial<Record<MovementPattern, number>> = {
  plank: 2600, 'side-plank': 2600, 'wall-sit': 2600, 'hollow-hold': 2600,
  'mountain-climber': 850, 'flutter-kick': 900, 'high-knees': 900,
  'jumping-jack': 1000, burpee: 2300, 'hindu-push-up': 2400,
  'clap-push-up': 1300, 'jump-squat': 1300, bicycle: 1200,
  'nordic-curl': 2800, 'kettlebell-swing': 1400,
};

export function patternDuration(pattern: MovementPattern, variant?: ExerciseVariant): number {
  if (variant === 'negative') return 3400;
  return DURATIONS[pattern] ?? 1700;
}

const JOINTS: (keyof Pose)[] = ['head', 'neck', 'hip', 'sN', 'eN', 'wN', 'sF', 'eF', 'wF', 'kN', 'aN', 'kF', 'aF'];

function lerpPose(a: Pose, b: Pose, t: number): Pose {
  const out = {} as Pose;
  for (const joint of JOINTS) {
    out[joint] = [a[joint][0] + (b[joint][0] - a[joint][0]) * t, a[joint][1] + (b[joint][1] - a[joint][1]) * t];
  }
  return out;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Pose at a looping phase in [0, 1). Phase 0 is the start position. */
export function poseAt(pattern: MovementPattern, phase: number, variant?: ExerciseVariant): Pose {
  const frames = KEYFRAMES[pattern];
  const cycle = ((phase % 1) + 1) % 1;
  let pose: Pose;
  if (frames.length === 2) {
    const tri = cycle < 0.5 ? cycle * 2 : 2 - cycle * 2;
    pose = lerpPose(frames[0]!, frames[1]!, smooth(tri));
  } else {
    // Ping-pong through extra keyframes (hindu flow, burpee).
    const span = (frames.length - 1) * 2;
    const pos = cycle * span;
    const index = Math.floor(pos) % span;
    const frac = smooth(pos - Math.floor(pos));
    const from = index < frames.length ? frames[index]! : frames[span - index]!;
    const nextIndex = (index + 1) % span;
    const to = nextIndex < frames.length ? frames[nextIndex]! : frames[span - nextIndex]!;
    pose = lerpPose(from, to, frac);
  }
  return applyVariant(pose, pattern, variant);
}

function applyVariant(pose: Pose, pattern: MovementPattern, variant?: ExerciseVariant): Pose {
  if (!variant) return pose;
  const out = { ...pose };
  if (pattern === 'pull-up' || pattern === 'lat-pulldown') {
    if (variant === 'wide') { out.wN = [pose.wN[0] + 26, pose.wN[1]]; out.wF = [pose.wF[0] - 26, pose.wF[1]]; out.eN = [pose.eN[0] + 14, pose.eN[1]]; out.eF = [pose.eF[0] - 14, pose.eF[1]]; }
    if (variant === 'close' || variant === 'neutral') { out.wN = [pose.wN[0] - 20, pose.wN[1]]; out.wF = [pose.wF[0] + 20, pose.wF[1]]; }
    if (variant === 'chin-up') { out.wN = [pose.wN[0] - 8, pose.wN[1]]; out.wF = [pose.wF[0] + 8, pose.wF[1]]; }
  }
  if (variant === 'single-leg' && (pattern === 'calf-raise' || pattern === 'split-squat')) {
    out.kF = [pose.kN[0] - 6, pose.kN[1] + 14];
    out.aF = [pose.kN[0] - 2, pose.kN[1] + 44];
  }
  return out;
}

export function keyframeCount(pattern: MovementPattern): number {
  return KEYFRAMES[pattern].length;
}

export const ALL_PATTERNS = Object.keys(KEYFRAMES) as MovementPattern[];
