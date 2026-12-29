import type { HomeCelebrationSlug, HomeCelebrationWindow } from './homeCelebrations';

type BadgeDetail = {
  dark: string;
  light: string;
  eyebrow?: string;
  subtitle: string;
};

// Local, static accent pairs: contrast-friendly on both pure black and pure
// white. These only style the Home celebration, not the user's app theme.
export const FESTIVAL_BADGE_DETAILS = {
  'new-year': { dark: '#E5C88C', light: '#8B5B15', subtitle: 'New year, new energy.' },
  diwali: { dark: '#F8BD64', light: '#945311', eyebrow: 'FESTIVAL OF LIGHTS', subtitle: 'May your day shine bright.' },
  holi: { dark: '#F6A1D8', light: '#A21CAF', eyebrow: 'FESTIVAL OF COLORS', subtitle: 'A little colour, a lot of joy.' },
  eid: { dark: '#70D6AB', light: '#14704F', eyebrow: 'EID AL-FITR', subtitle: 'Peace, joy and sweet moments.' },
  christmas: { dark: '#83D3A2', light: '#176B4D', eyebrow: 'CHRISTMAS CHEER', subtitle: 'Warm wishes and cozy moments.' },
  'independence-day': { dark: '#FFB875', light: '#9A4D10', subtitle: 'Together, with pride and joy.' },
  'republic-day': { dark: '#9CBAFF', light: '#2753A3', subtitle: 'A day to celebrate our republic.' },
  'raksha-bandhan': { dark: '#EDADC8', light: '#9C325F', subtitle: 'Celebrating bonds and care.' },
  janmashtami: { dark: '#B0D9A4', light: '#39733C', subtitle: 'Wishing you joy and peace.' },
  navratri: { dark: '#F4AD73', light: '#9B4515', subtitle: 'Nine nights of light and joy.' },
  halloween: { dark: '#FFB16A', light: '#A44D0A', subtitle: 'A little spooky, a lot of fun.' },
  'makar-sankranti': { dark: '#E9C876', light: '#8A6215', subtitle: 'Sweet moments and bright skies.' },
  lohri: { dark: '#F3A27A', light: '#A44721', subtitle: 'Warmth, togetherness and cheer.' },
  pongal: { dark: '#EBCB8E', light: '#875B20', subtitle: 'Wishing you a joyful harvest.' },
  'basant-panchami': { dark: '#F3DC7D', light: '#80610B', subtitle: 'A sunny start to spring.' },
  'maha-shivratri': { dark: '#B9B6FA', light: '#5146A0', subtitle: 'Wishing you a peaceful day.' },
  'ram-navami': { dark: '#F2C38B', light: '#875516', subtitle: 'May your day be filled with peace.' },
  'hanuman-jayanti': { dark: '#F6AF86', light: '#9A471F', subtitle: 'Wishing you strength and peace.' },
  'ganesh-chaturthi': { dark: '#FFD19B', light: '#9A5316', subtitle: 'New beginnings and sweet wishes.' },
  'durga-puja': { dark: '#F5A6AC', light: '#A52F46', subtitle: 'Joy, devotion and togetherness.' },
  dussehra: { dark: '#FFC17A', light: '#9A4D11', subtitle: 'Celebrating the triumph of good.' },
  valentine: { dark: '#F5ACCC', light: '#A52B69', subtitle: 'A little kindness goes a long way.' },
  ramadan: { dark: '#AED9C6', light: '#266B58', subtitle: 'Wishing you a peaceful Ramadan.' },
  'eid-al-adha': { dark: '#A9CEAD', light: '#316746', eyebrow: 'EID AL-ADHA', subtitle: 'Wishing you peace and gratitude.' },
  'gudi-padwa-ugadi': { dark: '#F9CE8F', light: '#885214', subtitle: 'A bright beginning and good wishes.' },
  vaisakhi: { dark: '#F4DB83', light: '#805C09', subtitle: 'Celebrating the harvest and togetherness.' },
  'bohag-bihu': { dark: '#F8ABAB', light: '#9B354D', subtitle: 'New beginnings, music and joy.' },
  onam: { dark: '#B6DFA2', light: '#3C7732', subtitle: 'A season of flowers and togetherness.' },
  'chhath-puja': { dark: '#FFD3A0', light: '#904A16', subtitle: 'Wishing you warmth, peace and gratitude.' },
  'guru-nanak-jayanti': { dark: '#FFE0B2', light: '#825516', subtitle: 'Kindness, service and peace.' },
  'mahavir-jayanti': { dark: '#D7D7B3', light: '#666124', subtitle: 'May kindness and peace guide the day.' },
  'buddha-purnima': { dark: '#DCC5F1', light: '#69449A', subtitle: 'A moment of compassion and calm.' },
  'rath-yatra': { dark: '#F6BE9D', light: '#995022', subtitle: 'Warm wishes for a joyful procession.' },
  dhanteras: { dark: '#EBD59D', light: '#836215', subtitle: 'Wishing you a bright festive beginning.' },
  'bhai-dooj': { dark: '#F4A8C4', light: '#982F61', subtitle: 'Celebrating sibling bonds.' },
  'karwa-chauth': { dark: '#D9B5DB', light: '#793A85', subtitle: 'Warm wishes for a special evening.' },
  'akshaya-tritiya': { dark: '#F4D59B', light: '#8A591B', subtitle: 'May the day bring good beginnings.' },
  'gandhi-jayanti': { dark: '#CFD5CE', light: '#4A654A', subtitle: 'Remembering peace and nonviolence.' },
  'teachers-day': { dark: '#B6D6FF', light: '#24578E', subtitle: 'Thank you to those who help us learn.' },
  'childrens-day': { dark: '#F9C7E6', light: '#9C386B', subtitle: 'Celebrating curiosity, play and joy.' },
  'national-sports-day': { dark: '#93DCCB', light: '#116B5D', subtitle: 'Movement, teamwork and fun.' },
  'national-youth-day': { dark: '#AFC5FF', light: '#3458A0', subtitle: 'A bright future, one step at a time.' },
  muharram: { dark: '#BCD0D4', light: '#506F76', subtitle: 'A day of remembrance and reflection.' },
  'milad-un-nabi': { dark: '#A6D8BC', light: '#306C4A', subtitle: 'Wishing you peace and compassion.' },
  'princess-day': { dark: '#F5BFE2', light: '#A1387A', subtitle: 'A little crown and a lot of kindness.' },
  'womens-day': { dark: '#E2B8FD', light: '#7140A2', subtitle: 'Celebrating women, every day.' },
  'mens-day': { dark: '#92C9FA', light: '#255D9A', subtitle: 'Care, respect and wellbeing.' },
  'pride-month': { dark: '#C4B5FD', light: '#6844A1', subtitle: 'Everyone belongs. Be yourself.' },
  'trans-visibility-day': { dark: '#F1B7DC', light: '#953E76', subtitle: 'Every identity deserves respect.' },
  idahobit: { dark: '#C3C9F8', light: '#514A98', subtitle: 'Kindness and safety for everyone.' },
  'girl-child-day': { dark: '#F3ADB8', light: '#9B3A52', subtitle: 'Every girl deserves opportunity.' },
  'world-water-day': { dark: '#8ED8F9', light: '#176581', subtitle: 'Every drop matters.' },
  'world-health-day': { dark: '#97DDB4', light: '#236B45', subtitle: 'Take a kind moment for your health.' },
  'earth-day': { dark: '#ADD5A8', light: '#386B35', subtitle: 'A little care for our planet.' },
  'environment-day': { dark: '#86D4AD', light: '#276B4A', subtitle: 'Small acts, a greener world.' },
  'yoga-day': { dark: '#DAC9F6', light: '#694B92', subtitle: 'Breathe, move and find your balance.' },
  'world-food-day': { dark: '#E5C78A', light: '#865B1A', subtitle: 'Good food, dignity and nourishment.' },
  'mental-health-day': { dark: '#B1D9CC', light: '#376B60', subtitle: 'Be gentle with yourself today.' },
  'friendship-day': { dark: '#E9BAEC', light: '#853A88', subtitle: 'A little joy for our favourite people.' },
  'kindness-day': { dark: '#F4C8B2', light: '#994A2F', subtitle: 'Small kindness makes a difference.' },
  'mothers-day': { dark: '#F2B8C9', light: '#A23A61', subtitle: 'Celebrating mothers and caregivers.' },
  'fathers-day': { dark: '#B6D8F3', light: '#285E8B', subtitle: 'Celebrating fathers and caregivers.' },
  easter: { dark: '#D5C5FB', light: '#6947A0', subtitle: 'Fresh beginnings and joyful moments.' },
  'good-friday': { dark: '#D5C8BD', light: '#765C4A', subtitle: 'A day of remembrance and reflection.' },
  'happiness-day': { dark: '#F8D88E', light: '#8C6514', subtitle: 'Find a little joy in today.' },
  'disability-day': { dark: '#A7D1EE', light: '#285F89', subtitle: 'Accessibility, dignity and inclusion.' },
  'national-girl-child-day': { dark: '#F5C0DD', light: '#9A3D73', subtitle: 'Celebrating girls and equal opportunity.' },
  'world-heart-day': { dark: '#F5A8AF', light: '#9D3648', subtitle: 'A kind moment for your heart.' },
  'rose-day': { dark: '#F8B4C7', light: '#9C325F', subtitle: 'A little bloom to brighten your day.' },
  'propose-day': { dark: '#E7BCF5', light: '#77418E', subtitle: 'Kind words make special moments.' },
  'chocolate-day': { dark: '#E8C1A3', light: '#825433', subtitle: 'A little sweetness for the day.' },
  'teddy-day': { dark: '#F3CEA3', light: '#855A29', subtitle: 'Cozy little moments and warm wishes.' },
  'promise-day': { dark: '#B8D3FB', light: '#315E94', subtitle: 'Small promises, big acts of kindness.' },
  'hug-day': { dark: '#F5B9DA', light: '#94376E', subtitle: 'Sending a little warmth your way.' },
  'kiss-day': { dark: '#F8ACBF', light: '#A03657', subtitle: 'A day for sweet wishes and smiles.' },
} as const satisfies Partial<Record<HomeCelebrationSlug, BadgeDetail>>;

export type FestivalBadgeSlug = keyof typeof FESTIVAL_BADGE_DETAILS;

export function isFestivalBadgeSlug(slug: HomeCelebrationSlug): slug is FestivalBadgeSlug {
  return Object.prototype.hasOwnProperty.call(FESTIVAL_BADGE_DETAILS, slug);
}

export function getFestivalBadgeCopy(festival: HomeCelebrationWindow, isDark: boolean) {
  const detail: BadgeDetail | undefined = isFestivalBadgeSlug(festival.slug)
    ? FESTIVAL_BADGE_DETAILS[festival.slug] : undefined;
  const eyebrow = festival.slug === 'new-year'
    ? 'HELLO, ' + festival.end.slice(0, 4)
    : detail?.eyebrow ?? festival.name.toUpperCase();
  return {
    eyebrow,
    title: festival.quiet || festival.greeting.endsWith('!') ? festival.greeting : festival.greeting + '!',
    subtitle: detail?.subtitle ?? 'Wishing you a wonderful day.',
    accent: detail ? (isDark ? detail.dark : detail.light) : (isDark ? '#E5C88C' : '#8B5B15'),
  };
}
