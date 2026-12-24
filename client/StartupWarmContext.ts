import { createContext, useContext } from 'react';

/** Root sets this only after splash dismissal, real diary hydration and a
 * settled visible frame. Optional route warming must never compete earlier. */
export const StartupWarmContext = createContext(false);
export function useStartupWarmReady() { return useContext(StartupWarmContext); }
