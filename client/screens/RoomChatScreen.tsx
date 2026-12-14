import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ActivityIndicator, Alert, Animated, FlatList, Image, Keyboard, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { ArrowLeft, Camera, Check, CheckCheck, Download, Image as ImageIcon, Mic, MoreVertical, Paperclip, Copy, Pause, Play, Share2, Video, Plus, Search, Send, Smile, Trash2, Users, X } from 'lucide-react-native';
import { useNutrition } from '../../src/store';
import { useAppTheme } from '../../src/theme/ThemeContext';
import {
  connectRoomSocket, createRoom, deleteRoomMessage, editRoomMessage, joinRoom, leaveRoom, listRooms,
  markRoomRead, pinChatRoom, pinRoomMessage, reactToMessage, roomIconDataUri, roomImageBase64, roomImageDataUri, roomImageFileUri, roomImageThumbDataUri, roomMessages, roomVideoSource, roomVideoThumbDataUri, roomVoiceFileUri, roomWallpaperDataUri, sendRoomMessage, setRoomIconEmoji, setRoomIconPhoto, setRoomIconPreset, setRoomWallpaperPhoto, setRoomWallpaperPreset, uploadRoomImage, uploadRoomVideo, ROOM_IMAGE_MAX_BYTES,
  updateRoomProfile, type ChatRoom, type RoomMediaFilter, type RoomMessage, type RoomSocket, type RoomWallpaperPresetId,
} from '../../src/lib/roomChat';
import { audioUriToPayload } from '../../src/services/voiceMealLogger';
import { registerChatNotifications, setActiveChatRoom } from '../../src/services/chatNotifications';
import { CHAT_INPUT_STYLE } from '../../shared/chatInput';
import { chatComposerBottomMargin } from '../../shared/chatKeyboard';
import { setChatImmersive } from '../../shared/chatImmersive';
import { CHAT_TOKENS } from '../../shared/chatContrast';
import { applyVoicePlaybackRate, loadVoicePlaybackRate, nextVoicePlaybackRate, saveVoicePlaybackRate, voicePlaybackProgress, type VoicePlaybackRate } from '../../shared/voicePlaybackRate';
import { hapticButtonPress, hapticTabSelect } from '../../src/utils/haptics';
import { useScrollEdgeHaptics } from '../../src/utils/scrollEdgeHaptics';
import ChatTransition from '../ChatTransition';
import PixelAvatar from '../PixelAvatar';
import { ChatCamera } from '../ChatCamera';
import AiChatScreen from './AiChatScreen';
import { oracleChatConversations } from '../../src/lib/oracleAuth';
import { copyRoomImage, copyRoomText, saveRoomImageToGallery, shareRoomImage } from '../../src/lib/roomImageActions';
import { roomImageMimeType, roomImageSizeLabel } from '../../shared/roomImage';
import { useUserPixelSprite } from '../PixelAvatarPicker';

function isEmojiOnly(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 24) return false;
  return /^[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D\s]+$/u.test(trimmed);
}
const EMOJIS = ['😀', '😂', '❤️', '👍', '🙏', '😮', '😢', '🔥', '💪', '🥗', '🍎', '☕', '🎉', '👏', '😴', '🤔'];
type ChatDisplayItem = { kind: 'message'; message: RoomMessage } | { kind: 'stack'; key: string; messages: RoomMessage[] };
const REACTIONS = ['❤️', '😂', '👍', '😮', '😢', '🙏'];
const WALLPAPERS = [
  { id: 'farm-night', label: 'Farm Night', bg: '#241631', dot: '#3A2450' },
  { id: 'parchment', label: 'Parchment', bg: '#EFE3C8', dot: '#E2D2AC' },
  { id: 'matcha', label: 'Matcha', bg: '#1E3325', dot: '#2C4A36' },
  { id: 'midnight', label: 'Midnight', bg: '#101014', dot: '#1D1D24' },
  { id: 'sunset', label: 'Sunset', bg: '#3A2130', dot: '#55304A' },
] as const;
type Wallpaper = { kind: 'preset'; id: string } | { kind: 'photo'; uri: string };

function timeLabel(at: number): string {
  const date = new Date(at);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return time;
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], { day: 'numeric', month: 'short' });
}
function dayLabel(at: number): string {
  const date = new Date(at);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return 'Today';
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}
function previewText(message: RoomMessage | null, me: string): string {
  if (!message) return 'Room ban gaya. Pehla message bhejo.';
  const who = message.userId === me ? 'You: ' : '';
  if (message.kind === 'system') return message.text;
  if (message.deleted) return `${who}Message deleted`;
  if (message.kind === 'image') return `${who}📷 ${message.text || 'Photo'}`;
  if (message.kind === 'voice') return `${who}🎤 Voice note`;
  if (message.kind === 'video') return `${who}🎬 ${message.text || 'Video'}`;
  return `${who}${message.text}`;
}
function durationLabel(ms: number): string {
  const total = Math.max(1, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}


function RoomIconView({ room, fallbackSprite, size }: { room: ChatRoom; fallbackSprite: string; size: number }) {
  const [uri, setUri] = useState<string | null>(null);
  const icon = room.icon;
  useEffect(() => {
    let alive = true;
    if (icon?.kind === 'photo') roomIconDataUri(room.id).then(value => { if (alive) setUri(value); }).catch(() => undefined);
    else setUri(null);
    return () => { alive = false; };
  }, [room.id, icon?.kind, icon?.updatedAt]);
  if (icon?.kind === 'emoji' && icon.value) return <Text style={{ fontSize: size * 0.62 }}>{icon.value}</Text>;
  if (icon?.kind === 'photo' && uri) return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} resizeMode="cover" />;
  if (icon?.kind === 'preset' && icon.value) return <PixelAvatar spriteId={icon.value} size={size} />;
  const other = room.members[0];
  return <PixelAvatar spriteId={other?.avatarId ?? fallbackSprite} size={size} />;
}

function SwipeReply({ onReply, onReact, children }: { onReply: () => void; onReact: () => void; children: React.ReactNode }) {
  const translateX = useRef(new Animated.Value(0)).current;
  const triggered = useRef(false);
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dx) > 14 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.6,
    onPanResponderMove: (_event, gesture) => {
      translateX.setValue(Math.max(-72, Math.min(72, gesture.dx)));
      if (Math.abs(gesture.dx) > 56 && !triggered.current) { triggered.current = true; void hapticTabSelect(); }
    },
    onPanResponderRelease: (_event, gesture) => {
      if (gesture.dx < -56) onReply(); else if (gesture.dx > 56) onReact();
      triggered.current = false;
      Animated.spring(translateX, { toValue: 0, damping: 18, stiffness: 240, useNativeDriver: true }).start();
    },
    onPanResponderTerminate: () => {
      triggered.current = false;
      Animated.spring(translateX, { toValue: 0, damping: 18, stiffness: 240, useNativeDriver: true }).start();
    },
  })).current;
  return (
    <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX }] }}>
      {children}
    </Animated.View>
  );
}

type VoicePlayerHandle = {
  play: () => void;
  pause: () => void;
  remove?: () => void;
  playbackRate?: number;
  shouldCorrectPitch?: boolean;
  setPlaybackRate?: (rate: number, pitchCorrectionQuality?: 'low' | 'medium' | 'high') => void;
  addListener?: (event: string, cb: (status: { playing?: boolean; currentTime?: number; duration?: number; playbackRate?: number; didJustFinish?: boolean }) => void) => { remove: () => void };
};

const voiceRateListeners = new Set<(rate: VoicePlaybackRate) => void>();
function broadcastVoiceRate(rate: VoicePlaybackRate) {
  voiceRateListeners.forEach(listener => listener(rate));
}

function VoiceBubble({ roomId, message, own, colors }: { roomId: string; message: RoomMessage; own: boolean; colors: ReturnType<typeof useAppTheme>['colors'] }) {
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [speed, setSpeed] = useState<VoicePlaybackRate>(1);
  const [error, setError] = useState('');
  const playerRef = useRef<VoicePlayerHandle | null>(null);
  const subRef = useRef<{ remove: () => void } | null>(null);
  const speedRef = useRef<VoicePlaybackRate>(1);
  const rateFixesRef = useRef(0);
  const rateTouchedRef = useRef(false);
  const bars = useMemo(() => Array.from({ length: 24 }, (_, i) => 6 + ((message.id.charCodeAt(i % message.id.length) * (i + 3)) % 16)), [message.id]);

  const cleanup = useCallback(() => {
    try { subRef.current?.remove(); } catch { void 0; }
    subRef.current = null;
    try { playerRef.current?.pause(); } catch { void 0; }
    try { playerRef.current?.remove?.(); } catch { void 0; }
    playerRef.current = null;
    setPlaying(false);
  }, []);
  useEffect(() => cleanup, [cleanup]);

  useEffect(() => {
    let alive = true;
    const adopt = (rate: VoicePlaybackRate) => {
      rateTouchedRef.current = true;
      if (rate === speedRef.current) return;
      speedRef.current = rate;
      rateFixesRef.current = 0;
      setSpeed(rate);
      applyVoicePlaybackRate(playerRef.current, rate);
    };
    voiceRateListeners.add(adopt);
    void loadVoicePlaybackRate(AsyncStorage).then(rate => { if (alive && !rateTouchedRef.current) adopt(rate); });
    return () => { alive = false; voiceRateListeners.delete(adopt); };
  }, []);

  const toggle = async () => {
    try {
      setError('');
      if (playerRef.current) {
        if (playing) { playerRef.current.pause(); setPlaying(false); }
        else {
          rateFixesRef.current = 0;
          playerRef.current.play();
          applyVoicePlaybackRate(playerRef.current, speedRef.current);
          setPlaying(true);
        }
        return;
      }
      const audio = await import('expo-audio').catch(() => null);
      if (!audio || typeof audio.createAudioPlayer !== 'function') {
        setError('Voice sunne ke liye naya app update chahiye 🐣');
        return;
      }
      try { await audio.setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }); } catch { void 0; }
      const uri = await roomVoiceFileUri(roomId, message);
      const player = audio.createAudioPlayer({ uri }, { updateInterval: 100 });
      playerRef.current = player as unknown as VoicePlayerHandle;
      try {
        subRef.current = playerRef.current?.addListener?.('playbackStatusUpdate', status => {
          setProgress(voicePlaybackProgress(status.currentTime, status.duration, message.durationMs));
          if (status.didJustFinish) { setProgress(0); cleanup(); return; }
          if (typeof status.playing === 'boolean') setPlaying(status.playing);
          if (status.playing && (status.duration ?? 0) > 0 && typeof status.playbackRate === 'number' && status.playbackRate > 0
            && Math.abs(status.playbackRate - speedRef.current) > 0.01 && rateFixesRef.current < 3) {
            rateFixesRef.current += 1;
            applyVoicePlaybackRate(playerRef.current, speedRef.current);
          }
        }) ?? null;
      } catch { void 0; }
      rateFixesRef.current = 0;
      player.play();
      applyVoicePlaybackRate(playerRef.current, speedRef.current);
      setPlaying(true);
    } catch {
      cleanup();
      setError('Voice note play nahi hua 🐣 Dobara tap karo.');
    }
  };
  return (
    <View style={{ width: 228, maxWidth: '100%' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable accessibilityLabel={playing ? 'Pause voice note' : 'Play voice note'} onPress={() => void toggle()}
          style={[styles.voicePlay, { backgroundColor: own ? colors.green : colors.coral }]}>
          {playing ? <Pause size={16} color="#15100F" /> : <Play size={16} color="#15100F" />}
        </Pressable>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, flex: 1, minWidth: 0, overflow: 'hidden' }}>
          {bars.map((height, i) => (
            <View key={i} style={{ width: 3, height, borderRadius: 2, backgroundColor: i < progress * bars.length ? colors.coral : `${colors.muted}88` }} />
          ))}
        </View>
        <Pressable accessibilityLabel="Voice speed" onPress={() => {
          const next = nextVoicePlaybackRate(speedRef.current);
          rateTouchedRef.current = true;
          speedRef.current = next;
          rateFixesRef.current = 0;
          setSpeed(next);
          applyVoicePlaybackRate(playerRef.current, next);
          void saveVoicePlaybackRate(AsyncStorage, next);
          broadcastVoiceRate(next);
        }}
          style={[styles.speedChip, { borderColor: own ? '#D8EAD9' : '#C98A4B', backgroundColor: own ? 'rgba(255,255,255,0.14)' : '#FFF1CF' }]}>
          <Text style={{ color: own ? CHAT_TOKENS.own.text : CHAT_TOKENS.other.text, fontSize: 11, fontWeight: '800' }}>{speed}x</Text>
        </Pressable>
      </View>
      <Text style={{ color: own ? CHAT_TOKENS.own.meta : CHAT_TOKENS.other.meta, fontSize: 11, marginTop: 4, fontWeight: '600' }}>{durationLabel(message.durationMs)}{error ? ` · ${error}` : ''}</Text>
    </View>
  );
}

