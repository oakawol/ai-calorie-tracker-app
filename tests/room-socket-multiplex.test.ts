import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomSocketEvent } from '../src/lib/roomChat';

// The bridge and the chat screen each used to open their own room
// socket. These tests pin the shared socket: one connection, one
// heartbeat, one retry loop, events fanned out to every subscriber,
// ready replayed to a late subscriber, token change restart, auth
// error fan out, presence retained, and close only on the last
// subscriber leaving.

const hoisted = vi.hoisted(() => {
  class FakeWebSocket {
    static OPEN = 1;
    static CLOSED = 3;
    readyState = 0;
    closed = false;
    sent: string[] = [];
    onopen: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: (() => void) | null = null;
    constructor(public url: string) {
      state.sockets.push(this);
    }
    send(data: string): void {
      this.sent.push(data);
    }
    close(): void {
      if (this.closed) return;
      this.closed = true;
      this.readyState = FakeWebSocket.CLOSED;
      this.onclose?.();
    }
    open(): void {
      this.readyState = FakeWebSocket.OPEN;
      this.onopen?.();
    }
    message(payload: unknown): void {
      this.onmessage?.({ data: JSON.stringify(payload) });
    }
    frames(): Record<string, unknown>[] {
      return this.sent.map(frame => JSON.parse(frame) as Record<string, unknown>);
    }
  }
  const state = {
    token: 'token-1' as string | null,
    tokenOwner: 'owner-A',
    tokenFailures: 0,
    tokenReads: 0,
    switchTokenAt: 0,
    holdTokenAt: 0,
    heldToken: null as null | Promise<void>,
    storage: new Map<string,string>(),
    uploaded: {} as Record<string, unknown>,
    sockets: [] as FakeWebSocket[],
  };
  return { state, FakeWebSocket };
});

vi.mock('../src/lib/oracleAuth', () => {
  const oracleSessionToken = async () => { if (++hoisted.state.tokenReads === hoisted.state.switchTokenAt) hoisted.state.token = 'new-token'; if (hoisted.state.tokenReads === hoisted.state.holdTokenAt) await hoisted.state.heldToken; if (hoisted.state.tokenFailures > 0) { hoisted.state.tokenFailures--; throw new Error('storage'); } return hoisted.state.token; };
  return {
    CALORIE_API_URL:'https://example.test/calorie-api',
    oracleSessionToken,
    oracleSessionTokenForOwner:async (owner:string)=>{
      const token=await oracleSessionToken();
      if (!token || owner!==hoisted.state.tokenOwner) throw new Error('account changed');
      return token;
    },
  };
});

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async (key: string) => hoisted.state.storage.get(key) ?? null, setItem: async (key: string, value: string) => { hoisted.state.storage.set(key,value); }, removeItem: async (key:string)=>{hoisted.state.storage.delete(key);}, multiRemove: async (keys:string[])=>{keys.forEach(key=>hoisted.state.storage.delete(key));} } }));
vi.mock('../src/lib/roomFileUpload', () => ({ uploadRoomFile: async () => hoisted.state.uploaded }));
vi.mock('expo-file-system', () => ({ File: class { open() { throw new Error('no file'); } } }));

vi.mock('../src/lib/chatMediaCache', () => ({
  activeChatMediaCacheAccount: () => null,
  cachedChatMediaThumbUriSync: () => null,
  cachedChatMediaUriSync: () => null,
  loadCachedChatMedia: async () => '',
  loadCachedChatMediaThumb: async () => '',
  registerChatMemoryCacheClear: () => undefined,
  registerChatMemoryRoomCacheClear: () => undefined,
  removeCachedChatMedia: () => undefined,
}));

type FakeSocket = InstanceType<typeof hoisted.FakeWebSocket>;

interface Subscriber {
  events: RoomSocketEvent[];
  states: boolean[];
  onEvent: (event: RoomSocketEvent) => void;
  onState: (live: boolean) => void;
}

function makeSubscriber(): Subscriber {
  const subscriber: Subscriber = {
    events: [],
    states: [],
    onEvent: event => { subscriber.events.push(event); },
    onState: live => { subscriber.states.push(live); },
  };
  return subscriber;
}

const flush = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
  await Promise.resolve();
};

async function loadRoomChat(): Promise<typeof import('../src/lib/roomChat')> {
  return import('../src/lib/roomChat');
}

