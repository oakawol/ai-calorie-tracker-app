import { FESTIVAL_WINDOWS, type AppIconSlug } from '../src/data/appIcons';

// This calendar is intentionally Home-only. Native icon scheduling remains
// exactly as before and does not require an APK/IPA for new observances.
export const EXTRA_CELEBRATION_SLUGS = [
  'gudi-padwa-ugadi','vaisakhi','bohag-bihu','onam','chhath-puja',
  'guru-nanak-jayanti','mahavir-jayanti','buddha-purnima','rath-yatra',
  'dhanteras','bhai-dooj','karwa-chauth','akshaya-tritiya','gandhi-jayanti',
  'teachers-day','childrens-day','national-sports-day','national-youth-day',
  'muharram','milad-un-nabi',
  'princess-day','womens-day','mens-day','pride-month','trans-visibility-day',
  'idahobit','girl-child-day','world-water-day','world-health-day','earth-day',
  'environment-day','yoga-day','world-food-day','mental-health-day','friendship-day',
  'kindness-day','mothers-day','fathers-day','easter','good-friday','happiness-day',
  'disability-day','national-girl-child-day','world-heart-day',
  'rose-day','propose-day','chocolate-day','teddy-day','promise-day','hug-day','kiss-day',
] as const;
export type ExtraCelebrationSlug = typeof EXTRA_CELEBRATION_SLUGS[number];
export type HomeCelebrationSlug = AppIconSlug | ExtraCelebrationSlug;
export interface HomeCelebrationWindow {
  slug: HomeCelebrationSlug;
  name: string;
  greeting: string;
  start: string;
  end: string;
  priority: number;
  quiet?: boolean;
}

