import React, { useEffect, useRef, useState } from 'react';
import { Animated, Modal, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { Copy, Download, ExternalLink, Pin, PinOff, Plus, Reply, RotateCcw, Share2, Trash2 } from 'lucide-react-native';
import { dmChatTheme } from '../shared/chatContrast';
import { firstChatLinkUrl } from '../shared/linkPreview';
import type { RoomMessage } from '../src/lib/roomChat';
import { hapticButtonPress, hapticRingTick, hapticStrongSelection, hapticTabSelect } from '../src/utils/haptics';
import GuardedBlurView from './GuardedBlurView';
import { EnterMotion, FeedbackPressable } from './Motion';
import ReactionBurstOverlay from './ReactionBurstOverlay';
import EmojiReactionPicker from './EmojiReactionPicker';
import { addRecentReaction, DEFAULT_QUICK_REACTIONS, loadReactionPrefs, saveQuickReactions, saveRecentReactions } from '../src/lib/emojiReactions';

export const MESSAGE_REACTIONS = ['❤️', '😂', '😮', '😢', '😡', '👍'];

function previewLabel(message: RoomMessage): string {
  if (message.kind === 'image') return message.text || 'Photo';
  if (message.kind === 'video') return message.text || 'Video';
  if (message.kind === 'voice') return 'Voice note';
  if (message.kind === 'document') return message.fileName || 'Document';
  if (message.kind === 'steps') return message.text || 'Steps today';
  return message.text;
}

function HoldableReactionButton({
  emoji,
  buttonStyle,
  emojiStyle,
  onReact,
  onChargeChange,
  claimReaction,
}: {
  emoji: string;
  buttonStyle: object;
  emojiStyle: object;
  onReact: (emoji: string, options?: { burst?: boolean }) => void;
  onChargeChange: (emoji: string | null) => void;
  claimReaction: () => boolean;
}) {
  const chargeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const burstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chargedRef = useRef(false);
  const sentRef = useRef(false);

  const clearTimers = () => {
    if (chargeTimerRef.current) clearTimeout(chargeTimerRef.current);
    if (burstTimerRef.current) clearTimeout(burstTimerRef.current);
    chargeTimerRef.current = null;
    burstTimerRef.current = null;
  };

  const send = (options?: { burst?: boolean }) => {
    if (sentRef.current) return;
    // Two fingers on two emojis must not send two racing reactions.
    if (!claimReaction()) { sentRef.current = true; return; }
    sentRef.current = true;
    onReact(emoji, options);
  };

  useEffect(() => () => {
    clearTimers();
    // Unmounting mid hold (more row toggled, message deleted) must not leave
    // the charging emoji stuck on screen.
    onChargeChange(null);
  }, [onChargeChange]);

  return (
    <FeedbackPressable
      accessibilityLabel={`React ${emoji}. Hold to burst`}
      onPressIn={() => {
        clearTimers();
        chargedRef.current = false;
        sentRef.current = false;
        chargeTimerRef.current = setTimeout(() => {
          chargedRef.current = true;
          void hapticRingTick();
          onChargeChange(emoji);
          burstTimerRef.current = setTimeout(() => {
            if (sentRef.current) return;
            onChargeChange(null);
            void hapticStrongSelection();
            send({ burst: true });
          }, 430);
        }, 220);
      }}
      onPressOut={() => {
        const wasCharged = chargedRef.current;
        clearTimers();
        onChargeChange(null);
        if (sentRef.current) return;
        if (wasCharged) {
          void hapticStrongSelection();
          send({ burst: true });
        } else {
          void hapticTabSelect();
          send();
        }
      }}
      onPress={() => send()}
      style={({ pressed }) => [buttonStyle, pressed && { transform: [{ scale: 0.9 }] }]}
    >
      <Text style={emojiStyle}>{emoji}</Text>
    </FeedbackPressable>
  );
}

export default function MessageActionOverlay({ message, own, pinned, reactionsOnly = false, onClose, onReact, onReply, onPin, onDeleteForMe, onUnsend, onSaveVideo, onOpenLink, onCopyLink, onShareLink }: {
  message: RoomMessage | null;
  own: boolean;
  pinned: boolean;
  reactionsOnly?: boolean;
  onClose: () => void;
  onReact: (emoji: string, options?: { burst?: boolean }) => void;
  onReply: () => void;
  onPin: () => void;
  onDeleteForMe: () => void;
  onUnsend: () => void;
  onSaveVideo?: () => void;
  onOpenLink?: (url: string) => void;
  onCopyLink?: (url: string) => void;
  onShareLink?: (url: string) => void;
}) {
  const scheme = useColorScheme();
  const dm = dmChatTheme(scheme);
  const dark = scheme !== 'light';
  const progress = useRef(new Animated.Value(0)).current;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [quickReactions, setQuickReactions] = useState<string[]>(DEFAULT_QUICK_REACTIONS);
  const [recentReactions, setRecentReactions] = useState<string[]>([]);
  const [chargingEmoji, setChargingEmoji] = useState<string | null>(null);
  const reactionClaimedRef = useRef(false);
  const claimReaction = () => {
    if (reactionClaimedRef.current) return false;
    reactionClaimedRef.current = true;
    return true;
  };
  const visible = !!message && !message.deleted;

  useEffect(() => {
    reactionClaimedRef.current = false;
    setPickerOpen(false);
    setChargingEmoji(null);
    progress.setValue(0);
    if (!visible) return;
    Animated.spring(progress, { toValue: 1, damping: 18, stiffness: 260, mass: 0.78, useNativeDriver: true }).start();
  }, [progress, visible, message?.id]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    void loadReactionPrefs().then(prefs => {
      if (!alive) return;
      setQuickReactions(prefs.quick);
      setRecentReactions(prefs.recent);
    });
    return () => { alive = false; };
  }, [visible]);

  const handleReact = (emoji: string, options?: { burst?: boolean }) => {
    setRecentReactions(current => {
      const next = addRecentReaction(current, emoji);
      saveRecentReactions(next);
      return next;
    });
    onReact(emoji, options);
  };

  if (!visible || !message) return null;
  const align = own ? 'flex-end' : 'flex-start';
  const linkUrl = message.linkPreview?.finalUrl || message.linkPreview?.url || firstChatLinkUrl(message.text);
  const menuBackground = dark ? 'rgba(24,24,32,0.78)' : 'rgba(255,255,255,0.88)';
  const pillBackground = dark ? 'rgba(20,20,28,0.80)' : 'rgba(255,255,255,0.90)';
  const glassBorder = dark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.10)';
  const textColor = dark ? '#FFFFFF' : '#111111';
  const mutedColor = dark ? '#A8A8A8' : '#666666';
  const liftStyle = {
    opacity: progress,
    transform: [
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) },
      { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
    ],
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <FeedbackPressable
        feedback={false}
        accessibilityLabel="Close message options"
        onPress={onClose}
        style={[styles.backdrop, pickerOpen && styles.backdropSheet, { backgroundColor: dark ? 'rgba(18,18,24,0.54)' : 'rgba(245,245,248,0.58)' }]}
      >
        <GuardedBlurView intensity={48} tint={dark ? 'dark' : 'light'} fallbackColor={dark ? 'rgba(18,18,24,0.78)' : 'rgba(245,245,248,0.82)'} />
        {pickerOpen ? (
          <EmojiReactionPicker
            quick={quickReactions}
            recent={recentReactions}
            onQuickChange={next => { setQuickReactions(next); saveQuickReactions(next); }}
            onSelect={emoji => { if (claimReaction()) handleReact(emoji); }}
            onClose={() => setPickerOpen(false)}
          />
        ) : (
        <Animated.View onStartShouldSetResponder={() => true} style={[styles.content, { alignItems: align }, liftStyle]}>
          <View style={[styles.reactionPill, { overflow: 'hidden', backgroundColor: pillBackground, borderWidth: StyleSheet.hairlineWidth, borderColor: glassBorder, shadowColor: dark ? '#000000' : '#777777' }]}>
            <GuardedBlurView intensity={60} tint={dark ? 'dark' : 'light'} fallbackColor={pillBackground} />
            {quickReactions.map((emoji, index) => (
              <EnterMotion key={`${index}-${emoji}`} delay={index * 35} style={{ flex: 1, maxWidth: 48 }}>
                <HoldableReactionButton
                  emoji={emoji}
                  buttonStyle={styles.reactionButton}
                  emojiStyle={styles.reactionEmoji}
                  onReact={handleReact}
                  onChargeChange={setChargingEmoji}
                  claimReaction={claimReaction}
                />
              </EnterMotion>
            ))}
            <FeedbackPressable accessibilityLabel="More reactions" onPress={() => { void hapticButtonPress(); setPickerOpen(true); }} style={styles.reactionButton}>
              <Plus size={27} color={mutedColor} strokeWidth={2.2} />
            </FeedbackPressable>
          </View>

          {!reactionsOnly && <View style={[styles.selectedBubble, { alignSelf: align, backgroundColor: own ? dm.own : dm.other, shadowColor: dark ? '#000000' : '#888888' }]}>
            {!own && <Text numberOfLines={1} style={[styles.sender, { color: dm.muted }]}>{message.senderName}</Text>}
            <Text numberOfLines={5} style={[styles.preview, { color: own ? dm.ownText : dm.otherText }]}>{previewLabel(message)}</Text>
            <Text style={[styles.time, { color: own ? dm.ownMeta : dm.otherMeta }]}>
              {new Date(message.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
            </Text>
          </View>}

          {!reactionsOnly && <View style={[styles.menu, { alignSelf: align, overflow: 'hidden', backgroundColor: menuBackground, borderWidth: StyleSheet.hairlineWidth, borderColor: glassBorder, shadowColor: dark ? '#000000' : '#888888' }]}>
            <GuardedBlurView intensity={65} tint={dark ? 'dark' : 'light'} fallbackColor={menuBackground} />
            {message.kind === 'video' && message.mediaStatus !== 'processing' && message.mediaStatus !== 'failed' && onSaveVideo && (
              <FeedbackPressable accessibilityLabel="Save video" onPress={() => { void hapticStrongSelection(); onSaveVideo(); }} style={({ pressed }) => [styles.menuRow, { backgroundColor: '#FFA637', marginHorizontal: 8, marginTop: 2, borderRadius: 18 }, pressed && { opacity: 0.82 }]}>
                <Download size={25} color="#2D1E05" strokeWidth={2.4} />
                <Text style={[styles.menuText, { color: '#2D1E05', fontWeight: '800' }]}>Save video</Text>
              </FeedbackPressable>
            )}
            {!!linkUrl && onOpenLink && (
              <FeedbackPressable accessibilityLabel="Open link" onPress={() => { void hapticStrongSelection(); onOpenLink(linkUrl); }} style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: dark ? '#242424' : '#F2F2F5' }]}>
                <ExternalLink size={24} color={textColor} strokeWidth={2.1} />
                <Text style={[styles.menuText, { color: textColor }]}>Open link</Text>
              </FeedbackPressable>
            )}
            {!!linkUrl && onCopyLink && (
              <FeedbackPressable accessibilityLabel="Copy link" onPress={() => { void hapticStrongSelection(); onCopyLink(linkUrl); }} style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: dark ? '#242424' : '#F2F2F5' }]}>
                <Copy size={24} color={textColor} strokeWidth={2.1} />
                <Text style={[styles.menuText, { color: textColor }]}>Copy link</Text>
              </FeedbackPressable>
            )}
            {!!linkUrl && onShareLink && (
              <FeedbackPressable accessibilityLabel="Share link" onPress={() => { void hapticStrongSelection(); onShareLink(linkUrl); }} style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: dark ? '#242424' : '#F2F2F5' }]}>
                <Share2 size={24} color={textColor} strokeWidth={2.1} />
                <Text style={[styles.menuText, { color: textColor }]}>Share link</Text>
              </FeedbackPressable>
            )}
            <FeedbackPressable accessibilityLabel="Reply" onPress={() => { void hapticButtonPress(); onReply(); }} style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: dark ? '#242424' : '#F2F2F5' }]}>
              <Reply size={25} color={textColor} strokeWidth={2.1} />
              <Text style={[styles.menuText, { color: textColor }]}>Reply</Text>
            </FeedbackPressable>
            <FeedbackPressable accessibilityLabel={pinned ? 'Unpin' : 'Pin'} onPress={() => { void hapticButtonPress(); onPin(); }} style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: dark ? '#242424' : '#F2F2F5' }]}>
              {pinned ? <PinOff size={24} color={textColor} strokeWidth={2.1} /> : <Pin size={24} color={textColor} strokeWidth={2.1} />}
              <Text style={[styles.menuText, { color: textColor }]}>{pinned ? 'Unpin' : 'Pin'}</Text>
            </FeedbackPressable>
            <FeedbackPressable accessibilityLabel={own ? 'Unsend' : 'Delete for me'} onPress={() => { void hapticButtonPress(); if (own) onUnsend(); else onDeleteForMe(); }} style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: dark ? '#2A171B' : '#FFF0F2' }]}>
              {own ? <RotateCcw size={24} color="#FF5C73" strokeWidth={2.1} /> : <Trash2 size={24} color="#FF5C73" strokeWidth={2.1} />}
              <Text style={[styles.menuText, { color: '#FF5C73' }]}>{own ? 'Unsend' : 'Delete for me'}</Text>
            </FeedbackPressable>
          </View>}
        </Animated.View>
        )}
        <ReactionBurstOverlay chargingEmoji={chargingEmoji} />
      </FeedbackPressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', paddingHorizontal: 18, paddingVertical: 34 },
  backdropSheet: { justifyContent: 'flex-end', paddingHorizontal: 0, paddingBottom: 0 },
  content: { width: '100%', maxWidth: 430, alignSelf: 'center', gap: 12 },
  reactionPill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', justifyContent: 'space-between', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 9, shadowOpacity: 0.24, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
  reactionButton: { flex: 1, maxWidth: 48, height: 43, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  reactionEmoji: { fontSize: 29, lineHeight: 36 },
  selectedBubble: { maxWidth: '84%', minWidth: 92, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12, shadowOpacity: 0.28, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 10 },
  sender: { fontSize: 12, lineHeight: 16, fontWeight: '700', marginBottom: 3 },
  preview: { fontSize: 17, lineHeight: 23 },
  time: { alignSelf: 'flex-end', fontSize: 11, lineHeight: 15, marginTop: 5, fontVariant: ['tabular-nums'] },
  menu: { width: 238, maxWidth: '76%', borderRadius: 25, paddingVertical: 8, overflow: 'hidden', shadowOpacity: 0.26, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 9 },
  menuRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 17, paddingHorizontal: 22 },
  menuText: { fontSize: 18, lineHeight: 24, fontWeight: '500' },
  pressed: { transform: [{ scale: 0.92 }], opacity: 0.78 },
});
