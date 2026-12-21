import { useSyncExternalStore } from 'react';
import { AccessibilityInfo, AppState } from 'react-native';

let reduced = false;
let appState: string = AppState.currentState ?? 'unknown';
let started = false;
const motionListeners = new Set<() => void>();
const stateListeners = new Set<() => void>();

function setReduced(value: boolean) {
  if (value === reduced) return;
  reduced = value;
  motionListeners.forEach(listener => listener());
}
function setAppState(value: string) {
  if (value === appState) return;
  appState = value;
  stateListeners.forEach(listener => listener());
}

function start() {
  if (started) return;
  started = true;
  // Event wins over a late initial async snapshot.
  let preferenceEvent = false;
  try {
    AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      preferenceEvent = true;
      setReduced(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (!preferenceEvent) setReduced(value);
    }).catch(() => undefined);
  } catch { /* unsupported accessibility runtime */ }
  try {
    AppState.addEventListener('change', setAppState);
    setAppState(AppState.currentState ?? 'unknown');
  } catch { /* current snapshot still works */ }
}
function subscribeMotion(listener: () => void) {
  motionListeners.add(listener); start();
  return () => { motionListeners.delete(listener); };
}
function subscribeState(listener: () => void) {
  stateListeners.add(listener); start();
  return () => { stateListeners.delete(listener); };
}
const motionSnapshot = () => reduced;
const stateSnapshot = () => appState;
export function useReducedMotion() { return useSyncExternalStore(subscribeMotion, motionSnapshot, motionSnapshot); }
export function useMotionAppState() { return useSyncExternalStore(subscribeState, stateSnapshot, stateSnapshot); }
