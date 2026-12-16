import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { parseChatDeliveredAck } from '../../shared/chatDeliveredAck';
import { CALORIE_API_URL, oracleSessionToken } from '../lib/oracleAuth';

export const CHAT_DELIVERED_TASK = 'oakawol-chat-delivered';
const PENDING_DELIVERED_KEY = '@oakawol/pending-delivered-acks/v1';

type PendingDelivered = Record<string, number>;

async function readPendingDelivered(): Promise<PendingDelivered> {
  try {
    const parsed = JSON.parse(await AsyncStorage.getItem(PENDING_DELIVERED_KEY) || '{}') as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(Object.entries(parsed as Record<string, unknown>)
      .filter(([, at]) => Number.isFinite(Number(at)) && Number(at) > 0)
      .map(([roomId, at]) => [roomId, Math.floor(Number(at))]));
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

async function queuePendingDelivered(roomId: string, at: number): Promise<void> {
  const pending = await readPendingDelivered();
  pending[roomId] = Math.max(pending[roomId] || 0, Math.floor(at));
  await writePendingDelivered(pending);
}

async function clearPendingDelivered(roomId: string, at: number): Promise<void> {
  const pending = await readPendingDelivered();
  if ((pending[roomId] || 0) <= at) {
    delete pending[roomId];
    await writePendingDelivered(pending);
  }
}

async function sendDeliveredAck(roomId: string, at: number): Promise<boolean> {
  const session = await oracleSessionToken().catch(() => null);
  if (!session) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${CALORIE_API_URL}/rooms/${roomId}/delivered`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
      body: JSON.stringify({ at: Math.floor(at) }),
      signal: controller.signal,
    }).catch(() => null);
    if (response?.ok) {
      await clearPendingDelivered(roomId, at);
      return true;
    }
    if (response && [400, 403, 404].includes(response.status)) {
      await clearPendingDelivered(roomId, at);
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
  for (const [roomId, at] of Object.entries(pending)) {
    await sendDeliveredAck(roomId, at).catch(() => false);
  }
}

export async function clearPendingDeliveredAcks(): Promise<void> {
  await writePendingDelivered({});
}

export async function ackDeliveredPayload(payload: unknown): Promise<boolean> {
  const ack = parseChatDeliveredAck(payload);
  if (!ack) return false;
  if (await sendDeliveredAck(ack.roomId, ack.createdAt)) return true;
  await new Promise(resolve => setTimeout(resolve, 1200));
  if (await sendDeliveredAck(ack.roomId, ack.createdAt)) return true;
  await queuePendingDelivered(ack.roomId, ack.createdAt);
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
