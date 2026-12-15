export const FESTIVAL_DRESS_SLUGS = ['diwali', 'holi', 'navratri', 'eid', 'ramadan', 'christmas', 'raksha-bandhan', 'valentine'] as const;
export type FestivalDressSlug = typeof FESTIVAL_DRESS_SLUGS[number];

const FESTIVAL_SPRITES: Record<FestivalDressSlug, Record<string, number>> = {
  'diwali': {
    'male-01': require('../assets/festival-sprites/diwali-male-01.webp'),
    'male-02': require('../assets/festival-sprites/diwali-male-02.webp'),
    'male-03': require('../assets/festival-sprites/diwali-male-03.webp'),
    'female-01': require('../assets/festival-sprites/diwali-female-01.webp'),
    'female-02': require('../assets/festival-sprites/diwali-female-02.webp'),
    'female-03': require('../assets/festival-sprites/diwali-female-03.webp'),
  },
  'holi': {
    'male-01': require('../assets/festival-sprites/holi-male-01.webp'),
    'male-02': require('../assets/festival-sprites/holi-male-02.webp'),
    'male-03': require('../assets/festival-sprites/holi-male-03.webp'),
    'female-01': require('../assets/festival-sprites/holi-female-01.webp'),
    'female-02': require('../assets/festival-sprites/holi-female-02.webp'),
    'female-03': require('../assets/festival-sprites/holi-female-03.webp'),
  },
  'navratri': {
    'male-01': require('../assets/festival-sprites/navratri-male-01.webp'),
    'male-02': require('../assets/festival-sprites/navratri-male-02.webp'),
    'male-03': require('../assets/festival-sprites/navratri-male-03.webp'),
    'female-01': require('../assets/festival-sprites/navratri-female-01.webp'),
    'female-02': require('../assets/festival-sprites/navratri-female-02.webp'),
    'female-03': require('../assets/festival-sprites/navratri-female-03.webp'),
  },
  'eid': {
    'male-01': require('../assets/festival-sprites/eid-male-01.webp'),
    'male-02': require('../assets/festival-sprites/eid-male-02.webp'),
    'male-03': require('../assets/festival-sprites/eid-male-03.webp'),
    'female-01': require('../assets/festival-sprites/eid-female-01.webp'),
    'female-02': require('../assets/festival-sprites/eid-female-02.webp'),
    'female-03': require('../assets/festival-sprites/eid-female-03.webp'),
  },
  'ramadan': {
    'male-01': require('../assets/festival-sprites/ramadan-male-01.webp'),
    'male-02': require('../assets/festival-sprites/ramadan-male-02.webp'),
    'male-03': require('../assets/festival-sprites/ramadan-male-03.webp'),
    'female-01': require('../assets/festival-sprites/ramadan-female-01.webp'),
    'female-02': require('../assets/festival-sprites/ramadan-female-02.webp'),
    'female-03': require('../assets/festival-sprites/ramadan-female-03.webp'),
  },
  'christmas': {
    'male-01': require('../assets/festival-sprites/christmas-male-01.webp'),
    'male-02': require('../assets/festival-sprites/christmas-male-02.webp'),
    'male-03': require('../assets/festival-sprites/christmas-male-03.webp'),
    'female-01': require('../assets/festival-sprites/christmas-female-01.webp'),
    'female-02': require('../assets/festival-sprites/christmas-female-02.webp'),
    'female-03': require('../assets/festival-sprites/christmas-female-03.webp'),
  },
  'raksha-bandhan': {
    'male-01': require('../assets/festival-sprites/raksha-bandhan-male-01.webp'),
    'male-02': require('../assets/festival-sprites/raksha-bandhan-male-02.webp'),
    'male-03': require('../assets/festival-sprites/raksha-bandhan-male-03.webp'),
    'female-01': require('../assets/festival-sprites/raksha-bandhan-female-01.webp'),
    'female-02': require('../assets/festival-sprites/raksha-bandhan-female-02.webp'),
    'female-03': require('../assets/festival-sprites/raksha-bandhan-female-03.webp'),
  },
  'valentine': {
    'male-01': require('../assets/festival-sprites/valentine-male-01.webp'),
    'male-02': require('../assets/festival-sprites/valentine-male-02.webp'),
    'male-03': require('../assets/festival-sprites/valentine-male-03.webp'),
    'female-01': require('../assets/festival-sprites/valentine-female-01.webp'),
    'female-02': require('../assets/festival-sprites/valentine-female-02.webp'),
    'female-03': require('../assets/festival-sprites/valentine-female-03.webp'),
  },
};

export function festivalSpriteSource(slug: string | null | undefined, spriteId: string | null | undefined): number | null {
  if (!slug || !spriteId) return null;
  const set = FESTIVAL_SPRITES[slug as FestivalDressSlug];
  return set?.[spriteId] ?? null;
}
