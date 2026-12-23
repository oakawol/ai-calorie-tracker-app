// Home steps for today. Health connected and the summary read fine
// but no step sample exists yet today (just after midnight) means
// zero steps so far, not unknown. Not connected, or the read itself
// failed, stays unknown and never becomes a fake zero.
export function resolveTodaySteps(input: {
  connected: boolean | null;
  summaryLoaded: boolean;
  summarySteps: number | null;
}): number | null {
  if (input.connected !== true || !input.summaryLoaded) return null;
  return input.summarySteps ?? 0;
}

// The connect line shows only when health is truly not connected.
// While the status is still loading, or when connected with no
// sample yet, it must not show.
export function showHealthConnectLine(connected: boolean | null): boolean {
  return connected === false;
}