type Detail = { name: string; greeting: string; quiet?: boolean };
const DETAILS: Record<ExtraCelebrationSlug, Detail> = {
  'gudi-padwa-ugadi': { name: 'Gudi Padwa / Ugadi', greeting: 'Happy Gudi Padwa & Ugadi!' },
  vaisakhi: { name: 'Vaisakhi', greeting: 'Happy Vaisakhi!' },
  'bohag-bihu': { name: 'Bohag Bihu', greeting: 'Happy Rongali Bihu!' },
  onam: { name: 'Onam', greeting: 'Happy Onam!' },
  'chhath-puja': { name: 'Chhath Puja', greeting: 'Happy Chhath Puja!' },
  'guru-nanak-jayanti': { name: 'Guru Nanak Jayanti', greeting: 'Happy Gurpurab!' },
  'mahavir-jayanti': { name: 'Mahavir Jayanti', greeting: 'Happy Mahavir Jayanti!' },
  'buddha-purnima': { name: 'Buddha Purnima', greeting: 'Peaceful Buddha Purnima', quiet: true },
  'rath-yatra': { name: 'Rath Yatra', greeting: 'Happy Rath Yatra!' },
  dhanteras: { name: 'Dhanteras', greeting: 'Happy Dhanteras!' },
  'bhai-dooj': { name: 'Bhai Dooj', greeting: 'Happy Bhai Dooj!' },
  'karwa-chauth': { name: 'Karwa Chauth', greeting: 'Warm Karwa Chauth wishes' },
  'akshaya-tritiya': { name: 'Akshaya Tritiya', greeting: 'Happy Akshaya Tritiya!' },
  'gandhi-jayanti': { name: 'Gandhi Jayanti', greeting: 'Remembering Gandhi Jayanti', quiet: true },
  'teachers-day': { name: "Teachers' Day", greeting: "Happy Teachers' Day!" },
  'childrens-day': { name: 'Children’s Day (India)', greeting: 'Happy Children’s Day!' },
  'national-sports-day': { name: 'National Sports Day', greeting: 'Happy National Sports Day!' },
  'national-youth-day': { name: 'National Youth Day', greeting: 'Happy National Youth Day!' },
  muharram: { name: 'Muharram (Ashura)', greeting: 'Remembering Ashura', quiet: true },
  'milad-un-nabi': { name: 'Milad-un-Nabi', greeting: 'Peaceful Milad-un-Nabi wishes', quiet: true },
  'princess-day': { name: 'National Princess Day', greeting: 'Happy Princess Day!' },
  'womens-day': { name: 'International Women’s Day', greeting: 'Happy Women’s Day!' },
  'mens-day': { name: 'International Men’s Day', greeting: 'Happy Men’s Day!' },
  'pride-month': { name: 'Pride Month', greeting: 'Happy Pride Month!' },
  'trans-visibility-day': { name: 'Transgender Day of Visibility', greeting: 'Celebrating trans visibility' },
  idahobit: { name: 'IDAHOBIT', greeting: 'Everyone deserves dignity', quiet: true },
  'girl-child-day': { name: 'International Day of the Girl', greeting: 'Happy Day of the Girl!' },
  'world-water-day': { name: 'World Water Day', greeting: 'Happy World Water Day!' },
  'world-health-day': { name: 'World Health Day', greeting: 'World Health Day' },
  'earth-day': { name: 'Earth Day', greeting: 'Happy Earth Day!' },
  'environment-day': { name: 'World Environment Day', greeting: 'Happy Environment Day!' },
  'yoga-day': { name: 'International Yoga Day', greeting: 'Happy Yoga Day!' },
  'world-food-day': { name: 'World Food Day', greeting: 'World Food Day' },
  'mental-health-day': { name: 'World Mental Health Day', greeting: 'Mental health matters', quiet: true },
  'friendship-day': { name: 'Friendship Day', greeting: 'Happy Friendship Day!' },
  'kindness-day': { name: 'World Kindness Day', greeting: 'Happy Kindness Day!' },
  'mothers-day': { name: 'Mother’s Day', greeting: 'Happy Mother’s Day!' },
  'fathers-day': { name: 'Father’s Day', greeting: 'Happy Father’s Day!' },
  easter: { name: 'Easter', greeting: 'Happy Easter!' },
  'good-friday': { name: 'Good Friday', greeting: 'A peaceful Good Friday', quiet: true },
  'happiness-day': { name: 'International Day of Happiness', greeting: 'Happy Happiness Day!' },
  'disability-day': { name: 'International Day of Persons with Disabilities', greeting: 'Celebrating inclusion', quiet: true },
  'national-girl-child-day': { name: 'National Girl Child Day', greeting: 'Celebrating every girl' },
  'world-heart-day': { name: 'World Heart Day', greeting: 'World Heart Day' },
  'rose-day': { name: 'Rose Day', greeting: 'Happy Rose Day!' },
  'propose-day': { name: 'Propose Day', greeting: 'Happy Propose Day!' },
  'chocolate-day': { name: 'Chocolate Day', greeting: 'Happy Chocolate Day!' },
  'teddy-day': { name: 'Teddy Day', greeting: 'Happy Teddy Day!' },
  'promise-day': { name: 'Promise Day', greeting: 'Happy Promise Day!' },
  'hug-day': { name: 'Hug Day', greeting: 'Happy Hug Day!' },
  'kiss-day': { name: 'Kiss Day', greeting: 'Happy Kiss Day!' },
};

