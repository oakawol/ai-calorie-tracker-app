import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { localDate } from '../../shared/dates';
import { checkStepMilestones } from './chatNotifications';
import { readHealthConnectSummary, requestHealthConnectBackgroundAccess } from './healthConnect';

export const ANDROID_STEP_TASK = 'oakawol-android-step-milestones';
const CONFIG_KEY = '@oakawol/android-step-task/v1';

interface StepTaskConfig { goal: number; accountId?: string }

async function readConfig(): Promise<StepTaskConfig> {
  try {
    const saved = JSON.parse(await AsyncStorage.getItem(CONFIG_KEY) || '{}') as StepTaskConfig;
    return { goal: saved.goal > 0 ? saved.goal : 10000, accountId: saved.accountId };
  } catch {
    return { goal: 10000 };
  }
}

// Android only. The task definition runs when this module loads, including
// headless background starts. iOS never loads these native modules.
if (Platform.OS === 'android') {
  void (async () => {
    try {
      const TaskManager = await import('expo-task-manager');
      const BackgroundTask = await import('expo-background-task');
      if (!TaskManager.isTaskDefined(ANDROID_STEP_TASK)) {
        TaskManager.defineTask(ANDROID_STEP_TASK, async () => {
          try {
            const config = await readConfig();
            const summary = await readHealthConnectSummary(localDate(), config.accountId);
            await checkStepMilestones(summary.steps, config.goal, config.accountId);
            return BackgroundTask.BackgroundTaskResult.Success;
          } catch {
            return BackgroundTask.BackgroundTaskResult.Failed;
          }
        });
      }
    } catch { /* older APK without the native module, foreground checks still work */ }
  })();
}

/**
 * Registers the Android background step check about every hour.
 * Android decides the exact wake time inside the 1 to 2 hour window.
 * Needs the Health Connect background read permission, requested here
 * from an explicit user tap with explanation in Settings.
 */
export async function enableAndroidBackgroundSteps(goal: number, accountId?: string): Promise<string> {
  if (Platform.OS !== 'android') return 'Background steps sirf Android par hai.';
  const granted = await requestHealthConnectBackgroundAccess();
  if (!granted) {
    throw new Error('Health Connect me background read permission nahi mili. Manage permissions me jaakar allow karo, fir dobara try karo.');
  }
  await AsyncStorage.setItem(CONFIG_KEY, JSON.stringify({ goal, accountId } satisfies StepTaskConfig));
  const BackgroundTask = await import('expo-background-task');
  const status = await BackgroundTask.getStatusAsync();
  if (status !== BackgroundTask.BackgroundTaskStatus.Available) {
    throw new Error('Is phone par background task available nahi hai. Steps app khulne par check honge.');
  }
  await BackgroundTask.registerTaskAsync(ANDROID_STEP_TASK, { minimumInterval: 60 });
  return 'Background steps on ho gaya. Har 1 ghante ke aas paas check hoga, milestone par cute notification aayega.';
}

export async function androidBackgroundStepsRegistered(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const TaskManager = await import('expo-task-manager');
    return await TaskManager.isTaskRegisteredAsync(ANDROID_STEP_TASK);
  } catch {
    return false;
  }
}
