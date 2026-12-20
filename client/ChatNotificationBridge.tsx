import { useEffect, useRef } from 'react';
import { AppState, InteractionManager, Platform } from 'react-native';
import { router, usePathname } from 'expo-router';
import * as Linking from 'expo-linking';
import { useNutritionPick } from '../src/store';
import { clearRoomDownloadsForAccount, connectRoomSocket, flushRoomOfflineQueue, listRooms, queueRoomDelivered, syncRoomDeliveryReceipts } from '../src/lib/roomChat';
import { syncBackgroundSteps } from '../src/services/backgroundSteps';
import { registerFestivalIconBackgroundTask, syncFestivalAppIcon } from '../src/services/appIcon';
import { addNotificationTapListener, checkStepMilestones, getActiveChatRoom, notifyChatMessage, notifyMusicInvite, parseChatDeepLink, refreshNtfyCompanionStatus, registerChatNotifications, setActiveChatRoom, setPendingChatRoom, subscribeActiveChatRoom } from '../src/services/chatNotifications';
import { getSocialUnreadRevision, isSocialUnreadHydrated, setSecretUnreadCount, subscribeSocialUnread } from '../shared/socialUnread';
import { secretUnreadCount } from '../shared/secretChat';
import { getHealthStatus, readHealthSummary } from '../src/services/healthKit';
import { localDate } from '../shared/dates';
import { roomDisplayTitle } from '../shared/chatProfile';

// Inactive is a banner or a call screen over the app. The person is
// still here. Only background means they left.
function appForeground(): boolean {
  return AppState.currentState !== 'background';
}

/**
 * Non urgent bridge work waits past first paint and splash. The tap
 * listener, deep links, socket, presence and notification registration
 * never use this: they stay immediate so a cold start tap or a live
 * message is never missed. Only step task registration, festival icon
 * sync and the health milestone read are deferred, each with a hard
 * fallback so it always runs.
 */
