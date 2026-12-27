/** Cold-start identity restore. A saved user is the local cache hint, not
 * proof of authentication. If no hint exists, reuse the already verified
 * /me result only for that exact session token. */
export type StartupUser = { id: string; email?: string };
export type VerifiedStartupSession = { user: StartupUser; token: string };
export type StartupIdentity = { user: StartupUser | null; verified?: VerifiedStartupSession };
export type OracleAccountLoadOptions = { preserveLocal?: boolean; attempt?: number; verifiedStartup?: VerifiedStartupSession };

export async function resolveStartupIdentity(input: {
  readSaved: () => Promise<string | null>;
  readToken: () => Promise<string | null>;
  verify: (token: string) => Promise<StartupUser | null>;
}): Promise<StartupIdentity> {
  const raw = await input.readSaved().catch(() => null);
  try {
    const saved = raw ? JSON.parse(raw) as StartupUser | null : null;
    if (typeof saved?.id === 'string' && saved.id) return { user: saved };
  } catch { /* Invalid local hint: discover the actual session. */ }
  try {
    const token = await input.readToken();
    if (token) {
      const user = await input.verify(token);
      if (user?.id) return { user, verified: { user, token } };
    }
  } catch { /* Preserve offline guest fallback when no cached owner is known. */ }
  return { user: null };
}
export function verifiedStartupUser(
  verified: VerifiedStartupSession | undefined, owner: string, activeToken: string,
): StartupUser | null {
  return verified && verified.token === activeToken && verified.user.id === owner ? verified.user : null;
}

/** One native read for a guest cache and its ownership marker. Fall back to
 * original reads if a platform batch read fails, never drop a disk error
 * from the diary itself. */
export async function readGuestStartup(
  storage: {
    multiGet(keys: string[]): Promise<readonly (readonly [string, string | null])[]>;
    getItem(key: string): Promise<string | null>;
  },
  claimKey: string, diaryKey: string,
): Promise<{ claimedBy: string | null; guestRaw: string | null }> {
  try {
    const rows = new Map(await storage.multiGet([claimKey, diaryKey]));
    if (rows.has(claimKey) && rows.has(diaryKey)) {
      return { claimedBy: rows.get(claimKey) ?? null, guestRaw: rows.get(diaryKey) ?? null };
    }
  } catch { /* Fall back to the existing individual reads. */ }
  const [claim, diary] = await Promise.allSettled([
    storage.getItem(claimKey),
    storage.getItem(diaryKey),
  ]);
  // Missing and unreadable are different: never adopt the cached diary
  // when its migration marker could not be checked. Preserve the diary
  // error first when both reads fail, as in the original fallback.
  if (diary.status === 'rejected') throw diary.reason;
  if (claim.status === 'rejected') throw claim.reason;
  return { claimedBy: claim.value, guestRaw: diary.value };
}
