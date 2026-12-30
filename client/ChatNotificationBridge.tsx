import { useEffect, useLayoutEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { router, usePathname } from 'expo-router';
import * as Linking from 'expo-linking';
import { useNutritionPick } from '../src/store';
import { scheduleAfterUiIdle } from '../src/utils/uiIdle';
import { clearRoomDownloadsForAccount, connectRoomSocket, flushRoomOfflineQueue, getUnreadSummary, listRooms, queueRoomDelivered, removeCachedRoomMedia, removeCachedRoomMediaById, removeCachedRoomMediaByIdentity, syncRoomDeliveryReceipts } from '../src/lib/roomChat';
import { clearRoomTombstones, recordRoomTombstones } from '../src/lib/roomCache';
import { setBackgroundStepsAccount, syncBackgroundSteps } from '../src/services/backgroundSteps';
import { registerFestivalIconBackgroundTask, syncFestivalAppIcon } from '../src/services/appIcon';
import { addNotificationTapListener, checkStepMilestones, getActiveChatRoom, notifyChatMessage, notifyGameMove, notifyMusicInvite, parseChatDeepLink, refreshNtfyCompanionStatus, setNtfyCompanionOwner, registerChatNotifications, setActiveChatRoom, peekPendingChatRoomEntry, setPendingChatRoom, subscribeActiveChatRoom } from '../src/services/chatNotifications';
import { getSocialUnreadRevision, setSocialUnread, subscribeSocialUnreadBadgeSnapshot } from '../shared/socialUnread';
import { secretUnreadCount, socialUnreadTotal } from '../shared/secretChat';
import { createCoalescedLookup, createCoalescedSync } from '../shared/badgeSync';
import { createUnreadBadgeWriter } from '../shared/unreadBadgeWriter';
import { getHealthStatus, readHealthSummary } from '../src/services/healthKit';
import { localDate } from '../shared/dates';
import { roomDisplayTitle } from '../shared/chatProfile';
import { createActivationTracker, createActivationFlight } from '../shared/resumeWork';

// One writer even across bridge remounts; an issued native call cannot be
// cancelled, so a new bridge waits for it before writing its latest total.
const unreadBadgeWriter = createUnreadBadgeWriter(async (total, isCurrent) => {
  const module = await import('expo-notifications');
  if (!isCurrent()) return undefined;
  return module.setBadgeCountAsync(total);
});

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
function deferNonUrgent(run: () => void): () => void {
  return scheduleAfterUiIdle(run);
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
  const readyRef = useRef(n.ready);
  readyRef.current = n.ready;
  const previousOwnerRef = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    setNtfyCompanionOwner(signedIn ? owner : undefined);
    return () => setNtfyCompanionOwner(undefined);
  }, [signedIn, owner]);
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
  // A cold start tap can land before the account loads. The room
  // is held unstamped, which the account guard never opens, and
  // stamped here the moment the loaded account is known. A ready
  // signed out state clears the hold, so signing in as someone
  // else later can never open the tapped room.
  useEffect(() => {
    if (owner) {
      const entry = peekPendingChatRoomEntry();
      if (entry && !entry.accountId) setPendingChatRoom(entry.roomId, owner);
    } else if (n.ready && peekPendingChatRoomEntry()) {
      setPendingChatRoom(null);
    }
  }, [owner, n.ready]);
  const stepsGoal = n.profile.dailyStepsGoal && n.profile.dailyStepsGoal > 0 ? n.profile.dailyStepsGoal : 8000;

  useEffect(() => {
    let cancelled = false;
    // Initial URL lookup can complete after a newer live notification
    // tap or Linking event. Only the latest valid navigation wins.
    let navigationIntent = 0;
    let remove: () => void = () => undefined;
    // Stamp the pending room with the signed in account before any
    // listener can open it. The tap handler sets nothing itself.
    // While the account still loads the room is held unstamped and
    // cannot open. Once ready and signed out it clears instead. A
    // secret tap carries no room, clears pending in the handler
    // and opens Home only.
    const stampPendingRoom = (roomId: string) => {
      if (ownerRef.current) setPendingChatRoom(roomId, ownerRef.current);
      else if (!readyRef.current) setPendingChatRoom(roomId);
      else setPendingChatRoom(null);
    };
    void addNotificationTapListener((url, roomId) => {
        if (cancelled) return;
        navigationIntent += 1;
        if (roomId) stampPendingRoom(roomId);
        else if (peekPendingChatRoomEntry()) setPendingChatRoom(null);
        router.navigate(url as never);
      }, { isCurrent: () => !cancelled, shouldReplayInitial: () => !cancelled && navigationIntent === 0 })
      .then(fn => {
        // Unmounted while the listener was loading: remove it now
        // instead of leaking a tap handler past cleanup.
        if (cancelled) { fn(); return; }
        remove = fn;
      })
      .catch(() => undefined);
    const handleDeepLink = (url: string | null) => {
      if (cancelled) return;
      // Secret ntfy taps use the root link and open Home only.
      if (url && /^(?:oakawol|reshape):\/\/?\/?(?:[?#].*)?$/i.test(url)) {
        navigationIntent += 1;
        setPendingChatRoom(null);
        router.navigate('/' as never);
        return;
      }
      const parsed = parseChatDeepLink(url);
      if (!parsed) return;
      navigationIntent += 1;
      if (parsed.roomId) stampPendingRoom(parsed.roomId);
      else if (peekPendingChatRoomEntry()) setPendingChatRoom(null);
      router.navigate('/chat' as never);
    };
    const initialIntent = navigationIntent;
    void Linking.getInitialURL().then(url => {
      if (!cancelled && navigationIntent === initialIntent) handleDeepLink(url);
    }).catch(() => undefined);
    const linkSubscription = Linking.addEventListener('url', event => handleDeepLink(event.url));
    return () => {
      cancelled = true;
      remove();
      linkSubscription.remove();
    };
  }, []);

  // Reconcile native badge writes independently of navigation renders.
  // A failed same-total write can retry on a later authoritative snapshot
  // or actual foreground transition without a retry timer.
  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    const writer = unreadBadgeWriter.attach();
    const unsubscribe = subscribeSocialUnreadBadgeSnapshot(writer.submit);
    const activation = createActivationTracker(AppState.currentState);
    const sub = AppState.addEventListener('change', state => {
      if (activation.observe(state)) writer.retry();
    });
    return () => { unsubscribe(); sub.remove(); writer.dispose(); };
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    const activation = createActivationTracker(AppState.currentState);
    const deliveryFlight = createActivationFlight(syncRoomDeliveryReceipts);
    const ntfyFlight = createActivationFlight(() => refreshNtfyCompanionStatus(owner));
    void registerChatNotifications({ ask: Platform.OS === 'android' }).catch(() => undefined);
    void ntfyFlight(activation.epoch()).catch(() => undefined);
    // Cold start and sign in flush the saved offline queue here in
    // the bridge. It used to wait until the Social screen mounted,
    // so a queued message sat unsent while the person used Home.
    if (owner) void flushRoomOfflineQueue(owner).catch(() => undefined);
    const capturedOwner = owner;
    let alive = true;
    const current = () => alive && ownerRef.current === capturedOwner;
    const lookupRooms = async () => {
      const revision = getSocialUnreadRevision();
      const result = await listRooms();
      // One write carries the normal total and the secret count, so
      // the Social tab total, the OS badge and the number beside AI
      // Coach all stay live outside Social and the secret count is
      // added exactly once. The revision guard drops this snapshot
      // if a local room update landed while it was loading, so
      // reading a secret room can never be undone by a stale lookup.
      if (current() && (!result.me || result.me === capturedOwner)) {
        setSocialUnread(socialUnreadTotal(result.rooms), revision, secretUnreadCount(result.rooms));
      }
      return result;
    };
    // Banner and music lookups share one in flight room list and
    // reuse it for half a second. The first banner is immediate and
    // a twenty message burst is one full list, not twenty.
    const roomLookup = createCoalescedLookup(lookupRooms);
    // Light unread summary sync for badge changes that need no
    // banner. First sync runs at once, a burst folds into one
    // trailing sync, so twenty events are one or two light calls.
    // Inside Social the screen already applies every room update
    // locally, so the bridge sync only runs outside Social.
    const badgeSync = createCoalescedSync(async () => {
      if (!current() || pathnameRef.current === '/chat') return;
      const revision = getSocialUnreadRevision();
      const summary = await getUnreadSummary();
      if (!current()) return;
      setSocialUnread(summary.total, revision, summary.secretCount);
    });
    const scheduleBadgeSync = () => {
      if (pathnameRef.current !== '/chat') badgeSync.request();
    };
    // Silent music invites arrive as a small suppress event just
    // before the music state. Remember those invite ids so the
    // local banner stays quiet on a phone with no push token.
    const suppressedMusicInvites = new Set<string>();
    const seenSocketMessages = new Set<string>();
    const socket = connectRoomSocket(event => {
      if (!current()) return;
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
          void roomLookup.lookup().then(({ rooms, me }) => {
            if (!current() || (me && me !== capturedOwner)) return undefined;
            const room = rooms.find(item => item.id === event.roomId);
            if (!room) return undefined;
            return notifyMusicInvite(event.roomId, invite, capturedOwner, { muted: room.muted, secret: room.secret });
          }).catch(() => undefined);
        }
        return;
      }
      // Badge changes with no banner still sync outside Social,
      // coalesced. My read on another device, a room turning secret
      // or normal, a deleted or edited message and a hidden or
      // restored message can all move the normal or secret count.
      if (event.type === 'read') {
        if (event.userId === capturedOwner) scheduleBadgeSync();
        return;
      }
      if (event.type === 'room_secret') {
        roomLookup.invalidate();
        scheduleBadgeSync();
        return;
      }
      if (event.type === 'message_update' || event.type === 'message_hidden' || event.type === 'message_cleanup') {
        // The chat screen may not be mounted, for example on
        // Home or in a secret chat grace. Without a tombstone
        // here the instant room cache painted the hidden,
        // deleted or cleaned up message again on the next open,
        // secret rooms included, and the coalesced room lookup
        // kept serving the stale room to the next banner.
        roomLookup.invalidate();
        if (event.type === 'message_update' && event.message.deleted) {
          removeCachedRoomMedia(event.roomId, event.message);
          if (capturedOwner) void recordRoomTombstones(capturedOwner, event.roomId, [event.message.id]);
        } else if (event.type === 'message_hidden') {
          if (event.hidden) {
            if (event.identity) removeCachedRoomMediaByIdentity(event.roomId, event.identity);
            else removeCachedRoomMediaById(event.roomId, event.messageId);
            if (capturedOwner) void recordRoomTombstones(capturedOwner, event.roomId, [event.messageId]);
          } else if (capturedOwner) {
            void clearRoomTombstones(capturedOwner, event.roomId, [event.messageId]);
          }
        } else if (event.type === 'message_cleanup') {
          const identityById = new Map((event.identities ?? []).map(item => [item.id, item]));
          for (const messageId of event.messageIds) {
            const identity = identityById.get(messageId);
            if (identity) removeCachedRoomMediaByIdentity(event.roomId, identity);
            else removeCachedRoomMediaById(event.roomId, messageId);
          }
          if (capturedOwner) void recordRoomTombstones(capturedOwner, event.roomId, event.messageIds);
        }
        // A game move carries a targeted notice for the
        // player whose turn or result changed. The local
        // banner is only a fallback when push cannot
        // deliver. Room lookup gives the mute and secret
        // state. No lookup means stay quiet.
        if (event.type === 'message_update' && event.gameNotice && !event.message.deleted) {
          const gameNotice = event.gameNotice;
          void roomLookup.lookup()
            .then(({ rooms, me }) => {
              if (!current() || (me && me !== capturedOwner)) return undefined;
              const room = rooms.find(item => item.id === event.roomId);
              if (!room) return undefined;
              return notifyGameMove(
                roomDisplayTitle(room, me),
                event.roomId,
                event.message.id,
                gameNotice,
                { muted: room.muted, secret: room.secret },
              );
            })
            .catch(() => undefined);
        }
        scheduleBadgeSync();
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
      queueRoomDelivered(event.roomId, event.message.createdAt, event.message.seq);
      // Never banner my own message or a silent send. The server
      // marks silent live messages so this phone stays quiet too.
      // A silent message still counts unread, so it syncs the badge.
      if (event.message.userId === capturedOwner) { scheduleBadgeSync(); return; }
      if ((event.message as { suppressNotification?: boolean }).suppressNotification) {
        scheduleBadgeSync();
        return;
      }
      if (pathnameRef.current === '/chat' && getActiveChatRoom() === event.roomId) return;
      // The banner lookup writes both counts at once. One trailing
      // light sync after the burst lands the exact final count, so
      // messages that arrived after the lookup snapshot still count.
      if (pathnameRef.current !== '/chat') badgeSync.requestTrailing();
      void roomLookup.lookup()
        .then(({ rooms, me }) => {
          if (!current() || (me && me !== capturedOwner)) return undefined;
          const room = rooms.find(item => item.id === event.roomId);
          if (!room) return undefined;
          return notifyChatMessage(roomDisplayTitle(room, me), event.message, me, { muted: room?.muted, mentionNotifications: room?.mentionNotifications, secret: room.secret });
        })
        // No room lookup means mute state is unknown. Staying quiet
        // is safer than banner-ing a muted room.
        .catch(() => undefined);
    }, live => {
      if (!live || !current()) return;
      scheduleBadgeSync();
      void deliveryFlight(activation.epoch()).catch(() => undefined);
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
      if (!current()) return;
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
      if (!current()) return;
      sendPresenceState();
      if (activation.observe(state)) {
        scheduleBadgeSync();
        void deliveryFlight(activation.epoch()).catch(() => undefined);
        if (capturedOwner) void flushRoomOfflineQueue(capturedOwner).catch(() => undefined);
        void registerChatNotifications({ ask: false }).catch(() => undefined);
        void ntfyFlight(activation.epoch()).catch(() => undefined);
      }
    });
    return () => {
      alive = false;
      badgeSync.dispose();
      roomLookup.dispose();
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
    setBackgroundStepsAccount(owner);
    return deferNonUrgent(() => {
      void syncBackgroundSteps(stepsGoal, owner);
    });
  }, [n.ready, owner, stepsGoal]);

  // Seasonal icon work is device-wide, independent of the steps goal or
  // account. Goal edits must not re-run it or recreate its listener.
  useEffect(() => {
    if (!n.ready) return undefined;
    let subscription: ReturnType<typeof AppState.addEventListener> | null = null;
    const cancelDefer = deferNonUrgent(() => {
      const activation = createActivationTracker(AppState.currentState);
      void syncFestivalAppIcon().catch(() => undefined);
      void registerFestivalIconBackgroundTask();
      subscription = AppState.addEventListener('change', state => {
        if (activation.observe(state)) void syncFestivalAppIcon().catch(() => undefined);
      });
    });
    return () => { cancelDefer(); subscription?.remove(); };
  }, [n.ready]);

  useEffect(() => {
    if (!n.ready) return undefined;
    let alive = true;
    let checking = false;
    const current = () => alive && ownerRef.current === owner;
    let subscription: ReturnType<typeof AppState.addEventListener> | null = null;
    const checkSteps = async () => {
      if (checking || !current()) return;
      checking = true;
      try {
        const status = await getHealthStatus(owner, { stepsOnly: true });
        if (!current() || !status.enabled || status.missing?.includes('steps reading')) return;
        const day = localDate();
        const currentDay = () => current() && localDate() === day;
        const summary = await readHealthSummary(day, owner, { stepsOnly: true }).catch(() => null);
        if (currentDay() && summary) await checkStepMilestones(summary.steps, stepsGoal, owner, currentDay);
      } catch { /* health not connected */ }
      finally { checking = false; }
    };
    const cancelDefer = deferNonUrgent(() => {
      const activation = createActivationTracker(AppState.currentState);
      void checkSteps();
      subscription = AppState.addEventListener('change', state => {
        if (activation.observe(state)) void checkSteps();
      });
    });
    return () => { alive = false; cancelDefer(); subscription?.remove(); };
  }, [n.ready, owner, stepsGoal]);

  return null;
}