function ImageBubble({ roomId, message, onOpen, onLongPress }: { roomId: string; message: RoomMessage; onOpen: (message: RoomMessage) => void; onLongPress: (message: RoomMessage) => void }) {
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    // Bubble shows the server thumbnail. Tap loads the original file.
    roomImageThumbDataUri(roomId, message.id)
      .catch(() => roomImageDataUri(roomId, message.id))
      .then(value => { if (alive) setUri(value); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [roomId, message.id]);
  if (failed) return <Text style={{ color: '#FF967D', fontSize: 13 }}>Photo load nahi hui.</Text>;
  if (!uri) return <View style={[styles.imageBox, { alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator /></View>;
  return (
    <Pressable accessibilityLabel="Open photo full screen. Hold for save and share options" onPress={() => onOpen(message)} onLongPress={() => onLongPress(message)}>
      <Image source={{ uri }} style={styles.imageBox} resizeMode="cover" />
      <View style={{ position: 'absolute', left: 8, bottom: 8, backgroundColor: 'rgba(0,0,0,0.62)', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
        <Text style={{ color: '#fff', fontSize: 10, fontWeight: '800' }}>{roomImageSizeLabel(message.bytes)}</Text>
      </View>
    </Pressable>
  );
}

function VideoBubble({ roomId, message, colors }: { roomId: string; message: RoomMessage; colors: ReturnType<typeof useAppTheme>['colors'] }) {
  const [thumb, setThumb] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [source, setSource] = useState<{ uri: string; headers: Record<string, string> } | null>(null);
  const [playerModule, setPlayerModule] = useState<typeof import('expo-video') | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let alive = true;
    roomVideoThumbDataUri(roomId, message.id).then(value => { if (alive) setThumb(value); }).catch(() => undefined);
    return () => { alive = false; };
  }, [roomId, message.id, message.mediaStatus]);
  if (message.mediaStatus === 'processing') {
    return (
      <View style={[styles.imageBox, { alignItems: 'center', justifyContent: 'center', gap: 8 }]}>
        <ActivityIndicator color={colors.coral} />
        <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>Video compress ho raha hai…</Text>
        <Text style={{ color: colors.muted, fontSize: 11 }}>Quality bachakar 20 MB ke andar la rahe hain</Text>
      </View>
    );
  }
  if (message.mediaStatus === 'failed') {
    return <Text style={{ color: colors.danger, fontSize: 13 }}>Video process nahi ho paya. Dobara bhejo.</Text>;
  }
  const sizeMb = (message.bytes / 1024 / 1024).toFixed(1);
  if (playing && source && playerModule) {
    const { VideoView, useVideoPlayer } = playerModule;
    const Player = () => {
      const player = useVideoPlayer(source, instance => { instance.play(); });
      return <VideoView player={player} style={styles.imageBox} contentFit="contain" nativeControls />;
    };
    return <Player />;
  }
  return (
    <Pressable accessibilityLabel="Play video" onPress={() => void (async () => {
      try {
        const [mod, src] = await Promise.all([import('expo-video'), roomVideoSource(roomId, message.id)]);
        setPlayerModule(mod);
        setSource(src);
        setPlaying(true);
      } catch { setUnavailable(true); }
    })()} style={styles.imageBox}>
      {thumb
        ? <Image source={{ uri: thumb }} style={[styles.imageBox, { position: 'absolute' }]} resizeMode="cover" />
        : <View style={[styles.imageBox, { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.35)' }]} />}
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <View style={[styles.voicePlay, { backgroundColor: 'rgba(0,0,0,0.55)', width: 52, height: 52, borderRadius: 26 }]}>
          <Play size={24} color="#fff" />
        </View>
      </View>
      <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700', margin: 8 }}>
        {durationLabel(message.durationMs)} · {sizeMb} MB{unavailable ? ' · Video ke liye naya app update chahiye' : ''}
      </Text>
    </Pressable>
  );
}


function SheetModal({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: React.ReactNode }) {
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useEffect(() => {
    if (!visible) { setKeyboardHeight(0); return; }
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', event => setKeyboardHeight(event.endCoordinates?.height ?? 0));
    const frame = Keyboard.addListener('keyboardWillChangeFrame', event => setKeyboardHeight(event.endCoordinates?.height ?? 0));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardHeight(0));
    return () => { show.remove(); frame.remove(); hide.remove(); };
  }, [visible]);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.modalWrap, { paddingBottom: keyboardHeight }]}>
        {children}
      </View>
    </Modal>
  );
}

export default function RoomChatScreen() {
  const n = useNutrition();
  const { colors } = useAppTheme();
  const signedIn = n.authKind === 'oracle' && !!n.user;
  const { spriteId } = useUserPixelSprite(n.user?.id ?? n.profile.displayName, n.profile.avatarId);
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [me, setMe] = useState('');
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [roomSearch, setRoomSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [live, setLive] = useState(false);
  const [typingName, setTypingName] = useState('');
  const [replyTo, setReplyTo] = useState<RoomMessage | null>(null);
  const [editing, setEditing] = useState<RoomMessage | null>(null);
  const [actionFor, setActionFor] = useState<RoomMessage | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [showWallpaper, setShowWallpaper] = useState(false);
  const [showIcon, setShowIcon] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [wallpaperPhotoUri, setWallpaperPhotoUri] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [showRoomSearch, setShowRoomSearch] = useState(false);
  const [reactionFor, setReactionFor] = useState<RoomMessage | null>(null);
  const [toast, setToast] = useState('');
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showAiChat, setShowAiChat] = useState(false);
  const [leavingChat, setLeavingChat] = useState(false);
  const roomListScroll = useScrollEdgeHaptics();
  const messageScroll = useScrollEdgeHaptics();
  const [aiPreview, setAiPreview] = useState<{ text: string; time: number } | null>(null);
  const [newRoomName, setNewRoomName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [fullImage, setFullImage] = useState<{ message: RoomMessage; uri: string | null } | null>(null);
  const [fullImageFailed, setFullImageFailed] = useState(false);
  const [wallpaper, setWallpaper] = useState<Wallpaper>({ kind: 'preset', id: 'farm-night' });
  const socketRef = useRef<RoomSocket | null>(null);
  const busyRef = useRef(false);
  const activeRoomRef = useRef<string | null>(null);
  const listRef = useRef<FlatList<ChatDisplayItem>>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 200);
  const [recording, setRecording] = useState(false);
  const [recordElapsedMs, setRecordElapsedMs] = useState(0);
  const [expandedStacks, setExpandedStacks] = useState<Set<string>>(new Set());
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadLabel, setUploadLabel] = useState('Video');
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', event => {
      setKeyboardOpen(true);
      setKeyboardHeight(event.endCoordinates?.height ?? 0);
    });
    const frame = Keyboard.addListener('keyboardWillChangeFrame', event => {
      setKeyboardHeight(event.endCoordinates?.height ?? 0);
    });
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => {
      setKeyboardOpen(false);
      setKeyboardHeight(0);
    });
    return () => { show.remove(); frame.remove(); hide.remove(); };
  }, []);
  const recordStartRef = useRef(0);
  useEffect(() => {
    if (!recording) { setRecordElapsedMs(0); return; }
    const tick = () => setRecordElapsedMs(Math.min(300000, Date.now() - recordStartRef.current));
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [recording]);
  useEffect(() => {
    if (recording && recordElapsedMs >= 300000) void finishRecording(true);
    // finishRecording is stable enough for the auto stop edge.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording, recordElapsedMs]);

  const activeRoom = rooms.find(room => room.id === activeRoomId) ?? null;
  const wallpaperKey = `reshape.chatWallpaper.${n.user?.id ?? 'guest'}`;

  useEffect(() => {
    if (!signedIn || activeRoomId || showAiChat) return;
    oracleChatConversations().then(result => {
      const latest = result.conversations[0];
      if (latest) setAiPreview({ text: latest.lastMessage ?? latest.title, time: latest.updatedAt });
    }).catch(() => undefined);
  }, [signedIn, activeRoomId, showAiChat]);
  useEffect(() => { activeRoomRef.current = activeRoomId; setActiveChatRoom(activeRoomId); setChatImmersive(!!activeRoomId); }, [activeRoomId]);
  useEffect(() => () => setChatImmersive(false), []);

  useEffect(() => {
    void AsyncStorage.getItem(wallpaperKey).then(saved => {
      if (!saved) return;
      try { setWallpaper(JSON.parse(saved) as Wallpaper); } catch { /* keep preset */ }
    }).catch(() => undefined);
  }, [wallpaperKey]);

  const saveWallpaper = useCallback((next: Wallpaper) => {
    setWallpaper(next);
    void AsyncStorage.setItem(wallpaperKey, JSON.stringify(next)).catch(() => undefined);
  }, [wallpaperKey]);

  useEffect(() => {
    let alive = true;
    if (activeRoom?.wallpaper?.kind === 'photo') {
      roomWallpaperDataUri(activeRoom.id).then(uri => { if (alive) setWallpaperPhotoUri(uri); }).catch(() => { if (alive) setWallpaperPhotoUri(null); });
    } else setWallpaperPhotoUri(null);
    return () => { alive = false; };
  }, [activeRoom?.id, activeRoom?.wallpaper?.kind, activeRoom?.wallpaper?.updatedAt]);

  const migratedRoomsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!activeRoom || activeRoom.wallpaper || wallpaper.kind !== 'preset') return;
    if (migratedRoomsRef.current.has(activeRoom.id)) return;
    migratedRoomsRef.current.add(activeRoom.id);
    void setRoomWallpaperPreset(activeRoom.id, wallpaper.id as RoomWallpaperPresetId)
      .then(result => setRooms(current => current.map(room => room.id === activeRoom.id ? result.room : room)))
      .catch(() => undefined);
  }, [activeRoom, wallpaper]);

  const refreshRooms = useCallback(async () => {
    if (!signedIn) return;
    const result = await listRooms();
    setRooms(result.rooms);
    setMe(result.me);
  }, [signedIn]);

  const openRoom = useCallback(async (room: ChatRoom) => {
    setActiveRoomId(room.id);
    setMessages([]);
    setReplyTo(null);
    setEditing(null);
    setRoomSearch('');
    setLoading(true);
    setError('');
    try {
      const result = await roomMessages(room.id);
      setMessages(result.messages);
      setHasMore(result.hasMore);
      setPinnedIds(result.pinnedMessageIds ?? room.pinnedMessageIds ?? []);
      await markRoomRead(room.id).catch(() => undefined);
      setRooms(current => current.map(item => item.id === room.id ? { ...item, unread: 0 } : item));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Room khul nahi paya.');
    } finally { setLoading(false); }
  }, []);

  useFocusEffect(useCallback(() => {
    if (!signedIn) return;
    setLoading(true);
    void updateRoomProfile(n.profile.displayName, spriteId).catch(() => undefined);
    void registerChatNotifications().catch(() => undefined);
    refreshRooms().catch(e => setError(e instanceof Error ? e.message : 'Rooms load nahi hue.')).finally(() => setLoading(false));
    const socket = connectRoomSocket(event => {
      if (event.type === 'message') {
        if (activeRoomRef.current === event.roomId) {
          setMessages(current => {
            if (current.some(item => item.id === event.message.id)) return current;
            if (event.message.kind === 'system' && current.some(item => item.kind === 'system' && item.text === event.message.text && Math.abs(item.createdAt - event.message.createdAt) < 15000)) return current;
            return [...current, event.message];
          });
          void markRoomRead(event.roomId).catch(() => undefined);
        }
        void refreshRooms().catch(() => undefined);
      }
      if (event.type === 'message_update' && activeRoomRef.current === event.roomId) {
        setMessages(current => current.map(item => item.id === event.message.id ? event.message : item));
      }
      if (event.type === 'typing' && activeRoomRef.current === event.roomId) {
        setTypingName(event.typing ? event.displayName : '');
      }
      if (event.type === 'presence' || event.type === 'read') void refreshRooms().catch(() => undefined);
      if (event.type === 'wallpaper' || event.type === 'room_icon') void refreshRooms().catch(() => undefined);
      if (event.type === 'pins' && activeRoomRef.current === event.roomId) setPinnedIds(event.pinnedMessageIds);
    }, setLive);
    socketRef.current = socket;
    return () => { socket.close(); socketRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn]));

  useEffect(() => {
    if (messages.length) {
      const timer = setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
      return () => clearTimeout(timer);
    }
  }, [messages.length, activeRoomId]);

  const act = async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'Kuch gadbad ho gayi.'); }
    finally { busyRef.current = false; setBusy(false); }
  };

  const showToast = (text: string) => {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2200);
  };

  const sendText = () => act(async () => {
    if (!activeRoom || !draft.trim()) return;
    if (editing) {
      const updated = await editRoomMessage(activeRoom.id, editing.id, draft.trim());
      setMessages(current => current.map(item => item.id === updated.id ? updated : item));
      setEditing(null);
    } else {
      const message = await sendRoomMessage(activeRoom.id, { kind: 'text', text: draft.trim(), replyTo: replyTo?.id });
      setMessages(current => [...current, message]);
      setReplyTo(null);
    }
    setDraft('');
    setShowEmoji(false);
    void refreshRooms().catch(() => undefined);
  });

  const sendImage = async (fromCamera: boolean) => {
    setShowAttach(false);
    if (!activeRoom) return;
    await act(async () => {
      const permission = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) throw new Error(fromCamera ? 'Camera permission nahi mili.' : 'Photo permission nahi mili.');
      // Quality stays at maximum and iOS keeps the current file form.
      // That avoids transcoding the original photo before upload.
      const picked = fromCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
        : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 1,
          preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
        });
      const asset = picked.canceled ? null : picked.assets[0];
      if (!asset?.uri) return;
      if ((asset.fileSize ?? 0) > ROOM_IMAGE_MAX_BYTES) throw new Error('Photo 25 MB se badi hai. Chhoti photo bhejo.');
      const mimeType = roomImageMimeType(asset.mimeType, asset.uri);
      if (!mimeType) throw new Error('Ye photo format support nahi hai. JPEG PNG WebP GIF HEIC ya AVIF bhejo.');
      setUploadLabel('Photo HD');
      setUploadProgress(0);
      try {
        const message = await uploadRoomImage(activeRoom.id, asset.uri, mimeType, draft.trim(), replyTo?.id, setUploadProgress);
        setMessages(current => [...current, message]);
        setDraft(''); setReplyTo(null);
        void refreshRooms().catch(() => undefined);
      } finally { setUploadProgress(null); }
    });
  };

  const sendVideo = async (fromCamera: boolean) => {
    setShowAttach(false);
    if (!activeRoom) return;
    await act(async () => {
      const permission = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) throw new Error(fromCamera ? 'Camera permission nahi mili.' : 'Photo permission nahi mili.');
      const picked = fromCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration: 600, quality: 0.8 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 0.8 });
      const asset = picked.canceled ? null : picked.assets[0];
      if (!asset?.uri) return;
      if ((asset.fileSize ?? 0) > 200 * 1024 * 1024) throw new Error('Video 200 MB se bada hai. Chhota video bhejo.');
      if ((asset.duration ?? 0) > 10 * 60 * 1000) throw new Error('Video 10 minute se lamba hai.');
      const mimeType = asset.mimeType && asset.mimeType.startsWith('video/') ? asset.mimeType : 'video/mp4';
      setUploadLabel('Video');
      setUploadProgress(0);
      try {
        const message = await uploadRoomVideo(activeRoom.id, asset.uri, mimeType, draft.trim(), asset.duration ?? 0, replyTo?.id, setUploadProgress);
        setMessages(current => [...current, message]);
        setDraft(''); setReplyTo(null);
        void refreshRooms().catch(() => undefined);
      } finally { setUploadProgress(null); }
    });
  };

  const startRecording = () => act(async () => {
    const permission = await AudioModule.requestRecordingPermissionsAsync();
    if (!permission.granted) throw new Error('Microphone permission nahi mili.');
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.recordForDuration(300);
    } catch {
      await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
      throw new Error('Recording shuru nahi hui 🐣 Dobara try karo.');
    }
    recordStartRef.current = Date.now();
    setRecording(true);
  });

  const finishRecording = (send: boolean) => act(async () => {
    const durationMs = Date.now() - recordStartRef.current;
    let uri: string | null = null;
    try {
      try { if (recorder.isRecording) await recorder.stop(); } catch { /* stop errors must not crash */ }
      uri = recorder.uri;
    } finally {
      setRecording(false);
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
    }
    if (!send) return;
    if (!activeRoom) throw new Error('Room band ho gaya 🐣');
    if (!uri) throw new Error('Voice note record nahi hua 🐣 Dobara try karo.');
    if (durationMs < 700) throw new Error('Voice note bahut chhota hai 🐣');
    const payload = await audioUriToPayload(uri).catch(() => { throw new Error('Voice note padh nahi paya 🐣 Dobara record karo.'); });
    if (!payload.audioBase64 || payload.audioBase64.length > 11 * 1024 * 1024) throw new Error('Voice note bahut bada hai 🐣 Chhota record karo.');
    const message = await sendRoomMessage(activeRoom.id, {
      kind: 'voice', mimeType: payload.mimeType, dataBase64: payload.audioBase64,
      durationMs, replyTo: replyTo?.id,
    }).catch(() => { throw new Error('Voice note gaya nahi 🐣 Net check karke dobara bhejo.'); });
    setMessages(current => [...current, message]);
    setReplyTo(null);
    void refreshRooms().catch(() => undefined);
  });

  const applyWallpaperPreset = (id: string) => act(async () => {
    if (!activeRoom) return;
    const result = await setRoomWallpaperPreset(activeRoom.id, id as RoomWallpaperPresetId);
    setRooms(current => current.map(room => room.id === activeRoom.id ? result.room : room));
    setMessages(current => current.some(item => item.id === result.message.id) ? current : [...current, result.message]);
    setShowWallpaper(false);
  });

  const pickWallpaperPhoto = () => act(async () => {
    if (!activeRoom) return;
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) throw new Error('Photo permission nahi mili.');
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, base64: true });
    const asset = picked.canceled ? null : picked.assets[0];
    if (!asset?.base64) return;
    if ((asset.fileSize ?? 0) > 5 * 1024 * 1024) throw new Error('Photo 5 MB se chhoti rakho.');
    const mimeType = asset.mimeType && ['image/jpeg', 'image/png', 'image/webp'].includes(asset.mimeType) ? asset.mimeType : 'image/jpeg';
    const result = await setRoomWallpaperPhoto(activeRoom.id, mimeType, asset.base64);
    setRooms(current => current.map(room => room.id === activeRoom.id ? result.room : room));
    setMessages(current => current.some(item => item.id === result.message.id) ? current : [...current, result.message]);
    setShowWallpaper(false);
  });

  const applyRoomIcon = (fn: () => Promise<{ room: ChatRoom; message: RoomMessage }>) => act(async () => {
    const result = await fn();
    setRooms(current => current.map(room => room.id === result.room.id ? result.room : room));
    setMessages(current => current.some(item => item.id === result.message.id) ? current : [...current, result.message]);
    setShowIcon(false);
  });

  const pickRoomIconPhoto = (fromCamera: boolean) => act(async () => {
    if (!activeRoom) return;
    const permission = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) throw new Error('Photo permission nahi mili.');
    const picked = fromCamera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8, base64: true, allowsEditing: true, aspect: [1, 1] })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, base64: true, allowsEditing: true, aspect: [1, 1] });
    const asset = picked.canceled ? null : picked.assets[0];
    if (!asset?.base64) return;
    if ((asset.fileSize ?? 0) > 5 * 1024 * 1024) throw new Error('Photo 5 MB se chhoti rakho.');
    const mimeType = asset.mimeType && ['image/jpeg', 'image/png', 'image/webp'].includes(asset.mimeType) ? asset.mimeType : 'image/jpeg';
    const result = await setRoomIconPhoto(activeRoom.id, mimeType, asset.base64);
    setRooms(current => current.map(room => room.id === activeRoom.id ? result.room : room));
    setMessages(current => current.some(item => item.id === result.message.id) ? current : [...current, result.message]);
    setShowIcon(false);
  });

  const jumpToMessage = useCallback((messageId: string) => {
    const index = messages.findIndex(item => item.id === messageId);
    if (index < 0) { setError('Wo message abhi load nahi hua. Purane messages dekho dabao.'); return; }
    setHighlightId(messageId);
    try { listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.35 }); } catch { /* list not ready */ }
    setTimeout(() => setHighlightId(null), 2200);
  }, [messages]);

  const sendCameraPhoto = (result: { uri: string; mimeType: string; filterId: string; intensity: number; lensSpec?: import('../../shared/faceLenses').FaceLensSpec; lensOverlayBase64?: string }) => {
    setShowCamera(false);
    if (!activeRoom) return;
    void act(async () => {
      setUploadLabel('Photo HD');
      setUploadProgress(0);
      try {
        const message = await uploadRoomImage(activeRoom.id, result.uri, result.mimeType, draft.trim(), replyTo?.id, setUploadProgress,
          { filter: result.filterId as RoomMediaFilter, filterIntensity: result.intensity, lensSpec: result.lensSpec, lensOverlayBase64: result.lensOverlayBase64 });
        setMessages(current => [...current, message]);
        setDraft(''); setReplyTo(null);
        void refreshRooms().catch(() => undefined);
      } finally { setUploadProgress(null); }
    });
  };

  const sendCameraVideo = (result: { uri: string; mimeType: string; durationMs: number; filterId: string; intensity: number; lensTrack?: import('../../shared/faceLenses').FaceLensTrack; lensOverlayBase64?: string }) => {
    setShowCamera(false);
    if (!activeRoom) return;
    void act(async () => {
      setUploadLabel('Video');
      setUploadProgress(0);
      try {
        const message = await uploadRoomVideo(activeRoom.id, result.uri, result.mimeType, draft.trim(), result.durationMs, replyTo?.id, setUploadProgress,
          { filter: result.filterId as RoomMediaFilter, filterIntensity: result.intensity, lensTrack: result.lensTrack, lensOverlayBase64: result.lensOverlayBase64 });
        setMessages(current => [...current, message]);
        setDraft(''); setReplyTo(null);
        void refreshRooms().catch(() => undefined);
      } finally { setUploadProgress(null); }
    });
  };

  const copyInviteCode = async () => {
    if (!activeRoom) return;
    void hapticButtonPress();
    try {
      const copied = await copyRoomText(activeRoom.inviteCode).catch(() => false);
      if (!copied) await Share.share({ message: activeRoom.inviteCode });
      showToast('Code copy ho gaya 🐣');
    } catch { /* user cancelled share */ }
  };

  const openFullImage = (message: RoomMessage) => {
    if (!activeRoom) return;
    void hapticButtonPress();
    setFullImageFailed(false);
    setFullImage({ message, uri: null });
    roomImageFileUri(activeRoom.id, message)
      .then(uri => setFullImage(current => current?.message.id === message.id ? { message, uri } : current))
      .catch(() => {
        setFullImage(current => current?.message.id === message.id ? null : current);
        setError('Original photo load nahi hui. Internet check karo.');
      });
  };

  const runImageAction = (message: RoomMessage, action: 'save' | 'share' | 'copy') => {
    if (!activeRoom) return;
    setActionFor(null);
    void act(async () => {
      const mimeType = message.mimeType || 'image/jpeg';
      if (action === 'copy') {
        const base64 = await roomImageBase64(activeRoom.id, message.id);
        const copied = await copyRoomImage(base64).catch(() => false);
        if (!copied) {
          const fileUri = await roomImageFileUri(activeRoom.id, message);
          await shareRoomImage(fileUri, mimeType);
          showToast('Copy ke liye naya app update chahiye. Share sheet khul gaya 🐣');
          return;
        }
        showToast('Photo copy ho gayi 🐣');
        return;
      }
      const fileUri = await roomImageFileUri(activeRoom.id, message);
      if (action === 'share') {
        await shareRoomImage(fileUri, mimeType);
        return;
      }
      const result = await saveRoomImageToGallery(fileUri, mimeType);
      showToast(result === 'saved'
        ? 'Photo gallery me save ho gayi 🐣'
        : 'Save ke liye naya app update chahiye. Share sheet se save karo 🐣');
    });
  };

  const visibleRooms = rooms.filter(room => room.name.toLowerCase().includes(search.trim().toLowerCase()));
  const visibleMessages = roomSearch.trim()
    ? messages.filter(message => message.text.toLowerCase().includes(roomSearch.trim().toLowerCase()) || message.senderName.toLowerCase().includes(roomSearch.trim().toLowerCase()))
    : messages;
  const displayItems = useMemo(() => {
    const items: ChatDisplayItem[] = [];
    for (const message of visibleMessages) {
      if (message.kind === 'system') {
        const last = items[items.length - 1];
        if (last?.kind === 'stack') last.messages.push(message);
        else items.push({ kind: 'stack', key: `stack-${message.id}`, messages: [message] });
      } else items.push({ kind: 'message', message });
    }
    return items;
  }, [visibleMessages]);
  const sharedWallpaper = activeRoom?.wallpaper ?? null;
  const preset = WALLPAPERS.find(item => item.id === (sharedWallpaper?.kind === 'preset' ? sharedWallpaper.id : wallpaper.kind === 'preset' ? wallpaper.id : '')) ?? WALLPAPERS[0];
  const showWallpaperPhoto = sharedWallpaper?.kind === 'photo' && !!wallpaperPhotoUri;
  const onlineCount = activeRoom?.members.filter(member => member.online).length ?? 0;

  if (!signedIn) {
    return (
      <View style={[styles.center, { backgroundColor: colors.bg }]}>
        <Users size={44} color={colors.coral} />
        <Text style={[styles.bigTitle, { color: colors.text }]}>Chat Rooms</Text>
        <Text style={{ color: colors.muted, textAlign: 'center', lineHeight: 21 }}>
          Doston ke saath room bana kar chat karne ke liye pehle email se sign in karo. Profile me jaakar sign in kar sakte ho.
        </Text>
      </View>
    );
  }

  if (showAiChat) return <ChatTransition leaving={leavingChat} onExited={() => { setShowAiChat(false); setLeavingChat(false); }}><AiChatScreen onBack={() => setLeavingChat(true)} /></ChatTransition>;

  if (!activeRoom) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {Array.from({ length: 26 }, (_, i) => (
            <View key={i} style={{ position: 'absolute', left: `${(i * 41) % 100}%`, top: `${(i * 59) % 100}%`, width: i % 5 === 0 ? 4 : 2.5, height: i % 5 === 0 ? 4 : 2.5, borderRadius: 2, backgroundColor: '#E8B45A', opacity: 0.35 }} />
          ))}
        </View>
        <View style={styles.listHeader}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.bigTitle, { color: colors.text }]}>Social</Text>
            {!live && <Text style={{ color: colors.muted, fontSize: 12 }}>Connecting… 🐣</Text>}
          </View>
          <Pressable accessibilityLabel="Join room with invite code" onPress={() => setShowJoin(true)} style={[styles.headerButton, { backgroundColor: colors.cardInner, borderColor: colors.line }]}>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>Join</Text>
          </Pressable>
          <Pressable accessibilityLabel="Create new room" onPress={() => setShowCreate(true)} style={[styles.headerButton, { backgroundColor: colors.coral }]}>
            <Plus size={18} color={colors.onAccent} />
            <Text style={{ color: colors.onAccent, fontWeight: '800', fontSize: 13 }}>Room</Text>
          </Pressable>
        </View>
        <View style={[styles.searchBox, { backgroundColor: colors.cardInner, borderColor: colors.line }]}>
          <Search size={16} color={colors.muted} />
          <TextInput accessibilityLabel="Search rooms" value={search} onChangeText={setSearch} placeholder="Room search karo"
            placeholderTextColor={colors.muted} style={{ flex: 1, color: colors.text, fontSize: 15 }} />
        </View>
        <Pressable accessibilityLabel="Open AI Chat" onPress={() => setShowAiChat(true)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderColor: '#E8B45A', borderWidth: 1.5, borderRadius: 22, padding: 12, marginHorizontal: 16, marginBottom: 10 }}>
          <View style={[styles.roomAvatar, { backgroundColor: '#F3E2BC', borderColor: '#E8B45A' }]}>
            <PixelAvatar spriteId={spriteId} size={44} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800' }}>📌 AI Chat</Text>
            <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 13, marginTop: 2 }}>
              {aiPreview?.text ?? 'Khane aur health par kuch bhi poochho 🐣'}
            </Text>
          </View>
          {!!aiPreview && <Text style={{ color: colors.muted, fontSize: 11 }}>{timeLabel(aiPreview.time)}</Text>}
        </Pressable>
        {!!error && <Text accessibilityRole="alert" style={[styles.error, { color: colors.danger }]}>{error}</Text>}
        {loading && !rooms.length ? <ActivityIndicator color={colors.coral} style={{ marginTop: 30 }} /> : null}
        <FlatList
          onScroll={roomListScroll}
          scrollEventThrottle={16}
          bounces
          data={visibleRooms}
          keyExtractor={room => room.id}
          contentContainerStyle={{ paddingBottom: 110 }}
          ListEmptyComponent={!loading ? (
            <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: '#C98A4B66' }]}>
              <View style={[styles.emptyIcon, { backgroundColor: '#F3E2BC', borderColor: '#C98A4B' }]}>
                <Users size={34} color={colors.coral} />
              </View>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 17 }}>Abhi koi room nahi hai</Text>
              <Text style={{ color: colors.muted, textAlign: 'center', lineHeight: 21 }}>
                Upar Room dabakar pehla room banao, invite code doston ko bhejo, ya Join se code daal kar dost ke room me aao.
              </Text>
            </View>
          ) : null}
          renderItem={({ item: room }) => {
            const other = room.members.find(member => member.userId !== me);
            return (
              <Pressable accessibilityLabel={`Open room ${room.name}. Long press to ${room.pinned ? 'unpin' : 'pin'} room`} onPress={() => void openRoom(room)}
                onLongPress={() => void act(async () => { await pinChatRoom(room.id, !room.pinned); await refreshRooms(); })}
                style={[styles.roomRow, { backgroundColor: colors.card, borderColor: room.pinned ? '#C98A4B' : colors.line }]}>
                <View style={[styles.roomAvatar, { backgroundColor: '#F3E2BC', borderColor: '#C98A4B' }]}>
                  <RoomIconView room={room} fallbackSprite={other?.avatarId ?? spriteId} size={44} />
                  {room.members.some(member => member.online && member.userId !== me) && <View style={[styles.onlineDot, { backgroundColor: colors.green, borderColor: colors.bg }]} />}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 16, fontWeight: '700' }}>{room.pinned ? '📌 ' : ''}{room.name}</Text>
                    <Text style={{ color: room.unread ? colors.green : colors.muted, fontSize: 12, fontWeight: room.unread ? '800' : '400' }}>
                      {room.lastMessage ? timeLabel(room.lastMessage.createdAt) : ''}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 }}>
                    <Text numberOfLines={1} style={{ flex: 1, color: colors.muted, fontSize: 13 }}>{previewText(room.lastMessage, me)}</Text>
                    {room.unread > 0 && (
                      <View style={[styles.unreadBadge, { backgroundColor: colors.green }]}>
                        <Text style={{ color: '#10231A', fontSize: 11, fontWeight: '800' }}>{room.unread > 99 ? '99+' : room.unread}</Text>
                      </View>
                    )}
                  </View>
                </View>
              </Pressable>
            );
          }}
        />
        <SheetModal visible={showCreate} onClose={() => setShowCreate(false)}>
            <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.line }]}>
              <Text style={[styles.sheetTitle, { color: colors.text }]}>Naya room banao</Text>
              <TextInput accessibilityLabel="Room name" value={newRoomName} onChangeText={setNewRoomName} placeholder="Room ka naam, jaise Gym Dost"
                placeholderTextColor={colors.muted} maxLength={60} style={[styles.input, { color: colors.text, backgroundColor: colors.cardInner, borderColor: colors.line }]} />
              <Pressable disabled={busy || !newRoomName.trim()} onPress={() => void act(async () => {
                const room = await createRoom(newRoomName.trim(), n.profile.displayName, spriteId);
                setNewRoomName(''); setShowCreate(false);
                await refreshRooms();
                await openRoom(room);
              })} style={[styles.primaryButton, { backgroundColor: colors.coral, opacity: busy || !newRoomName.trim() ? 0.5 : 1 }]}>
                <Text style={{ color: colors.onAccent, fontWeight: '800' }}>Room banao</Text>
              </Pressable>
              <Pressable onPress={() => setShowCreate(false)} style={styles.ghostButton}><Text style={{ color: colors.muted }}>Band karo</Text></Pressable>
            </View>
        </SheetModal>
        <SheetModal visible={showJoin} onClose={() => setShowJoin(false)}>
            <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.line }]}>
              <Text style={[styles.sheetTitle, { color: colors.text }]}>Invite code se join karo</Text>
              <TextInput accessibilityLabel="Invite code" value={joinCode} onChangeText={value => setJoinCode(value.toUpperCase())} placeholder="ABC123"
                autoCapitalize="characters" placeholderTextColor={colors.muted} maxLength={8} style={[styles.input, { color: colors.text, backgroundColor: colors.cardInner, borderColor: colors.line, letterSpacing: 3, fontWeight: '800' }]} />
              <Pressable disabled={busy || joinCode.trim().length < 6} onPress={() => void act(async () => {
                const room = await joinRoom(joinCode.trim(), n.profile.displayName, spriteId);
                setJoinCode(''); setShowJoin(false);
                await refreshRooms();
                await openRoom(room);
              })} style={[styles.primaryButton, { backgroundColor: colors.coral, opacity: busy || joinCode.trim().length < 6 ? 0.5 : 1 }]}>
                <Text style={{ color: colors.onAccent, fontWeight: '800' }}>Join karo</Text>
              </Pressable>
              <Pressable onPress={() => setShowJoin(false)} style={styles.ghostButton}><Text style={{ color: colors.muted }}>Band karo</Text></Pressable>
            </View>
        </SheetModal>
      </View>
    );
  }

  let lastDay = '';
  return (
    <ChatTransition leaving={leavingChat} onExited={() => { setActiveRoomId(null); setLeavingChat(false); void refreshRooms().catch(() => undefined); }}>
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: preset.bg }} behavior={undefined}>
      {showWallpaperPhoto && <Image source={{ uri: wallpaperPhotoUri ?? '' }} style={StyleSheet.absoluteFill} resizeMode="cover" />}
      {showWallpaperPhoto && <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(10,6,14,0.58)' }]} />}
      {!showWallpaperPhoto && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {Array.from({ length: 40 }, (_, i) => (
            <View key={i} style={{ position: 'absolute', left: `${(i * 37) % 100}%`, top: `${(i * 53) % 100}%`, width: 7, height: 7, borderRadius: 4, backgroundColor: preset.dot, opacity: 0.55 }} />
          ))}
        </View>
      )}
      <View style={[styles.roomHeader, { backgroundColor: colors.card, borderBottomColor: colors.line }]}>
        <Pressable accessibilityLabel="Back to Social list" onPress={() => setLeavingChat(true)} style={styles.iconButton}>
          <ArrowLeft size={22} color={colors.text} />
        </Pressable>
        {showRoomSearch ? (
          <View style={[styles.searchBox, { flex: 1, marginHorizontal: 0, marginBottom: 0, backgroundColor: CHAT_TOKENS.input.bg, borderColor: '#C98A4B' }]}>
            <Search size={15} color={CHAT_TOKENS.input.icon} />
            <TextInput accessibilityLabel="Search messages in room" autoFocus value={roomSearch} onChangeText={setRoomSearch}
              placeholder="Message search karo" placeholderTextColor={CHAT_TOKENS.input.placeholder}
              style={{ flex: 1, color: CHAT_TOKENS.input.text, fontSize: 14 }} />
            <Pressable accessibilityLabel="Close search" onPress={() => { setRoomSearch(''); setShowRoomSearch(false); }}>
              <X size={17} color={CHAT_TOKENS.input.icon} />
            </Pressable>
          </View>
        ) : (
          <>
            <Pressable accessibilityLabel="Change group icon" onPress={() => setShowIcon(true)} style={[styles.headerIcon, { backgroundColor: '#F3E2BC', borderColor: '#C98A4B' }]}>
              <RoomIconView room={activeRoom} fallbackSprite={spriteId} size={36} />
            </Pressable>
            <Pressable accessibilityLabel="Room members and invite code" onPress={() => setShowMembers(true)} style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ color: colors.text, fontSize: 17, fontWeight: '800' }}>{activeRoom.name}</Text>
              <Text numberOfLines={1} style={{ color: typingName ? colors.green : colors.muted, fontSize: 12 }}>
                {typingName ? `${typingName} typing…` : `${activeRoom.memberCount} members${onlineCount ? ` · ${onlineCount} online` : ''}`}
              </Text>
            </Pressable>
          </>
        )}
        <Pressable accessibilityLabel="Search in room" onPress={() => setShowRoomSearch(current => !current)} style={styles.iconButton}>
          <Search size={21} color={colors.text} />
        </Pressable>
        <Pressable accessibilityLabel="Chat background" onPress={() => setShowWallpaper(true)} style={styles.iconButton}>
          <ImageIcon size={21} color={colors.text} />
        </Pressable>
        <Pressable accessibilityLabel="Copy room invite code" onPress={() => void copyInviteCode()} style={styles.iconButton}>
          <Copy size={20} color={colors.text} />
        </Pressable>
        <Pressable accessibilityLabel="Room options" onPress={() => setShowMembers(true)} style={styles.iconButton}>
          <MoreVertical size={21} color={colors.text} />
        </Pressable>
      </View>
      {pinnedIds.length > 0 && (() => {
        const pinnedMessage = messages.find(item => item.id === pinnedIds[pinnedIds.length - 1]);
        return (
          <Pressable accessibilityLabel="Pinned message" onPress={() => pinnedMessage && jumpToMessage(pinnedMessage.id)}
            style={[styles.pinnedBanner, { backgroundColor: colors.card, borderColor: '#C98A4B' }]}>
            <Text style={{ fontSize: 15 }}>📌</Text>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: colors.coral, fontSize: 11, fontWeight: '800' }}>Pinned message{pinnedIds.length > 1 ? ` · ${pinnedIds.length}` : ''}</Text>
              <Text numberOfLines={1} style={{ color: colors.text, fontSize: 13 }}>
                {pinnedMessage ? (pinnedMessage.kind === 'image' ? '📷 Photo' : pinnedMessage.kind === 'voice' ? '🎤 Voice note' : pinnedMessage.kind === 'video' ? '🎬 Video' : pinnedMessage.text) : 'Tap karke dekho'}
              </Text>
            </View>
            <Pressable accessibilityLabel="Unpin message" onPress={() => void act(async () => {
              const targetId = pinnedIds[pinnedIds.length - 1];
              if (!targetId) return;
              const result = await pinRoomMessage(activeRoom.id, targetId, false);
              setPinnedIds(result.pinnedMessageIds);
              setMessages(current => current.some(item => item.id === result.message.id) ? current : [...current, result.message]);
            })} style={styles.iconButton}>
              <X size={17} color={colors.muted} />
            </Pressable>
          </Pressable>
        );
      })()}
      {!!error && <Text accessibilityRole="alert" style={[styles.error, { color: colors.danger }]}>{error}</Text>}
      {loading && !messages.length ? <ActivityIndicator color={colors.coral} style={{ marginTop: 24 }} /> : null}
      <FlatList
        onScroll={messageScroll}
        scrollEventThrottle={16}
        bounces
        ref={listRef}
        data={displayItems}
        keyExtractor={item => item.kind === 'stack' ? item.key : item.message.id}
        contentContainerStyle={{ padding: 12, paddingBottom: 16 }}
        onScrollToIndexFailed={info => { listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: true }); }}
        ListHeaderComponent={hasMore && !roomSearch ? (
          <Pressable accessibilityLabel="Load older messages" onPress={() => void act(async () => {
            const first = messages[0];
            if (!first) return;
            const result = await roomMessages(activeRoom.id, first.createdAt);
            setMessages(current => [...result.messages.filter(item => !current.some(old => old.id === item.id)), ...current]);
            setHasMore(result.hasMore);
          })} style={[styles.loadOlder, { backgroundColor: colors.card, borderColor: colors.line }]}>
            <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>Purane messages dekho</Text>
          </Pressable>
        ) : null}
        renderItem={({ item }) => {
          if (item.kind === 'stack') {
            const group = item.messages;
            const latest = group[group.length - 1] as RoomMessage;
            const day = dayLabel(latest.createdAt);
            const showDay = day !== lastDay;
            lastDay = day;
            const expanded = expandedStacks.has(item.key);
            const sameText = group.every(entry => entry.text === (group[0] as RoomMessage).text);
            const label = group.length === 1 ? latest.text
              : sameText ? `${(group[0] as RoomMessage).text} · ${group.length} baar`
              : `${group.length} updates · tap karke dekho`;
            return (
              <View>
                {showDay && (
                  <View style={[styles.dayChip, { backgroundColor: CHAT_TOKENS.system.bg, borderColor: '#C98A4B' }]}>
                    <Text style={{ color: CHAT_TOKENS.system.text, fontSize: 11, fontWeight: '700' }}>{day}</Text>
                  </View>
                )}
                <Pressable accessibilityLabel="System updates" onPress={() => setExpandedStacks(current => {
                  const next = new Set(current);
                  if (next.has(item.key)) next.delete(item.key); else next.add(item.key);
                  return next;
                })} style={[styles.systemChip, { backgroundColor: CHAT_TOKENS.system.bg, borderColor: '#C98A4B' }]}>
                  <Text style={{ color: CHAT_TOKENS.system.text, fontSize: 12, fontWeight: '700', textAlign: 'center' }}>{label}</Text>
                </Pressable>
                {expanded && group.map(entry => (
                  <View key={entry.id} style={[styles.systemChip, { backgroundColor: CHAT_TOKENS.system.bg, borderColor: '#C98A4B88', marginVertical: 3 }]}>
                    <Text style={{ color: CHAT_TOKENS.system.text, fontSize: 12, textAlign: 'center' }}>{entry.text} · {timeLabel(entry.createdAt)}</Text>
                  </View>
                ))}
              </View>
            );
          }
          const message = item.message;
          const own = message.userId === me;
          const day = dayLabel(message.createdAt);
          const showDay = day !== lastDay;
          lastDay = day;
          return (
            <View>
              {showDay && (
                <View style={[styles.dayChip, { backgroundColor: CHAT_TOKENS.system.bg, borderColor: '#C98A4B' }]}>
                  <Text style={{ color: CHAT_TOKENS.system.text, fontSize: 11, fontWeight: '700' }}>{day}</Text>
                </View>
              )}
              {message.kind === 'system' ? (
                <View style={[styles.systemChip, { backgroundColor: colors.card, borderColor: '#C98A4B66' }]}>
                  <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '700', textAlign: 'center' }}>{message.text}</Text>
                </View>
              ) : (
              <SwipeReply onReply={() => { setReplyTo(message); setEditing(null); }} onReact={() => setReactionFor(message)}>
              <View style={[styles.bubbleRow, own ? styles.bubbleRowOwn : styles.bubbleRowOther]}>
                {!own && <PixelAvatar spriteId={message.senderAvatar ?? 'male-01'} size={30} />}
                <Pressable
                  accessibilityLabel="Message options"
                  onLongPress={() => setActionFor(message)}
                  style={[styles.bubble, (message.kind === 'image' || message.kind === 'video') ? { paddingHorizontal: 6, paddingVertical: 6 } : null, highlightId === message.id ? { borderColor: '#E8B45A', borderWidth: 2.5 } : null, own
                    ? { backgroundColor: CHAT_TOKENS.own.bg, borderBottomRightRadius: 5, borderColor: '#C98A4B55', borderWidth: 1 }
                    : { backgroundColor: CHAT_TOKENS.other.bg, borderBottomLeftRadius: 5, borderColor: '#C98A4B66', borderWidth: 1 }]}>
                  {!own && <Text style={{ color: CHAT_TOKENS.other.name, fontSize: 12, fontWeight: '800', marginBottom: 2 }}>{message.senderName}</Text>}
                  {message.replyTo && (
                    <Pressable accessibilityLabel="Go to original message" onPress={() => message.replyTo && jumpToMessage(message.replyTo.id)} style={[styles.quote, { borderLeftColor: colors.coral, backgroundColor: 'rgba(0,0,0,0.22)' }]}>
                      <Text style={{ color: colors.coral, fontSize: 11, fontWeight: '800' }}>{message.replyTo.senderName}</Text>
                      <Text numberOfLines={2} style={{ color: own ? CHAT_TOKENS.own.quote : CHAT_TOKENS.other.quote, fontSize: 12 }}>
                        {message.replyTo.deleted ? 'Message deleted' : message.replyTo.kind === 'image' ? '📷 Photo' : message.replyTo.kind === 'voice' ? '🎤 Voice note' : message.replyTo.kind === 'video' ? '🎬 Video' : message.replyTo.text}
                      </Text>
                    </Pressable>
                  )}
                  {message.deleted ? (
                    <Text style={{ color: own ? CHAT_TOKENS.own.meta : CHAT_TOKENS.other.meta, fontStyle: 'italic', fontSize: 14 }}>🚫 Ye message delete ho gaya</Text>
                  ) : message.kind === 'image' ? (
                    <View>
                      <ImageBubble roomId={activeRoom.id} message={message} onOpen={openFullImage} onLongPress={setActionFor} />
                      {!!message.text && <Text style={{ color: own ? CHAT_TOKENS.own.text : CHAT_TOKENS.other.text, fontSize: 15, marginTop: 6 }}>{message.text}</Text>}
                    </View>
                  ) : message.kind === 'video' ? (
                    <View>
                      <VideoBubble roomId={activeRoom.id} message={message} colors={colors} />
                      {!!message.text && <Text style={{ color: own ? CHAT_TOKENS.own.text : CHAT_TOKENS.other.text, fontSize: 15, marginTop: 6 }}>{message.text}</Text>}
                    </View>
                  ) : message.kind === 'voice' ? (
                    <VoiceBubble roomId={activeRoom.id} message={message} own={own} colors={colors} />
                  ) : (
                    <Text style={{ color: own ? CHAT_TOKENS.own.text : CHAT_TOKENS.other.text, fontSize: isEmojiOnly(message.text) ? 44 : 15, lineHeight: isEmojiOnly(message.text) ? 52 : 21 }}>{message.text}</Text>
                  )}
                  {message.reactions.length > 0 && (
                    <View style={[styles.reactionChip, { backgroundColor: colors.cardInner, borderColor: colors.line }]}>
                      <Text style={{ fontSize: 12 }}>{message.reactions.map(r => r.emoji).join(' ')}{message.reactions.length > 1 ? ` ${message.reactions.length}` : ''}</Text>
                    </View>
                  )}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end', marginTop: 3 }}>
                    {!!message.editedAt && !message.deleted && <Text style={{ color: own ? CHAT_TOKENS.own.meta : CHAT_TOKENS.other.meta, fontSize: 10 }}>edited</Text>}
                    <Text style={{ color: own ? CHAT_TOKENS.own.meta : CHAT_TOKENS.other.meta, fontSize: 10, fontWeight: '600' }}>{timeLabel(message.createdAt)}</Text>
                    {own && (message.read
                      ? <CheckCheck size={16} color={CHAT_TOKENS.own.tickRead} />
                      : message.delivered
                        ? <CheckCheck size={16} color={CHAT_TOKENS.own.tick} />
                        : <Check size={16} color={CHAT_TOKENS.own.tick} />)}
                  </View>
                </Pressable>
              </View>
              </SwipeReply>
              )}
            </View>
          );
        }}
      />
      {(replyTo || editing) && (
        <View style={[styles.replyBar, { backgroundColor: colors.card, borderColor: colors.line }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.coral, fontSize: 12, fontWeight: '800' }}>{editing ? 'Message edit karo' : `Reply to ${replyTo?.senderName}`}</Text>
            <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12 }}>{editing?.text ?? (replyTo?.kind === 'image' ? '📷 Photo' : replyTo?.kind === 'voice' ? '🎤 Voice note' : replyTo?.text)}</Text>
          </View>
          <Pressable accessibilityLabel="Cancel reply or edit" onPress={() => { setReplyTo(null); setEditing(null); setDraft(''); }}>
            <X size={18} color={colors.muted} />
          </Pressable>
        </View>
      )}
      {reactionFor && (
        <View style={[styles.emojiRow, { backgroundColor: CHAT_TOKENS.system.bg, borderColor: '#C98A4B', justifyContent: 'center' }]}>
          {REACTIONS.map(emoji => (
            <Pressable key={emoji} accessibilityLabel={`React ${emoji}`} onPress={() => void act(async () => {
              const mine = reactionFor.reactions.some(r => r.userId === me && r.emoji === emoji);
              const updated = await reactToMessage(activeRoom.id, reactionFor.id, mine ? '' : emoji);
              setMessages(current => current.map(item => item.id === updated.id ? updated : item));
              setReactionFor(null);
              void hapticButtonPress();
            })} style={styles.emojiButton}>
              <Text style={{ fontSize: 26 }}>{emoji}</Text>
            </Pressable>
          ))}
          <Pressable accessibilityLabel="Close reactions" onPress={() => setReactionFor(null)} style={styles.emojiButton}>
            <X size={20} color={CHAT_TOKENS.system.text} />
          </Pressable>
        </View>
      )}
      {showEmoji && (
        <View style={[styles.emojiRow, { backgroundColor: colors.card, borderColor: colors.line }]}>
          {EMOJIS.map(emoji => (
            <Pressable key={emoji} accessibilityLabel={`Add emoji ${emoji}`} onPress={() => setDraft(current => current + emoji)} style={styles.emojiButton}>
              <Text style={{ fontSize: 22 }}>{emoji}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {uploadProgress !== null && (
        <View style={[styles.replyBar, { backgroundColor: colors.card, borderColor: colors.line }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>{uploadLabel} upload ho raha hai {Math.round(uploadProgress * 100)}%</Text>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.cardInner, marginTop: 6 }}>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.green, width: `${Math.round(uploadProgress * 100)}%` }} />
            </View>
          </View>
        </View>
      )}
      {recording ? (
        <View style={[styles.composer, { backgroundColor: CHAT_TOKENS.input.bg, borderColor: '#C98A4B', marginBottom: keyboardOpen ? keyboardHeight + chatComposerBottomMargin(true, true) : chatComposerBottomMargin(false, true) }]}>
          <Pressable accessibilityLabel="Cancel voice note" onPress={() => void finishRecording(false)} style={[styles.roundButton, { backgroundColor: colors.danger }]}>
            <Trash2 size={19} color="#fff" />
          </Pressable>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF4D4D' }} />
            <Text style={{ color: CHAT_TOKENS.input.text, fontWeight: '800' }}>{durationLabel(recordElapsedMs)}</Text>
            <Text style={{ color: CHAT_TOKENS.input.placeholder, fontSize: 12 }}>{recordElapsedMs > 270000 ? `${durationLabel(300000 - recordElapsedMs)} bacha hai` : 'Recording… max 5:00'}</Text>
          </View>
          <Pressable accessibilityLabel="Send voice note" disabled={busy} onPress={() => { void hapticButtonPress(); void finishRecording(true); }} style={[styles.roundButton, { backgroundColor: colors.green }]}>
            <Send size={19} color="#10231A" />
          </Pressable>
        </View>
      ) : (
        <View style={[styles.composer, { backgroundColor: CHAT_TOKENS.input.bg, borderColor: '#C98A4B', marginBottom: keyboardOpen ? keyboardHeight + chatComposerBottomMargin(true, true) : chatComposerBottomMargin(false, true) }]}>
          <Pressable accessibilityLabel="Emoji" onPress={() => setShowEmoji(current => !current)} style={[styles.iconButton, { height: 44 }]}>
            <Smile size={23} color={CHAT_TOKENS.input.icon} />
          </Pressable>
          <TextInput
            accessibilityLabel="Type a message"
            value={draft}
            multiline
            maxLength={2000}
            placeholder="Message likho"
            placeholderTextColor={CHAT_TOKENS.input.placeholder}
            selectionColor={colors.coral}
            style={{ flex: 1, color: CHAT_TOKENS.input.text, ...CHAT_INPUT_STYLE }}
            onChangeText={value => {
              setDraft(value);
              socketRef.current?.sendTyping(activeRoom.id, value.trim().length > 0);
              if (typingTimer.current) clearTimeout(typingTimer.current);
              typingTimer.current = setTimeout(() => socketRef.current?.sendTyping(activeRoom.id, false), 2500);
            }}
          />
          <Pressable accessibilityLabel="Attach photo" onPress={() => setShowAttach(true)} style={[styles.iconButton, { height: 44 }]}>
            <Paperclip size={22} color={CHAT_TOKENS.input.icon} />
          </Pressable>
          {!draft.trim() && (
            <Pressable accessibilityLabel="Camera with filters" onPress={() => setShowCamera(true)} style={[styles.iconButton, { height: 44 }]}>
              <Camera size={22} color={CHAT_TOKENS.input.icon} />
            </Pressable>
          )}
          {draft.trim() ? (
            <Pressable accessibilityLabel="Send message" disabled={busy} onPress={() => { void hapticButtonPress(); void sendText(); }} style={[styles.roundButton, { backgroundColor: colors.green }]}>
              <Send size={19} color="#10231A" />
            </Pressable>
          ) : (
            <Pressable accessibilityLabel="Record voice note" disabled={busy} onPress={() => void startRecording()} style={[styles.roundButton, { backgroundColor: colors.green }]}>
              <Mic size={20} color="#10231A" />
            </Pressable>
          )}
        </View>
      )}
      {!!toast && (
        <View pointerEvents="none" style={{ position: 'absolute', alignSelf: 'center', bottom: 130, backgroundColor: CHAT_TOKENS.system.bg, borderColor: '#C98A4B', borderWidth: 1, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9, maxWidth: '92%' }}>
          <Text style={{ color: CHAT_TOKENS.system.text, fontWeight: '800', fontSize: 13, textAlign: 'center' }}>{toast}</Text>
        </View>
      )}
      <SheetModal visible={showAttach} onClose={() => setShowAttach(false)}>
          <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.line }]}>
            <Text style={[styles.sheetTitle, { color: colors.text }]}>Photo ya video bhejo</Text>
            <Text style={{ color: colors.muted, fontSize: 13 }}>Caption chahiye to pehle message box me likh lo, photo ke saath jayega.</Text>
            <Pressable onPress={() => void sendImage(false)} style={[styles.attachRow, { backgroundColor: colors.cardInner }]}>
              <ImageIcon size={22} color={colors.coral} /><Text style={{ color: colors.text, fontWeight: '700' }}>Gallery se photo (full HD original 25 MB tak)</Text>
            </Pressable>
            <Pressable onPress={() => { setShowAttach(false); setShowCamera(true); }} style={[styles.attachRow, { backgroundColor: colors.cardInner }]}>
              <Camera size={22} color={colors.coral} /><Text style={{ color: colors.text, fontWeight: '700' }}>Camera filters ke saath photo video</Text>
            </Pressable>
            <Pressable onPress={() => void sendVideo(false)} style={[styles.attachRow, { backgroundColor: colors.cardInner }]}>
              <Video size={22} color={colors.coral} /><Text style={{ color: colors.text, fontWeight: '700' }}>Gallery se video (20 MB tak as is, bada compress hoga)</Text>
            </Pressable>
            <Pressable onPress={() => { setShowAttach(false); setShowCamera(true); }} style={[styles.attachRow, { backgroundColor: colors.cardInner }]}>
              <Video size={22} color={colors.coral} /><Text style={{ color: colors.text, fontWeight: '700' }}>Filters ke saath video record karo</Text>
            </Pressable>
            <Pressable onPress={() => setShowAttach(false)} style={styles.ghostButton}><Text style={{ color: colors.muted }}>Band karo</Text></Pressable>
          </View>
      </SheetModal>
      <SheetModal visible={!!actionFor} onClose={() => setActionFor(null)}>
          <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.line }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
              {REACTIONS.map(emoji => (
                <Pressable key={emoji} accessibilityLabel={`React ${emoji}`} onPress={() => { void hapticTabSelect(); void act(async () => {
                  if (!actionFor) return;
                  const mine = actionFor.reactions.find(r => r.userId === me)?.emoji === emoji;
                  const updated = await reactToMessage(activeRoom.id, actionFor.id, mine ? '' : emoji);
                  setMessages(current => current.map(item => item.id === updated.id ? updated : item));
                  setActionFor(null);
                }); }} style={styles.emojiButton}><Text style={{ fontSize: 26 }}>{emoji}</Text></Pressable>
              ))}
            </View>
            <Pressable onPress={() => { setReplyTo(actionFor); setEditing(null); setActionFor(null); }} style={[styles.attachRow, { backgroundColor: colors.cardInner }]}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>↩ Reply karo</Text>
            </Pressable>
            {actionFor?.kind === 'image' && !actionFor.deleted && (
              <>
                <Pressable accessibilityLabel="Save photo to gallery" onPress={() => actionFor && runImageAction(actionFor, 'save')} style={[styles.attachRow, { backgroundColor: colors.cardInner }]}>
                  <Download size={19} color={colors.coral} /><Text style={{ color: colors.text, fontWeight: '700' }}>Gallery me save karo (original HD)</Text>
                </Pressable>
                <Pressable accessibilityLabel="Share photo" onPress={() => actionFor && runImageAction(actionFor, 'share')} style={[styles.attachRow, { backgroundColor: colors.cardInner }]}>
                  <Share2 size={19} color={colors.coral} /><Text style={{ color: colors.text, fontWeight: '700' }}>Photo share karo</Text>
                </Pressable>
                <Pressable accessibilityLabel="Copy photo" onPress={() => actionFor && runImageAction(actionFor, 'copy')} style={[styles.attachRow, { backgroundColor: colors.cardInner }]}>
                  <Copy size={19} color={colors.coral} /><Text style={{ color: colors.text, fontWeight: '700' }}>Photo copy karo</Text>
                </Pressable>
              </>
            )}
            {actionFor && actionFor.kind !== 'system' && (
              <Pressable onPress={() => void act(async () => {
                const result = await pinRoomMessage(activeRoom.id, actionFor.id, !pinnedIds.includes(actionFor.id));
                setPinnedIds(result.pinnedMessageIds);
                setMessages(current => current.some(item => item.id === result.message.id) ? current : [...current, result.message]);
                setActionFor(null);
              })} style={[styles.attachRow, { backgroundColor: colors.cardInner }]}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>📌 {pinnedIds.includes(actionFor.id) ? 'Pin hatao' : 'Message pin karo'}</Text>
              </Pressable>
            )}
            {actionFor?.userId === me && actionFor.kind === 'text' && !actionFor.deleted && (
              <Pressable onPress={() => { setEditing(actionFor); setDraft(actionFor.text); setReplyTo(null); setActionFor(null); }} style={[styles.attachRow, { backgroundColor: colors.cardInner }]}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>✏️ Edit karo</Text>
              </Pressable>
            )}
            {actionFor?.userId === me && !actionFor.deleted && (
              <Pressable onPress={() => Alert.alert('Message hata dun? 🐣', 'Ye message sabke liye delete ho jayega.', [
                { text: 'Nahi rakho', style: 'cancel' },
                { text: 'Haan hata do', style: 'destructive', onPress: () => void act(async () => {
                  if (!actionFor) return;
                  const updated = await deleteRoomMessage(activeRoom.id, actionFor.id);
                  setMessages(current => current.map(item => item.id === updated.id ? updated : item));
                  setActionFor(null);
                }) },
              ])} style={[styles.attachRow, { backgroundColor: colors.cardInner }]}>
                <Trash2 size={18} color={colors.danger} /><Text style={{ color: colors.danger, fontWeight: '700' }}>Delete karo</Text>
              </Pressable>
            )}
            <Pressable onPress={() => setActionFor(null)} style={styles.ghostButton}><Text style={{ color: colors.muted }}>Band karo</Text></Pressable>
          </View>
      </SheetModal>
      <SheetModal visible={showMembers} onClose={() => setShowMembers(false)}>
          <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.line }]}>
            <Text style={[styles.sheetTitle, { color: colors.text }]}>{activeRoom.name}</Text>
            <Pressable onPress={() => { setShowMembers(false); setShowIcon(true); }} style={[styles.attachRow, { backgroundColor: colors.cardInner }]}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>🖼️ Group icon badlo</Text>
            </Pressable>
            <Text style={{ color: colors.muted, fontSize: 13 }}>Invite code doston ko bhejo:</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text selectable style={{ color: colors.coral, fontSize: 26, fontWeight: '900', letterSpacing: 4 }}>{activeRoom.inviteCode}</Text>
              <Pressable accessibilityLabel="Copy invite code" onPress={() => void copyInviteCode()} style={[styles.iconButton, { backgroundColor: colors.cardInner, borderColor: colors.line, borderWidth: 1 }]}>
                <Copy size={19} color={colors.text} />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 260 }}>
              {activeRoom.members.map(member => (
                <View key={member.userId} style={styles.memberRow}>
                  <PixelAvatar spriteId={member.avatarId ?? 'male-01'} size={36} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontWeight: '700' }}>{member.displayName}{member.userId === me ? ' (You)' : ''}</Text>
                    <Text style={{ color: member.online ? colors.green : colors.muted, fontSize: 12 }}>{member.online ? 'online' : 'offline'}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>
            <Pressable onPress={() => {
              Alert.alert('Room chhodna hai?', 'Tum is room se bahar ho jaoge. Invite code se wapas aa sakte ho.', [
                { text: 'Nahi', style: 'cancel' },
                { text: 'Chhodo', style: 'destructive', onPress: () => void act(async () => {
                  await leaveRoom(activeRoom.id);
                  setShowMembers(false);
                  setActiveRoomId(null);
                  await refreshRooms();
                }) },
              ]);
            }} style={[styles.attachRow, { backgroundColor: colors.cardInner }]}>
              <Text style={{ color: colors.danger, fontWeight: '700' }}>Room chhodo</Text>
            </Pressable>
            <Pressable onPress={() => setShowMembers(false)} style={styles.ghostButton}><Text style={{ color: colors.muted }}>Band karo</Text></Pressable>
          </View>
      </SheetModal>
      <SheetModal visible={showWallpaper} onClose={() => setShowWallpaper(false)}>
          <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.line }]}>
            <Text style={[styles.sheetTitle, { color: colors.text }]}>Chat background</Text>
            <Text style={{ color: colors.muted, fontSize: 13 }}>Background poore group ke liye badlega, sabko wahi dikhega.</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {WALLPAPERS.map(item => (
                <Pressable key={item.id} accessibilityLabel={`Wallpaper ${item.label}`} onPress={() => void applyWallpaperPreset(item.id)}
                  style={[styles.wallpaperSwatch, { backgroundColor: item.bg, borderColor: sharedWallpaper?.kind === 'preset' && sharedWallpaper.id === item.id ? colors.green : colors.line }]}>
                  <Text style={{ color: '#FFF8EC', fontSize: 11, fontWeight: '700' }}>{item.label}</Text>
                </Pressable>
              ))}
              <Pressable accessibilityLabel="Wallpaper from gallery photo" onPress={() => void pickWallpaperPhoto()}
                style={[styles.wallpaperSwatch, { backgroundColor: colors.cardInner, borderColor: sharedWallpaper?.kind === 'photo' ? colors.green : colors.line }]}>
                <ImageIcon size={20} color={colors.coral} />
                <Text style={{ color: colors.text, fontSize: 11, fontWeight: '700' }}>Meri photo</Text>
              </Pressable>
            </View>
            <Pressable onPress={() => setShowWallpaper(false)} style={styles.ghostButton}><Text style={{ color: colors.muted }}>Band karo</Text></Pressable>
          </View>
      </SheetModal>
      <SheetModal visible={showIcon} onClose={() => setShowIcon(false)}>
        <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.line }]}>
          <Text style={[styles.sheetTitle, { color: colors.text }]}>Group icon badlo</Text>
          <View style={{ alignItems: 'center' }}>
            <View style={[styles.roomAvatar, { width: 84, height: 84, borderRadius: 42, backgroundColor: '#F3E2BC', borderColor: '#C98A4B' }]}>
              <RoomIconView room={activeRoom} fallbackSprite={spriteId} size={66} />
            </View>
            <Text style={{ color: colors.muted, fontSize: 12, marginTop: 8 }}>Icon poore group ko dikhega</Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
            {['🥗', '💪', '🔥', '🍎', '☕', '🎉', '🏋️', '🌻', '🐣', '🍓'].map(emoji => (
              <Pressable key={emoji} accessibilityLabel={`Group icon ${emoji}`} onPress={() => void applyRoomIcon(() => setRoomIconEmoji(activeRoom.id, emoji))}
                style={[styles.iconChoice, { backgroundColor: colors.cardInner, borderColor: colors.line }]}>
                <Text style={{ fontSize: 24 }}>{emoji}</Text>
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
            {['male-01', 'male-02', 'male-03', 'female-01', 'female-02', 'female-03'].map(id => (
              <Pressable key={id} accessibilityLabel="Group icon sprite" onPress={() => void applyRoomIcon(() => setRoomIconPreset(activeRoom.id, id))}
                style={[styles.iconChoice, { backgroundColor: '#F3E2BC', borderColor: '#C98A4B' }]}>
                <PixelAvatar spriteId={id} size={38} />
              </Pressable>
            ))}
          </View>
          <Pressable onPress={() => void pickRoomIconPhoto(false)} style={[styles.attachRow, { backgroundColor: colors.cardInner }]}>
            <ImageIcon size={22} color={colors.coral} /><Text style={{ color: colors.text, fontWeight: '700' }}>Gallery se photo</Text>
          </Pressable>
          <Pressable onPress={() => void pickRoomIconPhoto(true)} style={[styles.attachRow, { backgroundColor: colors.cardInner }]}>
            <Camera size={22} color={colors.coral} /><Text style={{ color: colors.text, fontWeight: '700' }}>Camera se photo</Text>
          </Pressable>
          <Pressable onPress={() => setShowIcon(false)} style={styles.ghostButton}><Text style={{ color: colors.muted }}>Band karo</Text></Pressable>
        </View>
      </SheetModal>
      <ChatCamera
        visible={showCamera}
        onClose={() => setShowCamera(false)}
        onPhoto={sendCameraPhoto}
        onVideo={sendCameraVideo}
        colors={{ accent: colors.coral, onAccent: colors.onAccent, surface: colors.card, text: colors.text }}
      />
      <Modal visible={!!fullImage} transparent animationType="fade" onRequestClose={() => setFullImage(null)}>
        <View style={styles.fullImageWrap}>
          <Pressable accessibilityLabel="Close full screen photo" onPress={() => setFullImage(null)} style={{ flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center' }}>
            {fullImage?.uri && !fullImageFailed
              ? <Image source={{ uri: fullImage.uri }} style={{ width: '100%', height: '100%' }} resizeMode="contain" onError={() => setFullImageFailed(true)} />
              : (
                <View style={{ alignItems: 'center', gap: 10 }}>
                  {!fullImageFailed && <ActivityIndicator color="#fff" />}
                  <Text style={{ color: '#fff', fontWeight: '700', textAlign: 'center', paddingHorizontal: 24 }}>{fullImageFailed ? 'Ye original format is phone par preview nahi hota. Neeche Save ya Share se original file milegi.' : 'Original HD photo load ho rahi hai'}</Text>
                </View>
              )}
          </Pressable>
          {!!fullImage && (
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', alignSelf: 'center', fontWeight: '800', fontSize: 12 }}>{roomImageSizeLabel(fullImage.message.bytes)}</Text>
              <Pressable accessibilityLabel="Save photo to gallery" onPress={() => runImageAction(fullImage.message, 'save')} style={[styles.headerButton, { backgroundColor: colors.coral }]}>
                <Download size={17} color={colors.onAccent} /><Text style={{ color: colors.onAccent, fontWeight: '800', fontSize: 13 }}>Save</Text>
              </Pressable>
              <Pressable accessibilityLabel="Share photo" onPress={() => runImageAction(fullImage.message, 'share')} style={[styles.headerButton, { backgroundColor: colors.cardInner }]}>
                <Share2 size={17} color={colors.text} /><Text style={{ color: colors.text, fontWeight: '800', fontSize: 13 }}>Share</Text>
              </Pressable>
              <Pressable accessibilityLabel="Copy photo" onPress={() => runImageAction(fullImage.message, 'copy')} style={[styles.headerButton, { backgroundColor: colors.cardInner }]}>
                <Copy size={17} color={colors.text} /><Text style={{ color: colors.text, fontWeight: '800', fontSize: 13 }}>Copy</Text>
              </Pressable>
              <Pressable accessibilityLabel="Close full screen photo" onPress={() => setFullImage(null)} style={[styles.headerButton, { backgroundColor: colors.cardInner }]}>
                <X size={17} color={colors.text} /><Text style={{ color: colors.text, fontWeight: '800', fontSize: 13 }}>Band karo</Text>
              </Pressable>
            </View>
          )}
        </View>
      </Modal>
    </KeyboardAvoidingView>
    </ChatTransition>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 28 },
  emptyCard: { marginHorizontal: 22, marginTop: 54, alignItems: 'center', gap: 12, padding: 28, borderRadius: 28, borderWidth: 1.5, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.2, shadowRadius: 16, elevation: 6 },
  emptyIcon: { width: 76, height: 76, borderRadius: 38, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  bigTitle: { fontSize: 30, fontWeight: '900', letterSpacing: -0.6 },
  listHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingTop: 14, paddingBottom: 8 },
  headerButton: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 16, paddingVertical: 11, borderRadius: 999, borderWidth: 1, borderColor: 'transparent', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.18, shadowRadius: 8, elevation: 4 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginBottom: 10, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 999, borderWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.12, shadowRadius: 7, elevation: 3 },
  error: { marginHorizontal: 18, marginVertical: 6, fontSize: 13 },
  roomRow: { flexDirection: 'row', alignItems: 'center', gap: 13, marginHorizontal: 14, marginVertical: 5, paddingHorizontal: 15, paddingVertical: 14, borderRadius: 22, borderWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.16, shadowRadius: 10, elevation: 4 },
  roomAvatar: { width: 56, height: 56, borderRadius: 28, borderWidth: 2, alignItems: 'center', justifyContent: 'center', overflow: 'visible', shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.2, shadowRadius: 6, elevation: 3 },
  onlineDot: { position: 'absolute', right: 1, bottom: 2, width: 13, height: 13, borderRadius: 7, borderWidth: 2 },
  unreadBadge: { minWidth: 21, height: 21, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  modalWrap: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { borderTopLeftRadius: 30, borderTopRightRadius: 30, borderWidth: 1, borderBottomWidth: 0, padding: 24, gap: 15, paddingBottom: 36, shadowColor: '#000', shadowOffset: { width: 0, height: -6 }, shadowOpacity: 0.28, shadowRadius: 18, elevation: 14 },
  sheetTitle: { fontSize: 21, fontWeight: '900', letterSpacing: -0.3 },
  input: { borderWidth: 1.5, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, fontSize: 16 },
  primaryButton: { borderRadius: 999, paddingVertical: 15, alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.22, shadowRadius: 9, elevation: 5 },
  ghostButton: { alignItems: 'center', paddingVertical: 8 },
  roomHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 10, borderBottomWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.18, shadowRadius: 9, elevation: 6 },
  iconButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  dayChip: { alignSelf: 'center', borderWidth: 1, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 5, marginVertical: 11, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.16, shadowRadius: 5, elevation: 2 },
  loadOlder: { alignSelf: 'center', borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, marginBottom: 10 },
  bubbleRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 7, marginVertical: 3 },
  bubbleRowOwn: { justifyContent: 'flex-end' },
  bubbleRowOther: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '78%', borderRadius: 19, paddingHorizontal: 13, paddingVertical: 9, shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.2, shadowRadius: 6, elevation: 3 },
  quote: { borderLeftWidth: 4, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 6, marginBottom: 6 },
  reactionChip: { alignSelf: 'flex-start', borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, marginTop: 5 },
  imageBox: { width: 230, height: 230, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.25)' },
  voicePlay: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  speedChip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4, minWidth: 38, alignItems: 'center', flexShrink: 0 },
  replyBar: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 10, marginBottom: 6, borderWidth: 1, borderRadius: 14, paddingHorizontal: 13, paddingVertical: 9 },
  emojiRow: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: 10, marginBottom: 6, borderWidth: 1, borderRadius: 16, padding: 8 },
  emojiButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, marginHorizontal: 12, marginBottom: 118, borderWidth: 1.5, borderRadius: 28, paddingHorizontal: 7, paddingVertical: 7, shadowColor: '#000', shadowOffset: { width: 0, height: 7 }, shadowOpacity: 0.3, shadowRadius: 14, elevation: 10 },
  roundButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  attachRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 14, paddingHorizontal: 15, paddingVertical: 14 },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  headerIcon: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  pinnedBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 12, marginTop: 8, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 16, borderWidth: 1.5, shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.18, shadowRadius: 7, elevation: 4 },
  systemChip: { alignSelf: 'center', borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6, marginVertical: 7, maxWidth: '88%' },
  iconChoice: { width: 52, height: 52, borderRadius: 26, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  wallpaperSwatch: { width: 92, height: 92, borderRadius: 16, borderWidth: 2, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 6 },
  fullImageWrap: { flex: 1, backgroundColor: 'rgba(0,0,0,0.94)', alignItems: 'center', justifyContent: 'center', padding: 14 },
});
