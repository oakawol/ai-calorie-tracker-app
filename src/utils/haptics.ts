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
const androidImpact = (style: Haptics.ImpactFeedbackStyle) => {
  switch (style) {
    case Haptics.ImpactFeedbackStyle.Heavy:
    case Haptics.ImpactFeedbackStyle.Rigid:
      return Haptics.AndroidHaptics.Long_Press;
    case Haptics.ImpactFeedbackStyle.Medium:
      return Haptics.AndroidHaptics.Context_Click;
    default:
      return Haptics.AndroidHaptics.Keyboard_Tap;
  }
};
const impact = async (style: Haptics.ImpactFeedbackStyle) => {
  if (Platform.OS !== 'android') return Haptics.impactAsync(style);
  try { await Haptics.performAndroidHapticsAsync(androidImpact(style)); }
  catch { await Haptics.impactAsync(style); }
};
const notification = async (type: Haptics.NotificationFeedbackType) => {
  if (Platform.OS !== 'android') return Haptics.notificationAsync(type);
  const androidType = type === Haptics.NotificationFeedbackType.Success
    ? Haptics.AndroidHaptics.Confirm
    : type === Haptics.NotificationFeedbackType.Error
      ? Haptics.AndroidHaptics.Reject
      : Haptics.AndroidHaptics.Long_Press;
  try { await Haptics.performAndroidHapticsAsync(androidType); }
  catch { await Haptics.notificationAsync(type); }
};
const selection = async () => {
  if (Platform.OS !== 'android') return Haptics.selectionAsync();
  try { await Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Segment_Tick); }
  catch { await Haptics.selectionAsync(); }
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
    await safely(() => impact(Haptics.ImpactFeedbackStyle.Medium));
    await new Promise<void>(resolve => setTimeout(resolve, 90));
    await safely(() => impact(Haptics.ImpactFeedbackStyle.Heavy));
  });
}
/** Throttle gesture ticks to avoid overwhelming the Taptic Engine. */
export async function hapticRingTick(): Promise<void> {
  if (performingPattern || Date.now() - lastTick < 45 || !active()) return;
  lastTick = Date.now();
  await safely(() => impact(Haptics.ImpactFeedbackStyle.Light));
}
export function hapticGoalCelebration(): Promise<void> {
  return enqueue(() => safely(() => notification(Haptics.NotificationFeedbackType.Success)));
}
/** Tagda double pulse for theme, goal and app icon selection. */
export function hapticStrongSelection(): Promise<void> {
  return enqueue(async () => {
    await safely(() => impact(Haptics.ImpactFeedbackStyle.Heavy));
    await new Promise<void>(resolve => setTimeout(resolve, 75));
    await safely(() => impact(Haptics.ImpactFeedbackStyle.Rigid));
    await new Promise<void>(resolve => setTimeout(resolve, 65));
    await safely(() => notification(Haptics.NotificationFeedbackType.Success));
  });
}
/**
 * Very strong Android app open pulse. Three direct Heavy impacts land
 * with the splash logo on a cold start and again on a real warm reopen.
 * Other platforms keep their existing splash feel.
 */
export function hapticAppOpenStrong(): Promise<void> {
  if (Platform.OS !== 'android') return Promise.resolve();
  return enqueue(async () => {
    await safely(() => impact(Haptics.ImpactFeedbackStyle.Heavy));
    await new Promise<void>(resolve => setTimeout(resolve, 70));
    await safely(() => impact(Haptics.ImpactFeedbackStyle.Heavy));
    await new Promise<void>(resolve => setTimeout(resolve, 70));
    await safely(() => impact(Haptics.ImpactFeedbackStyle.Heavy));
  });
}

let lastStrongSnap = -Infinity;
/** Immediate tagda snap for sliders. Throttled so dragging stays crisp. */
export async function hapticStrongSnap(): Promise<void> {
  if (!active() || Date.now() - lastStrongSnap < 90) return;
  lastStrongSnap = Date.now();
  await safely(() => impact(Haptics.ImpactFeedbackStyle.Heavy));
  await new Promise<void>(resolve => setTimeout(resolve, 45));
  await safely(() => impact(Haptics.ImpactFeedbackStyle.Rigid));
}
export async function hapticTabSelect(): Promise<void> {
  if (performingPattern || Date.now() - lastSelection < 40 || !active()) return;
  lastSelection = Date.now();
  await safely(() => selection());
}
export function hapticDelete(): Promise<void> {
  return enqueue(() => safely(() => notification(Haptics.NotificationFeedbackType.Warning)));
}
/** Crisp light-to-medium double ripple when logging hydration. */
export function hapticWaterDrop(): Promise<void> {
  return enqueue(async () => {
    await safely(() => impact(Haptics.ImpactFeedbackStyle.Light));
    await new Promise<void>(resolve => setTimeout(resolve, 60));
    await safely(() => impact(Haptics.ImpactFeedbackStyle.Medium));
  });
}
/** Triple celebratory burst for 7/14/30-day streak milestones. */
export function hapticStreakMilestone(): Promise<void> {
  return enqueue(async () => {
    await safely(() => impact(Haptics.ImpactFeedbackStyle.Medium));
    await new Promise<void>(resolve => setTimeout(resolve, 80));
    await safely(() => impact(Haptics.ImpactFeedbackStyle.Medium));
    await new Promise<void>(resolve => setTimeout(resolve, 80));
    await safely(() => notification(Haptics.NotificationFeedbackType.Success));
  });
}
/** Subtle tap for primary CTA buttons. */
let lastButtonPress = -Infinity;
export async function hapticButtonPress(): Promise<void> {
  if (performingPattern || Date.now() - lastButtonPress < 90 || !active()) return;
  lastButtonPress = Date.now();
  await safely(() => impact(Haptics.ImpactFeedbackStyle.Soft));
}

let lastWheelTick = -Infinity;
/** Strong detent for Apple style picker wheels. */
export async function hapticWheelTick(): Promise<void> {
  if (performingPattern || Date.now() - lastWheelTick < 35 || !active()) return;
  lastWheelTick = Date.now();
  await safely(() => impact(Haptics.ImpactFeedbackStyle.Medium));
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
  await safely(() => impact(style));
  if (strength >= 3) {
    await new Promise<void>(resolve => setTimeout(resolve, 55));
    await safely(() => impact(Haptics.ImpactFeedbackStyle.Medium));
  }
}

/** Bright double tap for the companion noticing the user return. */
export function hapticCompanionAlert(): Promise<void> {
  return enqueue(async () => {
    await safely(() => impact(Haptics.ImpactFeedbackStyle.Medium));
    await new Promise<void>(resolve => setTimeout(resolve, 75));
    await safely(() => impact(Haptics.ImpactFeedbackStyle.Heavy));
  });
}
