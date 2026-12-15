import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  Text,
  TextInput,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  Music,
  Palette,
  Play,
  Search,
  UserRound,
  X,
} from 'lucide-react-native';
import { dmChatTheme } from '../shared/chatContrast';
import { CHAT_PROFILE_TABS, extractRoomLinks, memberDisplayName, type RoomLibraryKind } from '../shared/chatProfile';
import {
  downloadRoomDocument,
  roomImageThumbDataUri,
  roomLibrary,
  roomVideoSource,
  roomVideoThumbDataUri,
  setRoomNickname,
  type ChatRoom,
  type RoomMember,
  type RoomMessage,
} from '../src/lib/roomChat';
import { hapticButtonPress, hapticTabSelect } from '../src/utils/haptics';
import ProfileAvatar from './ProfileAvatar';

type LibraryState = {
  items: RoomMessage[];
  cursor: string | null;
  hasMore: boolean;
  loading: boolean;
  loaded: boolean;
  error: string;
};

const emptyLibrary = (): LibraryState => ({
  items: [],
  cursor: null,
  hasMore: true,
  loading: false,
  loaded: false,
  error: '',
});

const thumbCache = new Map<string, string>();

function dateLabel(at: number): string {
  const date = new Date(at);
  const today = new Date();
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === today.toDateString()) return `Today ${time}`;
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday ${time}`;
  return `${date.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })} ${time}`;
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

function MediaThumb({ roomId, message, size, onPress }: {
  roomId: string;
  message: RoomMessage;
  size: number;
  onPress: () => void;
}) {
  const dm = dmChatTheme(useColorScheme());
  const key = `${roomId}:${message.id}`;
  const [uri, setUri] = useState<string | null>(() => thumbCache.get(key) ?? null);
  useEffect(() => {
    let live = true;
    if (uri) return () => { live = false; };
    const load = message.kind === 'video' ? roomVideoThumbDataUri : roomImageThumbDataUri;
    void load(roomId, message.id)
      .then(next => {
        thumbCache.set(key, next);
        if (live) setUri(next);
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [key, message.id, message.kind, roomId, uri]);
  return (
    <Pressable
      accessibilityLabel={message.kind === 'video' ? 'Open video full screen' : 'Open photo full screen'}
      onPress={onPress}
      style={{ width: size, height: size, backgroundColor: dm.surfaceStrong, overflow: 'hidden' }}
    >
      {uri ? (
        <Image source={{ uri }} resizeMode="cover" style={{ width: size, height: size }} />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ImageIcon size={26} color={dm.muted} />
        </View>
      )}
      {message.kind === 'video' && (
        <>
          <View style={{ position: 'absolute', right: 7, top: 7, width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.62)', alignItems: 'center', justifyContent: 'center' }}>
            <Play size={15} color="#FFFFFF" fill="#FFFFFF" />
          </View>
          <Text style={{ position: 'absolute', left: 7, bottom: 6, color: '#FFFFFF', fontSize: 11, lineHeight: 14, fontWeight: '800', includeFontPadding: true }}>
            {message.mediaStatus === 'processing' ? 'Processing' : durationLabel(message.durationMs)}
          </Text>
        </>
      )}
    </Pressable>
  );
}

export default function RoomProfile({
  visible,
  room,
  title,
  me,
  avatar,
  onClose,
  onSearch,
  onMusic,
  onCustomize,
  onChangeIcon,
  onCopyInvite,
  onOpenImage,
  onNicknameSaved,
  onToast,
}: {
  visible: boolean;
  room: ChatRoom;
  title: string;
  me: string;
  avatar: React.ReactNode;
  onClose: () => void;
  onSearch: () => void;
  onMusic: () => void;
  onCustomize: () => void;
  onChangeIcon: () => void;
  onCopyInvite: () => void;
  onOpenImage: (message: RoomMessage) => void;
  onNicknameSaved: (room: ChatRoom, members: RoomMember[]) => void;
  onToast: (text: string) => void;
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
  libraryRef.current = library;
  const [showNicknames, setShowNicknames] = useState(false);
  const [nicknameDrafts, setNicknameDrafts] = useState<Record<string, string>>({});
  const [savingNickname, setSavingNickname] = useState('');
  const [openingDocument, setOpeningDocument] = useState('');
  const [videoMessage, setVideoMessage] = useState<RoomMessage | null>(null);
  const [videoSource, setVideoSource] = useState<{ uri: string; headers: Record<string, string> } | null>(null);
  const [videoModule, setVideoModule] = useState<typeof import('expo-video') | null>(null);

  const loadLibrary = useCallback(async (kind: RoomLibraryKind, reset = false) => {
    const current = libraryRef.current[kind];
    if (current.loading || (!reset && current.loaded && !current.hasMore)) return;
    setLibrary(state => ({
      ...state,
      [kind]: { ...state[kind], loading: true, error: '', ...(reset ? { items: [], cursor: null, hasMore: true, loaded: false } : {}) },
    }));
    try {
      const result = await roomLibrary(room.id, kind, reset ? null : current.cursor);
      setLibrary(state => {
        const old = reset ? [] : state[kind].items;
        const known = new Set(old.map(item => item.id));
        return {
          ...state,
          [kind]: {
            items: [...old, ...result.items.filter(item => !known.has(item.id))],
            cursor: result.nextCursor,
            hasMore: result.hasMore,
            loading: false,
            loaded: true,
            error: '',
          },
        };
      });
    } catch (error) {
      setLibrary(state => ({
        ...state,
        [kind]: {
          ...state[kind],
          loading: false,
          loaded: true,
          error: error instanceof Error ? error.message : 'Could not load this section.',
        },
      }));
    }
  }, [room.id]);

  useEffect(() => {
    if (!visible) return;
    setTab('media');
    setLibrary({ documents: emptyLibrary(), media: emptyLibrary(), links: emptyLibrary() });
    libraryRef.current = { documents: emptyLibrary(), media: emptyLibrary(), links: emptyLibrary() };
    void loadLibrary('media', true);
  }, [loadLibrary, room.id, visible]);

  useEffect(() => {
    if (!visible) return;
    setNicknameDrafts(Object.fromEntries(room.members.map(member => [member.userId, member.nickname ?? ''])));
  }, [room.members, visible]);

  const selectTab = (next: RoomLibraryKind) => {
    if (next === tab) return;
    void hapticTabSelect();
    setTab(next);
    if (!libraryRef.current[next].loaded) void loadLibrary(next, true);
  };

  const saveNickname = async (member: RoomMember) => {
    if (savingNickname) return;
    setSavingNickname(member.userId);
    try {
      const nickname = (nicknameDrafts[member.userId] ?? '').replace(/\s+/g, ' ').trim();
      const result = await setRoomNickname(room.id, member.userId, nickname);
      onNicknameSaved(result.room, result.members);
      void hapticButtonPress();
      onToast(nickname ? 'Nickname saved' : 'Nickname removed');
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Nickname could not be saved.');
    } finally {
      setSavingNickname('');
    }
  };

  const openDocument = async (message: RoomMessage) => {
    if (openingDocument) return;
    setOpeningDocument(message.id);
    try {
      const uri = await downloadRoomDocument(room.id, message);
      const Sharing = await import('expo-sharing').catch(() => null);
      if (Sharing && await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: message.mimeType || 'application/octet-stream',
          dialogTitle: message.fileName || 'Document',
        });
      } else {
        await Share.share({ url: uri, title: message.fileName || 'Document' });
      }
    } catch {
      onToast('Document could not be opened.');
    } finally {
      setOpeningDocument('');
    }
  };

  const openVideo = async (message: RoomMessage) => {
    setVideoMessage(message);
    setVideoSource(null);
    try {
      const [mod, source] = await Promise.all([import('expo-video'), roomVideoSource(room.id, message.id)]);
      setVideoModule(mod);
      setVideoSource(source);
    } catch {
      onToast('Video could not be opened.');
      setVideoMessage(null);
    }
  };

  const current = library[tab];
  const linkEntries = useMemo(() => current.items.flatMap(message => {
    const urls = message.linkPreview?.url ? [message.linkPreview.url] : extractRoomLinks(message.text);
    return urls.map(url => ({ key: `${message.id}:${url}`, message, url }));
  }), [current.items]);
  const mediaSize = Math.floor((width - 4) / 3);

  const header = (
    <View style={{ backgroundColor: dm.bg }}>
      <View style={{ height: 52, justifyContent: 'center', paddingHorizontal: 14 }}>
        <Pressable
          accessibilityLabel="Back to chat"
          onPress={onClose}
          style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: dm.surfaceStrong }}
        >
          <ChevronLeft size={30} color={dm.text} strokeWidth={2.2} />
        </Pressable>
      </View>
      <View style={{ alignItems: 'center', paddingHorizontal: 24, paddingTop: 4 }}>
        <Pressable
          accessibilityLabel="Change group icon"
          onPress={onChangeIcon}
          style={{ width: 104, height: 104, borderRadius: 52, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: dm.surfaceStrong, borderWidth: 3, borderColor: '#FF8A3D' }}
        >
          {avatar}
        </Pressable>
        <Text
          numberOfLines={2}
          maxFontSizeMultiplier={1.15}
          style={{ color: dm.text, fontSize: 25, lineHeight: 31, fontWeight: '800', textAlign: 'center', marginTop: 14, includeFontPadding: true }}
        >
          {title}
        </Text>
        <Pressable
          accessibilityLabel="Copy invite code"
          onPress={onCopyInvite}
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 5, minHeight: 28 }}
        >
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.1}
            style={{ color: dm.accent, fontSize: 16, lineHeight: 21, fontWeight: '800', letterSpacing: 3, includeFontPadding: true }}
          >
            {room.inviteCode}
          </Text>
          <Copy size={16} color={dm.accent} strokeWidth={2.3} />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 70, paddingTop: 22, paddingBottom: 18 }}>
        {[
          { label: 'Search', icon: Search, action: onSearch },
          { label: 'Music party', icon: Music, action: onMusic },
        ].map(item => (
          <Pressable key={item.label} accessibilityLabel={item.label} onPress={item.action} style={{ alignItems: 'center', width: 82 }}>
            <View style={{ height: 36, alignItems: 'center', justifyContent: 'center' }}>
              <item.icon size={31} color={dm.text} strokeWidth={2.1} />
            </View>
            <Text maxFontSizeMultiplier={1.1} style={{ color: dm.text, fontSize: 14, lineHeight: 18, fontWeight: '600', marginTop: 5, includeFontPadding: true }}>
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>
      <View>
        <Pressable accessibilityLabel="Customize" onPress={onCustomize} style={{ minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20 }}>
          <Palette size={27} color="#F59E0B" strokeWidth={2.1} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text maxFontSizeMultiplier={1.15} style={{ color: dm.text, fontSize: 16, lineHeight: 21, fontWeight: '700', includeFontPadding: true }}>Customize</Text>
            <Text maxFontSizeMultiplier={1.15} style={{ color: dm.muted, fontSize: 13, lineHeight: 18, includeFontPadding: true }}>Theme and font</Text>
          </View>
          <ChevronRight size={21} color={dm.muted} />
        </Pressable>
        <Pressable accessibilityLabel="Nicknames" onPress={() => setShowNicknames(true)} style={{ minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20 }}>
          <UserRound size={27} color="#8B5CF6" strokeWidth={2.1} />
          <Text maxFontSizeMultiplier={1.15} style={{ flex: 1, color: dm.text, fontSize: 16, lineHeight: 21, fontWeight: '700', includeFontPadding: true }}>Nicknames</Text>
          <ChevronRight size={21} color={dm.muted} />
        </Pressable>
        <Pressable accessibilityLabel="Change group icon" onPress={onChangeIcon} style={{ minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20 }}>
          <ImageIcon size={27} color="#22C55E" strokeWidth={2.1} />
          <Text maxFontSizeMultiplier={1.15} style={{ flex: 1, color: dm.text, fontSize: 16, lineHeight: 21, fontWeight: '700', includeFontPadding: true }}>Change group icon</Text>
          <ChevronRight size={21} color={dm.muted} />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: dm.line, marginTop: 10 }}>
        {CHAT_PROFILE_TABS.map(item => {
          const selected = tab === item.id;
          const Icon = item.id === 'documents' ? FileText : item.id === 'media' ? LayoutGrid : Link2;
          return (
            <Pressable
              key={item.id}
              accessibilityLabel={item.label}
              accessibilityState={{ selected }}
              onPress={() => selectTab(item.id)}
              style={{
                flex: 1,
                minHeight: 58,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 3,
                borderBottomWidth: 3,
                borderBottomColor: selected ? '#FF7A1A' : 'transparent',
                paddingHorizontal: 4,
              }}
            >
              <Icon size={21} color={selected ? '#FF7A1A' : dm.muted} strokeWidth={2.2} />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
                maxFontSizeMultiplier={1.05}
                style={{ color: selected ? '#FF7A1A' : dm.muted, fontSize: 12.5, lineHeight: 16, fontWeight: selected ? '800' : '600', includeFontPadding: true }}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  const empty = (
    <View style={{ alignItems: 'center', paddingHorizontal: 32, paddingVertical: 54, gap: 8 }}>
      {current.loading && !current.items.length ? (
        <ActivityIndicator color="#F97316" />
      ) : current.error ? (
        <>
          <Text style={{ color: dm.text, fontSize: 16, lineHeight: 21, fontWeight: '800', textAlign: 'center', includeFontPadding: true }}>Could not load</Text>
          <Text style={{ color: dm.muted, fontSize: 13, lineHeight: 18, textAlign: 'center', includeFontPadding: true }}>{current.error}</Text>
          <Pressable accessibilityLabel="Try again" onPress={() => void loadLibrary(tab, true)} style={{ marginTop: 8, borderRadius: 999, backgroundColor: dm.accent, paddingHorizontal: 20, paddingVertical: 11 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 14, lineHeight: 18, fontWeight: '800', includeFontPadding: true }}>Try again</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={{ color: dm.text, fontSize: 16, lineHeight: 21, fontWeight: '800', textAlign: 'center', includeFontPadding: true }}>
            {tab === 'documents' ? 'No documents yet' : tab === 'media' ? 'No images or videos yet' : 'No links yet'}
          </Text>
          <Text style={{ color: dm.muted, fontSize: 13, lineHeight: 18, textAlign: 'center', includeFontPadding: true }}>
            {tab === 'documents' ? 'Documents shared in this chat will appear here.' : tab === 'media' ? 'Images and videos shared in this chat will appear here.' : 'Links shared in this chat will appear here.'}
          </Text>
        </>
      )}
    </View>
  );

  const footer = current.items.length ? (
    <View style={{ alignItems: 'center', paddingVertical: 22 }}>
      {current.loading ? <ActivityIndicator color="#F97316" /> : (
        <Text style={{ color: dm.muted, fontSize: 12, lineHeight: 16, includeFontPadding: true }}>
          {current.hasMore ? 'Scroll for more' : 'You are all caught up'}
        </Text>
      )}
    </View>
  ) : null;

  const renderDocument = ({ item }: { item: RoomMessage }) => {
    const extension = (item.fileName?.split('.').pop() || 'FILE').slice(0, 5).toUpperCase();
    return (
      <Pressable
        accessibilityLabel={`Open document ${item.fileName || 'Document'}`}
        onPress={() => void openDocument(item)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: dm.line }}
      >
        <View style={{ width: 52, height: 58, borderRadius: 12, backgroundColor: '#7C3AED', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
          <FileText size={22} color="#FFFFFF" />
          <Text numberOfLines={1} style={{ color: '#FFFFFF', fontSize: 9, lineHeight: 11, fontWeight: '900', includeFontPadding: true }}>{extension}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={2} style={{ color: dm.text, fontSize: 15, lineHeight: 20, fontWeight: '700', includeFontPadding: true }}>{item.fileName || 'Document'}</Text>
          <Text numberOfLines={1} style={{ color: dm.muted, fontSize: 12, lineHeight: 16, marginTop: 3, includeFontPadding: true }}>
            {item.senderName}{sizeLabel(item.bytes) ? ` · ${sizeLabel(item.bytes)}` : ''} · {dateLabel(item.createdAt)}
          </Text>
        </View>
        {openingDocument === item.id ? <ActivityIndicator color="#F97316" /> : <Download size={21} color="#F97316" />}
      </Pressable>
    );
  };

  const renderLink = ({ item }: { item: { key: string; message: RoomMessage; url: string } }) => {
    const preview = item.message.linkPreview;
    let host = preview?.host || '';
    if (!host) {
      try { host = new URL(item.url).hostname.replace(/^www\./, ''); } catch { host = item.url; }
    }
    return (
      <Pressable
        accessibilityLabel={`Open link ${host}`}
        onPress={() => void Linking.openURL(item.url).catch(() => onToast('Link could not be opened.'))}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: dm.line }}
      >
        <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: '#0EA5E9', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          {preview?.imageUrl ? (
            <Image source={{ uri: preview.imageUrl }} resizeMode="cover" style={{ width: 52, height: 52 }} />
          ) : (
            <Link2 size={24} color="#FFFFFF" />
          )}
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
      </Pressable>
    );
  };

  const VideoPlayer = () => {
    if (!videoModule || !videoSource) return <ActivityIndicator color="#FFFFFF" />;
    const { VideoView, useVideoPlayer } = videoModule;
    const Player = () => {
      const player = useVideoPlayer(videoSource, instance => { instance.play(); });
      return <VideoView player={player} style={{ width: '100%', height: '100%' }} contentFit="contain" nativeControls />;
    };
    return <Player />;
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="fullScreen">
      <View style={{ flex: 1, backgroundColor: dm.bg, paddingTop: insets.top }}>
        {tab === 'media' ? (
          <FlatList
            key="media"
            data={current.items}
            keyExtractor={item => item.id}
            numColumns={3}
            columnWrapperStyle={{ gap: 2 }}
            contentContainerStyle={{ paddingBottom: insets.bottom + 18, gap: 2 }}
            ListHeaderComponent={header}
            ListEmptyComponent={empty}
            ListFooterComponent={footer}
            onEndReached={() => void loadLibrary('media')}
            onEndReachedThreshold={0.45}
            initialNumToRender={18}
            maxToRenderPerBatch={12}
            windowSize={7}
            removeClippedSubviews={Platform.OS === 'android'}
            renderItem={({ item }) => (
              <MediaThumb
                roomId={room.id}
                message={item}
                size={mediaSize}
                onPress={() => item.kind === 'video' ? void openVideo(item) : onOpenImage(item)}
              />
            )}
          />
        ) : tab === 'documents' ? (
          <FlatList
            key="documents"
            data={current.items}
            keyExtractor={item => item.id}
            contentContainerStyle={{ paddingBottom: insets.bottom + 18 }}
            ListHeaderComponent={header}
            ListEmptyComponent={empty}
            ListFooterComponent={footer}
            onEndReached={() => void loadLibrary('documents')}
            onEndReachedThreshold={0.45}
            initialNumToRender={14}
            maxToRenderPerBatch={10}
            windowSize={7}
            removeClippedSubviews={Platform.OS === 'android'}
            renderItem={renderDocument}
          />
        ) : (
          <FlatList
            key="links"
            data={linkEntries}
            keyExtractor={item => item.key}
            contentContainerStyle={{ paddingBottom: insets.bottom + 18 }}
            ListHeaderComponent={header}
            ListEmptyComponent={empty}
            ListFooterComponent={footer}
            onEndReached={() => void loadLibrary('links')}
            onEndReachedThreshold={0.45}
            initialNumToRender={14}
            maxToRenderPerBatch={10}
            windowSize={7}
            removeClippedSubviews={Platform.OS === 'android'}
            renderItem={renderLink}
          />
        )}
      </View>

      <Modal visible={showNicknames} animationType="slide" onRequestClose={() => setShowNicknames(false)} presentationStyle="fullScreen">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1, backgroundColor: dm.bg, paddingTop: insets.top }}
        >
          <View style={{ height: 58, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14 }}>
            <Pressable accessibilityLabel="Back to profile" onPress={() => setShowNicknames(false)} style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: dm.surfaceStrong, alignItems: 'center', justifyContent: 'center' }}>
              <ChevronLeft size={28} color={dm.text} strokeWidth={2.2} />
            </Pressable>
            <Text maxFontSizeMultiplier={1.15} style={{ color: dm.text, fontSize: 21, lineHeight: 27, fontWeight: '800', includeFontPadding: true }}>Nicknames</Text>
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 8, paddingBottom: insets.bottom + 28 }} keyboardShouldPersistTaps="handled">
            {room.members.map(member => {
              const draft = nicknameDrafts[member.userId] ?? '';
              const changed = draft.replace(/\s+/g, ' ').trim() !== (member.nickname ?? '');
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
                    <Pressable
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
                    </Pressable>
                  </View>
                  {!!member.nickname && (
                    <Pressable
                      accessibilityLabel={`Remove nickname for ${member.displayName}`}
                      onPress={() => {
                        setNicknameDrafts(state => ({ ...state, [member.userId]: '' }));
                        void setRoomNickname(room.id, member.userId, '')
                          .then(result => {
                            onNicknameSaved(result.room, result.members);
                            onToast('Nickname removed');
                          })
                          .catch(() => onToast('Nickname could not be removed.'));
                      }}
                      style={{ alignSelf: 'flex-start', marginTop: 9, paddingVertical: 4 }}
                    >
                      <Text style={{ color: dm.danger, fontSize: 13, lineHeight: 17, fontWeight: '800', includeFontPadding: true }}>Remove nickname</Text>
                    </Pressable>
                  )}
                </View>
              );
            })}
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={!!videoMessage} animationType="fade" onRequestClose={() => setVideoMessage(null)} presentationStyle="fullScreen">
        <View style={{ flex: 1, backgroundColor: '#000000', paddingTop: insets.top, paddingBottom: insets.bottom }}>
          <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14 }}>
            <Text numberOfLines={1} style={{ flex: 1, color: '#FFFFFF', fontSize: 15, lineHeight: 20, fontWeight: '800', includeFontPadding: true }}>
              {videoMessage?.senderName || 'Video'}
            </Text>
            <Pressable accessibilityLabel="Close video" onPress={() => setVideoMessage(null)} style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: '#1C1C1E', alignItems: 'center', justifyContent: 'center' }}>
              <X size={23} color="#FFFFFF" />
            </Pressable>
          </View>
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <VideoPlayer />
          </View>
        </View>
      </Modal>
    </Modal>
  );
}
