/** Register each listener immediately so a later native registration error
 * cannot leave earlier subscriptions outside the capture's cleanup list.
 * Native events queued before teardown still need a live ownership check.
 */
export function registerCoachVoiceListener<Event>(
  current: () => boolean,
  register: (handler: (event: Event) => void) => { remove?: () => void } | undefined,
  track: (subscription: { remove?: () => void }) => void,
  handler: (event: Event) => void,
): void {
  if (!current()) return;
  const sub = register(event => {
    if (current()) handler(event);
  });
  if (!sub) return;
  if (current()) track(sub);
  else {
    // A native event can synchronously interrupt capture during registration.
    try { sub.remove?.(); } catch { /* native gone */ }
  }
}
