import { CALORIE_API_URL, oracleSessionToken } from './oracleAuth';

export interface RoomMember {
  userId: string;
  displayName: string;
  avatarId?: string;
  joinedAt: number;
  online: boolean;
}

export interface RoomReaction { userId: string; emoji: string }

export interface RoomMessage {
  id: string;
  roomId: string;
  userId: string;
  senderName: string;
  senderAvatar?: string;
  kind: 'text' | 'image' | 'voice' | 'video' | 'deleted';
  text: string;
  replyTo: { id: string; senderName: string; kind: string; text: string; deleted: boolean } | null;
  mimeType?: string;
  bytes: number;
  durationMs: number;
  createdAt: number;
  editedAt?: number;
  deleted: boolean;
  reactions: RoomReaction[];
  delivered: boolean;
  read: boolean;
  mediaStatus?: 'ready' | 'processing' | 'failed';
}

export interface ChatRoom {
  id: string;
  name: string;
  inviteCode: string;
  ownerId: string;
  createdAt: number;
  memberCount: number;
  members: RoomMember[];
  unread: number;
  lastMessage: RoomMessage | null;
}

export type RoomSocketEvent =
  | { type: 'ready'; userId: string }
  | { type: 'message'; roomId: string; message: RoomMessage }
  | { type: 'message_update'; roomId: string; message: RoomMessage }
  | { type: 'typing'; roomId: string; userId: string; displayName: string; typing: boolean }
  | { type: 'presence'; roomId: string; members: RoomMember[] }
  | { type: 'read'; roomId: string; userId: string; at: number }
  | { type: 'pong' }
  | { type: 'auth_error' };

