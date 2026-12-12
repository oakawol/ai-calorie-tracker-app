export * from './types';
export * from './dates';
export * from './nutrition';
export * from './normalizeFood';
export * from './seed';
export * from './foodHistory';
export * from './adaptiveCoach';
export { smoothWeightTrend, calculateAdaptiveTdee, rebalanceRemainingMacros, completedIntakeFromLogs, calculateStreak } from './algorithms';
export type { WeightTrendPoint, DailyIntake, AdaptiveTdeeInput, AdaptiveTdeeResult } from './algorithms';
