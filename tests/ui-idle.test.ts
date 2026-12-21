import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  active: 'active', tasks: [] as { run: () => void; cancelled: boolean }[],
  listeners: new Set<(state: string) => void>(),
}));
vi.mock('react-native', () => ({
  AppState: {
    get currentState() { return state.active; },
    addEventListener: (_type: string, listener: (value: string) => void) => {
      state.listeners.add(listener);
      return { remove: () => state.listeners.delete(listener) };
    },
  },
  InteractionManager: {
    runAfterInteractions(run: () => void) {
      const task = { run, cancelled: false };
      state.tasks.push(task);
      return { cancel: () => { task.cancelled = true; } };
    },
  },
}));

beforeEach(() => {
  vi.resetModules(); vi.useFakeTimers(); state.active = 'active'; state.tasks.length = 0; state.listeners.clear();
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => setTimeout(fn, 16) as unknown as number);
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const change = (value: string) => { state.active = value; [...state.listeners].forEach(listener => listener(value)); };
const settleInteractions = () => state.tasks.splice(0).forEach(task => { if (!task.cancelled) task.run(); });

describe('workload-aware startup scheduling', () => {
  it('runs after frame and interactions, without waiting the starvation timeout', async () => {
    const { scheduleAfterUiIdle } = await import('../src/utils/uiIdle');
    const run = vi.fn();
    scheduleAfterUiIdle(run);
    await vi.advanceTimersByTimeAsync(16);
    expect(run).not.toHaveBeenCalled();
    settleInteractions();
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).toHaveBeenCalledTimes(1);
  });
  it('cleans cancellation and never runs nonessential work in the background', async () => {
    const { scheduleAfterUiIdle } = await import('../src/utils/uiIdle');
    change('background');
    const run = vi.fn();
    const cancel = scheduleAfterUiIdle(run);
    expect(state.listeners.size).toBe(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).not.toHaveBeenCalled();
    change('active');
    await vi.advanceTimersByTimeAsync(16);
    cancel();
    settleInteractions();
    expect(run).not.toHaveBeenCalled();
    expect(state.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('queues module work one at a time and advances on completion', async () => {
    const { enqueueIdleWork } = await import('../src/utils/uiIdle');
    let finish!: () => void;
    const first = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    const second = vi.fn(async () => undefined);
    enqueueIdleWork(first); enqueueIdleWork(second);
    await vi.advanceTimersByTimeAsync(16); settleInteractions(); await Promise.resolve();
    expect(first).toHaveBeenCalledTimes(1); expect(second).not.toHaveBeenCalled();
    finish(); await vi.advanceTimersByTimeAsync(16); settleInteractions(); await Promise.resolve();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
