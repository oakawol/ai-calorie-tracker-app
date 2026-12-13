export type CompanionSpeechReason = 'important' | 'meaningful' | 'focus' | 'route' | 'idle' | 'explicit';

export const COMPANION_IDLE_MS = 40000;
export const COMPANION_MEANINGFUL_COOLDOWN_MS = 12000;
export const COMPANION_QUIET_COOLDOWN_MS = 45000;

const COOLDOWN_BY_REASON: Record<CompanionSpeechReason, number> = {
  important: 0,
  meaningful: COMPANION_MEANINGFUL_COOLDOWN_MS,
  focus: COMPANION_QUIET_COOLDOWN_MS,
  route: COMPANION_QUIET_COOLDOWN_MS,
  idle: COMPANION_QUIET_COOLDOWN_MS,
  explicit: 0,
};

export function shouldCompanionSpeak(input: {
  now: number;
  lastSpokeAt: number | null;
  reason: CompanionSpeechReason;
  eventKey: string;
  lastEventKey: string | null;
}): boolean {
  if (input.reason !== 'explicit' && input.eventKey === input.lastEventKey) return false;
  if (input.lastSpokeAt === null) return true;
  return input.now - input.lastSpokeAt >= COOLDOWN_BY_REASON[input.reason];
}
