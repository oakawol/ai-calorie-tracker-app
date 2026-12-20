export const FESTIVAL_DRESS_SLUGS = ['diwali', 'holi', 'navratri', 'eid', 'ramadan', 'christmas', 'raksha-bandhan', 'valentine'] as const;
export type FestivalDressSlug = typeof FESTIVAL_DRESS_SLUGS[number];

const FESTIVAL_SPRITES: Record<FestivalDressSlug, number> = {
  'diwali': require('../assets/festival-sprites/diwali-male-01.webp'),
  'holi': require('../assets/festival-sprites/holi-male-01.webp'),
  'navratri': require('../assets/festival-sprites/navratri-male-01.webp'),
  'eid': require('../assets/festival-sprites/eid-male-01.webp'),
  'ramadan': require('../assets/festival-sprites/ramadan-male-01.webp'),
  'christmas': require('../assets/festival-sprites/christmas-male-01.webp'),
  'raksha-bandhan': require('../assets/festival-sprites/raksha-bandhan-male-01.webp'),
  'valentine': require('../assets/festival-sprites/valentine-male-01.webp'),
};

/**
 * Only the male 01 festival dress is kept. Any old sprite id maps to it
 * so saved profiles still show the festival companion.
 */
export function festivalSpriteSource(slug: string | null | undefined, spriteId: string | null | undefined): number | null {
  if (!slug || !spriteId) return null;
  return FESTIVAL_SPRITES[slug as FestivalDressSlug] ?? null;
}
