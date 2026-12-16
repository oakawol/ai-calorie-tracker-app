import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, Text, useColorScheme, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, Download, X } from 'lucide-react-native';
import { dmChatTheme } from '../shared/chatContrast';
import {
  roomVideoFullLabel,
  roomVideoSizeLabel,
  type RoomVideoSaveProgress,
} from '../shared/roomVideoSave';
import { roomMediaCachedUriSync, roomVideoSource, type RoomMessage } from '../src/lib/roomChat';
import { startRoomVideoSave, type RoomVideoSaveTask } from '../src/lib/roomVideoActions';
import { hapticButtonPress, hapticStrongSelection } from '../src/utils/haptics';

type SaveState = 'idle' | 'saving' | 'saved' | 'permission' | 'error';

function VideoPlayer({ source, module }: {
  source: { uri: string; headers: Record<string, string> };
  module: typeof import('expo-video');
}) {
  const { VideoView, useVideoPlayer } = module;
  const player = useVideoPlayer(source, instance => { instance.play(); });
  return <VideoView player={player} style={{ width: '100%', height: '100%' }} contentFit="contain" nativeControls />;
}

export default function RoomVideoModal({ roomId, message, autoSave = false, onClose, onSaved }: {
  roomId: string;
  message: RoomMessage | null;
  autoSave?: boolean;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const scheme = useColorScheme();
  const dark = scheme !== 'light';
  const dm = dmChatTheme(scheme);
  const insets = useSafeAreaInsets();
  const [source, setSource] = useState<{ uri: string; headers: Record<string, string> } | null>(null);
  const [videoModule, setVideoModule] = useState<typeof import('expo-video') | null>(null);
  const [loadError, setLoadError] = useState('');
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveError, setSaveError] = useState('');
  const [progress, setProgress] = useState<RoomVideoSaveProgress>({ writtenBytes: 0, totalBytes: 0, fraction: 0 });
  const saveTaskRef = useRef<RoomVideoSaveTask | null>(null);
  const autoSavedForRef = useRef('');
  const messageRef = useRef<RoomMessage | null>(message);
  messageRef.current = message;

  const startSave = useCallback(async () => {
    const current = messageRef.current;
    if (!current || saveTaskRef.current) return;
    void hapticStrongSelection();
    setSaveState('saving');
    setSaveError('');
    setProgress({ writtenBytes: 0, totalBytes: current.bytes, fraction: 0 });
    const task = startRoomVideoSave(roomId, current, next => {
      if (messageRef.current?.id === current.id) setProgress(next);
    });
    saveTaskRef.current = task;
    try {
      const result = await task.promise;
      if (messageRef.current?.id !== current.id) return;
      if (result === 'saved') {
        setProgress({ writtenBytes: current.bytes, totalBytes: current.bytes, fraction: 1 });
        setSaveState('saved');
        void hapticStrongSelection();
        onSaved?.();
      } else if (result === 'permission') {
        setSaveState('permission');
      } else {
        setSaveState('idle');
      }
    } catch (error) {
      if (messageRef.current?.id !== current.id) return;
      setSaveError(error instanceof Error ? error.message : 'Video could not be saved. Please try again.');
      setSaveState('error');
    } finally {
      if (saveTaskRef.current === task) saveTaskRef.current = null;
    }
  }, [onSaved, roomId]);

  useEffect(() => {
    if (!message) {
      setSource(null);
      setLoadError('');
      setSaveState('idle');
      setSaveError('');
      autoSavedForRef.current = '';
      return;
    }
    let alive = true;
    const savedUri = message.localUri ?? roomMediaCachedUriSync(roomId, message);
    setSource(savedUri ? { uri: savedUri, headers: {} } : null);
    setLoadError('');
    setSaveState('idle');
    setSaveError('');
    setProgress({ writtenBytes: 0, totalBytes: message.bytes, fraction: 0 });
    if (message.localUri) {
      void import('expo-video')
        .then(mod => {
          if (!alive) return;
          setVideoModule(mod);
          setSource({ uri: message.localUri!, headers: {} });
        })
        .catch(() => { if (alive) setLoadError('Video could not be opened.'); });
    } else {
      void Promise.all([import('expo-video'), roomVideoSource(roomId, message.id, message)])
        .then(([mod, nextSource]) => {
          if (!alive) return;
          setVideoModule(mod);
          setSource(nextSource);
        })
        .catch(() => { if (alive) setLoadError('Video could not be opened.'); });
    }
    return () => { alive = false; };
  }, [message?.id, message?.localUri, roomId]);

  useEffect(() => {
    if (!message || !autoSave || autoSavedForRef.current === message.id) return;
    autoSavedForRef.current = message.id;
    void startSave();
  }, [autoSave, message, startSave]);

  const close = useCallback(() => {
    void hapticButtonPress();
    void saveTaskRef.current?.cancel();
    saveTaskRef.current = null;
    onClose();
  }, [onClose]);

  const cancelSave = useCallback(() => {
    void hapticStrongSelection();
    void saveTaskRef.current?.cancel();
  }, []);

  const percent = Math.round(progress.fraction * 100);
  const cardBackground = dark ? '#1C1C28' : '#F6F7FA';
  const cardLine = dark ? '#3E4252' : '#E2E5EE';

  return (
    <Modal visible={!!message} animationType="fade" onRequestClose={close} presentationStyle="fullScreen">
      <View style={{ flex: 1, backgroundColor: dark ? '#000000' : '#FFFFFF', paddingTop: insets.top + 10, paddingBottom: insets.bottom + 14, paddingHorizontal: 16 }}>
        <View style={{ flex: 1, borderRadius: 28, overflow: 'hidden', backgroundColor: '#05060A' }}>
          {message && source && videoModule ? (
            <VideoPlayer source={source} module={videoModule} />
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 28 }}>
              {!loadError && <ActivityIndicator color="#FFFFFF" />}
              <Text style={{ color: '#FFFFFF', fontSize: 15, lineHeight: 21, fontWeight: '700', textAlign: 'center', includeFontPadding: true }}>
                {loadError || 'Loading video'}
              </Text>
            </View>
          )}
          <Pressable
            accessibilityLabel="Close full screen video"
            onPress={close}
            style={{ position: 'absolute', left: 16, top: 16, width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(0,0,0,0.82)', alignItems: 'center', justifyContent: 'center' }}
          >
            <X size={24} color="#FFFFFF" strokeWidth={2.5} />
          </Pressable>
          <Pressable
            accessibilityLabel="Save video to Gallery"
            disabled={!message || saveState === 'saving' || saveState === 'saved'}
            onPress={() => void startSave()}
            style={{ position: 'absolute', right: 16, top: 16, width: 46, height: 46, borderRadius: 23, backgroundColor: '#FFA637', alignItems: 'center', justifyContent: 'center', opacity: saveState === 'saving' ? 0.65 : 1 }}
          >
            <Download size={23} color="#2D1E05" strokeWidth={2.6} />
          </Pressable>
        </View>

        {!!message && saveState === 'idle' && (
          <View style={{ paddingTop: 14, gap: 12 }}>
            <View style={{ borderRadius: 24, borderWidth: 1, borderColor: cardLine, backgroundColor: cardBackground, paddingHorizontal: 20, paddingVertical: 16, gap: 4 }}>
              <Text style={{ color: dm.text, fontSize: 19, lineHeight: 24, fontWeight: '900', includeFontPadding: true }}>Original stored video</Text>
              <Text style={{ color: dm.muted, fontSize: 15, lineHeight: 20, fontWeight: '600', fontVariant: ['tabular-nums'], includeFontPadding: true }}>{roomVideoFullLabel(message)}</Text>
            </View>
            <Pressable
              accessibilityLabel="Save to Gallery"
              onPress={() => void startSave()}
              style={{ minHeight: 60, borderRadius: 24, backgroundColor: '#FFA637', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 18 }}
            >
              <Download size={23} color="#2D1E05" strokeWidth={2.6} />
              <Text style={{ color: '#2D1E05', fontSize: 19, lineHeight: 24, fontWeight: '900', includeFontPadding: true }}>Save to Gallery</Text>
            </Pressable>
          </View>
        )}

        {!!message && saveState === 'saving' && (
          <View style={{ marginTop: 14, borderRadius: 26, borderWidth: 1, borderColor: cardLine, backgroundColor: cardBackground, padding: 20, gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
              <Text style={{ color: dm.text, fontSize: 21, lineHeight: 26, fontWeight: '900', includeFontPadding: true }}>Saving video…</Text>
              <Text style={{ color: '#FFA637', fontSize: 21, lineHeight: 26, fontWeight: '900', fontVariant: ['tabular-nums'], includeFontPadding: true }}>{percent}%</Text>
            </View>
            <View style={{ height: 10, borderRadius: 999, overflow: 'hidden', backgroundColor: cardLine }}>
              <View style={{ width: `${percent}%`, height: '100%', borderRadius: 999, backgroundColor: '#FFA637' }} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
              <Text style={{ flex: 1, color: dm.muted, fontSize: 14, lineHeight: 19, fontWeight: '600', fontVariant: ['tabular-nums'], includeFontPadding: true }}>
                {roomVideoSizeLabel(progress.writtenBytes)} of {roomVideoSizeLabel(progress.totalBytes || message.bytes)}
              </Text>
              <Pressable
                accessibilityLabel="Cancel saving video"
                onPress={cancelSave}
                style={{ minHeight: 46, borderRadius: 18, backgroundColor: '#FF505A', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 17, lineHeight: 22, fontWeight: '900', includeFontPadding: true }}>Cancel</Text>
              </Pressable>
            </View>
          </View>
        )}

        {saveState === 'saved' && (
          <View style={{ paddingTop: 14, gap: 12 }}>
            <View style={{ borderRadius: 26, backgroundColor: '#23B469', paddingHorizontal: 20, paddingVertical: 18, alignItems: 'center', gap: 3 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Check size={23} color="#FFFFFF" strokeWidth={3} />
                <Text style={{ color: '#FFFFFF', fontSize: 21, lineHeight: 26, fontWeight: '900', includeFontPadding: true }}>Saved to Gallery</Text>
              </View>
              <Text style={{ color: '#E1FFF0', fontSize: 14, lineHeight: 19, fontWeight: '600', includeFontPadding: true }}>Original quality saved</Text>
            </View>
            <Pressable
              accessibilityLabel="Done"
              onPress={close}
              style={{ minHeight: 52, borderRadius: 20, borderWidth: 1, borderColor: cardLine, backgroundColor: cardBackground, alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={{ color: dm.text, fontSize: 18, lineHeight: 23, fontWeight: '900', includeFontPadding: true }}>Done</Text>
            </Pressable>
          </View>
        )}

        {saveState === 'permission' && (
          <View style={{ marginTop: 14, borderRadius: 26, borderWidth: 1, borderColor: cardLine, backgroundColor: cardBackground, padding: 20, alignItems: 'center', gap: 12 }}>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: '#FF505A', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#FFFFFF', fontSize: 34, lineHeight: 40, fontWeight: '900', includeFontPadding: true }}>!</Text>
            </View>
            <Text style={{ color: dm.text, fontSize: 20, lineHeight: 25, fontWeight: '900', textAlign: 'center', includeFontPadding: true }}>Gallery permission is off</Text>
            <Pressable
              accessibilityLabel="Open Settings"
              onPress={() => { void hapticStrongSelection(); void Linking.openSettings(); }}
              style={{ alignSelf: 'stretch', minHeight: 52, borderRadius: 18, backgroundColor: '#FFA637', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 }}
            >
              <Text style={{ color: '#2D1E05', fontSize: 18, lineHeight: 23, fontWeight: '900', includeFontPadding: true }}>Open Settings</Text>
            </Pressable>
          </View>
        )}

        {saveState === 'error' && (
          <View style={{ marginTop: 14, borderRadius: 26, borderWidth: 1, borderColor: cardLine, backgroundColor: cardBackground, padding: 20, gap: 12 }}>
            <Text style={{ color: dm.text, fontSize: 18, lineHeight: 24, fontWeight: '800', textAlign: 'center', includeFontPadding: true }}>{saveError}</Text>
            <Pressable
              accessibilityLabel="Try saving video again"
              onPress={() => void startSave()}
              style={{ minHeight: 52, borderRadius: 18, backgroundColor: '#FFA637', alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={{ color: '#2D1E05', fontSize: 18, lineHeight: 23, fontWeight: '900', includeFontPadding: true }}>Try again</Text>
            </Pressable>
          </View>
        )}
      </View>
    </Modal>
  );
}
