import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Check from 'lucide-react-native/icons/check';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import Copy from 'lucide-react-native/icons/copy';
import Download from 'lucide-react-native/icons/download';
import FileText from 'lucide-react-native/icons/file-text';
import ImageIcon from 'lucide-react-native/icons/image';
import Link2 from 'lucide-react-native/icons/link-2';
import Music from 'lucide-react-native/icons/music';
import Palette from 'lucide-react-native/icons/palette';
import Play from 'lucide-react-native/icons/play';
import Search from 'lucide-react-native/icons/search';
import UserRound from 'lucide-react-native/icons/user-round';
import { dmChatTheme } from '../shared/chatContrast';
import { CHAT_PROFILE_TABS, memberDisplayName, roomLibraryLinkEntries, type RoomLibraryKind } from '../shared/chatProfile';
import { linkPreviewImageVersion } from '../shared/linkPreview';
import { advanceRoomLibraryCursor, mergeRoomLibraryPage, visibleRoomLibraryRows } from '../shared/roomLibraryPage';
import { EmptyState, FeedbackPressable } from './Motion';
import {
  downloadRoomDocument,
  evictCachedRoomThumb,
  roomImageThumbDataUri,
  roomMediaThumbCachedUriSync,
  roomLibrary,
  roomLinkPreviewImageUri,
  roomVideoThumbDataUri,
  setRoomNickname,
  type ChatRoom,
  type RoomMember,
  type RoomMessage,
} from '../src/lib/roomChat';
import { hapticButtonPress, hapticTabSelect } from '../src/utils/haptics';
import ProfileAvatar from './ProfileAvatar';
import FastImage from './FastImage';
import RoomVideoModal from './RoomVideoModal';
import { chatKeyboardBehavior } from '../shared/chatKeyboard';
import { activeChatMediaCacheAccount, captureChatMediaSession } from '../src/lib/chatMediaCache';

export type SharedPhotoGallerySeed = { items: RoomMessage[]; cursor: string | null; hasMore: boolean; photoTotal?: number };

type LibraryState = {
  items: RoomMessage[];
  cursor: string | null;
  hasMore: boolean;
  loading: boolean;
  loaded: boolean;
  error: string;
  failedPage?: 'first' | 'next';
  photoTotal?: number;
};

const emptyLibrary = (): LibraryState => ({
  items: [],
  cursor: null,
  hasMore: true,
  loading: false,
  loaded: false,
  error: '',
});

