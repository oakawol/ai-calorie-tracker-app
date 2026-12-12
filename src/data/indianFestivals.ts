import type { Macros } from '../../shared/types';

export interface IndianFestival {
  date: string; // YYYY-MM-DD
  name: string;
  greeting: string;
  emoji: string;
  isFastingDay: boolean;
  isFeastDay?: boolean;
}

export interface VratQuickFood {
  id: string;
  name: string;
  serving: string;
  macros: Macros;
}

export const VRAT_QUICK_FOODS: VratQuickFood[] = [
  {
    id: 'vrat-sabudana-khichdi',
    name: 'Sabudana Khichdi',
    serving: '1 bowl (180g)',
    macros: { calories: 310, protein: 4, carbs: 56, fat: 8 },
  },
  {
    id: 'vrat-roasted-makhana',
    name: 'Roasted Makhana',
    serving: '1 cup (30g)',
    macros: { calories: 110, protein: 3, carbs: 21, fat: 1 },
  },
  {
    id: 'vrat-kuttu-roti',
    name: 'Kuttu Roti',
    serving: '1 medium roti (40g)',
    macros: { calories: 135, protein: 4, carbs: 26, fat: 2 },
  },
  {
    id: 'vrat-banana',
    name: 'Banana',
    serving: '1 medium (118g)',
    macros: { calories: 105, protein: 1, carbs: 27, fat: 0 },
  },
  {
    id: 'vrat-curd',
    name: 'Fresh Curd (Dahi)',
    serving: '1 katori (150g)',
    macros: { calories: 98, protein: 5, carbs: 7, fat: 5 },
  },
];