type Rule = readonly [slug: ExtraCelebrationSlug, startMonthDay: string, endMonthDay?: string, priority?: number];
// Annual fixed observances. Princess Day and International Men's Day are
// creator/community observances rather than UN-designated public holidays.
// Verified: https://www.un.org/en/observances/list-days-weeks
// https://www.who.int/campaigns/world-health-day
// https://www.who.int/campaigns/world-mental-health-day
// https://glaad.org/reference/calendar/
// https://may17.org/idahobit/
// https://nationaldaycalendar.com/celebrations/national-princess-day-november-18/
// https://internationalmensday.com/about/history-background/
// https://www.theworldkindnessmovement.org/about-us-2/story/
// https://worldheart.org/world-heart-day/
// https://www.indiascienceandtechnology.gov.in/important-st-days
// https://prerana.education.gov.in/important-days
const FIXED: readonly Rule[] = [
  ['national-youth-day','01-12'], ['national-girl-child-day','01-24'],
  // Popular Indian Valentine's Week traditions, kept separate from native icons.
  // https://archiesonline.com/collections/7-days-of-celebration
  ['rose-day','02-07'],
  ['propose-day','02-08'],
  ['chocolate-day','02-09'],
  ['teddy-day','02-10'],
  ['promise-day','02-11'],
  ['hug-day','02-12'],
  ['kiss-day','02-13'],
  ['womens-day','03-08'], ['happiness-day','03-20'], ['world-water-day','03-22'],
  ['trans-visibility-day','03-31'], ['world-health-day','04-07'], ['earth-day','04-22'],
  ['idahobit','05-17'], ['pride-month','06-01','06-30',20],
  ['environment-day','06-05'], ['yoga-day','06-21'],
  ['friendship-day','07-30'], ['national-sports-day','08-29'],
  ['teachers-day','09-05'], ['world-heart-day','09-29'], ['gandhi-jayanti','10-02'],
  ['mental-health-day','10-10'], ['girl-child-day','10-11'], ['world-food-day','10-16'],
  ['kindness-day','11-13'], ['childrens-day','11-14'], ['princess-day','11-18'],
  ['mens-day','11-19'], ['disability-day','12-03'],
];

// Upcoming movable dates align with published 2027 Government of India holiday
// calendars, and 2028 India panchang dates. Future moon-sighting observations
// may shift locally; two-day windows cover common variations. Onam is ten days
// and Kartik Chhath four days. Do not guess new lunar dates when these expire.
// Sources: https://www.iirs.gov.in/holidaycalender/
// https://surveyofindia.gov.in/UserFiles/files/List%20of%20Holidays-2027.pdf
// https://nhai.gov.in/assets/pdf/NHAI_One_Page_Calendar_2027.pdf
// https://www.drikpanchang.com/calendars/indian/indiancalendar.html?year=2028
// https://www.drikpanchang.com/festivals/dhanteras/festivals-dhanteras-puja-timings.html?geoname-id=1269743
// https://www.drikpanchang.com/festivals/akshaya-tritiya/akshaya-tritiya-date-time.html?geoname-id=1269743
const MOVABLE: Record<number, readonly Rule[]> = {
  2027: [
    ['gudi-padwa-ugadi','04-07',undefined,105], ['vaisakhi','04-14',undefined,105],
    ['bohag-bihu','04-14','04-16',74], ['mahavir-jayanti','04-19',undefined,100],
    ['akshaya-tritiya','05-08','05-09',92], ['buddha-purnima','05-20',undefined,100],
    ['muharram','06-15','06-16',100], ['rath-yatra','07-05',undefined,100],
    ['milad-un-nabi','08-14','08-15',95], ['onam','09-03','09-12',74],
    ['karwa-chauth','10-18',undefined,105], ['dhanteras','10-27',undefined,105],
    ['bhai-dooj','10-31',undefined,105], ['chhath-puja','11-02','11-05',98],
    ['guru-nanak-jayanti','11-14',undefined,105],
  ],
  2028: [
    ['gudi-padwa-ugadi','03-27',undefined,105], ['mahavir-jayanti','04-07',undefined,100],
    ['vaisakhi','04-13',undefined,105], ['bohag-bihu','04-13','04-16',74],
    ['akshaya-tritiya','04-27',undefined,92], ['buddha-purnima','05-08',undefined,100],
    ['muharram','06-03','06-04',100], ['rath-yatra','06-24',undefined,100],
    ['milad-un-nabi','08-03','08-04',95], ['onam','08-23','09-01',74],
    ['karwa-chauth','10-07',undefined,105], ['dhanteras','10-15',undefined,105],
    ['bhai-dooj','10-19',undefined,105], ['chhath-puja','10-21','10-24',98],
    ['guru-nanak-jayanti','11-02',undefined,105],
  ],
};

