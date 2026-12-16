import type { CalculationBasis, GenderOption, Profile } from './types';

export const GENDER_OPTIONS: readonly { value: GenderOption; label: string; short: string; color: string }[] = [
  { value: 'male', label: 'Male', short: 'M', color: '#FFB740' },
  { value: 'female', label: 'Female', short: 'F', color: '#FF69B4' },
  { value: 'transgender', label: 'Transgender', short: 'T', color: '#5EC9FF' },
  { value: 'attackHelicopter', label: 'Attack Helicopter', short: 'AH', color: '#7BE896' },
];

export function genderLabel(sex: GenderOption | undefined): string {
  return GENDER_OPTIONS.find(option => option.value === sex)?.label ?? 'Male';
}

/** Private calorie math basis. Male and Female map to their own formula. Transgender uses the saved optional basis and Attack Helicopter uses the average. */
export function calculationBasis(profile: Pick<Profile, 'sex' | 'calculationBasis'>): CalculationBasis {
  if (profile.sex === 'male') return 'male';
  if (profile.sex === 'female') return 'female';
  if (profile.sex === 'transgender') return profile.calculationBasis ?? 'average';
  return 'average';
}

/** Mifflin St Jeor constant for the resolved calculation basis. */
export function bmrConstant(profile: Pick<Profile, 'sex' | 'calculationBasis'>): number {
  const basis = calculationBasis(profile);
  return basis === 'male' ? 5 : basis === 'female' ? -161 : -78;
}

/** Conservative daily calorie floor for the resolved calculation basis. */
export function calorieFloor(profile: Pick<Profile, 'sex' | 'calculationBasis'>): number {
  const basis = calculationBasis(profile);
  return basis === 'male' ? 1500 : basis === 'female' ? 1200 : 1350;
}

/** Old Male and Female profiles stay exactly as saved. Unknown values fall back safely and basis is kept only for Transgender. */
export function normalizeGenderProfile(profile: Profile): Profile {
  const sex: GenderOption = GENDER_OPTIONS.some(option => option.value === profile.sex) ? profile.sex : 'male';
  const basis = sex === 'transgender'
    ? (['male', 'female', 'average'].includes(profile.calculationBasis ?? '') ? profile.calculationBasis : 'average')
    : undefined;
  return { ...profile, sex, calculationBasis: basis };
}
