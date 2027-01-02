export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export type FoodSource = 'manual' | 'barcode' | 'ai_scan' | 'search';
export type ActivityLevel = 1.2 | 1.375 | 1.45 | 1.625 | 1.8;
export type TrainingExperience = 'beginner' | 'intermediate' | 'advanced';
export type GenderOption = 'male' | 'female' | 'transgender' | 'attackHelicopter';
export type CalculationBasis = 'male' | 'female' | 'average';
export interface Macros { calories: number; protein: number; carbs: number; fat: number }
export interface Goals extends Macros { fiber?: number; waterMl?: number; manualGoals?: boolean }
export type ScanSourceBadge = 'front' | 'back_label' | 'google_search' | 'web_search' | 'open_food_facts' | 'unknown';
export type UnknownNutrient = 'fiber' | 'sugar';
export interface IngredientEstimate {
  name: string;
  quantity: string;
  source: string;
  estimated_calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g?: number;
  sugar_g?: number;
}
export interface Food {
  id: string; name: string; brand?: string; serving: string; macros: Macros;
  image?: string; photoId?: string; generatedSpriteKey?: string; generatedImagePending?: boolean; source: FoodSource; foodId?: string; waterMl?: number; favorite?: boolean;
  category?: string; barcode?: string; quantity?: string; servingGrams?: number;
  nutritionPer100g?: Macros & { fiber?: number; sugar?: number; sodiumMg?: number; saturatedFat?: number; transFat?: number; addedSugar?: number };
  fiber?: number; sugar?: number; sodiumMg?: number; saturatedFat?: number; transFat?: number; addedSugar?: number;
  micronutrients?: Partial<Micronutrients>;
  sourceName?: string; sourceUrl?: string; completeness?: number; missingNutrients?: string[];
  nutritionWarnings?: string[]; transcript?: string; needsPackWeight?: boolean;
  scanFoodType?: ScannerEstimate['food_type'];
  scanInputKind?: 'text';
  scanSourceBadges?: ScanSourceBadge[];
  scanSourceConfidence?: 'high' | 'medium' | 'low';
  ingredients?: IngredientEstimate[];
  ingredientsText?: string; packSizesG?: number[];
}
export interface FoodLog extends Food { date: string; meal: MealType; createdAt: string; micronutrientEnrichment?: import('./micronutrientEnrichment').FoodMicronutrientEnrichment }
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
  trans_fat_g: number;
  added_sugar_g: number;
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
  micronutrients?: Partial<Micronutrients>;
}
export interface Profile {
  displayName: string; age: number; height: number; weight: number; targetWeight: number;
  sex: GenderOption; calculationBasis?: CalculationBasis; activity: ActivityLevel; goal: 'lose' | 'maintain' | 'gain';
  bodyFatPct?: number; weeklyRateKg?: number; trainingExperience?: TrainingExperience; dailyStepsGoal?: number; onboardingCompleted?: boolean;
  avatarId?: string; profilePhotoUpdatedAt?: number; profilePhotoDataUri?: string; dynamicCalories?: boolean; sleepGoalHours?: number; sleepStart?: string; sleepEnd?: string;
  waterGoalMl?: number; proteinGoalG?: number; fiberGoalG?: number; startWeight?: number; journeyStartDate?: string;
}
export interface ScannerEstimate {
  food_type?: 'packet' | 'back_label' | 'home_meal' | 'mixed' | 'unclear' | 'not_food';
  food_name: string; serving_description: string; estimated_calories: number;
  protein_g: number; carbs_g: number; fat_g: number; confidence: 'high' | 'medium' | 'low';
  brand?: string; product_variant?: string; price_inr?: number; claims?: string[];
  printed_per_serve_calories?: number; label_serving_grams?: number;
  source_name?: string; source_url?: string; source_confidence?: 'high' | 'medium' | 'low';
  quantity?: string; serving_grams?: number;
  fiber_g?: number; sugar_g?: number; sodium_mg?: number; saturated_fat_g?: number; trans_fat_g?: number; added_sugar_g?: number; transcript?: string;
  needs_pack_weight?: boolean; pack_weight_grams?: number;
  ingredients_text?: string; pack_sizes_g?: number[];
  source_badges?: ScanSourceBadge[];
  ingredients?: IngredientEstimate[];
  unknown_nutrients?: UnknownNutrient[];
  refinement_id?: string;
}
export interface WeeklyDay { date: string; macros: Macros; logged: boolean; adherence: number | null }
export interface WeeklySummary {
  days: WeeklyDay[]; loggedDays: number; average: Macros; adherence: number | null;
  proteinAdherence: number | null; carbsAdherence: number | null; fatAdherence: number | null;
}

export interface SleepLog { id: string; date: string; hours: number; start?: string; end?: string }
export interface Routine { id: string; name: string; time?: string; doneDates: string[]; createdDate?: string }
export interface Milestone { id: string; date: string; title: string; value: string; detail: string; likes: number; liked?: boolean; comments: string[] }
export interface BodyLog { id: string; date: string; bodyFatPct?: number; waistCm?: number; chestCm?: number; armCm?: number; thighCm?: number }
export interface BiomarkerLog { id: string; date: string; name: string; value: string }
export interface ProgressPhoto { id: string; date: string; photoId?: string; image?: string }
export interface AppSettingsState {
  language: string; unitSystem: 'metric' | 'imperial'; navigationStyle: 'floating' | 'classic';
  soundEffects: boolean; soundVolume: number; dayCutoffHour: number; dynamicCalories: boolean; fastingTracker: boolean; fastingTargetHours?: number;
  glassSizeMl: number; waterUnit: 'ml' | 'floz'; homeNutrients: string[]; wakingTime: string; sleepingTime: string;
  reminderFrequency: number; automaticReminders: boolean; healthSourcePriority: string[];
}
