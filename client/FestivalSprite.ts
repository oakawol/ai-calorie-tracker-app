import type { FestivalBadgeSlug } from '../shared/festivalBadgeStyle';
import { EXTRA_CELEBRATION_SLUGS } from '../shared/homeCelebrations';

export const FESTIVAL_DRESS_SLUGS = [
  'new-year', 'lohri', 'makar-sankranti', 'pongal', 'basant-panchami',
  'republic-day', 'valentine', 'maha-shivratri', 'ramadan', 'holi', 'eid',
  'ram-navami', 'hanuman-jayanti', 'eid-al-adha', 'independence-day',
  'raksha-bandhan', 'janmashtami', 'ganesh-chaturthi', 'navratri',
  'durga-puja', 'dussehra', 'halloween', 'diwali', 'christmas',
  ...EXTRA_CELEBRATION_SLUGS,
] as const satisfies readonly FestivalBadgeSlug[];
export type FestivalDressSlug = typeof FESTIVAL_DRESS_SLUGS[number];

// Only the displayed image mounts and decodes; these are bundled asset IDs.
const FESTIVAL_SPRITES: Record<FestivalDressSlug, number> = {
  'new-year': require('../assets/festival-sprites/home-badges/new-year.webp'),
  lohri: require('../assets/festival-sprites/home-badges/lohri.webp'),
  'makar-sankranti': require('../assets/festival-sprites/home-badges/makar-sankranti.webp'),
  pongal: require('../assets/festival-sprites/home-badges/pongal.webp'),
  'basant-panchami': require('../assets/festival-sprites/home-badges/basant-panchami.webp'),
  'republic-day': require('../assets/festival-sprites/home-badges/republic-day.webp'),
  valentine: require('../assets/festival-sprites/home-badges/valentine.webp'),
  'maha-shivratri': require('../assets/festival-sprites/home-badges/maha-shivratri.webp'),
  ramadan: require('../assets/festival-sprites/home-badges/ramadan.webp'),
  holi: require('../assets/festival-sprites/home-badges/holi.webp'),
  eid: require('../assets/festival-sprites/home-badges/eid.webp'),
  'ram-navami': require('../assets/festival-sprites/home-badges/ram-navami.webp'),
  'hanuman-jayanti': require('../assets/festival-sprites/home-badges/hanuman-jayanti.webp'),
  'eid-al-adha': require('../assets/festival-sprites/home-badges/eid-al-adha.webp'),
  'independence-day': require('../assets/festival-sprites/home-badges/independence-day.webp'),
  'raksha-bandhan': require('../assets/festival-sprites/home-badges/raksha-bandhan.webp'),
  janmashtami: require('../assets/festival-sprites/home-badges/janmashtami.webp'),
  'ganesh-chaturthi': require('../assets/festival-sprites/home-badges/ganesh-chaturthi.webp'),
  navratri: require('../assets/festival-sprites/home-badges/navratri.webp'),
  'durga-puja': require('../assets/festival-sprites/home-badges/durga-puja.webp'),
  dussehra: require('../assets/festival-sprites/home-badges/dussehra.webp'),
  halloween: require('../assets/festival-sprites/home-badges/halloween.webp'),
  diwali: require('../assets/festival-sprites/home-badges/diwali.webp'),
  christmas: require('../assets/festival-sprites/home-badges/christmas.webp'),
  'gudi-padwa-ugadi': require('../assets/festival-sprites/home-badges/gudi-padwa-ugadi.webp'),
  'vaisakhi': require('../assets/festival-sprites/home-badges/vaisakhi.webp'),
  'bohag-bihu': require('../assets/festival-sprites/home-badges/bohag-bihu.webp'),
  'onam': require('../assets/festival-sprites/home-badges/onam.webp'),
  'chhath-puja': require('../assets/festival-sprites/home-badges/chhath-puja.webp'),
  'guru-nanak-jayanti': require('../assets/festival-sprites/home-badges/guru-nanak-jayanti.webp'),
  'mahavir-jayanti': require('../assets/festival-sprites/home-badges/mahavir-jayanti.webp'),
  'buddha-purnima': require('../assets/festival-sprites/home-badges/buddha-purnima.webp'),
  'rath-yatra': require('../assets/festival-sprites/home-badges/rath-yatra.webp'),
  'dhanteras': require('../assets/festival-sprites/home-badges/dhanteras.webp'),
  'bhai-dooj': require('../assets/festival-sprites/home-badges/bhai-dooj.webp'),
  'karwa-chauth': require('../assets/festival-sprites/home-badges/karwa-chauth.webp'),
  'akshaya-tritiya': require('../assets/festival-sprites/home-badges/akshaya-tritiya.webp'),
  'gandhi-jayanti': require('../assets/festival-sprites/home-badges/gandhi-jayanti.webp'),
  'teachers-day': require('../assets/festival-sprites/home-badges/teachers-day.webp'),
  'childrens-day': require('../assets/festival-sprites/home-badges/childrens-day.webp'),
  'national-sports-day': require('../assets/festival-sprites/home-badges/national-sports-day.webp'),
  'national-youth-day': require('../assets/festival-sprites/home-badges/national-youth-day.webp'),
  'muharram': require('../assets/festival-sprites/home-badges/muharram.webp'),
  'milad-un-nabi': require('../assets/festival-sprites/home-badges/milad-un-nabi.webp'),
  'princess-day': require('../assets/festival-sprites/home-badges/princess-day.webp'),
  'womens-day': require('../assets/festival-sprites/home-badges/womens-day.webp'),
  'mens-day': require('../assets/festival-sprites/home-badges/mens-day.webp'),
  'pride-month': require('../assets/festival-sprites/home-badges/pride-month.webp'),
  'trans-visibility-day': require('../assets/festival-sprites/home-badges/trans-visibility-day.webp'),
  'idahobit': require('../assets/festival-sprites/home-badges/idahobit.webp'),
  'girl-child-day': require('../assets/festival-sprites/home-badges/girl-child-day.webp'),
  'world-water-day': require('../assets/festival-sprites/home-badges/world-water-day.webp'),
  'world-health-day': require('../assets/festival-sprites/home-badges/world-health-day.webp'),
  'earth-day': require('../assets/festival-sprites/home-badges/earth-day.webp'),
  'environment-day': require('../assets/festival-sprites/home-badges/environment-day.webp'),
  'yoga-day': require('../assets/festival-sprites/home-badges/yoga-day.webp'),
  'world-food-day': require('../assets/festival-sprites/home-badges/world-food-day.webp'),
  'mental-health-day': require('../assets/festival-sprites/home-badges/mental-health-day.webp'),
  'friendship-day': require('../assets/festival-sprites/home-badges/friendship-day.webp'),
  'kindness-day': require('../assets/festival-sprites/home-badges/kindness-day.webp'),
  'mothers-day': require('../assets/festival-sprites/home-badges/mothers-day.webp'),
  'fathers-day': require('../assets/festival-sprites/home-badges/fathers-day.webp'),
  'easter': require('../assets/festival-sprites/home-badges/easter.webp'),
  'good-friday': require('../assets/festival-sprites/home-badges/good-friday.webp'),
  'happiness-day': require('../assets/festival-sprites/home-badges/happiness-day.webp'),
  'disability-day': require('../assets/festival-sprites/home-badges/disability-day.webp'),
  'national-girl-child-day': require('../assets/festival-sprites/home-badges/national-girl-child-day.webp'),
  'world-heart-day': require('../assets/festival-sprites/home-badges/world-heart-day.webp'),
  'rose-day': require('../assets/festival-sprites/home-badges/rose-day.webp'),
  'propose-day': require('../assets/festival-sprites/home-badges/propose-day.webp'),
  'chocolate-day': require('../assets/festival-sprites/home-badges/chocolate-day.webp'),
  'teddy-day': require('../assets/festival-sprites/home-badges/teddy-day.webp'),
  'promise-day': require('../assets/festival-sprites/home-badges/promise-day.webp'),
  'hug-day': require('../assets/festival-sprites/home-badges/hug-day.webp'),
  'kiss-day': require('../assets/festival-sprites/home-badges/kiss-day.webp'),
};

export function festivalBadgeSource(slug: string | null | undefined): number | null {
  return slug && Object.prototype.hasOwnProperty.call(FESTIVAL_SPRITES, slug)
    ? FESTIVAL_SPRITES[slug as FestivalDressSlug] : null;
}

// Preserve the existing old-avatar mapping for any other consumers.
export function festivalSpriteSource(slug: string | null | undefined, spriteId: string | null | undefined): number | null {
  return spriteId ? festivalBadgeSource(slug) : null;
}
