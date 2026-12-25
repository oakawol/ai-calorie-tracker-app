import type { AppSettingsState, BiomarkerLog, BodyLog, Food, Milestone, ProgressPhoto, Routine, SleepLog } from '../../shared/types';
import type { DiaryData } from '../../shared/diaryMerge';
import { foodHistoryKey } from '../../shared/foodHistory';

/** The diary document shape lives with the pure merge helper in shared/. */
export type AccountData = DiaryData;

export const DEFAULT_APP_SETTINGS: AppSettingsState = {
  language: 'English',
  unitSystem: 'metric',
  navigationStyle: 'floating',
  soundEffects: true,
  soundVolume: 0.7,
  dayCutoffHour: 0,
  dynamicCalories: true,
  fastingTracker: false,
  fastingTargetHours: 14,
  glassSizeMl: 250,
  waterUnit: 'ml',
  homeNutrients: [],
  wakingTime: '8:00 AM',
  sleepingTime: '11:00 PM',
  reminderFrequency: 3,
  automaticReminders: false,
  healthSourcePriority: ['Apple Health', 'Health Connect', 'Phone'],
};

export const emptyExtras = () => ({
  sleepLogs: [] as SleepLog[],
  routines: [] as Routine[],
  milestones: [] as Milestone[],
  bodyLogs: [] as BodyLog[],
  biomarkers: [] as BiomarkerLog[],
  progressPhotos: [] as ProgressPhoto[],
  appSettings: { ...DEFAULT_APP_SETTINGS },
});

export function foodSnapshot(food: Food): Food {
  return {
    id: foodHistoryKey(food),
    name: food.name,
    brand: food.brand,
    foodId: food.foodId,
    serving: food.serving,
    source: food.source,
    image: food.image,
    photoId: food.photoId,
    waterMl: food.waterMl,
    favorite: food.favorite,
    generatedSpriteKey: food.generatedSpriteKey,
    generatedImagePending: food.generatedImagePending,
    category: food.category,
    barcode: food.barcode,
    quantity: food.quantity,
    servingGrams: food.servingGrams,
    nutritionPer100g: food.nutritionPer100g ? { ...food.nutritionPer100g } : undefined,
    fiber: food.fiber,
    sugar: food.sugar,
    sodiumMg: food.sodiumMg,
    saturatedFat: food.saturatedFat,
    transFat: food.transFat,
    addedSugar: food.addedSugar,
    micronutrients: food.micronutrients ? { ...food.micronutrients } : undefined,
    sourceName: food.sourceName,
    sourceUrl: food.sourceUrl,
    completeness: food.completeness,
    missingNutrients: food.missingNutrients ? [...food.missingNutrients] : undefined,
    nutritionWarnings: food.nutritionWarnings ? [...food.nutritionWarnings] : undefined,
    transcript: food.transcript,
    needsPackWeight: food.needsPackWeight,
    scanFoodType: food.scanFoodType,
    scanSourceBadges: food.scanSourceBadges ? [...food.scanSourceBadges] : undefined, scanSourceConfidence: food.scanSourceConfidence,
    ingredients: food.ingredients ? food.ingredients.map(item => ({ ...item })) : undefined,
    ingredientsText: food.ingredientsText,
    packSizesG: food.packSizesG ? [...food.packSizesG] : undefined,
    macros: { ...food.macros },
  };
}