export const INDIAN_FESTIVALS: IndianFestival[] = [
  // 2025
  { date: '2025-02-26', name: 'Maha Shivratri', greeting: 'Har Har Mahadev! Happy Maha Shivratri', emoji: '🔱', isFastingDay: true },
  { date: '2025-03-14', name: 'Holi', greeting: 'Happy Holi! Enjoy the festival of colors', emoji: '🎨', isFastingDay: false, isFeastDay: true },
  { date: '2025-03-31', name: 'Eid al-Fitr', greeting: 'Eid Mubarak! Wishing you joy and warmth', emoji: '🌙', isFastingDay: false, isFeastDay: true },
  { date: '2025-08-09', name: 'Raksha Bandhan', greeting: 'Happy Raksha Bandhan!', emoji: '🧵', isFastingDay: false, isFeastDay: true },
  { date: '2025-08-16', name: 'Janmashtami', greeting: 'Happy Janmashtami! Jai Shri Krishna', emoji: '🦚', isFastingDay: true },
  { date: '2025-08-27', name: 'Ganesh Chaturthi', greeting: 'Ganpati Bappa Morya! Happy Ganesh Chaturthi', emoji: '🐘', isFastingDay: false, isFeastDay: true },
  { date: '2025-09-22', name: 'Navratri Begins', greeting: 'Shubh Navratri! Wishing you strength & devotion', emoji: '🪔', isFastingDay: true },
  { date: '2025-10-20', name: 'Diwali', greeting: 'Happy Diwali! May your year shine bright', emoji: '✨', isFastingDay: false, isFeastDay: true },
  { date: '2025-12-25', name: 'Christmas', greeting: 'Merry Christmas! Warm wishes to you', emoji: '🎄', isFastingDay: false, isFeastDay: true },

  // 2026
  { date: '2026-02-15', name: 'Maha Shivratri', greeting: 'Har Har Mahadev! Happy Maha Shivratri', emoji: '🔱', isFastingDay: true },
  { date: '2026-03-04', name: 'Holi', greeting: 'Happy Holi! Enjoy the festival of colors', emoji: '🎨', isFastingDay: false, isFeastDay: true },
  { date: '2026-03-20', name: 'Eid al-Fitr', greeting: 'Eid Mubarak! Wishing you joy and warmth', emoji: '🌙', isFastingDay: false, isFeastDay: true },
  { date: '2026-08-28', name: 'Raksha Bandhan', greeting: 'Happy Raksha Bandhan!', emoji: '🧵', isFastingDay: false, isFeastDay: true },
  { date: '2026-09-04', name: 'Janmashtami', greeting: 'Happy Janmashtami! Jai Shri Krishna', emoji: '🦚', isFastingDay: true },
  { date: '2026-09-14', name: 'Ganesh Chaturthi', greeting: 'Ganpati Bappa Morya! Happy Ganesh Chaturthi', emoji: '🐘', isFastingDay: false, isFeastDay: true },
  { date: '2026-10-11', name: 'Navratri Begins', greeting: 'Shubh Navratri! Wishing you strength & devotion', emoji: '🪔', isFastingDay: true },
  { date: '2026-11-08', name: 'Diwali', greeting: 'Happy Diwali! May your year shine bright', emoji: '✨', isFastingDay: false, isFeastDay: true },
  { date: '2026-12-25', name: 'Christmas', greeting: 'Merry Christmas! Warm wishes to you', emoji: '🎄', isFastingDay: false, isFeastDay: true },

  // 2027
  { date: '2027-03-06', name: 'Maha Shivratri', greeting: 'Har Har Mahadev! Happy Maha Shivratri', emoji: '🔱', isFastingDay: true },
  { date: '2027-03-22', name: 'Holi', greeting: 'Happy Holi! Enjoy the festival of colors', emoji: '🎨', isFastingDay: false, isFeastDay: true },
  { date: '2027-03-10', name: 'Eid al-Fitr', greeting: 'Eid Mubarak! Wishing you joy and warmth', emoji: '🌙', isFastingDay: false, isFeastDay: true },
  { date: '2027-08-17', name: 'Raksha Bandhan', greeting: 'Happy Raksha Bandhan!', emoji: '🧵', isFastingDay: false, isFeastDay: true },
  { date: '2027-08-25', name: 'Janmashtami', greeting: 'Happy Janmashtami! Jai Shri Krishna', emoji: '🦚', isFastingDay: true },
  { date: '2027-09-04', name: 'Ganesh Chaturthi', greeting: 'Ganpati Bappa Morya! Happy Ganesh Chaturthi', emoji: '🐘', isFastingDay: false, isFeastDay: true },
  { date: '2027-09-30', name: 'Navratri Begins', greeting: 'Shubh Navratri! Wishing you strength & devotion', emoji: '🪔', isFastingDay: true },
  { date: '2027-10-29', name: 'Diwali', greeting: 'Happy Diwali! May your year shine bright', emoji: '✨', isFastingDay: false, isFeastDay: true },
  { date: '2027-12-25', name: 'Christmas', greeting: 'Merry Christmas! Warm wishes to you', emoji: '🎄', isFastingDay: false, isFeastDay: true },

  // 2028
  { date: '2028-02-23', name: 'Maha Shivratri', greeting: 'Har Har Mahadev! Happy Maha Shivratri', emoji: '🔱', isFastingDay: true },
  { date: '2028-02-27', name: 'Eid al-Fitr', greeting: 'Eid Mubarak! Wishing you joy and warmth', emoji: '🌙', isFastingDay: false, isFeastDay: true },
  { date: '2028-03-11', name: 'Holi', greeting: 'Happy Holi! Enjoy the festival of colors', emoji: '🎨', isFastingDay: false, isFeastDay: true },
  { date: '2028-08-05', name: 'Raksha Bandhan', greeting: 'Happy Raksha Bandhan!', emoji: '🧵', isFastingDay: false, isFeastDay: true },
  { date: '2028-08-13', name: 'Janmashtami', greeting: 'Happy Janmashtami! Jai Shri Krishna', emoji: '🦚', isFastingDay: true },
  { date: '2028-08-23', name: 'Ganesh Chaturthi', greeting: 'Ganpati Bappa Morya! Happy Ganesh Chaturthi', emoji: '🐘', isFastingDay: false, isFeastDay: true },
  { date: '2028-09-19', name: 'Navratri Begins', greeting: 'Shubh Navratri! Wishing you strength & devotion', emoji: '🪔', isFastingDay: true },
  { date: '2028-10-17', name: 'Diwali', greeting: 'Happy Diwali! May your year shine bright', emoji: '✨', isFastingDay: false, isFeastDay: true },
  { date: '2028-12-25', name: 'Christmas', greeting: 'Merry Christmas! Warm wishes to you', emoji: '🎄', isFastingDay: false, isFeastDay: true },

  // 2029
  { date: '2029-02-11', name: 'Maha Shivratri', greeting: 'Har Har Mahadev! Happy Maha Shivratri', emoji: '🔱', isFastingDay: true },
  { date: '2029-02-15', name: 'Eid al-Fitr', greeting: 'Eid Mubarak! Wishing you joy and warmth', emoji: '🌙', isFastingDay: false, isFeastDay: true },
  { date: '2029-03-01', name: 'Holi', greeting: 'Happy Holi! Enjoy the festival of colors', emoji: '🎨', isFastingDay: false, isFeastDay: true },
  { date: '2029-08-24', name: 'Raksha Bandhan', greeting: 'Happy Raksha Bandhan!', emoji: '🧵', isFastingDay: false, isFeastDay: true },
  { date: '2029-09-01', name: 'Janmashtami', greeting: 'Happy Janmashtami! Jai Shri Krishna', emoji: '🦚', isFastingDay: true },
  { date: '2029-09-11', name: 'Ganesh Chaturthi', greeting: 'Ganpati Bappa Morya! Happy Ganesh Chaturthi', emoji: '🐘', isFastingDay: false, isFeastDay: true },
  { date: '2029-10-08', name: 'Navratri Begins', greeting: 'Shubh Navratri! Wishing you strength & devotion', emoji: '🪔', isFastingDay: true },
  { date: '2029-11-05', name: 'Diwali', greeting: 'Happy Diwali! May your year shine bright', emoji: '✨', isFastingDay: false, isFeastDay: true },
  { date: '2029-12-25', name: 'Christmas', greeting: 'Merry Christmas! Warm wishes to you', emoji: '🎄', isFastingDay: false, isFeastDay: true },

  // 2030
  { date: '2030-02-05', name: 'Eid al-Fitr', greeting: 'Eid Mubarak! Wishing you joy and warmth', emoji: '🌙', isFastingDay: false, isFeastDay: true },
  { date: '2030-03-02', name: 'Maha Shivratri', greeting: 'Har Har Mahadev! Happy Maha Shivratri', emoji: '🔱', isFastingDay: true },
  { date: '2030-03-19', name: 'Holi', greeting: 'Happy Holi! Enjoy the festival of colors', emoji: '🎨', isFastingDay: false, isFeastDay: true },
  { date: '2030-08-13', name: 'Raksha Bandhan', greeting: 'Happy Raksha Bandhan!', emoji: '🧵', isFastingDay: false, isFeastDay: true },
  { date: '2030-08-21', name: 'Janmashtami', greeting: 'Happy Janmashtami! Jai Shri Krishna', emoji: '🦚', isFastingDay: true },
  { date: '2030-09-01', name: 'Ganesh Chaturthi', greeting: 'Ganpati Bappa Morya! Happy Ganesh Chaturthi', emoji: '🐘', isFastingDay: false, isFeastDay: true },
  { date: '2030-09-27', name: 'Navratri Begins', greeting: 'Shubh Navratri! Wishing you strength & devotion', emoji: '🪔', isFastingDay: true },
  { date: '2030-10-26', name: 'Diwali', greeting: 'Happy Diwali! May your year shine bright', emoji: '✨', isFastingDay: false, isFeastDay: true },
  { date: '2030-12-25', name: 'Christmas', greeting: 'Merry Christmas! Warm wishes to you', emoji: '🎄', isFastingDay: false, isFeastDay: true },
];

export function getFestivalForDate(date: string): IndianFestival | undefined {
  return INDIAN_FESTIVALS.find((f) => f.date === date);
}

export function applyFestiveCalorieBoost(baseCalories: number, isFestiveMode: boolean): number {
  return isFestiveMode ? Math.round(baseCalories * 1.2) : baseCalories;
}
