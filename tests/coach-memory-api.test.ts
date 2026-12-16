import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'when-unlocked-this-device-only',
  getItemAsync: vi.fn(async () => 'test-token'),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
}));

import {
  oracleCreateCoachMemory,
  oracleDeleteCoachMemory,
  oracleListCoachMemories,
  oracleUpdateCoachMemory,
} from '../src/lib/oracleAuth';

interface FetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

let responses: { ok: boolean; status: number; body: Record<string, unknown> }[] = [];
const fetchMock = vi.fn(async (_url: string, _init?: FetchInit) => {
  const next = responses.shift();
  if (!next) throw new Error('No mocked response left.');
  return {
    ok: next.ok,
    status: next.status,
    json: async () => next.body,
  } as Response;
});

function queue(body: Record<string, unknown>, status = 200) {
  responses.push({ ok: status >= 200 && status < 300, status, body });
}

beforeEach(() => {
  responses = [];
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});

describe('coach memory API client', () => {
  it('lists memories and normalizes text and timestamps', async () => {
    queue({
      memories: [
        { id: 'm1', text: 'I am vegetarian', createdAt: 1000, updatedAt: 2000 },
        { id: 'm2', content: 'Paneer is my favourite protein', createdAt: '2026-12-17T00:00:00.000Z' },
        { id: 'broken', createdAt: 3000 },
      ],
    });
    await expect(oracleListCoachMemories()).resolves.toEqual([
      { id: 'm1', text: 'I am vegetarian', createdAt: 1000, updatedAt: 2000 },
      {
        id: 'm2', text: 'Paneer is my favourite protein',
        createdAt: Date.parse('2026-12-17T00:00:00.000Z'),
        updatedAt: Date.parse('2026-12-17T00:00:00.000Z'),
      },
    ]);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toMatch(/\/chat\/memory$/);
    expect(init?.method).toBeUndefined();
    expect(init?.headers?.Authorization).toBe('Bearer test-token');
  });

  it('creates a memory with trimmed text', async () => {
    queue({ memory: { id: 'm3', text: 'I drink chai every morning', createdAt: 3000, updatedAt: 3000 } }, 201);
    await expect(oracleCreateCoachMemory('  I drink   chai every morning  ')).resolves.toEqual({
      id: 'm3', text: 'I drink chai every morning', createdAt: 3000, updatedAt: 3000,
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toMatch(/\/chat\/memory$/);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body ?? '{}')).toEqual({ text: 'I drink chai every morning' });
    expect(init?.headers?.Authorization).toBe('Bearer test-token');
  });

  it('updates and deletes a memory by encoded id', async () => {
    queue({ memory: { id: 'm/3', text: 'I drink coffee every morning', createdAt: 3000, updatedAt: 4000 } });
    await expect(oracleUpdateCoachMemory('m/3', { text: 'I drink coffee every morning' })).resolves.toMatchObject({
      id: 'm/3', text: 'I drink coffee every morning', updatedAt: 4000,
    });
    expect(fetchMock.mock.calls[0]?.[0]).toMatch(/\/chat\/memory\/m%2F3$/);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('PUT');
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body ?? '{}')).toEqual({ text: 'I drink coffee every morning' });

    queue({ ok: true });
    await expect(oracleDeleteCoachMemory('m/3')).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[1]?.[0]).toMatch(/\/chat\/memory\/m%2F3$/);
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('DELETE');
  });

  it('rejects empty memories before calling the server', async () => {
    await expect(oracleCreateCoachMemory('   ')).rejects.toThrow('Write the memory first.');
    await expect(oracleUpdateCoachMemory('m1', '')).rejects.toThrow('Write the memory first.');
    await expect(oracleDeleteCoachMemory('')).rejects.toThrow('no longer saved');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('surfaces server errors', async () => {
    queue({ error: 'Memory limit reached.' }, 400);
    await expect(oracleCreateCoachMemory('One more memory')).rejects.toThrow('Memory limit reached.');
  });
});