async function call(path: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  const token = await oracleSessionToken();
  if (!token) throw new Error('Sign in with your Oakawol email account to use chat rooms.');
  let response: Response;
  try {
    response = await fetch(`${CALORIE_API_URL}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new Error('Oakawol server tak message nahi pahuncha. Internet check karo.');
  }
  let body: Record<string, unknown> = {};
  try { body = await response.json() as Record<string, unknown>; } catch { /* empty */ }
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Request failed. Please try again.');
  return body;
}

const post = (path: string, body: unknown) => call(path, { method: 'POST', body: JSON.stringify(body) });

export async function listRooms(): Promise<{ rooms: ChatRoom[]; me: string }> {
  const body = await call('/rooms');
  return { rooms: (body.rooms as ChatRoom[]) ?? [], me: (body.me as { userId?: string })?.userId ?? '' };
}

export async function createRoom(name: string, displayName: string, avatarId?: string): Promise<ChatRoom> {
  const body = await post('/rooms', { name, displayName, avatarId });
  return body.room as ChatRoom;
}

export async function joinRoom(code: string, displayName: string, avatarId?: string): Promise<ChatRoom> {
  const body = await post('/rooms/join', { code, displayName, avatarId });
  return body.room as ChatRoom;
}

export async function leaveRoom(roomId: string): Promise<void> {
  await post(`/rooms/${roomId}/leave`, {});
}

export async function updateRoomProfile(displayName: string, avatarId?: string): Promise<void> {
  await call('/rooms/profile', { method: 'PUT', body: JSON.stringify({ displayName, avatarId }) });
}

export async function roomMessages(roomId: string, before?: number): Promise<{ messages: RoomMessage[]; hasMore: boolean }> {
  const query = before ? `?before=${before}&limit=50` : '?limit=50';
  const body = await call(`/rooms/${roomId}/messages${query}`);
  return { messages: (body.messages as RoomMessage[]) ?? [], hasMore: body.hasMore === true };
}

export async function sendRoomMessage(
  roomId: string,
  payload: { kind: 'text' | 'image' | 'voice'; text?: string; replyTo?: string; mimeType?: string; dataBase64?: string; durationMs?: number },
): Promise<RoomMessage> {
  const body = await post(`/rooms/${roomId}/messages`, payload);
  return body.message as RoomMessage;
}

export async function markRoomRead(roomId: string): Promise<void> {
  await post(`/rooms/${roomId}/read`, {});
}

export async function reactToMessage(roomId: string, messageId: string, emoji: string): Promise<RoomMessage> {
  const body = await post(`/rooms/${roomId}/messages/${messageId}/react`, { emoji });
  return body.message as RoomMessage;
}

export async function editRoomMessage(roomId: string, messageId: string, text: string): Promise<RoomMessage> {
  const body = await call(`/rooms/${roomId}/messages/${messageId}`, { method: 'PUT', body: JSON.stringify({ text }) });
  return body.message as RoomMessage;
}

export async function deleteRoomMessage(roomId: string, messageId: string): Promise<RoomMessage> {
  const body = await call(`/rooms/${roomId}/messages/${messageId}`, { method: 'DELETE' });
  return body.message as RoomMessage;
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!, b = bytes[i + 1], c = bytes[i + 2];
    out += BASE64_CHARS[a >> 2];
    out += BASE64_CHARS[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? '=' : BASE64_CHARS[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? '=' : BASE64_CHARS[c & 63];
  }
  return out;
}

export async function roomMediaBytes(roomId: string, messageId: string): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const token = await oracleSessionToken();
  if (!token) throw new Error('Sign in again.');
  const response = await fetch(`${CALORIE_API_URL}/rooms/${roomId}/messages/${messageId}/media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error('Ye media ab available nahi hai.');
  const mimeType = response.headers.get('content-type')?.split(';')[0] || 'application/octet-stream';
  return { bytes: new Uint8Array(await response.arrayBuffer()), mimeType };
}

export async function roomImageDataUri(roomId: string, messageId: string): Promise<string> {
  const { bytes, mimeType } = await roomMediaBytes(roomId, messageId);
  return `data:${mimeType};base64,${bytesToBase64(bytes)}`;
}

export async function roomVoiceFileUri(roomId: string, message: RoomMessage): Promise<string> {
  const { File, Paths } = await import('expo-file-system');
  const ext = message.mimeType?.includes('mpeg') || message.mimeType?.includes('mp3') ? 'mp3'
    : message.mimeType?.includes('ogg') ? 'ogg'
    : message.mimeType?.includes('webm') ? 'webm'
    : message.mimeType?.includes('wav') ? 'wav' : 'm4a';
  const file = new File(Paths.cache, `room-voice-${message.id}.${ext}`);
  if (!file.exists) {
    const { bytes } = await roomMediaBytes(roomId, message.id);
    file.create();
    file.write(bytes);
  }
  return file.uri;
}

export interface RoomSocket {
  sendTyping(roomId: string, typing: boolean): void;
  close(): void;
}

export function connectRoomSocket(onEvent: (event: RoomSocketEvent) => void, onState: (live: boolean) => void): RoomSocket {
  let closed = false;
  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let attempts = 0;

  const connect = async () => {
    if (closed) return;
    const token = await oracleSessionToken();
    if (!token || closed) { onState(false); return; }
    const url = `${CALORIE_API_URL.replace(/^http/, 'ws')}/rooms/socket`;
    socket = new WebSocket(url);
    socket.onopen = () => { socket?.send(JSON.stringify({ type: 'auth', token })); };
    socket.onmessage = event => {
      try {
        const parsed = JSON.parse(String(event.data)) as RoomSocketEvent;
        if (parsed.type === 'ready') { attempts = 0; onState(true); }
        onEvent(parsed);
      } catch { /* ignore */ }
    };
    socket.onerror = () => { try { socket?.close(); } catch { /* already closed */ } };
    socket.onclose = () => {
      onState(false);
      if (closed) return;
      attempts += 1;
      retry = setTimeout(() => void connect(), Math.min(15000, 1000 * 2 ** Math.min(attempts, 4)));
    };
  };
  void connect();

  return {
    sendTyping(roomId, typing) {
      try { socket?.send(JSON.stringify({ type: 'typing', roomId, typing })); } catch { /* offline */ }
    },
    close() {
      closed = true;
      if (retry) clearTimeout(retry);
      try { socket?.close(); } catch { /* already closed */ }
    },
  };
}


export async function roomVideoThumbDataUri(roomId: string, messageId: string): Promise<string> {
  const token = await oracleSessionToken();
  if (!token) throw new Error('Sign in again.');
  const response = await fetch(`${CALORIE_API_URL}/rooms/${roomId}/messages/${messageId}/thumb`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error('Thumbnail nahi mila.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  return `data:image/jpeg;base64,${bytesToBase64(bytes)}`;
}

export async function roomVideoSource(roomId: string, messageId: string): Promise<{ uri: string; headers: Record<string, string> }> {
  const token = await oracleSessionToken();
  if (!token) throw new Error('Sign in again.');
  return {
    uri: `${CALORIE_API_URL}/rooms/${roomId}/messages/${messageId}/media`,
    headers: { Authorization: `Bearer ${token}` },
  };
}

/**
 * Raw binary upload so big videos do not bloat through base64.
 * Videos up to 20 MB stay as they are. Bigger videos up to 200 MB are
 * compressed on Oracle to just under 20 MB with quality first settings.
 */
export async function uploadRoomVideo(
  roomId: string,
  fileUri: string,
  mimeType: string,
  caption: string,
  durationMs: number,
  replyTo: string | undefined,
  onProgress: (fraction: number) => void,
): Promise<RoomMessage> {
  const token = await oracleSessionToken();
  if (!token) throw new Error('Sign in again.');
  const { File } = await import('expo-file-system');
  const bytes = await new File(fileUri).arrayBuffer();
  const params = new URLSearchParams({ caption, durationMs: String(Math.round(durationMs)) });
  if (replyTo) params.set('replyTo', replyTo);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${CALORIE_API_URL}/rooms/${roomId}/messages/video?${params.toString()}`);
    xhr.setRequestHeader('Content-Type', mimeType);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      try {
        const body = JSON.parse(xhr.responseText) as { message?: RoomMessage; error?: string };
        if (xhr.status >= 200 && xhr.status < 300 && body.message) resolve(body.message);
        else reject(new Error(body.error || 'Video upload nahi hua.'));
      } catch { reject(new Error('Video upload nahi hua.')); }
    };
    xhr.onerror = () => reject(new Error('Oakawol server tak video nahi pahuncha. Internet check karo.'));
    xhr.send(bytes);
  });
}
