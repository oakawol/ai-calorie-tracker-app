/**
 * Chat camera filters.
 *
 * One shared definition drives three places so they can never drift apart:
 * the live preview tint in the camera, the photo bake, and the server side
 * video bake. `tint` plus `tintOpacity` is the colour wash. The
 * saturation, brightness and contrast values are multipliers where 1 means
 * no change, so a baker can blend them towards 1 by the chosen intensity:
 * effective = 1 + (hint - 1) * intensity. Tint opacity scales the same way:
 * effectiveOpacity = tintOpacity * intensity.
 */
export type CameraFilter = {
  /** Stable kebab-case id. This is what gets sent with a photo or video. */
  id: string;
  /** Name shown in the filter strip. */
  label: string;
  /** Colour wash, as a hex colour. */
  tint: string;
  /** Strength of the colour wash at full intensity, from 0 to 1. */
  tintOpacity: number;
  /** Saturation multiplier hint. 1 is neutral, 0 is fully grey. */
  saturation: number;
  /** Brightness multiplier hint. 1 is neutral. */
  brightness: number;
  /** Contrast multiplier hint. 1 is neutral. */
  contrast: number;
};

export const CAMERA_FILTERS: readonly CameraFilter[] = [
  { id: 'original', label: 'Original', tint: '#000000', tintOpacity: 0, saturation: 1, brightness: 1, contrast: 1 },
  { id: 'golden-hour', label: 'Golden Hour', tint: '#FF9E3D', tintOpacity: 0.22, saturation: 1.18, brightness: 1.05, contrast: 1.04 },
  { id: 'farm-morning', label: 'Farm Morning', tint: '#FFE9A8', tintOpacity: 0.16, saturation: 1.08, brightness: 1.09, contrast: 0.97 },
  { id: 'matcha', label: 'Matcha', tint: '#7FA653', tintOpacity: 0.2, saturation: 0.94, brightness: 1.03, contrast: 0.98 },
  { id: 'rose', label: 'Rose', tint: '#F28BA8', tintOpacity: 0.2, saturation: 1.1, brightness: 1.05, contrast: 0.98 },
  { id: 'peach', label: 'Peach', tint: '#FFB287', tintOpacity: 0.2, saturation: 1.06, brightness: 1.07, contrast: 0.96 },
  { id: 'vintage', label: 'Vintage', tint: '#C89B6A', tintOpacity: 0.24, saturation: 0.72, brightness: 1.02, contrast: 0.9 },
  { id: 'film', label: 'Film', tint: '#8A7A5F', tintOpacity: 0.14, saturation: 0.88, brightness: 0.99, contrast: 1.12 },
  { id: 'mono', label: 'Mono', tint: '#808080', tintOpacity: 0.1, saturation: 0, brightness: 1.02, contrast: 1.08 },
  { id: 'noir', label: 'Noir', tint: '#1A1A22', tintOpacity: 0.26, saturation: 0, brightness: 0.92, contrast: 1.32 },
  { id: 'sepia', label: 'Sepia', tint: '#A9743F', tintOpacity: 0.34, saturation: 0.42, brightness: 1.01, contrast: 0.98 },
  { id: 'cool-blue', label: 'Cool Blue', tint: '#5B8DEF', tintOpacity: 0.2, saturation: 0.96, brightness: 1.02, contrast: 1.05 },
  { id: 'ocean', label: 'Ocean', tint: '#1E7F86', tintOpacity: 0.24, saturation: 1.16, brightness: 1.01, contrast: 1.08 },
  { id: 'sunset', label: 'Sunset', tint: '#F2622E', tintOpacity: 0.26, saturation: 1.22, brightness: 1.02, contrast: 1.06 },
  { id: 'lavender', label: 'Lavender', tint: '#A78BDB', tintOpacity: 0.22, saturation: 0.98, brightness: 1.06, contrast: 0.96 },
  { id: 'mint', label: 'Mint', tint: '#7FD8BE', tintOpacity: 0.2, saturation: 1.02, brightness: 1.07, contrast: 0.96 },
  { id: 'honey', label: 'Honey', tint: '#E3A008', tintOpacity: 0.24, saturation: 1.14, brightness: 1.04, contrast: 1.03 },
  { id: 'cocoa', label: 'Cocoa', tint: '#6B4226', tintOpacity: 0.26, saturation: 0.9, brightness: 0.97, contrast: 1.06 },
  { id: 'berry', label: 'Berry', tint: '#A4133C', tintOpacity: 0.24, saturation: 1.18, brightness: 1.0, contrast: 1.07 },
  { id: 'neon-night', label: 'Neon Night', tint: '#7B2FF7', tintOpacity: 0.28, saturation: 1.42, brightness: 0.98, contrast: 1.22 },
  { id: 'dreamy', label: 'Dreamy', tint: '#F6C6EA', tintOpacity: 0.24, saturation: 0.92, brightness: 1.11, contrast: 0.88 },
  { id: 'soft-glow', label: 'Soft Glow', tint: '#FFF1D6', tintOpacity: 0.2, saturation: 0.96, brightness: 1.1, contrast: 0.92 },
  { id: 'vivid', label: 'Vivid', tint: '#FF5C39', tintOpacity: 0.1, saturation: 1.48, brightness: 1.03, contrast: 1.14 },
  { id: 'faded', label: 'Faded', tint: '#D8D2C4', tintOpacity: 0.22, saturation: 0.62, brightness: 1.08, contrast: 0.84 },
  { id: 'autumn', label: 'Autumn', tint: '#B4551F', tintOpacity: 0.26, saturation: 1.12, brightness: 1.0, contrast: 1.05 },
  { id: 'winter', label: 'Winter', tint: '#BFD9E8', tintOpacity: 0.24, saturation: 0.78, brightness: 1.08, contrast: 0.98 },
  { id: 'candy', label: 'Candy', tint: '#FF7AC6', tintOpacity: 0.26, saturation: 1.34, brightness: 1.07, contrast: 1.02 },
  { id: 'retro-game', label: 'Retro Game', tint: '#2FBF71', tintOpacity: 0.18, saturation: 1.38, brightness: 1.02, contrast: 1.2 },
];

/**
 * Look a filter up by id. Unknown, empty or missing ids fall back to
 * Original, so a stale id from an older app version can never break a bake.
 */
export function filterById(id?: string | null): CameraFilter {
  const fallback = CAMERA_FILTERS[0] as CameraFilter;
  if (!id) return fallback;
  return CAMERA_FILTERS.find((filter) => filter.id === id) ?? fallback;
}
