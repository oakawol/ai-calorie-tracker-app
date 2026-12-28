import type { AppIconSlug } from '../src/data/appIcons';

// Keep each literal require visible to Metro, but evaluate only the selected
// asset on startup or when a thumbnail becomes visible in the picker.
const loaders: Record<AppIconSlug, () => number> = {
  default: () => require('../assets/app-icons/thumbs/default.webp'),
  diwali: () => require('../assets/app-icons/thumbs/diwali.webp'),
  holi: () => require('../assets/app-icons/thumbs/holi.webp'),
  eid: () => require('../assets/app-icons/thumbs/eid.webp'),
  christmas: () => require('../assets/app-icons/thumbs/christmas.webp'),
  'new-year': () => require('../assets/app-icons/thumbs/new-year.webp'),
  'independence-day': () => require('../assets/app-icons/thumbs/independence-day.webp'),
  'republic-day': () => require('../assets/app-icons/thumbs/republic-day.webp'),
  'raksha-bandhan': () => require('../assets/app-icons/thumbs/raksha-bandhan.webp'),
  janmashtami: () => require('../assets/app-icons/thumbs/janmashtami.webp'),
  navratri: () => require('../assets/app-icons/thumbs/navratri.webp'),
  halloween: () => require('../assets/app-icons/thumbs/halloween.webp'),
  'mango-summer': () => require('../assets/app-icons/thumbs/mango-summer.webp'),
  monsoon: () => require('../assets/app-icons/thumbs/monsoon.webp'),
  winter: () => require('../assets/app-icons/thumbs/winter.webp'),
  'makar-sankranti': () => require('../assets/app-icons/thumbs/makar-sankranti.webp'),
  lohri: () => require('../assets/app-icons/thumbs/lohri.webp'),
  pongal: () => require('../assets/app-icons/thumbs/pongal.webp'),
  'basant-panchami': () => require('../assets/app-icons/thumbs/basant-panchami.webp'),
  'maha-shivratri': () => require('../assets/app-icons/thumbs/maha-shivratri.webp'),
  'ram-navami': () => require('../assets/app-icons/thumbs/ram-navami.webp'),
  'hanuman-jayanti': () => require('../assets/app-icons/thumbs/hanuman-jayanti.webp'),
  'ganesh-chaturthi': () => require('../assets/app-icons/thumbs/ganesh-chaturthi.webp'),
  'durga-puja': () => require('../assets/app-icons/thumbs/durga-puja.webp'),
  dussehra: () => require('../assets/app-icons/thumbs/dussehra.webp'),
  valentine: () => require('../assets/app-icons/thumbs/valentine.webp'),
  ramadan: () => require('../assets/app-icons/thumbs/ramadan.webp'),
  'eid-al-adha': () => require('../assets/app-icons/thumbs/eid-al-adha.webp'),
};

const sources: Partial<Record<AppIconSlug, number>> = {};
export function appIconSource(slug: AppIconSlug): number {
  // A restored slug may have come from a newer build.
  if (!Object.prototype.hasOwnProperty.call(loaders, slug)) slug = 'default';
  return sources[slug] ?? (sources[slug] = loaders[slug]());
}
