import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseQueuedRoomEntries, type QueuedRoomEntry } from '../../shared/roomChatLogic';

export type { QueuedRoomEntry };

function queueKey(userId: string): string {
  return `reshape.roomQueue.${userId || 'guest'}`;
}

export async function loadRoomQueue(userId: string): Promise<QueuedRoomEntry[]> {
  try {
    return parseQueuedRoomEntries(await AsyncStorage.getItem(queueKey(userId)));
  } catch {
    return [];
  }
}

let saveChain: Promise<void> = Promise.resolve();
export function saveRoomQueue(userId: string, entries: QueuedRoomEntry[]): Promise<void> {
  const snapshot = JSON.stringify(entries.slice(-500));
  saveChain = saveChain.then(async () => {
    try { await AsyncStorage.setItem(queueKey(userId), snapshot); } catch { /* best effort */ }
  });
  return saveChain;
}

export function newClientMessageId(): string {
  return `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export async function persistQueuedFile(uri: string, clientId: string, fileName?: string): Promise<string> {
  try {
    const { Directory, File, Paths } = await import('expo-file-system');
    const dir = new Directory(Paths.document, 'room-queue');
    if (!dir.exists) dir.create({ intermediates: true });
    const safeName = (fileName || uri.split('/').pop() || 'media.bin').replace(/[^\w. -]/g, '_').slice(-80);
    const target = new File(dir, `${clientId}-${safeName}`);
    if (target.exists) target.delete();
    const source = new File(uri);
    source.copy(target);
    return target.uri;
  } catch {
    return uri;
  }
}

export async function removeQueuedFile(uri?: string): Promise<void> {
  if (!uri || !uri.includes('room-queue')) return;
  try {
    const { File } = await import('expo-file-system');
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Leftover queue files are harmless cache sized data.
  }
}

export async function queuedFileBase64(uri: string): Promise<string> {
  const { File } = await import('expo-file-system');
  const bytes = new Uint8Array(await new File(uri).arrayBuffer());
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += chars[a >> 2];
    out += chars[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? '=' : chars[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? '=' : chars[c & 63];
  }
  return out;
}

export async function persistQueuedBase64(base64: string, clientId: string, fileName: string): Promise<string> {
  const { Directory, File, Paths } = await import('expo-file-system');
  const dir = new Directory(Paths.document, 'room-queue');
  if (!dir.exists) dir.create({ intermediates: true });
  const safeName = fileName.replace(/[^\w. -]/g, '_').slice(-80);
  const target = new File(dir, `${clientId}-${safeName}`);
  if (target.exists) target.delete();
  target.create();
  target.write(base64, { encoding: 'base64' });
  return target.uri;
}
