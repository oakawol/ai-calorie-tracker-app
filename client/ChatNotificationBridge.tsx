import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { router, usePathname } from 'expo-router';
import * as Linking from 'expo-linking';
import { useNutritionPick } from '../src/store';
import { connectRoomSocket, listRooms, queueRoomDelivered, syncRoomDeliveryReceipts } from '../src/lib/roomChat';
import { syncBackgroundSteps } from '../src/services/backgroundSteps';
import { registerFestivalIconBackgroundTask, syncFestivalAppIcon } from '../src/services/appIcon';
import { addNotificationTapListener, checkStepMilestones, clearChatBadge, getActiveChatRoom, notifyChatMessage, notifyMusicInvite, parseChatDeepLink, refreshNtfyCompanionStatus, registerChatNotifications, setPendingChatRoom } from '../src/services/chatNotifications';
import { getHealthStatus, readHealthSummary } from '../src/services/healthKit';
import { localDate } from '../shared/dates';

// Inactive is a banner or a call screen over the app. The person is
// still here. Only background means they left.
function appForeground(): boolean {
  return AppState.currentState !== 'background';
}

/**
 * Keeps cute chat notifications and step milestones alive while the app
 * runs. Steps are counted by the phone OS in the background through
 * Apple Health or Health Connect. This bridge reads them on open and
 * foreground, and re-registers closed-app background step checks
 * (Android WorkManager task, iOS HealthKit observer) on launch and on
 * account/goal change. The background mechanisms themselves are
 * defined at module load in backgroundSteps.
 */
export default function ChatNotificationBridge() {
  const n = useNutritionPick(['authKind', 'profile', 'ready', 'user']);
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const socketRef = useRef<ReturnType<typeof connectRoomSocket> | null>(null);
  const signedIn = n.authKind === 'oracle' && !!n.user;
  const owner = n.user?.id;
  const stepsGoal = n.profile.dailyStepsGoal ?? 10000;

  useEffect(() => {
    let remove: () => void = () => undefined;
    void addNotificationTapListener(url => router.navigate(url as never)).then(fn => { remove = fn; });
    const handleDeepLink = (url: string | null) => {
      const parsed = parseChatDeepLink(url);
      if (!parsed) return;
      if (parsed.roomId) setPendingChatRoom(parsed.roomId);
      router.navigate('/chat' as never);
    };
    void Linking.getInitialURL().then(handleDeepLink).catch(() => undefined);
    const linkSubscription = Linking.addEventListener('url', event => handleDeepLink(event.url));
    return () => {
      remove();
      linkSubscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    void registerChatNotifications({ ask: Platform.OS === 'android' }).catch(() => undefined);
    void refreshNtfyCompanionStatus().catch(() => undefined);
    void clearChatBadge();
    let roomLookup: Promise<{ rooms: Awaited<ReturnType<typeof listRooms>>['rooms']; me: string }> | null = null;
    let roomLookupAt = 0;
    const lookupRooms = () => {
      const now = Date.now();
      if (!roomLookup || now - roomLookupAt > 5000) {
        roomLookupAt = now;
        roomLookup = listRooms().catch(error => {
          roomLookup = null;
          throw error;
        });
      }
      return roomLookup;
    };
    // Silent music invites arrive as a small suppress event just
    // before the music state. Remember those invite ids so the
    // local banner stays quiet on a phone with no push token.
    const suppressedMusicInvites = new Set<string>();
    const socket = connectRoomSocket(event => {
      const suppress = event as { type?: string; inviteId?: string };
      if (suppress.type === 'suppress_music_invite' && suppress.inviteId) {
        suppressedMusicInvites.add(suppress.inviteId);
        if (suppressedMusicInvites.size > 50) {
          suppressedMusicInvites.delete(suppressedMusicInvites.values().next().value as string);
        }
        return;
      }
      if (event.type === 'music') {
        const invite = event.music.invite;
        if (invite && !suppressedMusicInvites.has(invite.id)) {
          void lookupRooms().then(({ rooms }) => notifyMusicInvite(event.roomId, invite, owner, { muted: rooms.find(item => item.id === event.roomId)?.muted })).catch(() => undefined);
        }
        return;
      }
      if (event.type !== 'message') return;
      queueRoomDelivered(event.roomId, event.message.createdAt);
      // Never banner my own message or a silent send. The server
      // marks silent live messages so this phone stays quiet too.
      if (event.message.userId === owner) return;
      if ((event.message as { suppressNotification?: boolean }).suppressNotification) return;
      if (pathnameRef.current === '/chat' && getActiveChatRoom() === event.roomId) return;
      void lookupRooms()
        .then(({ rooms, me }) => {
          const room = rooms.find(item => item.id === event.roomId);
          return notifyChatMessage(room?.name ?? 'Chat', event.message, me, { muted: room?.muted, mentionNotifications: room?.mentionNotifications });
        })
        // No room lookup means mute state is unknown. Staying quiet
        // is safer than banner-ing a muted room.
        .catch(() => undefined);
    }, live => { if (live) void syncRoomDeliveryReceipts().catch(() => undefined); });
    socketRef.current = socket;
    const sendPresenceState = () => {
      const foreground = appForeground();
      socket.sendPresenceState(
        foreground,
        foreground && pathnameRef.current === '/chat' ? getActiveChatRoom() : null,
      );
    };
    sendPresenceState();
    // Switching rooms keeps the same path, so no effect fires. A
    // short resend keeps the open room on the server fresh. Push
    // suppression for the room being read depends on it.
    const presenceTimer = setInterval(sendPresenceState, 10000);
    const subscription = AppState.addEventListener('change', state => {
      sendPresenceState();
      if (state === 'active') {
        void syncRoomDeliveryReceipts().catch(() => undefined);
        void registerChatNotifications({ ask: false }).catch(() => undefined);
        void refreshNtfyCompanionStatus().catch(() => undefined);
      }
    });
    return () => {
      subscription.remove();
      clearInterval(presenceTimer);
      socketRef.current = null;
      socket.sendPresenceState(false, null);
      socket.close();
    };
  }, [signedIn, owner]);

  useEffect(() => {
    if (!signedIn || !socketRef.current) return;
    const foreground = appForeground();
    socketRef.current.sendPresenceState(
      foreground,
      foreground && pathname === '/chat' ? getActiveChatRoom() : null,
    );
  }, [pathname, signedIn]);

  // Re-register closed-app step checks once the real account and goal
  // are known. No prompts here; enabling stays an explicit Settings tap.
  useEffect(() => {
    if (!n.ready) return;
    void syncBackgroundSteps(stepsGoal, owner);
    void syncFestivalAppIcon().catch(() => undefined);
    void registerFestivalIconBackgroundTask();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void syncFestivalAppIcon().catch(() => undefined);
    });
    return () => subscription.remove();
  }, [n.ready, owner, stepsGoal]);

  useEffect(() => {
    if (!n.ready) return;
    let alive = true;
    const checkSteps = async () => {
      try {
        const status = await getHealthStatus(owner);
        if (!alive || !status.enabled) return;
        const summary = await readHealthSummary(localDate(), owner).catch(() => null);
        if (alive && summary) await checkStepMilestones(summary.steps, stepsGoal, owner);
      } catch { /* health not connected */ }
    };
    void checkSteps();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void checkSteps();
    });
    return () => { alive = false; subscription.remove(); };
  }, [n.ready, owner, stepsGoal]);

  return null;
}
