import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { CALORIE_API_URL, oracleSessionToken } from '../lib/oracleAuth';
import type { RoomMessage } from '../lib/roomChat';

type Notifications = typeof import('expo-notifications');
let loaded: Promise<Notifications> | undefined;
let activeRoomId: string | null = null;

export function setActiveChatRoom(roomId: string | null): void {
  activeRoomId = roomId;
}
export function getActiveChatRoom(): string | null {
  return activeRoomId;
}

async function notifications(): Promise<Notifications> {
  if (Platform.OS === 'web') throw new Error('Notifications are available in the iOS or Android app.');
  loaded ??= import('expo-notifications').then(async module => {
    module.setNotificationHandler({
      handleNotification: async () => ({
        shouldPlaySound: true, shouldSetBadge: true, shouldShowBanner: true, shouldShowList: true,
      }),
    });
    if (Platform.OS === 'android') {
      await module.setNotificationChannelAsync('oakawol-chat', {
        name: 'Chat messages', importance: module.AndroidImportance.HIGH, sound: 'default',
      }).catch(() => undefined);
      await module.setNotificationChannelAsync('oakawol-steps', {
        name: 'Step milestones', importance: module.AndroidImportance.DEFAULT, sound: 'default',
      }).catch(() => undefined);
    }
    return module;
  });
  return loaded;
}

async function permissionGranted(module: Notifications, ask: boolean): Promise<boolean> {
  let permission = await module.getPermissionsAsync();
  const granted = () => permission.granted || permission.ios?.status === module.IosAuthorizationStatus.AUTHORIZED
    || permission.ios?.status === module.IosAuthorizationStatus.PROVISIONAL;
  if (!granted() && ask && permission.status !== 'denied') {
    permission = await module.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } });
  }
  return granted();
}

/**
 * Asks for notification permission in the Chat context and registers the
 * Expo push token with Oracle when the installed build supports push.
 * Builds without a push project or entitlement simply skip registration.
 * Cute local notifications still work while the app is alive.
 */
export async function registerChatNotifications(): Promise<{ permission: boolean; push: boolean }> {
  if (Platform.OS === 'web') return { permission: false, push: false };
  try {
    const module = await notifications();
    const permission = await permissionGranted(module, true);
    if (!permission) return { permission: false, push: false };
    try {
      const token = (await module.getExpoPushTokenAsync()).data;
      const session = await oracleSessionToken();
      if (token && session) {
        const response = await fetch(`${CALORIE_API_URL}/rooms/push-token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
          body: JSON.stringify({ token, platform: Platform.OS }),
        });
        return { permission: true, push: response.ok };
      }
    } catch { /* push not available in this build, local notifications still work */ }
    return { permission: true, push: false };
  } catch {
    return { permission: false, push: false };
  }
}

export async function notifyChatMessage(roomName: string, message: RoomMessage): Promise<void> {
  if (Platform.OS === 'web' || activeRoomId === message.roomId) return;
  try {
    const module = await notifications();
    if (!await permissionGranted(module, false)) return;
    const preview = message.kind === 'image' ? '📷 Photo bheji hai'
      : message.kind === 'voice' ? '🎤 Voice note aaya hai'
      : message.text.slice(0, 120);
    await module.scheduleNotificationAsync({
      content: {
        title: `💬 ${roomName}`,
        body: `${message.senderName}: ${preview}`,
        sound: 'default',
        data: { url: '/chat', roomId: message.roomId },
        ...(Platform.OS === 'android' ? { channelId: 'oakawol-chat' } : {}),
      },
      trigger: null,
    });
  } catch { /* notification is best effort */ }
}

const STEP_COPY: Record<string, { title: string; body: string }> = {
  'pct-25': { title: '🌱 Chhoti shuruaat, badi baat', body: 'Aaj ke steps ka 25% ho gaya. Sprite khush hai, chalte raho.' },
  'pct-50': { title: '🌿 Aadha raasta ho gaya', body: 'Steps goal ka 50% pura. Ek glass paani bhi pi lo.' },
  'pct-75': { title: '🌻 Bas thoda sa aur', body: 'Steps goal ka 75% ho gaya. Finish line dikh rahi hai.' },
  'pct-100': { title: '🏆 Steps goal pura', body: 'Aaj ka steps goal complete. Sprite naach raha hai, tum bhi thoda muskura lo.' },
};

function stepMilestones(steps: number, goal: number): string[] {
  const crossed: string[] = [];
  if (goal > 0) {
    for (const pct of [25, 50, 75, 100]) {
      if (steps >= Math.ceil(goal * pct / 100)) crossed.push(`pct-${pct}`);
    }
  }
  for (let mark = 2000; mark <= steps; mark += 2000) crossed.push(`steps-${mark}`);
  return crossed;
}

/**
 * Cute step milestone notification, once per milestone per day.
 * Called when steps sync on app open or foreground, and from the Android
 * background task. Only the highest newly crossed milestone is shown so
 * a late first sync never spams a pile of notifications.
 */
export async function checkStepMilestones(steps: number | null, goal: number, accountId?: string): Promise<string | null> {
  if (Platform.OS === 'web' || steps === null || !Number.isFinite(steps) || steps <= 0) return null;
  const today = new Date();
  const day = `${today.getFullYear()}-${today.getMonth() + 1}-${today.getDate()}`;
  const key = `@oakawol/step-milestones/${accountId || 'guest'}/${day}`;
  try {
    const seen = new Set<string>(JSON.parse(await AsyncStorage.getItem(key) || '[]') as string[]);
    const crossed = stepMilestones(steps, goal);
    const fresh = crossed.filter(item => !seen.has(item));
    if (!fresh.length) return null;
    for (const item of crossed) seen.add(item);
    await AsyncStorage.setItem(key, JSON.stringify([...seen]));
    const module = await notifications();
    if (!await permissionGranted(module, false)) return null;
    const highest = fresh[fresh.length - 1]!;
    const copy = STEP_COPY[highest] ?? {
      title: '👣 Kadam badhte ja rahe hain',
      body: `${steps.toLocaleString()} steps ho gaye aaj. Bahut badhiya, aise hi chalte raho.`,
    };
    await module.scheduleNotificationAsync({
      content: {
        title: copy.title, body: copy.body, sound: 'default',
        data: { url: '/' },
        ...(Platform.OS === 'android' ? { channelId: 'oakawol-steps' } : {}),
      },
      trigger: null,
    });
    return highest;
  } catch {
    return null;
  }
}

export async function addNotificationTapListener(onTap: (url: string) => void): Promise<() => void> {
  if (Platform.OS === 'web') return () => undefined;
  try {
    const module = await notifications();
    const subscription = module.addNotificationResponseReceivedListener(response => {
      const url = response.notification.request.content.data?.url;
      if (typeof url === 'string' && url.startsWith('/')) onTap(url);
    });
    return () => subscription.remove();
  } catch {
    return () => undefined;
  }
}
