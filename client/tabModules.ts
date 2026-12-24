import type { ComponentType } from 'react';
import { createTabModuleCache } from '../shared/tabModuleCache';

export type WarmTab = 'log' | 'progress';

// Metro bundles these literal requires normally, but evaluates a module
// only when its getter is called. No React screen is mounted by warming.
const loaders: Record<WarmTab, () => ComponentType> = {
  log: () => require('./screens/LogScreen').default,
  progress: () => require('./screens/ProgressScreen').default,
};
const cache = createTabModuleCache<WarmTab, ComponentType>(key => loaders[key]());

export const loadTabScreen = (key: WarmTab) => cache.load(key);
export const tabScreenLoaded = (key: WarmTab) => cache.loaded(key);

/** Warm the next likely nutrition workflow, and nothing beyond it.
 * Social, Profile and Home preserve their normal lazy route behavior. */
export function nextWarmTab(path: string): WarmTab | null {
  if (path === '/') return tabScreenLoaded('log') ? null : 'log';
  if (path === '/log') return tabScreenLoaded('progress') ? null : 'progress';
  return null;
}
