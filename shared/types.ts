export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export type FoodSource = 'manual' | 'barcode' | 'ai_scan' | 'search';
export type ActivityLevel = 1.2 | 1.375 | 1.55 | 1.725 | 1.9;
export interface Macros { calories: number; protein: number; carbs: number; fat: number }
export interface Goals extends Macros {}
export interface Food {
  id: string; name: string; brand?: string; serving: string; macros: Macros;
  image?: string; photoId?: string; source: FoodSource; foodId?: string;
}
export interface FoodLog extends Food { date: string; meal: MealType; createdAt: string }
export interface FoodHistoryEntry extends Food { lastLoggedAt: string; logCount: number }
export interface SavedFood { id: string; name: string; foods: Food[]; meal: MealType; createdAt: string; updatedAt: string }
export interface Streak { current: number; longest: number; freezes: number; freezesUsed: number; nextFreezeIn: number; protectedDates: string[] }
export interface WeightLog { id: string; date: string; weight: number; note?: string }
export interface WaterLog { id: string; date: string; amountMl: number; createdAt: string }
export interface CoachCheckin {
  weekStart: string; date: string; previousGoals: Goals; goals: Goals; adjustment: number;
  explanation: string; status: 'adjusted' | 'steady' | 'insufficient_data';
}
export interface Micronutrients {
  fiber_g: number;
  sugar_g: number;
  sodium_mg: number;
  saturated_fat_g: number;
  vitamin_a_mcg: number;
  vitamin_c_mg: number;
  vitamin_d_mcg: number;
  vitamin_e_mg: number;
  vitamin_k_mcg: number;
  vitamin_b1_mg: number;
  vitamin_b2_mg: number;
  vitamin_b3_mg: number;
  vitamin_b6_mg: number;
  vitamin_b12_mcg: number;
  folate_mcg: number;
  iron_mg: number;
  calcium_mg: number;
  potassium_mg: number;
  magnesium_mg: number;
  zinc_mg: number;
}
/** Curated serving estimates; database and bundled search catalog share this shape. */
export interface IndianFood {
  id: string; name: string; local_names: string[]; category: string; serving_label: string;
  serving_grams: number; calories: number; protein_g: number; carbs_g: number; fat_g: number; fiber_g: number;
  micronutrients?: Micronutrients;
}
export interface Profile {
  displayName: string; age: number; height: number; weight: number; targetWeight: number;
  sex: 'male' | 'female'; activity: ActivityLevel; goal: 'lose' | 'maintain' | 'gain';
  bodyFatPct?: number; weeklyRateKg?: number; dailyStepsGoal?: number; onboardingCompleted?: boolean;
}
export interface ScannerEstimate {
  food_name: string; serving_description: string; estimated_calories: number;
  protein_g: number; carbs_g: number; fat_g: number; confidence: 'high' | 'medium' | 'low';
}
export interface WeeklyDay { date: string; macros: Macros; logged: boolean; adherence: number }
export interface WeeklySummary {
  days: WeeklyDay[]; loggedDays: number; average: Macros; adherence: number;
  proteinAdherence: number; carbsAdherence: number; fatAdherence: number;
}
