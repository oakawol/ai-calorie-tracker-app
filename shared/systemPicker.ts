// A system photo, camera or document picker is part of the
// current in app flow, not the user closing the app. Android
// still reports the app as background while the picker activity
// is in front. Secret chat uses this guard so choosing media
// does not close the open chat and discard the picked files.
// A real background with no picker open still hides secret chat.
let activeSystemPickers = 0;

export function isSystemPickerActive(): boolean {
  return activeSystemPickers > 0;
}

export async function withSystemPicker<T>(work: () => Promise<T>): Promise<T> {
  activeSystemPickers += 1;
  try {
    return await work();
  } finally {
    activeSystemPickers = Math.max(0, activeSystemPickers - 1);
  }
}