function openReady(socket: FakeSocket, userId = 'user-1'): void {
  socket.open();
  socket.message({ type: 'ready', userId });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.resetModules();
  hoisted.state.token = 'token-1';
  hoisted.state.tokenOwner = 'owner-A';
  hoisted.state.tokenFailures = 0;
  hoisted.state.tokenReads = 0;
  hoisted.state.switchTokenAt = 0;
  hoisted.state.holdTokenAt = 0;
  hoisted.state.heldToken = null;
  hoisted.state.storage.clear();
  hoisted.state.uploaded = {};
  hoisted.state.sockets = [];
  fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({}) }));
  vi.stubGlobal('WebSocket', hoisted.FakeWebSocket);
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('shared room socket', () => {
  it('opens one socket for two subscribers, replays ready, fans out events and heartbeats once', async () => {
    const { connectRoomSocket } = await loadRoomChat();
    const bridge = makeSubscriber();
    const screen = makeSubscriber();
    const bridgeHandle = connectRoomSocket(bridge.onEvent, bridge.onState);
    await flush();
    expect(hoisted.state.sockets).toHaveLength(1);
    const socket = hoisted.state.sockets[0]!;
    openReady(socket);
    expect(socket.frames()).toEqual([{ type: 'auth', token: 'token-1' }]);
    expect(bridge.states).toEqual([true]);
    expect(bridge.events).toEqual([{ type: 'ready', userId: 'user-1' }]);

    const screenHandle = connectRoomSocket(screen.onEvent, screen.onState);
    await flush();
    // Still one socket, and the late subscriber replayed ready.
    expect(hoisted.state.sockets).toHaveLength(1);
    expect(screen.states).toEqual([true]);
    expect(screen.events).toEqual([{ type: 'ready', userId: 'user-1' }]);
    expect(bridge.states).toEqual([true]);

    socket.message({ type: 'typing', roomId: 'room-1', userId: 'user-2', displayName: 'Dost', typing: true });
    socket.message({ type: 'music', roomId: 'room-1', music: null });
    expect(bridge.events).toHaveLength(2);
    expect(screen.events).toHaveLength(2);
    expect(screen.events[1]).toBe(bridge.events[1]);

    await vi.advanceTimersByTimeAsync(25000);
    expect(socket.frames().filter(frame => frame.type === 'ping')).toHaveLength(1);
    socket.message({ type: 'pong' });
    expect(bridge.events.at(-1)).toEqual({ type: 'pong' });
    expect(screen.events.at(-1)).toEqual({ type: 'pong' });

    screenHandle.close();
    bridgeHandle.close();
  });

  it('keeps socket and presence when a non-last subscriber closes, closes on the last', async () => {
    const { connectRoomSocket } = await loadRoomChat();
    const bridge = makeSubscriber();
    const screen = makeSubscriber();
    const bridgeHandle = connectRoomSocket(bridge.onEvent, bridge.onState);
    await flush();
    const first = hoisted.state.sockets[0]!;
    openReady(first);
    const screenHandle = connectRoomSocket(screen.onEvent, screen.onState);
    bridgeHandle.sendPresenceState(true, 'room-1');
    expect(first.frames().filter(frame => frame.type === 'presence_state')).toHaveLength(0);
    await flush();
    expect(first.frames().at(-1)).toEqual({ type: 'presence_state', foreground: true, activeRoomId: 'room-1' });

    screenHandle.close();
    expect(first.closed).toBe(false);
    first.message({ type: 'typing', roomId: 'room-1', userId: 'user-2', displayName: 'Dost', typing: true });
    expect(bridge.events.at(-1)?.type).toBe('typing');
    expect(screen.events.at(-1)?.type).toBe('ready');

    // Presence belongs to the shared socket, so a reconnect replays
    // it even though the screen subscriber already left.
    first.close();
    expect(bridge.states).toEqual([true, false]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(hoisted.state.sockets).toHaveLength(2);
    const second = hoisted.state.sockets[1]!;
    openReady(second);
    expect(second.frames()).toContainEqual({ type: 'presence_state', foreground: true, activeRoomId: 'room-1' });
    expect(bridge.states).toEqual([true, false, true]);

    bridgeHandle.close();
    expect(second.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(60000);
    expect(hoisted.state.sockets).toHaveLength(2);

    // A fresh subscriber after the last close starts a clean socket.
    const again = makeSubscriber();
    const againHandle = connectRoomSocket(again.onEvent, again.onState);
    await flush();
    expect(hoisted.state.sockets).toHaveLength(3);
    againHandle.close();
  });

  it('restarts on token change when a new subscriber joins, keeping presence', async () => {
    const { connectRoomSocket } = await loadRoomChat();
    const bridge = makeSubscriber();
    const bridgeHandle = connectRoomSocket(bridge.onEvent, bridge.onState);
    await flush();
    const first = hoisted.state.sockets[0]!;
    openReady(first, 'user-1');
    bridgeHandle.sendPresenceState(true, 'room-1');

    hoisted.state.token = 'token-2';
    const screen = makeSubscriber();
    const screenHandle = connectRoomSocket(screen.onEvent, screen.onState);
    bridgeHandle.sendPresenceState(true, 'room-2');
    expect(first.frames()).not.toContainEqual({ type: 'presence_state', foreground: true, activeRoomId: 'room-2' });
    await flush();
    expect(first.closed).toBe(true);
    expect(hoisted.state.sockets).toHaveLength(2);
    expect(bridge.states).toEqual([true, false]);

    const second = hoisted.state.sockets[1]!;
    second.open();
    expect(second.frames()).toEqual([{ type: 'auth', token: 'token-2' }]);
    second.message({ type: 'ready', userId: 'user-2' });
    expect(bridge.states).toEqual([true, false, true]);
    expect(screen.states.at(-1)).toBe(true);
    expect(screen.events.at(-1)).toEqual({ type: 'ready', userId: 'user-2' });
    expect(second.frames()).toContainEqual({ type: 'presence_state', foreground: true, activeRoomId: 'room-2' });

    screenHandle.close();
    bridgeHandle.close();
  });

  it('fans out auth_error, slow retries that token, and recovers on a new subscriber with a new token', async () => {
    const { connectRoomSocket } = await loadRoomChat();
    const bridge = makeSubscriber();
    const screen = makeSubscriber();
    const bridgeHandle = connectRoomSocket(bridge.onEvent, bridge.onState);
    const screenHandle = connectRoomSocket(screen.onEvent, screen.onState);
    await flush();
    expect(hoisted.state.sockets).toHaveLength(1);
    const first = hoisted.state.sockets[0]!;
    openReady(first);
    first.message({ type: 'auth_error' });
    await flush();
    expect(bridge.events.at(-1)).toEqual({ type: 'auth_error' });
    expect(screen.events.at(-1)).toEqual({ type: 'auth_error' });
    expect(bridge.states).toEqual([true, false]);
    expect(screen.states).toEqual([true, false]);
    expect(first.closed).toBe(true);
    // No fast retry for a rejected token. One slow retry re-reads
    // the token after two minutes, so a refreshed token or a
    // recovered server reconnects without a remount.
    await vi.advanceTimersByTimeAsync(119999);
    expect(hoisted.state.sockets).toHaveLength(1);
    hoisted.state.token = 'token-2';
    await vi.advanceTimersByTimeAsync(1);
    expect(hoisted.state.sockets).toHaveLength(2);
    const slowRetry = hoisted.state.sockets[1]!;
    slowRetry.open();
    expect(slowRetry.frames()).toEqual([{ type: 'auth', token: 'token-2' }]);
    slowRetry.message({ type: 'auth_error' });
    await flush();
    expect(bridge.states.at(-1)).toBe(false);

    hoisted.state.token = 'token-2';
    const again = makeSubscriber();
    const againHandle = connectRoomSocket(again.onEvent, again.onState);
    await flush();
    expect(hoisted.state.sockets).toHaveLength(3);
    const second = hoisted.state.sockets[2]!;
    second.open();
    expect(second.frames()).toEqual([{ type: 'auth', token: 'token-2' }]);
    second.message({ type: 'ready', userId: 'user-2' });
    expect(bridge.states.at(-1)).toBe(true);
    expect(screen.states.at(-1)).toBe(true);
    expect(again.states).toEqual([true]);

    againHandle.close();
    screenHandle.close();
    bridgeHandle.close();
  });

  it('runs one retry loop and a joining subscriber does not wait out the backoff', async () => {
    const { connectRoomSocket } = await loadRoomChat();
    const bridge = makeSubscriber();
    const bridgeHandle = connectRoomSocket(bridge.onEvent, bridge.onState);
    await flush();
    const first = hoisted.state.sockets[0]!;
    openReady(first);
    first.close();
    expect(bridge.states).toEqual([true, false]);
    await vi.advanceTimersByTimeAsync(1999);
    expect(hoisted.state.sockets).toHaveLength(1);

    const screen = makeSubscriber();
    const screenHandle = connectRoomSocket(screen.onEvent, screen.onState);
    await flush();
    expect(hoisted.state.sockets).toHaveLength(2);
    openReady(hoisted.state.sockets[1]!);
    expect(bridge.states).toEqual([true, false, true]);
    expect(screen.states).toEqual([true]);

    screenHandle.close();
    bridgeHandle.close();
  });

  it('collapses duplicate delivered receipts into one socket frame with no HTTP request', async () => {
    const { connectRoomSocket, queueRoomDelivered } = await loadRoomChat();
    const bridge = makeSubscriber();
    const screen = makeSubscriber();
    const bridgeHandle = connectRoomSocket(bridge.onEvent, bridge.onState);
    await flush();
    const socket = hoisted.state.sockets[0]!;
    openReady(socket);
    const screenHandle = connectRoomSocket(screen.onEvent, screen.onState);
    await flush();

    // Bridge queue plus screen socket receipt for the same message.
    queueRoomDelivered('room-1', 1000);
    screenHandle.sendDelivered('room-1', 1000);
    bridgeHandle.sendDelivered('room-1', 900);
    expect(socket.frames().filter(frame => frame.type === 'delivered')).toEqual([
      { type: 'delivered', roomId: 'room-1', at: 1000 },
    ]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchMock).not.toHaveBeenCalled();

    screenHandle.close();
    bridgeHandle.close();
  });

  it('keeps the HTTP delivered fallback while offline and skips it once the socket delivers', async () => {
    const { connectRoomSocket, queueRoomDelivered } = await loadRoomChat();
    const bridge = makeSubscriber();
    const bridgeHandle = connectRoomSocket(bridge.onEvent, bridge.onState);
    await flush();
    const first = hoisted.state.sockets[0]!;
    openReady(first);
    first.close();

    queueRoomDelivered('room-1', 1000);
    await vi.advanceTimersByTimeAsync(900);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/rooms/room-1/delivered');

    // Queued offline, then the socket reconnects and delivers the
    // same receipt before the HTTP batch flushes: no second receipt.
    queueRoomDelivered('room-2', 2000);
    const screen = makeSubscriber();
    const screenHandle = connectRoomSocket(screen.onEvent, screen.onState);
    await flush();
    const second = hoisted.state.sockets[1]!;
    openReady(second);
    screenHandle.sendDelivered('room-2', 2000);
    expect(second.frames().filter(frame => frame.type === 'delivered')).toEqual([
      { type: 'delivered', roomId: 'room-2', at: 2000 },
    ]);
    await vi.advanceTimersByTimeAsync(900);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    screenHandle.close();
    bridgeHandle.close();
  });

  it('isolates a throwing subscriber, cancels replay on immediate close, and ignores sends from a closed handle', async () => {
    const { connectRoomSocket } = await loadRoomChat();
    const badHandle = connectRoomSocket(
      () => { throw new Error('bad event handler'); },
      () => { throw new Error('bad state handler'); },
    );
    const good = makeSubscriber();
    const goodHandle = connectRoomSocket(good.onEvent, good.onState);
    await flush();
    const socket = hoisted.state.sockets[0]!;
    openReady(socket);
    expect(good.states).toEqual([true]);
    socket.message({ type: 'typing', roomId: 'room-1', userId: 'user-2', displayName: 'Dost', typing: true });
    expect(good.events.at(-1)?.type).toBe('typing');

    const late = makeSubscriber();
    const lateHandle = connectRoomSocket(late.onEvent, late.onState);
    lateHandle.close();
    await flush();
    expect(late.states).toEqual([]);
    expect(late.events).toEqual([]);
    expect(socket.closed).toBe(false);

    const sentBefore = socket.sent.length;
    lateHandle.sendTyping('room-1', true);
    lateHandle.sendPresenceState(false, null);
    lateHandle.sendDelivered('room-1', 1000);
    expect(socket.sent).toHaveLength(sentBefore);

    goodHandle.close();
    badHandle.close();
    expect(socket.closed).toBe(true);
  });

  it('waits with no token and connects when a subscriber joins after sign in', async () => {
    hoisted.state.token = null;
    const { connectRoomSocket } = await loadRoomChat();
    const bridge = makeSubscriber();
    const bridgeHandle = connectRoomSocket(bridge.onEvent, bridge.onState);
    await flush();
    expect(hoisted.state.sockets).toHaveLength(0);
    expect(bridge.states).toEqual([]);

    hoisted.state.token = 'token-1';
  hoisted.state.tokenOwner = 'owner-A';
  hoisted.state.tokenFailures = 0;
  hoisted.state.tokenReads = 0;
  hoisted.state.switchTokenAt = 0;
  hoisted.state.holdTokenAt = 0;
  hoisted.state.heldToken = null;
  hoisted.state.storage.clear();
  hoisted.state.uploaded = {};
    const screen = makeSubscriber();
    const screenHandle = connectRoomSocket(screen.onEvent, screen.onState);
    await flush();
    expect(hoisted.state.sockets).toHaveLength(1);
    openReady(hoisted.state.sockets[0]!);
    expect(bridge.states).toEqual([true]);
    expect(screen.states).toEqual([true]);

    screenHandle.close();
    bridgeHandle.close();
  });
});

describe('multi-join token hold and socket watchdog', () => {
  it('replays ready for every concurrent late subscriber', async () => {
    const { connectRoomSocket } = await loadRoomChat();
    const a = makeSubscriber(), b = makeSubscriber(), c = makeSubscriber();
    const ah = connectRoomSocket(a.onEvent, a.onState);
    await flush();
    openReady(hoisted.state.sockets[0]!);
    const bh = connectRoomSocket(b.onEvent, b.onState);
    const ch = connectRoomSocket(c.onEvent, c.onState);
    await flush();
    expect(b.states).toEqual([true]);
    expect(c.states).toEqual([true]);
    expect(b.events).toEqual([{type:'ready',userId:'user-1'}]);
    ah.close(); bh.close(); ch.close();
  });
  it('closes a connection that never reaches onopen', async () => {
    const { connectRoomSocket } = await loadRoomChat();
    const a = makeSubscriber();
    const h = connectRoomSocket(a.onEvent, a.onState);
    await flush();
    await vi.advanceTimersByTimeAsync(15000);
    expect(hoisted.state.sockets[0]!.closed).toBe(true);
    h.close();
  });
  it('ignores the old socket close callback after a token change', async () => {
    const { connectRoomSocket } = await loadRoomChat();
    const a = makeSubscriber(), b = makeSubscriber();
    const ah = connectRoomSocket(a.onEvent, a.onState);
    await flush();
    const old = hoisted.state.sockets[0]!;
    openReady(old);
    const delayedClose = old.onclose;
    old.onclose = null;
    hoisted.state.token = 'token-2';
    const bh = connectRoomSocket(b.onEvent,b.onState);
    await flush();
    const current = hoisted.state.sockets[1]!;
    current.open();
    delayedClose?.();
    await vi.advanceTimersByTimeAsync(15000);
    expect(current.closed).toBe(true);
    ah.close(); bh.close();
  });
  it('rejects malformed successful send response for idempotent retry', async () => {
    const { sendRoomMessage } = await loadRoomChat();
    fetchMock.mockResolvedValueOnce({ok: true, json: async () => ({})});
    await expect(sendRoomMessage('room1',{kind:'text',text:'hello',clientMessageId:'same'})).rejects.toThrow('will retry automatically');
  });
});


it('failed token verification closes old-account socket instead of replaying old ready', async () => {
  const {connectRoomSocket}=await loadRoomChat();
  const a=makeSubscriber(),b=makeSubscriber();
  const ah=connectRoomSocket(a.onEvent,a.onState);
  await flush(); const old=hoisted.state.sockets[0]!; openReady(old,'user-A');
  hoisted.state.token='token-B'; hoisted.state.tokenFailures=1;
  const bh=connectRoomSocket(b.onEvent,b.onState);
  await flush();
  expect(old.closed).toBe(true);
  expect(b.events).not.toContainEqual({type:'ready',userId:'user-A'});
  expect(hoisted.state.sockets).toHaveLength(2);
  const next=hoisted.state.sockets[1]!; openReady(next,'user-B');
  expect(b.events).toContainEqual({type:'ready',userId:'user-B'});
  ah.close();bh.close();
});

it('all binary chat wrappers reject malformed or wrong-room HTTP success for retry', async () => {
  const {uploadRoomDocument,uploadRoomAudio,uploadRoomImage,uploadRoomVideo}=await loadRoomChat();
  const run = [
    () => uploadRoomDocument('r','file:///doc','application/pdf','doc','',undefined,'k',()=>{}),
    () => uploadRoomAudio('r','file:///audio','audio/mp4','audio','',undefined,'k',()=>{}),
    () => uploadRoomImage('r','file:///image','image/jpeg','',undefined,()=>{}),
    () => uploadRoomVideo('r','file:///video','video/mp4','',0,undefined,()=>{}),
  ];
  for(const response of [{message:{}},{message:{id:'m',userId:'u',roomId:'other'}}]) {
    hoisted.state.uploaded=response;
    for(const upload of run) await expect(upload()).rejects.toThrow('will retry automatically');
  }
  const message={id:'m',userId:'u',roomId:'r'};
  hoisted.state.uploaded={message};
  for(const upload of run) expect(await upload()).toEqual(message);
});


it('headless queue sends captured owner token after a switch at the request boundary', async () => {
  const queue=await import('../src/lib/roomOfflineQueue');
  await queue.saveRoomQueue('owner-A',[{clientId:'old-text',roomId:'shared',kind:'text',text:'queued for A',createdAt:1,attempts:0}]);
  const {flushRoomOfflineQueue}=await loadRoomChat();
  hoisted.state.tokenReads=0;
  hoisted.state.switchTokenAt=4;
  fetchMock.mockResolvedValue({ok:true,json:async()=>({message:{id:'landed',roomId:'shared',userId:'owner-A'}})});
  await flushRoomOfflineQueue('owner-A');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0]?.[1].headers.Authorization).toBe('Bearer token-1');
  expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body).text).toBe('queued for A');
});

