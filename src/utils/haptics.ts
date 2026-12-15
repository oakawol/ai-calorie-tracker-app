import * as Haptics from 'expo-haptics';
import { AppState, Platform } from 'react-native';

let patterns = Promise.resolve();
let performingPattern = false;
let lastTick = -Infinity;
let lastSelection = -Infinity;
const active = () => Platform.OS !== 'web' && (!AppState.currentState || AppState.currentState === 'active');
const safely = async (action: () => Promise<void>) => {
  if (!active()) return;
  try { await action(); } catch { /* Haptics must never interrupt saving or navigation. */ }
};
function enqueue(action: () => Promise<void>): Promise<void> {
  const pending = patterns.catch(() => {}).then(async () => {
    if (!active()) return;
    performingPattern = true;
    try { await action(); } catch { /* Some devices or system settings disable haptics. */ }
    finally { performingPattern = false; }
  });
  patterns = pending;
  return pending;
}
/** Signature tak-tak: fire only after a food log has been saved successfully. */
export function hapticFoodUploaded(): Promise<void> {
  return enqueue(async () => {
    await safely(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
    await new Promise<void>(resolve => setTimeout(resolve, 90));
    await safely(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy));
  });
}
/** Throttle gesture ticks to avoid overwhelming the Taptic Engine. */
export async function hapticRingTick(): Promise<void> {
  if (performingPattern || Date.now() - lastTick < 45 || !active()) return;
  lastTick = Date.now();
  await safely(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
}
export function hapticGoalCelebration(): Promise<void> {
  return enqueue(() => safely(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)));
}
export async function hapticTabSelect(): Promise<void> {
  if (performingPattern || Date.now() - lastSelection < 40 || !active()) return;
  lastSelection = Date.now();
  await safely(() => Haptics.selectionAsync());
}
export function hapticDelete(): Promise<void> {
  return enqueue(() => safely(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)));
}
/** Crisp light-to-medium double ripple when logging hydration. */
export function hapticWaterDrop(): Promise<void> {
  return enqueue(async () => {
    await safely(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
    await new Promise<void>(resolve => setTimeout(resolve, 60));
    await safely(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
  });
}
/** Triple celebratory burst for 7/14/30-day streak milestones. */
export function hapticStreakMilestone(): Promise<void> {
  return enqueue(async () => {
    await safely(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
    await new Promise<void>(resolve => setTimeout(resolve, 80));
    await safely(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
    await new Promise<void>(resolve => setTimeout(resolve, 80));
    await safely(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
  });
}
/** Subtle tap for primary CTA buttons. */
export async function hapticButtonPress(): Promise<void> {
  if (performingPattern || !active()) return;
  await safely(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft));
}

let lastWheelTick = -Infinity;
/** Strong detent for Apple style picker wheels. */
export async function hapticWheelTick(): Promise<void> {
  if (performingPattern || Date.now() - lastWheelTick < 35 || !active()) return;
  lastWheelTick = Date.now();
  await safely(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
}

let lastScrollEdge = -Infinity;
/** Edge tick grows into a firm thud as overscroll deepens. Cooldown prevents buzz. */
export async function hapticScrollEdge(strength: number): Promise<void> {
  if (performingPattern || Date.now() - lastScrollEdge < 240 || !active()) return;
  lastScrollEdge = Date.now();
  const style = strength >= 3 ? Haptics.ImpactFeedbackStyle.Heavy
    : strength === 2 ? Haptics.ImpactFeedbackStyle.Medium
    : strength === 1 ? Haptics.ImpactFeedbackStyle.Light
    : Haptics.ImpactFeedbackStyle.Soft;
  await safely(() => Haptics.impactAsync(style));
  if (strength >= 3) {
    await new Promise<void>(resolve => setTimeout(resolve, 55));
    await safely(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
  }
}

/** Bright double tap for the companion noticing the user return. */
export function hapticCompanionAlert(): Promise<void> {
  return enqueue(async () => {
    await safely(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
    await new Promise<void>(resolve => setTimeout(resolve, 75));
    await safely(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy));
  });
}