function deferNonUrgent(run: () => void, delayMs: number): () => void {
  let done = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const fire = () => {
    if (done) return;
    done = true;
    run();
  };
  const task = InteractionManager.runAfterInteractions(() => {
    timer = setTimeout(fire, delayMs);
  });
  const fallback = setTimeout(fire, delayMs + 2500);
  return () => {
    done = true;
    task.cancel();
    clearTimeout(fallback);
    if (timer) clearTimeout(timer);
  };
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
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const previousOwnerRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const previous = previousOwnerRef.current;
    if (previous && previous !== owner) {
      // Logout or account switch removes the old account downloads
      // even when the chat screen is not mounted at that moment.
      void clearRoomDownloadsForAccount(previous);
      setActiveChatRoom(null);
      setPendingChatRoom(null);
    }
    previousOwnerRef.current = owner;
  }, [owner]);
  const stepsGoal = n.profile.dailyStepsGoal && n.profile.dailyStepsGoal > 0 ? n.profile.dailyStepsGoal : 8000;

  useEffect(() => {
    let cancelled = false;
    let remove: () => void = () => undefined;
    void addNotificationTapListener(url => router.navigate(url as never))
      .then(fn => {
        // Unmounted while the listener was loading: remove it now
        // instead of leaking a tap handler past cleanup.
        if (cancelled) { fn(); return; }
        remove = fn;
      })
      .catch(() => undefined);
    const handleDeepLink = (url: string | null) => {
      // Secret ntfy taps use the root link and open Home only.
      if (url && /^(?:oakawol|reshape):\/\/?\/?(?:[?#].*)?$/i.test(url)) {
        setPendingChatRoom(null);
        router.navigate('/' as never);
        return;
      }
      const parsed = parseChatDeepLink(url);
      if (!parsed) return;
      if (parsed.roomId) setPendingChatRoom(parsed.roomId);
      router.navigate('/chat' as never);
    };
    void Linking.getInitialURL().then(handleDeepLink).catch(() => undefined);
    const linkSubscription = Linking.addEventListener('url', event => handleDeepLink(event.url));
    return () => {
      cancelled = true;
      remove();
      linkSubscription.remove();
    };
  }, []);

  // The OS app badge follows the displayed Social unread total on
  // every change, secret count included once, so the badge and the
  // tab never mismatch. One small native call per total change.
  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    let alive = true;
    let lastSent = -1;
    const unsubscribe = subscribeSocialUnread(total => {
      // Before the first real total lands the value is a starting
      // zero, not a read state. Writing it would clear the OS badge
      // on every cold start before the unread poll returns.
      if (!alive || !isSocialUnreadHydrated() || total === lastSent) return;
      lastSent = total;
      void import('expo-notifications')
        .then(module => module.setBadgeCountAsync(total))
        .catch(() => undefined);
    });
    return () => { alive = false; unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    void registerChatNotifications({ ask: Platform.OS === 'android' }).catch(() => undefined);
    void refreshNtfyCompanionStatus().catch(() => undefined);
    // Cold start and sign in flush the saved offline queue here in
    // the bridge. It used to wait until the Social screen mounted,
    // so a queued message sat unsent while the person used Home.
    if (owner) void flushRoomOfflineQueue(owner).catch(() => undefined);
    const capturedOwner = owner;
    const lookupRooms = async () => {
      const revision = getSocialUnreadRevision();
      const result = await listRooms();
      // Keep the disguised count current while the person is on
      // another tab. The revision guard drops this snapshot if a
      // local room update landed while it was loading, so reading
      // a secret room can never be undone by a stale lookup.
      if (ownerRef.current === capturedOwner && (!result.me || result.me === capturedOwner)) {
        setSecretUnreadCount(secretUnreadCount(result.rooms), revision);
      }
      return result;
    };
    // Silent music invites arrive as a small suppress event just
    // before the music state. Remember those invite ids so the
    // local banner stays quiet on a phone with no push token.
    const suppressedMusicInvites = new Set<string>();
    const seenSocketMessages = new Set<string>();
    const socket = connectRoomSocket(event => {
      if (ownerRef.current !== capturedOwner) return;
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
          void lookupRooms().then(({ rooms, me }) => {
            if (ownerRef.current !== capturedOwner || (me && me !== capturedOwner)) return undefined;
            const room = rooms.find(item => item.id === event.roomId);
            if (!room) return undefined;
            return notifyMusicInvite(event.roomId, invite, capturedOwner, { muted: room.muted, secret: room.secret });
          }).catch(() => undefined);
        }
        return;
      }
      if (event.type !== 'message') return;
      const seenKey = `${event.roomId}:${event.message.id}`;
      if (seenSocketMessages.has(seenKey)) return;
      seenSocketMessages.add(seenKey);
      while (seenSocketMessages.size > 600) {
        const oldest = seenSocketMessages.values().next().value;
        if (oldest === undefined) break;
        seenSocketMessages.delete(oldest);
      }
      queueRoomDelivered(event.roomId, event.message.createdAt);
      // Never banner my own message or a silent send. The server
      // marks silent live messages so this phone stays quiet too.
      if (event.message.userId === capturedOwner) return;
      if ((event.message as { suppressNotification?: boolean }).suppressNotification) return;
      if (pathnameRef.current === '/chat' && getActiveChatRoom() === event.roomId) return;
      void lookupRooms()
        .then(({ rooms, me }) => {
          if (ownerRef.current !== capturedOwner || (me && me !== capturedOwner)) return undefined;
          const room = rooms.find(item => item.id === event.roomId);
          if (!room) return undefined;
          return notifyChatMessage(roomDisplayTitle(room, me), event.message, me, { muted: room?.muted, mentionNotifications: room?.mentionNotifications, secret: room.secret });
        })
        // No room lookup means mute state is unknown. Staying quiet
        // is safer than banner-ing a muted room.
        .catch(() => undefined);
    }, live => {
      if (!live || ownerRef.current !== capturedOwner) return;
      void syncRoomDeliveryReceipts().catch(() => undefined);
      if (capturedOwner) void flushRoomOfflineQueue(capturedOwner).catch(() => undefined);
      // Reconnect sends presence once. The server ping refreshes
      // it after that so no repeating presence timer runs.
      const foreground = appForeground();
      socketRef.current?.sendPresenceState(
        foreground,
        foreground && pathnameRef.current === '/chat' ? getActiveChatRoom() : null,
      );
    });
    socketRef.current = socket;
    let lastPresenceKey = '';
    const sendPresenceState = () => {
      if (ownerRef.current !== capturedOwner) return;
      const foreground = appForeground();
      const roomId = foreground && pathnameRef.current === '/chat' ? getActiveChatRoom() : null;
      const key = `${foreground ? 1 : 0}:${roomId ?? ''}`;
      if (key === lastPresenceKey) return;
      lastPresenceKey = key;
      socket.sendPresenceState(foreground, roomId);
    };
    sendPresenceState();
    // Presence sends only when something real changes. Foreground
    // changes and room changes and reconnects and account changes
    // cover every case. Steady state sends nothing.
    const unsubscribeRoom = subscribeActiveChatRoom(() => sendPresenceState());
    const subscription = AppState.addEventListener('change', state => {
      sendPresenceState();
      if (state === 'active') {
        void syncRoomDeliveryReceipts().catch(() => undefined);
        if (capturedOwner) void flushRoomOfflineQueue(capturedOwner).catch(() => undefined);
        void registerChatNotifications({ ask: false }).catch(() => undefined);
        void refreshNtfyCompanionStatus().catch(() => undefined);
      }
    });
    return () => {
      subscription.remove();
      unsubscribeRoom();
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
  // Deferred past startup: the background mechanisms themselves are
  // already defined at module load, so a short delay changes nothing
  // for closed app delivery.
  useEffect(() => {
    if (!n.ready) return undefined;
    let subscription: ReturnType<typeof AppState.addEventListener> | null = null;
    const cancelDefer = deferNonUrgent(() => {
      void syncBackgroundSteps(stepsGoal, owner);
      void syncFestivalAppIcon().catch(() => undefined);
      void registerFestivalIconBackgroundTask();
      subscription = AppState.addEventListener('change', state => {
        if (state === 'active') void syncFestivalAppIcon().catch(() => undefined);
      });
    }, 1500);
    return () => { cancelDefer(); subscription?.remove(); };
  }, [n.ready, owner, stepsGoal]);

  useEffect(() => {
    if (!n.ready) return undefined;
    let alive = true;
    let subscription: ReturnType<typeof AppState.addEventListener> | null = null;
    const checkSteps = async () => {
      try {
        const status = await getHealthStatus(owner);
        if (!alive || !status.enabled) return;
        const summary = await readHealthSummary(localDate(), owner).catch(() => null);
        if (alive && summary) await checkStepMilestones(summary.steps, stepsGoal, owner);
      } catch { /* health not connected */ }
    };
    const cancelDefer = deferNonUrgent(() => {
      void checkSteps();
      subscription = AppState.addEventListener('change', state => {
        if (state === 'active') void checkSteps();
      });
    }, 1800);
    return () => { alive = false; cancelDefer(); subscription?.remove(); };
  }, [n.ready, owner, stepsGoal]);

  return null;
}