it('profile write waiting on an old account does not use a replacement token', async () => {
  const {updateRoomProfile}=await loadRoomChat();
  let release!:()=>void;
  fetchMock.mockImplementationOnce(()=>new Promise(resolve=>{release=()=>resolve({ok:true,json:async()=>({})});}));
  const first=updateRoomProfile('old-first','old-avatar');
  await flush();
  const second=updateRoomProfile('old-second','old-avatar');
  await flush();
  hoisted.state.token='new-token';
  release();
  await Promise.all([first,second]);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await updateRoomProfile('new-name','new-avatar');
  expect(fetchMock.mock.calls[1]?.[1].headers.Authorization).toBe('Bearer new-token');
  expect(JSON.parse(fetchMock.mock.calls[1]?.[1].body).displayName).toBe('new-name');
});


it('shared delete API rejects an invalid acknowledgement before any unsend clear', async () => {
  const {deleteRoomMessage}=await loadRoomChat();
  for(const body of [{},{message:{id:'other',deleted:true}},{message:{id:'m',deleted:false}}]){
    fetchMock.mockResolvedValueOnce({ok:true,json:async()=>body});
    await expect(deleteRoomMessage('r','m')).rejects.toThrow('will retry automatically');
  }
  fetchMock.mockResolvedValueOnce({ok:true,json:async()=>({message:{id:'m',deleted:true}})});
  expect(await deleteRoomMessage('r','m')).toEqual({id:'m',deleted:true});
});


