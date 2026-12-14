/**
 * Backwards-compatible shim. Closed-app step notifications for both
 * platforms now live in backgroundSteps.ts; importing this file still
 * loads that module so the Android task definition registers early.
 */
import {
  ANDROID_STEP_TASK,
  disableBackgroundSteps,
  enableBackgroundSteps,
  getBackgroundStepsStatus,
} from './backgroundSteps';

export { ANDROID_STEP_TASK };
export const enableAndroidBackgroundSteps = enableBackgroundSteps;
export const disableAndroidBackgroundSteps = disableBackgroundSteps;
export async function androidBackgroundStepsRegistered(): Promise<boolean> {
  return (await getBackgroundStepsStatus()).registered;
}
