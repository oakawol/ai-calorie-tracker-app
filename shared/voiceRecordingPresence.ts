export interface VoiceRecorderPresence {
  userId: string;
  displayName: string;
  expiresAt: number;
}

export type VoiceRecordersByRoom = Record<string, Record<string, VoiceRecorderPresence>>;

export const VOICE_RECORDING_HEARTBEAT_MS = 4000;
export const VOICE_RECORDING_TIMEOUT_MS = 12000;

export function applyVoiceRecordingEvent(
  current: VoiceRecordersByRoom,
  event: { roomId: string; userId: string; displayName: string; recording: boolean },
  at = Date.now(),
): VoiceRecordersByRoom {
  const existing = current[event.roomId]?.[event.userId];
  const displayName = event.displayName.trim() || 'Friend';
  if (!event.recording && !existing) return current;
  if (event.recording && existing && existing.displayName === displayName
    && existing.expiresAt - at > 6000) return current;
  const room = { ...(current[event.roomId] ?? {}) };
  if (event.recording) {
    room[event.userId] = {
      userId: event.userId,
      displayName,
      expiresAt: at + VOICE_RECORDING_TIMEOUT_MS,
    };
  } else {
    delete room[event.userId];
  }
  const next = { ...current };
  if (Object.keys(room).length) next[event.roomId] = room;
  else delete next[event.roomId];
  return next;
}

export function pruneVoiceRecorders(current: VoiceRecordersByRoom, at = Date.now()): VoiceRecordersByRoom {
  let expired = false;
  for (const recorders of Object.values(current)) {
    for (const recorder of Object.values(recorders)) {
      if (recorder.expiresAt <= at) { expired = true; break; }
    }
    if (expired) break;
  }
  if (!expired) return current;
  const next: VoiceRecordersByRoom = {};
  for (const [roomId, recorders] of Object.entries(current)) {
    const alive = Object.fromEntries(Object.entries(recorders).filter(([, recorder]) => recorder.expiresAt > at));
    if (Object.keys(alive).length) next[roomId] = alive;
  }
  return next;
}

export function voiceRecordingLabel(recorders: VoiceRecorderPresence[]): string {
  // Count people by user id, not by name: two members who share
  // a display name are two recorders, and one member listed
  // twice is still one.
  const seen = new Set<string>();
  const names: string[] = [];
  for (const recorder of recorders) {
    const name = recorder.displayName.trim();
    if (!name) continue;
    if (recorder.userId) {
      if (seen.has(recorder.userId)) continue;
      seen.add(recorder.userId);
    }
    names.push(name);
  }
  if (!names.length) return '';
  if (names.length === 1) return `${names[0]} recording audio…`;
  if (names.length === 2) return `${names[0]} and ${names[1]} recording audio…`;
  const others = names.length - 2;
  return `${names[0]}, ${names[1]} and ${others} ${others === 1 ? 'other' : 'others'} recording audio…`;
}