it('late headless send acknowledgement cannot recreate a deleted account queue or unsend metadata', async () => {
  const queue=await import('../src/lib/roomOfflineQueue');
  await queue.saveRoomQueue('owner-A',[{clientId:'delete-late',roomId:'shared',kind:'text',text:'secret',createdAt:1,attempts:0}]);
  const {flushRoomOfflineQueue}=await loadRoomChat();
  let resolveSend!: (response: unknown) => void;
  fetchMock.mockImplementationOnce(()=>new Promise(resolve=>{resolveSend=resolve;}));
  const flushing=flushRoomOfflineQueue('owner-A');
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  // The account was deleted and its session revoked while HTTP was in flight.
  hoisted.state.token=null;
  await queue.clearRoomQueueForAccount('owner-A');
  expect(hoisted.state.storage.has('reshape.roomQueue.owner-A')).toBe(false);
  expect(hoisted.state.storage.has('reshape.pendingUnsends.owner-A')).toBe(false);
  resolveSend({ok:true,json:async()=>({message:{id:'landed-after-delete',roomId:'shared',userId:'owner-A'}})});
  expect(await flushing).toBe(0);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(hoisted.state.storage.has('reshape.roomQueue.owner-A')).toBe(false);
  expect(hoisted.state.storage.has('reshape.pendingUnsends.owner-A')).toBe(false);
  expect(await queue.loadPendingMessageUnsends('owner-A')).toEqual([]);
});

