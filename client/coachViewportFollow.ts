/** Coach-specific latest-message scroll coordination. Native layout may change
 * between an optimistic send and the next animation frame (notably when the
 * first message switches the FlatList from normal to inverted).
 */
export interface CoachViewportState {
  owner: string | undefined;
  conversation: string | null;
  inverted: boolean;
  focused: boolean;
  atBottom: boolean;
  scrolling: boolean;
}

export function createCoachViewportFollow(options: {
  getState: () => CoachViewportState;
  request: (callback: () => void) => number;
  cancel: (handle: number) => void;
  scroll: (inverted: boolean) => void;
}) {
  let pending: number | null = null;
  let pendingScope: Pick<CoachViewportState, 'owner' | 'conversation'> | null = null;
  const cancel = () => {
    if (pending !== null) options.cancel(pending);
    pending = null;
    pendingScope = null;
  };
  const schedule = () => {
    const start = options.getState();
    if (!start.focused || !start.atBottom || start.scrolling) return;
    if (pendingScope?.owner === start.owner && pendingScope?.conversation === start.conversation && pending !== null) return;
    // A backend-created conversation can replace local-new between sends.
    // Do not let an obsolete pending frame swallow the new scope's follow.
    cancel();
    pendingScope = start;
    pending = options.request(() => {
      pending = null;
      pendingScope = null;
      const current = options.getState();
      if (!current.focused || !current.atBottom || current.scrolling
          || current.owner !== start.owner || current.conversation !== start.conversation) return;
      options.scroll(current.inverted);
    });
  };
  return { schedule, cancel };
}