function iso(year: number, month: number, day: number): string {
  return new Date(Date.UTC(year,month-1,day)).toISOString().slice(0,10);
}
function nthSunday(year: number, month: number, n: number): string {
  const weekday = new Date(Date.UTC(year,month-1,1)).getUTCDay();
  return iso(year,month,1 + (7-weekday)%7 + (n-1)*7);
}

// Gregorian computus; Easter and Good Friday recur without shipping annual
// dates. This also avoids timezone/DST shifting a local calendar-day label.
function westernEaster(year: number): string {
  const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4;
  const f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3);
  const h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4;
  const l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
  const month=Math.floor((h+l-7*m+114)/31),day=(h+l-7*m+114)%31+1;
  return iso(year,month,day);
}
function makeWindow(slug: ExtraCelebrationSlug,start: string,end: string,priority: number): HomeCelebrationWindow {
  return { slug, ...DETAILS[slug], start, end, priority };
}

/** All active Home-only badges, ordered by priority so the old primary festival
 * keeps its semantics unless a more specific celebration is due today.
 * Call once per local day; no polling, API, or date conversion of stored diary. */
export function homeCelebrationsForDate(date: string): readonly HomeCelebrationWindow[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const year=Number(date.slice(0,4)),month=Number(date.slice(5,7)),day=Number(date.slice(8,10));
  if(year<1900 || year>9998 || iso(year,month,day)!==date) return [];
  const active: HomeCelebrationWindow[] = [];
  for(const window of FESTIVAL_WINDOWS) if(date>=window.start && date<=window.end) active.push(window);
  const md=date.slice(5);
  // Existing fixed-date Home celebrations can also recur after the
  // original precomputed icon windows end, without changing native icons.
  const baseFixed = [
    ['republic-day','01-26','01-26'], ['valentine','02-14','02-14'], ['independence-day','08-15','08-15'],
    ['halloween','10-31','10-31'], ['christmas','12-24','12-26'],
  ] as const;
  for(const [slug,from,to] of baseFixed) if(md>=from&&md<=to&&!active.some(w=>w.slug===slug)) {
    const template=FESTIVAL_WINDOWS.find(w=>w.slug===slug);
    if(template) active.push({...template,start:year+'-'+from,end:year+'-'+to});
  }
  if((md>='12-30'||md<='01-02')&&!active.some(w=>w.slug==='new-year')) {
    const template=FESTIVAL_WINDOWS.find(w=>w.slug==='new-year');
    const startYear=md>='12-30'?year:year-1;
    if(template) active.push({...template,start:startYear+'-12-30',end:(startYear+1)+'-01-02'});
  }
  for(const [slug,from,to=from,priority=60] of FIXED) {
    if(md>=from&&md<=to) active.push(makeWindow(slug,year+'-'+from,year+'-'+to,priority));
  }
  for(const [slug,from,to=from,priority=100] of MOVABLE[year]??[]) {
    if(md>=from&&md<=to) active.push(makeWindow(slug,year+'-'+from,year+'-'+to,priority));
  }
  const easter=westernEaster(year);
  const goodFriday=new Date(Date.parse(easter+'T00:00:00Z')-2*86400000).toISOString().slice(0,10);
  const recurring: readonly [ExtraCelebrationSlug,string,number][] = [
    ['mothers-day',nthSunday(year,5,2),60], ['fathers-day',nthSunday(year,6,3),60],
    // In India the first Sunday of August is also commonly observed.
    ['friendship-day',nthSunday(year,8,1),60],
    ['easter',easter,100], ['good-friday',goodFriday,100],
  ];
  for(const [slug,when,priority] of recurring) if(date===when&&!active.some(w=>w.slug===slug)) {
    active.push(makeWindow(slug,when,when,priority));
  }
  return active.sort((a,b)=>b.priority-a.priority||a.start.localeCompare(b.start)||a.slug.localeCompare(b.slug));
}
