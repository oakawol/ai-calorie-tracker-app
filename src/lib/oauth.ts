import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as WebBrowser from 'expo-web-browser';
import { supabase } from './supabase';

export async function finishGoogleSignIn(callbackUrl: string): Promise<void> {
  if (!supabase) throw new Error('Connect Supabase to sign in.');
  const url = new URL(callbackUrl);
  const code = url.searchParams.get('code');
  if (url.searchParams.has('error')) throw new Error('Google sign-in could not finish. Please try again.');
  if (!code) throw new Error('Google sign-in did not return a session. Please try again.');
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) throw new Error('Google sign-in could not be verified. Please try again.');
}

export async function signInWithGoogle(): Promise<void> {
  if (!supabase) throw new Error('Connect Supabase to sign in.');
  if (Platform.OS !== 'web' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    throw new Error('Google sign-in needs an Oakawol Calorie Tracker development or production build. Email sign-in works in Expo Go.');
  }
  const redirectTo = Platform.OS === 'web' ? `${window.location.origin}/auth/callback` : 'reshape://auth/callback';
  const { data, error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, skipBrowserRedirect: true } });
  if (error || !data.url) throw new Error('Google sign-in is unavailable. Check the server OAuth settings.');
  if (Platform.OS === 'web') { window.location.assign(data.url); return; }
  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') throw new Error('Google sign-in was cancelled.');
  const returned = new URL(result.url);
  if (returned.protocol !== 'reshape:' || returned.host !== 'auth' || returned.pathname !== '/callback') throw new Error('Google returned an unexpected sign-in address.');
  await finishGoogleSignIn(result.url);
}