function normalizeNickname(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

// Built once instead of a fresh Intl formatter per library row.
const TIME_FORMAT = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' });
const DATE_FORMAT = new Intl.DateTimeFormat([], { day: 'numeric', month: 'short', year: 'numeric' });

function dateLabel(at: number): string {
  const date = new Date(at);
  const today = new Date();
  const time = TIME_FORMAT.format(date);
  if (date.toDateString() === today.toDateString()) return `Today ${time}`;
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday ${time}`;
  return `${DATE_FORMAT.format(date)} ${time}`;
}

function sizeLabel(bytes: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function durationLabel(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function LinkPreviewThumb({ roomId, message }: { roomId: string; message: RoomMessage }) {
  const [uri, setUri] = useState<string | null>(null);
  const hasImage = !!message.linkPreview?.hasImage;
  const previewVersion = linkPreviewImageVersion(message.linkPreview);
  useEffect(() => {
    let alive = true;
    setUri(null);
    if (hasImage) {
      void roomLinkPreviewImageUri(roomId, message.id, 'image', previewVersion)
        .then(value => { if (alive) setUri(value); })
        .catch(() => undefined);
    }
    return () => { alive = false; };
  }, [hasImage, message.id, previewVersion, roomId]);
  if (uri) return <FastImage uri={uri} resizeMode="cover" style={{ width: 52, height: 52 }} />;
  return <Link2 size={24} color="#FFFFFF" />;
}

function MediaThumb({ roomId, message, size, onPress }: {
  roomId: string;
  message: RoomMessage;
  size: number;
  onPress: () => void;
}) {
  const dm = dmChatTheme(useColorScheme());
  const messageRef = useRef(message);
  messageRef.current = message;
  const [thumb, setThumb] = useState(() => ({ uri: roomMediaThumbCachedUriSync(roomId, message) ?? null }));
  const [retry, setRetry] = useState(0);
  const mounted = useRef(true);
  const session = useMemo(captureChatMediaSession, []);
  const handled = useRef<typeof thumb | null>(null);
  const shown = useRef(thumb);
  shown.current = thumb;
  const uri = thumb.uri;
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    let live = true;
    const current = messageRef.current;
    const isCurrent = () => live && session();
    if (!isCurrent()) return;
    const saved = roomMediaThumbCachedUriSync(roomId, current) ?? null;
    if (saved) {
      setThumb(value => value.uri === saved ? value : { uri: saved });
      return () => { live = false; };
    }
    setThumb(value => value.uri === null ? value : { uri: null });
    // Processing/failed videos may not have a server thumbnail yet. Do not
    // fill the limited shared download queue with requests that cannot succeed.
    if (current.kind !== 'video' || (current.mediaStatus !== 'processing' && current.mediaStatus !== 'failed')) {
      const load = current.kind === 'video' ? roomVideoThumbDataUri : roomImageThumbDataUri;
      void load(roomId, current.id, current).then(next => {
        if (isCurrent()) setThumb(value => value.uri === next ? value : { uri: next });
      }).catch(() => undefined);
    }
    return () => { live = false; };
  }, [message.id, message.kind, message.mediaStatus, retry, roomId, session]);
  const onImageError = () => {
    // One decode event may be delivered twice. Ignore old views/account
    // sessions, never evict a newly replaced thumb from an old callback.
    if (!mounted.current || !session() || !thumb.uri || shown.current !== thumb || handled.current === thumb) return;
    handled.current = thumb;
    const current = messageRef.current;
    const cached = roomMediaThumbCachedUriSync(roomId, current);
    if (cached && cached !== thumb.uri) { setThumb({ uri: cached }); return; }
    evictCachedRoomThumb(roomId, current);
    setThumb({ uri: null });
    // A corrupt thumbnail should recover while still visible, but a broken
    // media file must not become a perpetual network/decode retry loop.
    if (retry < 1) setRetry(value => value + 1);
  };
  return (
    <FeedbackPressable
      accessibilityLabel={message.kind !== 'video' ? 'Open photo full screen'
        : message.mediaStatus === 'processing' ? 'Video processing'
        : message.mediaStatus === 'failed' ? 'Video failed'
        : 'Open video full screen'}
      onPress={onPress}
      style={{ width: size, height: size, borderRadius: 12, backgroundColor: dm.surfaceStrong, overflow: 'hidden' }}
    >
      {uri ? (
        <FastImage uri={uri} recyclingKey={`${roomId}|${message.id}|${retry}`} resizeMode="cover" style={{ width: size, height: size }} onError={onImageError} />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ImageIcon size={26} color={dm.muted} />
        </View>
      )}
      {message.kind === 'video' && (
        <>
          {message.mediaStatus !== 'processing' && message.mediaStatus !== 'failed' && (
            <View style={{ position: 'absolute', right: 7, top: 7, width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.62)', alignItems: 'center', justifyContent: 'center' }}>
              <Play size={15} color="#FFFFFF" fill="#FFFFFF" />
            </View>
          )}
          <Text style={{ position: 'absolute', left: 7, bottom: 6, color: '#FFFFFF', fontSize: 11, lineHeight: 14, fontWeight: '800', includeFontPadding: true }}>
            {message.mediaStatus === 'processing' ? 'Processing' : message.mediaStatus === 'failed' ? 'Failed' : `${message.formatLabel ? `${message.formatLabel} · ` : ''}${durationLabel(message.durationMs)}`}
          </Text>
        </>
      )}
    </FeedbackPressable>
  );
}

export default function RoomProfile({
  visible,
  room,
  title,
  me,
  avatar,
  onClose,
  onDismiss,
  onSearch,
  onMusic,
  onCustomize,
  onViewAvatar,
  onCopyInvite,
  onOpenImage,
  onNicknameSaved,
  onToast,
  libraryRevision = 0,
  isMessageAvailable = () => true,
}: {
  visible: boolean;
  room: ChatRoom;
  title: string;
  me: string;
  avatar: React.ReactNode;
  onClose: () => void;
  // iOS must finish the native dismissal before another sheet presents.
  onDismiss?: () => void;
  onSearch: () => void;
  onMusic: () => void;
  onCustomize: () => void;
  onViewAvatar?: () => void;
  onCopyInvite: () => void;
  onOpenImage: (message: RoomMessage, seed: SharedPhotoGallerySeed) => void;
  onNicknameSaved: (room: ChatRoom, members: RoomMember[]) => void;
  onToast: (text: string) => void;
  libraryRevision?: number;
  isMessageAvailable?: (messageId: string) => boolean;
}) {
  const scheme = useColorScheme();
  const dm = dmChatTheme(scheme);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<RoomLibraryKind>('media');
  const [library, setLibrary] = useState<Record<RoomLibraryKind, LibraryState>>({
    documents: emptyLibrary(),
    media: emptyLibrary(),
    links: emptyLibrary(),
  });
  const libraryRef = useRef(library);
  const publishLibrary = useCallback((update: (state: Record<RoomLibraryKind, LibraryState>) => Record<RoomLibraryKind, LibraryState>) => {
    const next = update(libraryRef.current);
    // Keep the paging cursor current even if another onEndReached arrives
    // before React commits the state from the previous request.
    libraryRef.current = next;
    setLibrary(next);
  }, []);
  const [showNicknames, setShowNicknames] = useState(false);
  const [nicknameDrafts, setNicknameDrafts] = useState<Record<string, string>>({});
  const [savingNickname, setSavingNickname] = useState('');
  const [openingDocument, setOpeningDocument] = useState('');
  const [videoSelection, setVideoMessage] = useState<RoomMessage | null>(null);
  const isMessageAvailableRef = useRef(isMessageAvailable);
  isMessageAvailableRef.current = isMessageAvailable;
  const messageAvailable = useCallback((message: RoomMessage) => !message.deleted && isMessageAvailableRef.current(message.id), []);
  const videoMessage = videoSelection && messageAvailable(videoSelection) ? videoSelection : null;
  useLayoutEffect(() => {
    if (videoSelection && !videoMessage) setVideoMessage(null);
  }, [videoMessage, videoSelection]);
  const librarySeqRef = useRef<Record<RoomLibraryKind, number>>({ documents: 0, media: 0, links: 0 });
  const libraryInFlightRef = useRef<Record<RoomLibraryKind, number | null>>({ documents: null, media: null, links: null });
  const libraryAbortRef = useRef<Record<RoomLibraryKind, AbortController | null>>({ documents: null, media: null, links: null });
  const mountedRef = useRef(true);
  useLayoutEffect(() => {
    mountedRef.current = true;
    const aborts = libraryAbortRef.current;
    return () => {
      mountedRef.current = false;
      for (const controller of Object.values(aborts)) controller?.abort();
    };
  }, []);
  const ownerRef = useRef(me);
  ownerRef.current = me;
  const roomIdRef = useRef(room.id);
  roomIdRef.current = room.id;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const savingNicknameRef = useRef('');
  const nicknameSaveOperationRef = useRef<object | null>(null);
  const nicknameOpeningSeqRef = useRef(0);
  const nicknameOwnerSessionRef = useRef({ me });
  if (nicknameOwnerSessionRef.current.me !== me) nicknameOwnerSessionRef.current = { me };
  useLayoutEffect(() => {
    nicknameSaveOperationRef.current = null;
    savingNicknameRef.current = '';
    setSavingNickname('');
  }, [me, room.id]);
  useLayoutEffect(() => {
    nicknameOpeningSeqRef.current += 1;
  }, [me, room.id, visible]);
  const openingDocumentRef = useRef('');
  const documentOpenSeqRef = useRef(0);
  const nicknameBaseRef = useRef<Record<string, string>>({});
  const libraryRevisionRef = useRef(libraryRevision);
  const libraryRevisionValueRef = useRef(libraryRevision);
  libraryRevisionValueRef.current = libraryRevision;

  const loadLibrary = useCallback(async (kind: RoomLibraryKind, reset = false, preserve = false, retry = false) => {
    if (!visibleRef.current || !mountedRef.current || ownerRef.current !== me || roomIdRef.current !== room.id) return;
    const current = libraryRef.current[kind];
    if (!reset && (libraryInFlightRef.current[kind] !== null || current.loading || (current.loaded && !current.hasMore) || (!!current.error && !retry))) return;
    const seq = ++librarySeqRef.current[kind];
    libraryAbortRef.current[kind]?.abort();
    const controller = new AbortController();
    libraryAbortRef.current[kind] = controller;
    // FlatList can deliver repeated onEndReached before the loading render commits.
    libraryInFlightRef.current[kind] = seq;
    const targetRoomId = room.id;
    const targetAccount = activeChatMediaCacheAccount();
    const accountCurrent = captureChatMediaSession();
    const isCurrent = () => mountedRef.current && visibleRef.current && accountCurrent() && !controller.signal.aborted
      && ownerRef.current === me && activeChatMediaCacheAccount() === targetAccount
      && roomIdRef.current === targetRoomId && librarySeqRef.current[kind] === seq;
    publishLibrary(state => ({
      ...state,
      [kind]: {
        ...state[kind],
        loading: true,
        error: '',
        failedPage: undefined,
        ...(reset && !preserve ? { items: [], cursor: null, hasMore: true, loaded: false } : {}),
      },
    }));
    try {
      const cursor = reset ? null : current.cursor;
      const result = await roomLibrary(targetRoomId, kind, cursor, { signal: controller.signal });
      if (!isCurrent()) return;
      const nextCursor = advanceRoomLibraryCursor(cursor, result.nextCursor, result.hasMore);
      // Virtualized MediaThumb rows load their own thumbnails. Do not
      // prime original images/videos merely because the library opened.
      publishLibrary(state => {
        const old = reset ? [] : state[kind].items;
        return {
          ...state,
          [kind]: {
            items: mergeRoomLibraryPage(old, result.items, targetRoomId, isMessageAvailableRef.current),
            cursor: nextCursor,
            hasMore: result.hasMore,
            photoTotal: reset ? result.photoTotal : state[kind].photoTotal,
            loading: false,
            loaded: true,
            error: '',
          },
        };
      });
    } catch (error) {
      if (!isCurrent()) return;
      publishLibrary(state => ({
        ...state,
        [kind]: {
          ...state[kind],
          loading: false,
          loaded: true,
          error: error instanceof Error ? error.message : 'Could not load this section.',
          failedPage: reset ? 'first' : 'next',
        },
      }));
    } finally {
      if (libraryInFlightRef.current[kind] === seq) libraryInFlightRef.current[kind] = null;
      if (libraryAbortRef.current[kind] === controller) libraryAbortRef.current[kind] = null;
    }
  }, [me, publishLibrary, room.id]);

  const retryLibrary = useCallback((kind: RoomLibraryKind) => {
    const failed = libraryRef.current[kind];
    // Retrying a later page must not restart at the newest items and throw away
    // every previously loaded page. A refresh failure still retries the head.
    if (!failed.error || libraryInFlightRef.current[kind] !== null) return;
    void loadLibrary(kind, failed.failedPage !== 'next', true, true);
  }, [loadLibrary]);

  // Closing or changing room/account must invalidate every pending library
  // request and nested sheet before the next native modal can paint.
  useLayoutEffect(() => {
    const kinds: RoomLibraryKind[] = ['documents', 'media', 'links'];
    for (const kind of kinds) {
      librarySeqRef.current[kind] += 1;
      libraryInFlightRef.current[kind] = null;
      libraryAbortRef.current[kind]?.abort();
      libraryAbortRef.current[kind] = null;
    }
    documentOpenSeqRef.current += 1;
    openingDocumentRef.current = '';
    setOpeningDocument('');
    setTab('media');
    setShowNicknames(false);
    setVideoMessage(null);
    const empty = { documents: emptyLibrary(), media: emptyLibrary(), links: emptyLibrary() };
    publishLibrary(() => empty);
    if (!visible) return;
    libraryRevisionRef.current = libraryRevisionValueRef.current;
    void loadLibrary('media', true);
  }, [loadLibrary, publishLibrary, room.id, visible]);

  useEffect(() => {
    if (!visible) {
      libraryRevisionRef.current = libraryRevision;
      return;
    }
    if (libraryRevisionRef.current === libraryRevision) return;
    libraryRevisionRef.current = libraryRevision;
    (Object.keys(libraryRef.current) as RoomLibraryKind[]).forEach(kind => {
      const state = libraryRef.current[kind];
      if (state.loaded || state.loading) void loadLibrary(kind, true, true);
    });
  }, [libraryRevision, loadLibrary, visible]);

  const nicknameSeededRoomRef = useRef<string | null>(null);
  const nicknameSeededOwnerRef = useRef(me);
  useEffect(() => {
    if (nicknameSeededOwnerRef.current !== me) {
      nicknameSeededOwnerRef.current = me;
      nicknameSeededRoomRef.current = null;
      nicknameBaseRef.current = {};
    }
    if (!visible) {
      nicknameSeededRoomRef.current = null;
      nicknameBaseRef.current = {};
      return;
    }
    const freshBases = Object.fromEntries(room.members.map(member => [member.userId, normalizeNickname(member.nickname)]));
    if (nicknameSeededRoomRef.current !== room.id) {
      nicknameSeededRoomRef.current = room.id;
      nicknameBaseRef.current = freshBases;
      setNicknameDrafts({ ...freshBases });
      return;
    }
    const previousBases = nicknameBaseRef.current;
    const memberIds = Object.keys(freshBases);
    // Presence changes often replace the roster without changing nicknames.
    // Do not normalize or copy the editor drafts on those updates.
    if (Object.keys(previousBases).length === memberIds.length
      && memberIds.every(id => previousBases[id] === freshBases[id])) return;
    // Always follow the authoritative base, even if a user has an unsaved
    // draft. Otherwise Save compares with an obsolete nickname after a
    // remote edit, and reverting to that old name silently does nothing.
    // Updating outside the state updater keeps the updater replay-safe.
    nicknameBaseRef.current = freshBases;
    setNicknameDrafts(current => Object.fromEntries(memberIds.map(id => {
      const base = previousBases[id];
      const draft = current[id];
      return [id, base === undefined || normalizeNickname(draft) === base
        ? freshBases[id] ?? ''
        : draft ?? ''];
    })));
  }, [me, room.id, room.members, visible]);

  const selectTab = useCallback((next: RoomLibraryKind) => {
    if (next === tab) return;
    void hapticTabSelect();
    setTab(next);
    if (!libraryRef.current[next].loaded && libraryInFlightRef.current[next] === null) void loadLibrary(next, true);
  }, [loadLibrary, tab]);

  const saveNickname = async (member: RoomMember, forcedNickname?: string) => {
    if (savingNicknameRef.current || !mountedRef.current || !visibleRef.current || ownerRef.current !== me || roomIdRef.current !== room.id) return;
    const nickname = normalizeNickname(forcedNickname ?? nicknameDrafts[member.userId]);
    const base = nicknameBaseRef.current[member.userId] ?? normalizeNickname(member.nickname);
    if (nickname === base) {
      setNicknameDrafts(state => ({ ...state, [member.userId]: nickname }));
      return;
    }
    const targetRoomId = room.id;
    const previousDraft = nicknameDrafts[member.userId] ?? '';
    const targetAccount = activeChatMediaCacheAccount();
    const ownerSession = nicknameOwnerSessionRef.current;
    const opening = nicknameOpeningSeqRef.current;
    const operation = {};
    const accountCurrent = () => ownerRef.current === me && activeChatMediaCacheAccount() === targetAccount
      && nicknameOwnerSessionRef.current === ownerSession;
    const uiCurrent = () => mountedRef.current && accountCurrent() && roomIdRef.current === targetRoomId
      && visibleRef.current && nicknameOpeningSeqRef.current === opening && nicknameSaveOperationRef.current === operation;
    nicknameSaveOperationRef.current = operation;
    savingNicknameRef.current = member.userId;
    setSavingNickname(member.userId);
    if (forcedNickname !== undefined) {
      setNicknameDrafts(state => ({ ...state, [member.userId]: nickname }));
    }
    try {
      const result = await setRoomNickname(targetRoomId, member.userId, nickname);
      if (!accountCurrent()) return;
      const saved = normalizeNickname(result.members.find(item => item.userId === member.userId)?.nickname ?? nickname);
      if (uiCurrent()) {
        nicknameBaseRef.current[member.userId] = saved;
        setNicknameDrafts(state => normalizeNickname(state[member.userId]) === nickname
          ? { ...state, [member.userId]: saved }
          : state);
      }
      onNicknameSaved(result.room, result.members);
      if (uiCurrent()) {
        void hapticButtonPress();
        onToast(nickname ? 'Nickname saved' : 'Nickname removed');
      }
    } catch (error) {
      if (uiCurrent()) {
        setNicknameDrafts(state => normalizeNickname(state[member.userId]) === nickname
          ? { ...state, [member.userId]: previousDraft }
          : state);
        if (visibleRef.current) onToast(error instanceof Error ? error.message : 'Nickname could not be saved.');
      }
    } finally {
      if (nicknameSaveOperationRef.current === operation) {
        nicknameSaveOperationRef.current = null;
        savingNicknameRef.current = '';
        if (mountedRef.current) setSavingNickname(current => current === member.userId ? '' : current);
      }
    }
  };

  const openDocument = useCallback(async (message: RoomMessage) => {
    if (!visibleRef.current || !mountedRef.current || openingDocumentRef.current || !messageAvailable(message)) return;
    const targetRoomId = room.id;
    const seq = ++documentOpenSeqRef.current;
    const targetAccount = activeChatMediaCacheAccount();
    openingDocumentRef.current = message.id;
    setOpeningDocument(message.id);
    const isCurrent = () => mountedRef.current && documentOpenSeqRef.current === seq
      && activeChatMediaCacheAccount() === targetAccount && ownerRef.current === me
      && roomIdRef.current === targetRoomId
      && visibleRef.current && messageAvailable(message);
    try {
      const uri = await downloadRoomDocument(targetRoomId, message);
      if (!isCurrent()) return;
      const Sharing = await import('expo-sharing').catch(() => null);
      if (!isCurrent()) return;
      const sharingAvailable = Sharing && typeof Sharing.shareAsync === 'function' && await Sharing.isAvailableAsync().catch(() => false);
      // Even the unsupported-native-sharing fallback may wait across a
      // logout or dismissal; neither branch can present an old document.
      if (!isCurrent()) return;
      if (Sharing && sharingAvailable) {
        await Sharing.shareAsync(uri, {
          mimeType: message.originalMimeType || message.mimeType || 'application/octet-stream',
          dialogTitle: message.fileName || 'Document',
        });
      } else if (Platform.OS === 'ios') {
        await Share.share({ url: uri, title: message.fileName || 'Document' });
      } else {
        onToast('File sharing is unavailable on this phone. Update the app and try again.');
      }
    } catch {
      if (isCurrent()) onToast('Document could not be opened.');
    } finally {
      if (mountedRef.current && documentOpenSeqRef.current === seq) {
        openingDocumentRef.current = '';
        setOpeningDocument('');
      }
    }
  }, [me, messageAvailable, onToast, room.id]);

  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;
  const openVideo = useCallback((message: RoomMessage) => {
    if (!visibleRef.current || !mountedRef.current || roomIdRef.current !== room.id || ownerRef.current !== me || message.deleted || !isMessageAvailableRef.current(message.id)) return;
    // Match the chat bubble: unprocessed or failed video previews cannot
    // be played yet, and opening them only starts a doomed media request.
    if (message.mediaStatus === 'processing' || message.mediaStatus === 'failed') {
      onToastRef.current(message.mediaStatus === 'processing'
        ? 'Preparing video preview. Try again shortly.'
        : 'Video could not be processed. Please send it again.');
      return;
    }
    void hapticButtonPress();
    setVideoMessage(message);
  }, [me, room.id]);

  const current = { ...library[tab], items: visibleRoomLibraryRows(library[tab].items, messageAvailable) };
  const linkEntries = useMemo(() => !visible || tab !== 'links' ? [] : current.items.flatMap(message =>
    roomLibraryLinkEntries(message).map(entry => ({
      key: `${message.id}:${entry.url}`,
      message,
      url: entry.url,
      openUrl: entry.openUrl,
      isPreview: entry.isPreview,
    }))), [current.items, tab, visible]);
  const mediaSize = Math.max(1, Math.floor((width - 32 - 8) / 3));

  const header = useMemo(() => (
    <View style={{ backgroundColor: dm.bg }}>
      <View style={{ height: 52, justifyContent: 'center', paddingHorizontal: 14 }}>
        <FeedbackPressable
          accessibilityLabel="Back to chat"
          onPress={onClose}
          style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: dm.surfaceStrong, borderWidth: StyleSheet.hairlineWidth, borderColor: dm.line }}
        >
          <ChevronLeft size={25} color={dm.text} strokeWidth={2.2} />
        </FeedbackPressable>
      </View>
      <View style={{ alignItems: 'center', paddingHorizontal: 24, paddingTop: 4 }}>
        <FeedbackPressable
          accessibilityLabel="View profile photo"
          disabled={!onViewAvatar}
          onPress={onViewAvatar}
          style={{ width: 104, height: 104, borderRadius: 52, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: dm.surfaceStrong, borderWidth: 0 }}
        >
          {avatar}
        </FeedbackPressable>
        <Text
          numberOfLines={2}
          maxFontSizeMultiplier={1.15}
          style={{ color: dm.text, fontSize: 26, lineHeight: 32, fontWeight: '700', textAlign: 'center', marginTop: 14, includeFontPadding: true }}
        >
          {title}
        </Text>
        <FeedbackPressable
          accessibilityLabel="Copy invite code"
          onPress={onCopyInvite}
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 8, minHeight: 44, paddingHorizontal: 16, borderRadius: 999, backgroundColor: dm.surfaceStrong, borderWidth: StyleSheet.hairlineWidth, borderColor: dm.line }}
        >
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.1}
            style={{ color: dm.text, fontSize: 15, lineHeight: 20, fontWeight: '700', letterSpacing: 1, includeFontPadding: true }}
          >
            {room.inviteCode}
          </Text>
          <Copy size={17} color={dm.text} strokeWidth={2.3} />
        </FeedbackPressable>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 12, marginHorizontal: 16, paddingTop: 18, paddingBottom: 18 }}>
        {[
          { label: 'Search', icon: Search, action: onSearch },
          { label: 'Music party', icon: Music, action: onMusic },
        ].map(item => (
          <FeedbackPressable key={item.label} accessibilityLabel={item.label} onPress={item.action} style={{ flex: 1, minWidth: 0, minHeight: 48, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 20, backgroundColor: dm.surfaceStrong, borderWidth: StyleSheet.hairlineWidth, borderColor: dm.line }}>
            <View style={{ height: 28, alignItems: 'center', justifyContent: 'center' }}>
              <item.icon size={21} color={dm.text} strokeWidth={2.1} />
            </View>
            <Text maxFontSizeMultiplier={1.1} style={{ color: dm.text, fontSize: 14, lineHeight: 18, fontWeight: '600', flexShrink: 1, includeFontPadding: true }}>
              {item.label}
            </Text>
          </FeedbackPressable>
        ))}
      </View>
      <View style={{ marginHorizontal: 16, borderRadius: 18, overflow: 'hidden', backgroundColor: dm.surfaceStrong, borderWidth: StyleSheet.hairlineWidth, borderColor: dm.line }}>
        <FeedbackPressable accessibilityLabel="Customize" onPress={onCustomize} style={{ minHeight: 59, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: dm.line }}>
          <Palette size={23} color={dm.text} strokeWidth={2.1} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text maxFontSizeMultiplier={1.15} style={{ color: dm.text, fontSize: 16, lineHeight: 21, fontWeight: '700', includeFontPadding: true }}>Customize</Text>
            <Text maxFontSizeMultiplier={1.15} style={{ color: dm.muted, fontSize: 13, lineHeight: 18, includeFontPadding: true }}>Theme and font</Text>
          </View>
          <ChevronRight size={21} color={dm.muted} />
        </FeedbackPressable>
        <FeedbackPressable accessibilityLabel="Nicknames" onPress={() => setShowNicknames(true)} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16 }}>
          <UserRound size={23} color={dm.text} strokeWidth={2.1} />
          <Text maxFontSizeMultiplier={1.15} style={{ flex: 1, color: dm.text, fontSize: 16, lineHeight: 21, fontWeight: '700', includeFontPadding: true }}>Nicknames</Text>
          <ChevronRight size={21} color={dm.muted} />
        </FeedbackPressable>
      </View>
      <View style={{ flexDirection: 'row', backgroundColor: dm.surfaceStrong, borderWidth: StyleSheet.hairlineWidth, borderColor: dm.line, borderRadius: 999, padding: 3, marginHorizontal: 16, marginVertical: 17 }}>
        {CHAT_PROFILE_TABS.map(item => {
          const selected = tab === item.id;
          return (
            <FeedbackPressable
              key={item.id}
              accessibilityRole="tab"
              accessibilityLabel={item.label}
              accessibilityState={{ selected }}
              onPress={() => selectTab(item.id)}
              style={{
                flex: 1,
                minHeight: 44,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 999,
                backgroundColor: selected ? dm.accent : 'transparent',
                paddingHorizontal: 4,
              }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
                maxFontSizeMultiplier={1.05}
                style={{ color: selected ? dm.accentText : dm.text, fontSize: 13, lineHeight: 16, fontWeight: selected ? '800' : '600', includeFontPadding: true }}
              >
                {item.label}
              </Text>
            </FeedbackPressable>
          );
        })}
      </View>
    </View>
  ), [avatar, dm, onClose, onCopyInvite, onCustomize, onMusic, onSearch, onViewAvatar, room.inviteCode, selectTab, tab, title]);

  const empty = (
    <View style={{ alignItems: 'center', paddingHorizontal: 32, paddingVertical: 54, gap: 8 }}>
      {current.loading && !current.items.length ? (
        <ActivityIndicator color={dm.accent} />
      ) : current.error ? (
        <>
          <Text style={{ color: dm.text, fontSize: 16, lineHeight: 21, fontWeight: '800', textAlign: 'center', includeFontPadding: true }}>Could not load</Text>
          <Text style={{ color: dm.muted, fontSize: 13, lineHeight: 18, textAlign: 'center', includeFontPadding: true }}>{current.error}</Text>
          <FeedbackPressable accessibilityLabel="Try again" onPress={() => retryLibrary(tab)} style={{ marginTop: 8, borderRadius: 999, backgroundColor: dm.accent, paddingHorizontal: 20, paddingVertical: 11 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 14, lineHeight: 18, fontWeight: '800', includeFontPadding: true }}>Try again</Text>
          </FeedbackPressable>
        </>
      ) : (
        <EmptyState title={tab === 'documents' ? 'No documents yet' : tab === 'media' ? 'No images or videos yet' : 'No links yet'} message={tab === 'documents' ? 'Documents shared in this chat will appear here.' : tab === 'media' ? 'Images and videos shared in this chat will appear here.' : 'Links shared in this chat will appear here.'} />
      )}
    </View>
  );

  const footer = current.items.length ? (
    <View style={{ alignItems: 'center', paddingVertical: 22, gap: 8 }}>
      {current.loading ? <ActivityIndicator color={dm.accent} /> : current.error ? (
        <>
          <Text style={{ color: dm.muted, fontSize: 12, lineHeight: 16, textAlign: 'center', includeFontPadding: true }}>{current.error}</Text>
          <FeedbackPressable accessibilityLabel="Try again" onPress={() => retryLibrary(tab)} style={{ borderRadius: 999, backgroundColor: dm.accent, paddingHorizontal: 20, paddingVertical: 11 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 14, lineHeight: 18, fontWeight: '800', includeFontPadding: true }}>Try again</Text>
          </FeedbackPressable>
        </>
      ) : (
        <Text style={{ color: dm.muted, fontSize: 12, lineHeight: 16, includeFontPadding: true }}>
          {current.hasMore ? 'Scroll for more' : 'You are all caught up'}
        </Text>
      )}
    </View>
  ) : null;

  const renderDocument = useCallback(({ item }: { item: RoomMessage }) => {
    const extension = (item.formatLabel || item.fileName?.split('.').pop() || 'FILE').slice(0, 8).toUpperCase();
    const size = sizeLabel(item.originalBytes || item.bytes);
    return (
      <FeedbackPressable
        accessibilityLabel={`Open document ${item.fileName || 'Document'}`}
        accessibilityState={{ disabled: !!openingDocument, busy: openingDocument === item.id }}
        disabled={!!openingDocument}
        onPress={() => void openDocument(item)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: dm.line, opacity: openingDocument && openingDocument !== item.id ? 0.45 : 1 }}
      >
        <View style={{ width: 52, height: 58, borderRadius: 12, backgroundColor: '#7C3AED', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
          <FileText size={22} color="#FFFFFF" />
          <Text numberOfLines={1} style={{ color: '#FFFFFF', fontSize: 9, lineHeight: 11, fontWeight: '900', includeFontPadding: true }}>{extension}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={2} style={{ color: dm.text, fontSize: 15, lineHeight: 20, fontWeight: '700', includeFontPadding: true }}>{item.fileName || 'Document'}</Text>
          <Text numberOfLines={1} style={{ color: dm.muted, fontSize: 12, lineHeight: 16, marginTop: 3, includeFontPadding: true }}>
            {item.senderName}{size ? ` · ${size}` : ''} · Safe preview · Download · {dateLabel(item.createdAt)}
          </Text>
        </View>
        {openingDocument === item.id ? <ActivityIndicator color={dm.accent} /> : <Download size={21} color={dm.accent} />}
      </FeedbackPressable>
    );
  }, [dm, openDocument, openingDocument]);

  const renderLink = useCallback(({ item }: { item: { key: string; message: RoomMessage; url: string; openUrl: string; isPreview: boolean } }) => {
    const preview = item.isPreview ? item.message.linkPreview : undefined;
    let host = preview?.host || '';
    if (!host) {
      try { host = new URL(item.url).hostname.replace(/^www\./, ''); } catch { host = item.url; }
    }
    return (
      <FeedbackPressable
        accessibilityLabel={`Open link ${host}`}
        onPress={() => { if (visibleRef.current && mountedRef.current && roomIdRef.current === room.id && ownerRef.current === me && messageAvailable(item.message)) void Linking.openURL(item.openUrl).catch(() => onToast('Link could not be opened.')); }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: dm.line }}
      >
        <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: '#0EA5E9', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          {item.isPreview ? <LinkPreviewThumb roomId={room.id} message={item.message} /> : <Link2 size={24} color="#FFFFFF" />}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: dm.accent, fontSize: 12, lineHeight: 16, fontWeight: '800', includeFontPadding: true }}>{host}</Text>
          <Text numberOfLines={2} style={{ color: dm.text, fontSize: 15, lineHeight: 20, fontWeight: '700', marginTop: 1, includeFontPadding: true }}>
            {preview?.title || item.url}
          </Text>
          {!!preview?.description && (
            <Text numberOfLines={2} style={{ color: dm.muted, fontSize: 12, lineHeight: 16, marginTop: 2, includeFontPadding: true }}>{preview.description}</Text>
          )}
          <Text numberOfLines={1} style={{ color: dm.muted, fontSize: 12, lineHeight: 16, marginTop: 3, includeFontPadding: true }}>
            {item.message.senderName} · {dateLabel(item.message.createdAt)}
          </Text>
        </View>
        <ChevronRight size={20} color={dm.muted} />
      </FeedbackPressable>
    );
  }, [dm, me, messageAvailable, onToast, room.id]);

  const mediaColumnWrapperStyle = useMemo(() => ({ gap: 4, paddingHorizontal: 16 }), []);
  const mediaContentStyle = useMemo(() => ({ paddingBottom: insets.bottom + 18, gap: 4 }), [insets.bottom]);
  const listContentStyle = useMemo(() => ({ paddingBottom: insets.bottom + 18 }), [insets.bottom]);
  const renderMediaItem = useCallback(({ item }: { item: RoomMessage }) => (
    <MediaThumb
      key={`${me}|${room.id}|${item.id}|${item.kind}`}
      roomId={room.id}
      message={item}
      size={mediaSize}
      onPress={() => {
        if (!visibleRef.current || !mountedRef.current || roomIdRef.current !== room.id || ownerRef.current !== me || item.deleted || !isMessageAvailableRef.current(item.id)) return;
        if (item.kind === 'video') openVideo(item);
        else {
          const page = libraryRef.current.media;
          onOpenImage(item, { items: page.items, cursor: page.cursor, hasMore: page.hasMore, photoTotal: page.photoTotal });
        }
      }}
    />
  ), [me, mediaSize, onOpenImage, openVideo, room.id]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} onDismiss={Platform.OS === 'ios' ? onDismiss : undefined} presentationStyle="fullScreen">
      {visible && <View style={{ flex: 1, backgroundColor: dm.bg, paddingTop: insets.top }}>
        {tab === 'media' ? (
          <FlatList
            key="media"
            data={current.items}
            keyExtractor={item => item.id}
            numColumns={3}
            columnWrapperStyle={mediaColumnWrapperStyle}
            contentContainerStyle={mediaContentStyle}
            ListHeaderComponent={header}
            ListEmptyComponent={empty}
            ListFooterComponent={footer}
            onEndReached={() => void loadLibrary('media')}
            onEndReachedThreshold={0.45}
            initialNumToRender={18}
            maxToRenderPerBatch={8}
            windowSize={5}
            removeClippedSubviews={false}
            renderItem={renderMediaItem}
          />
        ) : tab === 'documents' ? (
          <FlatList
            key="documents"
            data={current.items}
            keyExtractor={item => item.id}
            contentContainerStyle={listContentStyle}
            ListHeaderComponent={header}
            ListEmptyComponent={empty}
            ListFooterComponent={footer}
            onEndReached={() => void loadLibrary('documents')}
            onEndReachedThreshold={0.45}
            initialNumToRender={14}
            maxToRenderPerBatch={8}
            windowSize={5}
            removeClippedSubviews={false}
            renderItem={renderDocument}
          />
        ) : (
          <FlatList
            key="links"
            data={linkEntries}
            keyExtractor={item => item.key}
            contentContainerStyle={listContentStyle}
            ListHeaderComponent={header}
            ListEmptyComponent={empty}
            ListFooterComponent={footer}
            onEndReached={() => void loadLibrary('links')}
            onEndReachedThreshold={0.45}
            initialNumToRender={14}
            maxToRenderPerBatch={8}
            windowSize={5}
            removeClippedSubviews={false}
            renderItem={renderLink}
          />
        )}
      </View>}

      <Modal visible={visible && showNicknames} animationType="slide" onRequestClose={() => setShowNicknames(false)} presentationStyle="fullScreen">
        <KeyboardAvoidingView
          behavior={chatKeyboardBehavior(Platform.OS)}
          style={{ flex: 1, backgroundColor: dm.bg, paddingTop: insets.top }}
        >
          <View style={{ height: 58, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14 }}>
            <FeedbackPressable accessibilityLabel="Back to profile" onPress={() => setShowNicknames(false)} style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: dm.surfaceStrong, alignItems: 'center', justifyContent: 'center' }}>
              <ChevronLeft size={28} color={dm.text} strokeWidth={2.2} />
            </FeedbackPressable>
            <Text maxFontSizeMultiplier={1.15} style={{ color: dm.text, fontSize: 21, lineHeight: 27, fontWeight: '800', includeFontPadding: true }}>Nicknames</Text>
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 8, paddingBottom: insets.bottom + 28 }} keyboardShouldPersistTaps="handled">
            {room.members.map(member => {
              const draft = nicknameDrafts[member.userId] ?? '';
              const changed = normalizeNickname(draft) !== (nicknameBaseRef.current[member.userId] ?? normalizeNickname(member.nickname));
              return (
                <View key={member.userId} style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: dm.line }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <ProfileAvatar name={memberDisplayName(member)} userId={member.userId} avatarRef={member.avatarId} size={44} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={{ color: dm.text, fontSize: 16, lineHeight: 21, fontWeight: '800', includeFontPadding: true }}>
                        {memberDisplayName(member)}{member.userId === me ? ' (You)' : ''}
                      </Text>
                      <Text numberOfLines={1} style={{ color: dm.muted, fontSize: 12, lineHeight: 16, includeFontPadding: true }}>{member.displayName}</Text>
                    </View>
                    {!!member.online && <View accessibilityLabel="Active now" style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: dm.online }} />}
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 11 }}>
                    <TextInput
                      accessibilityLabel={`Nickname for ${member.displayName}`}
                      value={draft}
                      onChangeText={value => setNicknameDrafts(state => ({ ...state, [member.userId]: value.slice(0, 40) }))}
                      placeholder="Add nickname"
                      placeholderTextColor={dm.muted}
                      maxLength={40}
                      returnKeyType="done"
                      onSubmitEditing={() => void saveNickname(member)}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        minHeight: 48,
                        borderRadius: 16,
                        backgroundColor: dm.surfaceStrong,
                        color: dm.text,
                        paddingHorizontal: 15,
                        paddingVertical: Platform.OS === 'android' ? 9 : 13,
                        fontSize: 15,
                        lineHeight: 20,
                        includeFontPadding: true,
                        textAlignVertical: 'center',
                      }}
                    />
                    <FeedbackPressable
                      accessibilityLabel={`Save nickname for ${member.displayName}`}
                      disabled={!changed || !!savingNickname}
                      onPress={() => void saveNickname(member)}
                      style={{
                        minWidth: 74,
                        minHeight: 48,
                        borderRadius: 999,
                        backgroundColor: changed ? dm.accent : dm.surfaceStrong,
                        alignItems: 'center',
                        justifyContent: 'center',
                        paddingHorizontal: 15,
                        opacity: savingNickname && savingNickname !== member.userId ? 0.45 : 1,
                      }}
                    >
                      {savingNickname === member.userId ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                          <Check size={16} color={changed ? '#FFFFFF' : dm.muted} strokeWidth={2.6} />
                          <Text style={{ color: changed ? '#FFFFFF' : dm.muted, fontSize: 14, lineHeight: 18, fontWeight: '800', includeFontPadding: true }}>Save</Text>
                        </View>
                      )}
                    </FeedbackPressable>
                  </View>
                  {!!member.nickname && (
                    <FeedbackPressable
                      accessibilityLabel={`Remove nickname for ${member.displayName}`}
                      disabled={!!savingNickname}
                      onPress={() => void saveNickname(member, '')}
                      style={{ alignSelf: 'flex-start', marginTop: 9, paddingVertical: 4 }}
                    >
                      <Text style={{ color: dm.danger, fontSize: 13, lineHeight: 17, fontWeight: '800', includeFontPadding: true }}>Remove nickname</Text>
                    </FeedbackPressable>
                  )}
                </View>
              );
            })}
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      <RoomVideoModal
        roomId={room.id}
        message={visible ? videoMessage : null}
        onClose={() => setVideoMessage(null)}
        onSaved={() => onToast('Saved to Gallery')}
      />
    </Modal>
  );
}
