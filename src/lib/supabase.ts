import { createClient, processLock } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
export const isSupabaseConfigured = Boolean(url && key && url.startsWith('https://'));

// SecureStore values are chunked because a Supabase session can exceed iOS's
// per-item limit. The count is committed last so partial writes are ignored.
const secureStorage = {
  async getItem(name: string): Promise<string | null> {
    if (Platform.OS === 'web') {
      try { return typeof window === 'undefined' ? null : window.localStorage.getItem(name); } catch { return null; }
    }
    const count = Number(await SecureStore.getItemAsync(`${name}.count`));
    if (!count) return null;
    const chunks = await Promise.all(Array.from({ length: count }, (_, i) => SecureStore.getItemAsync(`${name}.${i}`)));
    return chunks.every(chunk => chunk !== null) ? chunks.join('') : null;
  },
  async setItem(name: string, value: string): Promise<void> {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') window.localStorage.setItem(name, value);
      return;
    }
    const previous = Number(await SecureStore.getItemAsync(`${name}.count`)) || 0;
    const chunks = value.match(/[\s\S]{1,1800}/g) ?? [''];
    for (let i = 0; i < chunks.length; i++) await SecureStore.setItemAsync(`${name}.${i}`, chunks[i]!, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
    await SecureStore.setItemAsync(`${name}.count`, String(chunks.length));
    for (let i = chunks.length; i < previous; i++) await SecureStore.deleteItemAsync(`${name}.${i}`);
  },
  async removeItem(name: string): Promise<void> {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') window.localStorage.removeItem(name);
      return;
    }
    const count = Number(await SecureStore.getItemAsync(`${name}.count`)) || 0;
    await SecureStore.deleteItemAsync(`${name}.count`);
    await Promise.all(Array.from({ length: count }, (_, i) => SecureStore.deleteItemAsync(`${name}.${i}`)));
  },
};

export const supabase = isSupabaseConfigured ? createClient(url!, key!, {
  auth: { storage: secureStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false, flowType: 'pkce', lock: processLock },
}) : null;