it('late headless unsend acknowledgement cannot recreate deleted account storage', async () => {
  const queue=await import('../src/lib/roomOfflineQueue');
  await queue.recordPendingMessageUnsends('owner-A',[{roomId:'shared',messageId:'cancelled'}]);
  const {flushRoomOfflineQueue}=await loadRoomChat();
  let resolveDelete!: (response: unknown) => void;
  fetchMock.mockImplementationOnce(()=>new Promise(resolve=>{resolveDelete=resolve;}));
  const flushing=flushRoomOfflineQueue('owner-A');
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  hoisted.state.token=null;
  await queue.clearRoomQueueForAccount('owner-A');
  resolveDelete({ok:true,json:async()=>({message:{id:'cancelled',deleted:true}})});
  expect(await flushing).toBe(0);
  expect(hoisted.state.storage.has('reshape.pendingUnsends.owner-A')).toBe(false);
});


it('a headless queue entry cancelled during the last token check never issues its HTTP send', async () => {
  const queue=await import('../src/lib/roomOfflineQueue');
  await queue.saveRoomQueue('owner-A',[{clientId:'cancel-before-send',roomId:'shared',kind:'text',text:'secret',createdAt:1,attempts:0}]);
  const {flushRoomOfflineQueue}=await loadRoomChat();
  let release!: () => void;
  hoisted.state.tokenReads=0;
  hoisted.state.holdTokenAt=3;
  hoisted.state.heldToken=new Promise<void>(resolve=>{release=resolve;});
  const flushing=flushRoomOfflineQueue('owner-A');
  await flush();
  expect(hoisted.state.tokenReads).toBe(3);
  expect(fetchMock).not.toHaveBeenCalled();
  await queue.removeRoomQueueEntries('owner-A',['cancel-before-send'],'cancelled');
  release();
  expect(await flushing).toBe(0);
  expect(fetchMock).not.toHaveBeenCalled();
});


