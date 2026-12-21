import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { parseChatDeliveredAck } from '../../shared/chatDeliveredAck';
import { CALORIE_API_URL, oracleSessionToken } from '../lib/oracleAuth';

export const CHAT_DELIVERED_TASK = 'oakawol-chat-delivered';
const PENDING_DELIVERED_KEY = '@oakawol/pending-delivered-acks/v1';

type PendingDelivered = Record<string, { at: number; seq?: number }>;
type StoredPendingDelivered = Record<string, number | { at?: unknown; seq?: unknown }>;

async function readPendingDelivered(): Promise<PendingDelivered> {
  try {
    const parsed = JSON.parse(await AsyncStorage.getItem(PENDING_DELIVERED_KEY) || '{}') as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    // Older builds stored a bare time per room. Read both
    // shapes so a pending ack from before the seq carry still
    // retries instead of dropping.
    return Object.fromEntries(Object.entries(parsed as StoredPendingDelivered)
      .map(([roomId, value]) => {
        const at = typeof value === 'number' ? value : Number(value?.at);
        const seq = typeof value === 'number' ? Number.NaN : Number(value?.seq);
        return [roomId, {
          at: Math.floor(at),
          seq: Number.isFinite(seq) && seq > 0 ? Math.floor(seq) : undefined,
        }] as const;
      })
      .filter(([, mark]) => Number.isFinite(mark.at) && mark.at > 0));
  } catch {
    return {};
  }
}

async function writePendingDelivered(pending: PendingDelivered): Promise<void> {
  try {
    if (Object.keys(pending).length) await AsyncStorage.setItem(PENDING_DELIVERED_KEY, JSON.stringify(pending));
    else await AsyncStorage.removeItem(PENDING_DELIVERED_KEY);
  } catch { /* the next foreground sync still repairs delivery */ }
}

async function queuePendingDelivered(roomId: string, at: number, seq?: number): Promise<void> {
  const pending = await readPendingDelivered();
  const current = pending[roomId];
  pending[roomId] = {
    at: Math.max(current?.at || 0, Math.floor(at)),
    seq: seq === undefined ? current?.seq
      : current?.seq === undefined ? seq : Math.max(current.seq, seq),
  };
  await writePendingDelivered(pending);
}

async function clearPendingDelivered(roomId: string, at: number, seq?: number): Promise<void> {
  const pending = await readPendingDelivered();
  const current = pending[roomId];
  if (!current || (current.at <= at && (seq === undefined || (current.seq ?? 0) <= seq))) {
    delete pending[roomId];
    await writePendingDelivered(pending);
  }
}

async function sendDeliveredAck(roomId: string, at: number, seq?: number): Promise<boolean> {
  const session = await oracleSessionToken().catch(() => null);
  if (!session) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${CALORIE_API_URL}/rooms/${roomId}/delivered`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
      body: JSON.stringify({ at: Math.floor(at), ...(seq ? { seq: Math.floor(seq) } : {}) }),
      signal: controller.signal,
    }).catch(() => null);
    if (response?.ok) {
      await clearPendingDelivered(roomId, at, seq);
      return true;
    }
    if (response && [400, 403, 404].includes(response.status)) {
      await clearPendingDelivered(roomId, at, seq);
      return true;
    }
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Retries receipts that failed while the app was closed or offline. */
export async function flushPendingDeliveredAcks(): Promise<void> {
  if (Platform.OS === 'web') return;
  const pending = await readPendingDelivered();
  for (const [roomId, mark] of Object.entries(pending)) {
    await sendDeliveredAck(roomId, mark.at, mark.seq).catch(() => false);
  }
}

export async function clearPendingDeliveredAcks(): Promise<void> {
  await writePendingDelivered({});
}

export async function ackDeliveredPayload(payload: unknown): Promise<boolean> {
  const ack = parseChatDeliveredAck(payload);
  if (!ack) return false;
  if (await sendDeliveredAck(ack.roomId, ack.createdAt, ack.seq)) return true;
  await new Promise(resolve => setTimeout(resolve, 1200));
  if (await sendDeliveredAck(ack.roomId, ack.createdAt, ack.seq)) return true;
  await queuePendingDelivered(ack.roomId, ack.createdAt, ack.seq);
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
