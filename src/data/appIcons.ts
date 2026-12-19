export const APP_ICON_SLUGS = [
  'default', 'diwali', 'holi', 'eid', 'christmas', 'new-year',
  'independence-day', 'republic-day', 'raksha-bandhan', 'janmashtami', 'navratri',
  'halloween', 'mango-summer', 'monsoon', 'winter', 'makar-sankranti', 'lohri',
  'pongal', 'basant-panchami', 'maha-shivratri', 'ram-navami', 'hanuman-jayanti',
  'ganesh-chaturthi', 'durga-puja', 'dussehra', 'valentine', 'ramadan', 'eid-al-adha',
] as const;
export type AppIconSlug = typeof APP_ICON_SLUGS[number];
export const DEFAULT_APP_ICON_SLUG: AppIconSlug = 'winter';
export function appIconNeedsSync(target: AppIconSlug, stored: string | null, nativeCurrent: string | null, platform: string) {
  if (stored !== target) return true;
  if (nativeCurrent !== null) return nativeCurrent !== target;
  return platform === 'ios';
}
export interface FestivalWindow { slug: AppIconSlug; name: string; greeting: string; start: string; end: string; priority: number }
const w = (slug: AppIconSlug, name: string, greeting: string, start: string, end: string, priority = 80): FestivalWindow => ({ slug, name, greeting, start, end, priority });
// Duration rule from owner. New Year Dec 30 to Jan 2. Ganesh Chaturthi
// 13 days. Navratri 9 days. Durga Puja full puja period. Ramadan full
// month. Other multi day festivals cover their full period. Single day
// festivals show for one day only. Same windows drive icon Home
// decoration and festival sprite dress after preview approval.
export const FESTIVAL_WINDOWS: FestivalWindow[] = [
  w('new-year','New Year','Happy New Year','2025-12-30','2026-01-02'), w('new-year','New Year','Happy New Year','2026-12-30','2027-01-02'), w('new-year','New Year','Happy New Year','2027-12-30','2028-01-02'),
  w('lohri','Lohri','Happy Lohri','2026-01-13','2026-01-13',100), w('lohri','Lohri','Happy Lohri','2027-01-14','2027-01-14',100), w('lohri','Lohri','Happy Lohri','2028-01-14','2028-01-14',100),
  w('makar-sankranti','Makar Sankranti','Happy Makar Sankranti','2026-01-14','2026-01-14',100), w('makar-sankranti','Makar Sankranti','Happy Makar Sankranti','2027-01-15','2027-01-15',100), w('makar-sankranti','Makar Sankranti','Happy Makar Sankranti','2028-01-15','2028-01-15',100),
  w('pongal','Pongal','Happy Pongal','2026-01-13','2026-01-16',70), w('pongal','Pongal','Happy Pongal','2027-01-14','2027-01-17',70), w('pongal','Pongal','Happy Pongal','2028-01-14','2028-01-17',70),
  w('basant-panchami','Basant Panchami','Happy Basant Panchami','2026-01-23','2026-01-23'), w('basant-panchami','Basant Panchami','Happy Basant Panchami','2027-02-11','2027-02-11'), w('basant-panchami','Basant Panchami','Happy Basant Panchami','2028-02-01','2028-02-01'),
  w('republic-day','Republic Day','Happy Republic Day','2026-01-26','2026-01-26'), w('republic-day','Republic Day','Happy Republic Day','2027-01-26','2027-01-26'), w('republic-day','Republic Day','Happy Republic Day','2028-01-26','2028-01-26'),
  w('valentine','Valentine','Happy Valentine Day','2026-02-14','2026-02-14'), w('valentine','Valentine','Happy Valentine Day','2027-02-14','2027-02-14'), w('valentine','Valentine','Happy Valentine Day','2028-02-14','2028-02-14'),
  w('maha-shivratri','Maha Shivratri','Happy Maha Shivratri','2026-02-15','2026-02-15'), w('maha-shivratri','Maha Shivratri','Happy Maha Shivratri','2027-03-06','2027-03-06'), w('maha-shivratri','Maha Shivratri','Happy Maha Shivratri','2028-02-23','2028-02-23'),
  w('ramadan','Ramadan','Ramadan Mubarak','2026-02-19','2026-03-20',40), w('ramadan','Ramadan','Ramadan Mubarak','2027-02-09','2027-03-09',40), w('ramadan','Ramadan','Ramadan Mubarak','2028-01-29','2028-02-26',40),
  w('holi','Holi','Happy Holi','2026-03-03','2026-03-04',100), w('holi','Holi','Happy Holi','2027-03-21','2027-03-23',100), w('holi','Holi','Happy Holi','2028-03-10','2028-03-11',100),
  w('eid','Eid','Eid Mubarak','2026-03-20','2026-03-21',110), w('eid','Eid','Eid Mubarak','2027-03-09','2027-03-10',110), w('eid','Eid','Eid Mubarak','2028-02-26','2028-02-27',110),
  w('ram-navami','Ram Navami','Happy Ram Navami','2026-03-26','2026-03-26'), w('ram-navami','Ram Navami','Happy Ram Navami','2027-04-15','2027-04-15'), w('ram-navami','Ram Navami','Happy Ram Navami','2028-04-03','2028-04-03'),
  w('hanuman-jayanti','Hanuman Jayanti','Happy Hanuman Jayanti','2026-04-02','2026-04-02'), w('hanuman-jayanti','Hanuman Jayanti','Happy Hanuman Jayanti','2027-04-20','2027-04-20'), w('hanuman-jayanti','Hanuman Jayanti','Happy Hanuman Jayanti','2028-04-09','2028-04-09'),
  w('eid-al-adha','Eid al Adha','Eid al Adha Mubarak','2026-05-27','2026-05-28',110), w('eid-al-adha','Eid al Adha','Eid al Adha Mubarak','2027-05-16','2027-05-17',110), w('eid-al-adha','Eid al Adha','Eid al Adha Mubarak','2028-05-05','2028-05-06',110),
  w('independence-day','Independence Day','Happy Independence Day','2026-08-15','2026-08-15'), w('independence-day','Independence Day','Happy Independence Day','2027-08-15','2027-08-15'), w('independence-day','Independence Day','Happy Independence Day','2028-08-15','2028-08-15'),
  w('raksha-bandhan','Raksha Bandhan','Happy Raksha Bandhan','2026-08-28','2026-08-28',100), w('raksha-bandhan','Raksha Bandhan','Happy Raksha Bandhan','2027-08-16','2027-08-16',100), w('raksha-bandhan','Raksha Bandhan','Happy Raksha Bandhan','2028-08-04','2028-08-04',100),
  w('janmashtami','Janmashtami','Happy Janmashtami','2026-09-04','2026-09-04',100), w('janmashtami','Janmashtami','Happy Janmashtami','2027-08-25','2027-08-25',100), w('janmashtami','Janmashtami','Happy Janmashtami','2028-08-13','2028-08-13',100),
  w('ganesh-chaturthi','Ganesh Chaturthi','Happy Ganesh Chaturthi','2026-09-14','2026-09-26',70), w('ganesh-chaturthi','Ganesh Chaturthi','Happy Ganesh Chaturthi','2027-09-03','2027-09-15',70), w('ganesh-chaturthi','Ganesh Chaturthi','Happy Ganesh Chaturthi','2028-08-23','2028-09-04',70),
  w('navratri','Navratri','Happy Navratri','2026-10-11','2026-10-19',65), w('navratri','Navratri','Happy Navratri','2027-09-30','2027-10-08',65), w('navratri','Navratri','Happy Navratri','2028-09-19','2028-09-27',65),
  w('durga-puja','Durga Puja','Happy Durga Puja','2026-10-16','2026-10-20',75), w('durga-puja','Durga Puja','Happy Durga Puja','2027-10-05','2027-10-09',75), w('durga-puja','Durga Puja','Happy Durga Puja','2028-09-23','2028-09-27',75),
  w('dussehra','Dussehra','Happy Dussehra','2026-10-20','2026-10-20',110), w('dussehra','Dussehra','Happy Dussehra','2027-10-09','2027-10-09',110), w('dussehra','Dussehra','Happy Dussehra','2028-09-27','2028-09-27',110),
  w('halloween','Halloween','Happy Halloween','2026-10-31','2026-10-31'), w('halloween','Halloween','Happy Halloween','2027-10-31','2027-10-31'), w('halloween','Halloween','Happy Halloween','2028-10-31','2028-10-31'),
  w('diwali','Diwali','Happy Diwali','2026-11-06','2026-11-11',90), w('diwali','Diwali','Happy Diwali','2027-10-27','2027-10-31',90), w('diwali','Diwali','Happy Diwali','2028-10-15','2028-10-19',90),
  w('christmas','Christmas','Merry Christmas','2026-12-24','2026-12-26'), w('christmas','Christmas','Merry Christmas','2027-12-24','2027-12-26'), w('christmas','Christmas','Merry Christmas','2028-12-24','2028-12-26'),
];
export function resolveSplashAppIcon(auto: boolean, base: AppIconSlug, date: string): AppIconSlug {
  return auto ? festivalForDate(date)?.slug ?? base : base;
}
export function festivalForDate(date: string): FestivalWindow | null {
  return FESTIVAL_WINDOWS.filter(item => date >= item.start && date <= item.end)
    .sort((a, b) => b.priority - a.priority || a.start.localeCompare(b.start))[0] ?? null;
}
