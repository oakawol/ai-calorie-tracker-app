import { sha256 } from './sha256';

// The registered device token persists scoped to the session
// that registered it. A cold logout has no in memory token,
// and with notification permission revoked the token cannot
// be fetched fresh either, so the server row survived logout
// and kept pushing to the signed out account. The persisted
// copy needs no permission to read, and its scope means one
// account logout can never delete another account record:
// the server delete also only removes the token for the
// session user.
export interface PersistedPushToken {
  token: string;
  tokenType: 'native' | 'expo';
  registeredAt: number;
}

export const PUSH_TOKEN_PERSIST_PREFIX = '@oakawol/push-token/';

export function pushTokenPersistScope(session: string): string {
  return sha256(session).slice(0, 24);
}

export function pushTokenPersistKey(session: string): string {
  return `${PUSH_TOKEN_PERSIST_PREFIX}${pushTokenPersistScope(session)}/v1`;
}

export function parsePersistedPushToken(raw: string | null): PersistedPushToken | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedPushToken>;
    if (typeof parsed.token !== 'string' || !parsed.token) return null;
    return {
      token: parsed.token,
      tokenType: parsed.tokenType === 'expo' ? 'expo' : 'native',
      registeredAt: typeof parsed.registeredAt === 'number' ? parsed.registeredAt : 0,
    };
  } catch {
    return null;
  }
}
