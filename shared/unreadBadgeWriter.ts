// Serialize native badge writes: the latest accepted total must win even if
// a slow previous native call is still running. A failed write stays dirty,
// but only a new snapshot or foreground event may retry it (no hot timer).
type BadgeWrite = (total: number, isCurrent: () => boolean) => Promise<boolean | undefined>;
type BadgeRequest = { token: symbol; total: number };

export function createUnreadBadgeWriter(write: BadgeWrite) {
  let owner: symbol | null = null;
  let desired: number | null = null;
  let pending: BadgeRequest | null = null;
  let confirmed: number | undefined;
  let running = false;

  const pump = () => {
    if (running || pending === null) return;
    const request = pending;
    pending = null;
    if (request.token !== owner || desired !== request.total || confirmed === request.total) return;
    running = true;
    const isCurrent = () => owner === request.token && desired === request.total;
    void (async () => {
      try {
        // Undefined means the asynchronous native module load was
        // superseded before issuing its native call.
        const result = await write(request.total, isCurrent);
        if (result !== undefined) confirmed = result ? request.total : undefined;
      } catch {
        confirmed = undefined;
      } finally {
        running = false;
        pump();
      }
    })();
  };

  return {
    attach() {
      const token = Symbol('badge writer');
      owner = token;
      desired = null;
      pending = null;
      // The OS may have received push badges while this bridge was absent.
      confirmed = undefined;
      const submit = (total: number | null) => {
        if (owner !== token) return;
        desired = total;
        pending = total === null ? null : { token, total };
        pump();
      };
      return {
        submit,
        retry: () => { if (owner === token) submit(desired); },
        dispose: () => {
          if (owner !== token) return;
          owner = null;
          desired = null;
          pending = null;
        },
      };
    },
  };
}