it('stale headless flush cannot send queued A messages using B credentials during owner switch', async () => {
  const queue=await import('../src/lib/roomOfflineQueue');
  await queue.saveRoomQueue('owner-A',[{clientId:'old-private-text',roomId:'shared',kind:'text',text:'private A',createdAt:1,attempts:0}]);
  const {flushRoomOfflineQueue}=await loadRoomChat();
  hoisted.state.token='token-B';
  hoisted.state.tokenOwner='owner-B';
  fetchMock.mockResolvedValue({ok:true,json:async()=>({message:{id:'landed',roomId:'shared',userId:'owner-B'}})});
  expect(await flushRoomOfflineQueue('owner-A')).toBe(0);
  expect(fetchMock).not.toHaveBeenCalled();
  expect((await queue.loadRoomQueue('owner-A')).map(row=>row.clientId)).toEqual(['old-private-text']);
});

it('a token verification from a fully closed session cannot hold or restart the new socket', async () => {
  const { connectRoomSocket } = await loadRoomChat();
  const a = makeSubscriber(), b = makeSubscriber();
  const h1 = connectRoomSocket(a.onEvent,a.onState);
  await flush(); openReady(hoisted.state.sockets[0]!);
  let release!:()=>void;
  hoisted.state.heldToken = new Promise<void>(r=>{release=r});
  hoisted.state.holdTokenAt = hoisted.state.tokenReads + 1;
  const h2 = connectRoomSocket(b.onEvent,b.onState);
  await flush(); h1.close();h2.close();
  hoisted.state.token='token-2';
  const fresh=makeSubscriber(),late=makeSubscriber();
  const h3=connectRoomSocket(fresh.onEvent,fresh.onState);
  await flush(); const socket=hoisted.state.sockets[1]!;openReady(socket,'user-2');
  const h4=connectRoomSocket(late.onEvent,late.onState);
  await flush();
  expect(late.states).toEqual([true]);
  // The old pending lookup can fail after the new session is live.
  hoisted.state.tokenFailures=1;
  release();await flush();
  expect(socket.closed).toBe(false);
  expect(hoisted.state.sockets).toHaveLength(2);
  expect(fresh.states).toEqual([true]);
  h3.close();h4.close();
});
