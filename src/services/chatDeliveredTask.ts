import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { parseChatDeliveredAck } from '../../shared/chatDeliveredAck';
import { sha256 } from '../../shared/sha256';
import { createTaskChain } from '../../shared/taskChain';
import { CALORIE_API_URL, oracleSessionToken } from '../lib/oracleAuth';

export const CHAT_DELIVERED_TASK = 'oakawol-chat-delivered';
const PENDING_DELIVERED_KEY = '@oakawol/pending-delivered-acks/v2';
const LEGACY_PENDING_DELIVERED_KEY = '@oakawol/pending-delivered-acks/v1';
const PENDING_DELIVERED_MAX_ROOMS = 100;

// Pending acks are scoped to the session that received the
// push, by a hash of that session token. The old unscoped store
// flushed a signed out account ack under whichever account
// signed in next, and every read modify write raced the others:
// a background queue, a foreground flush clear and a logout
// clear could resurrect or drop each other. All storage work
// now runs on one chain in call order, entries only flush
// under their own session, and legacy unscoped entries are
// dropped instead of guessed at. The foreground delivery sync
// repairs any ack a session change leaves behind.
type PendingDelivered = Record<string, Record<string, { at: number; seq?: number }>>;

const deliveredStorageChain = createTaskChain();
const deliveredFlushChain = createTaskChain();
let legacyPendingCleared = false;

function deliveredAccountScope(session: string): string {
  return sha256(session).slice(0, 32);
}

async function readPendingDelivered(): Promise<PendingDelivered> {
  try {
    if (!legacyPendingCleared) {
      legacyPendingCleared = true;
      await AsyncStorage.removeItem(LEGACY_PENDING_DELIVERED_KEY).catch(() => undefined);
    }
    const parsed = JSON.parse(await AsyncStorage.getItem(PENDING_DELIVERED_KEY) || '{}') as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const pending: PendingDelivered = {};
    for (const [scope, rooms] of Object.entries(parsed as Record<string, unknown>)) {
      if (!rooms || typeof rooms !== 'object' || Array.isArray(rooms)) continue;
      const cleanRooms: Record<string, { at: number; seq?: number }> = {};
      for (const [roomId, value] of Object.entries(rooms as Record<string, unknown>)) {
        const mark = value && typeof value === 'object'
          ? value as { at?: unknown; seq?: unknown }
          : null;
        const at = Number(mark?.at);
        const seq = Number(mark?.seq);
        if (!Number.isFinite(at) || at <= 0) continue;
        cleanRooms[roomId] = {
          at: Math.floor(at),
          seq: Number.isFinite(seq) && seq > 0 ? Math.floor(seq) : undefined,
        };
      }
      if (Object.keys(cleanRooms).length) pending[scope] = cleanRooms;
    }
    return pending;
  } catch {
    return {};
  }
}

async function writePendingDelivered(pending: PendingDelivered): Promise<void> {
  try {
    if (Object.keys(pending).length) {
      await AsyncStorage.setItem(PENDING_DELIVERED_KEY, JSON.stringify(pending));
    } else {
      await AsyncStorage.removeItem(PENDING_DELIVERED_KEY);
    }
  } catch { /* the next foreground sync still repairs delivery */ }
}

function queuePendingDelivered(
  roomId: string,
  at: number,
  seq: number | undefined,
  session: string,
): Promise<void> {
  const scope = deliveredAccountScope(session);
  return deliveredStorageChain.enqueue(async () => {
    const pending = await readPendingDelivered();
    const rooms = pending[scope] ?? {};
    const current = rooms[roomId];
    rooms[roomId] = {
      at: Math.max(current?.at || 0, Math.floor(at)),
      seq: seq === undefined ? current?.seq
        : current?.seq === undefined ? seq : Math.max(current.seq, seq),
    };
    const roomIds = Object.keys(rooms);
    if (roomIds.length > PENDING_DELIVERED_MAX_ROOMS) {
      roomIds
        .sort((a, b) => (rooms[a]?.at ?? 0) - (rooms[b]?.at ?? 0))
        .slice(0, roomIds.length - PENDING_DELIVERED_MAX_ROOMS)
        .forEach(id => { delete rooms[id]; });
    }
    pending[scope] = rooms;
    await writePendingDelivered(pending);
  });
}

function clearPendingDelivered(
  roomId: string,
  at: number,
  seq: number | undefined,
  session: string,
): Promise<void> {
  const scope = deliveredAccountScope(session);
  return deliveredStorageChain.enqueue(async () => {
    const pending = await readPendingDelivered();
    const rooms = pending[scope];
    const current = rooms?.[roomId];
    if (!rooms || !current) return;
    if (current.at <= at && (seq === undefined ? current.seq === undefined : (current.seq ?? 0) <= seq)) {
      delete rooms[roomId];
      if (!Object.keys(rooms).length) delete pending[scope];
      await writePendingDelivered(pending);
    }
  });
}

