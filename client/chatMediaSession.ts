/** Native capture, picker, and save promises may settle after the user leaves.
 * A presentation-scoped gate both serializes operations and rejects old results. */
export function createChatMediaSession(initiallyOpen = false) {
  let open = initiallyOpen;
  let generation = 0;
  let pending: number | null = null;
  return {
    open() { open = true; },
    close() { open = false; pending = null; generation += 1; },
    isOpen() { return open; },
    generation() { return generation; },
    busy() { return pending !== null; },
    begin() {
      if (!open || pending !== null) return null;
      return pending = ++generation;
    },
    isCurrent(token: number) { return open && pending === token; },
    finish(token: number) {
      if (!open || pending !== token) return false;
      pending = null;
      return true;
    },
  };
}