type DeliveredAckResult = 'sent' | 'retry' | 'abort';

async function sendDeliveredAck(
  roomId: string,
  at: number,
  seq: number | undefined,
  session: string,
): Promise<DeliveredAckResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${CALORIE_API_URL}/rooms/${roomId}/delivered`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
      body: JSON.stringify({ at: Math.floor(at), ...(seq ? { seq: Math.floor(seq) } : {}) }),
      signal: controller.signal,
    }).catch(() => null);
    if (!response) return 'abort';
    if (response.ok || [400, 403, 404].includes(response.status)) {
      await clearPendingDelivered(roomId, at, seq, session);
      return 'sent';
    }
    if (response.status === 401) return 'abort';
    return 'retry';
  } finally {
    clearTimeout(timer);
  }
}

/** Retries receipts that failed while the app was closed or offline. */
export function flushPendingDeliveredAcks(): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  return deliveredFlushChain.enqueue(async () => {
    const session = await oracleSessionToken().catch(() => null);
    if (!session) return;
    const scope = deliveredAccountScope(session);
    // Snapshot and prune other sessions in one storage job.
    // Their entries can never flush under this session, and
    // keeping them only risks a later wrong account send.
    const rooms = await deliveredStorageChain.enqueue(async () => {
      const pending = await readPendingDelivered();
      const mine = pending[scope] ?? {};
      if (Object.keys(pending).some(key => key !== scope)) {
        await writePendingDelivered(
          Object.keys(mine).length ? { [scope]: mine } : {},
        );
      }
      return { ...mine };
    });
    for (const [roomId, mark] of Object.entries(rooms)) {
      if (await oracleSessionToken().catch(() => null) !== session) break;
      const result = await sendDeliveredAck(roomId, mark.at, mark.seq, session).catch(() => 'abort' as DeliveredAckResult);
      if (result === 'abort') break;
    }
  });
}

export function clearPendingDeliveredAcks(session?: string): Promise<void> {
  const scope = session ? deliveredAccountScope(session) : null;
  return deliveredStorageChain.enqueue(async () => {
    if (!scope) {
      await writePendingDelivered({});
      return;
    }
    const pending = await readPendingDelivered();
    if (!(scope in pending)) return;
    delete pending[scope];
    await writePendingDelivered(pending);
  });
}

export async function ackDeliveredPayload(payload: unknown): Promise<boolean> {
  const ack = parseChatDeliveredAck(payload);
  if (!ack) return false;
  // Capture the receiving session once. With no session there
  // is no account to scope a queued ack to, so nothing queues
  // for the next account to flush by mistake.
  const session = await oracleSessionToken().catch(() => null);
  if (!session) return false;
  const first = await sendDeliveredAck(ack.roomId, ack.createdAt, ack.seq, session);
  if (first === 'sent') return true;
  if (first === 'retry') {
    await new Promise(resolve => setTimeout(resolve, 1200));
    if (await sendDeliveredAck(ack.roomId, ack.createdAt, ack.seq, session) === 'sent') return true;
  }
  await queuePendingDelivered(ack.roomId, ack.createdAt, ack.seq, session);
  return false;
}

/**
 * Expo requires the background notification task to be defined in module
 * scope in a module loaded early by the app. Defining it after dynamic
 * imports raced the headless task lookup on Android. The app could show
 * the visible alert while the silent data wake found no JS task, so no
 * delivered receipt reached the server and the sender stayed one tick.
 * Static imports and synchronous definition below remove that race.
 */
if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(CHAT_DELIVERED_TASK)) {
  TaskManager.defineTask(CHAT_DELIVERED_TASK, async ({ data, error }: { data?: unknown; error?: unknown }) => {
    if (error || !parseChatDeliveredAck(data)) {
      return Notifications.BackgroundNotificationTaskResult.NoData;
    }
    return await ackDeliveredPayload(data).catch(() => false)
      ? Notifications.BackgroundNotificationTaskResult.NewData
      : Notifications.BackgroundNotificationTaskResult.Failed;
  });
}

let registration: Promise<void> | undefined;

export function ensureChatDeliveredTask(): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  registration ??= Notifications.registerTaskAsync(CHAT_DELIVERED_TASK)
    .then(() => undefined)
    .catch(() => {
      registration = undefined;
    });
  return registration;
}

void ensureChatDeliveredTask();
