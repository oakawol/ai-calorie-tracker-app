import { useStableAnimatedValue } from './useStableAnimatedValue';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Keyboard, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Copy from 'lucide-react-native/icons/copy';
import Download from 'lucide-react-native/icons/download';
import ExternalLink from 'lucide-react-native/icons/external-link';
import Pin from 'lucide-react-native/icons/pin';
import PinOff from 'lucide-react-native/icons/pin-off';
import Plus from 'lucide-react-native/icons/plus';
import Reply from 'lucide-react-native/icons/reply';
import RotateCcw from 'lucide-react-native/icons/rotate-ccw';
import Share2 from 'lucide-react-native/icons/share-2';
import Trash2 from 'lucide-react-native/icons/trash-2';
import XCircle from 'lucide-react-native/icons/x-circle';
import { chatClockLabel } from '../shared/dates';
import { dmChatTheme } from '../shared/chatContrast';
import { chatKeyboardBehavior } from '../shared/chatKeyboard';
import { firstChatLinkUrl, linkPreviewOpenUrl } from '../shared/linkPreview';
import type { RoomMessage } from '../src/lib/roomChat';
import { hapticButtonPress, hapticRingTick, hapticStrongSelection, hapticTabSelect } from '../src/utils/haptics';
import GuardedBlurView from './GuardedBlurView';
import { EnterMotion, FeedbackPressable } from './Motion';
import ReactionBurstOverlay from './ReactionBurstOverlay';
import { addRecentReaction, DEFAULT_QUICK_REACTIONS, loadReactionPrefs, replaceQuickReaction, saveQuickReactions, saveRecentReactions } from '../src/lib/emojiReactionPrefs';

type EmojiPickerComponent = React.ComponentType<{
  quick: string[];
  recent: string[];
  onQuickChange: (quick: string[]) => void;
  onSelect: (emoji: string) => void;
  onClose: () => void;
}>;
// The picker carries the full emoji dataset and its search index. It loads
// on first open (More reactions) instead of with the chat screen, then
// stays cached so every later open is instant. Same dynamic import shape
// as the lazy bridges in app/_layout.tsx.
let cachedEmojiPicker: EmojiPickerComponent | null = null;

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
        // Press out also fires when the finger slides off the button.
        // Sending here made slide off to cancel impossible, so only stop
        // the charge. The send happens in onPress, which fires only when
        // the finger is released on the button.
        clearTimers();
        onChargeChange(null);
      }}
      onPress={() => {
        if (sentRef.current) return;
        const wasCharged = chargedRef.current;
        chargedRef.current = false;
        if (wasCharged) {
          void hapticStrongSelection();
          send({ burst: true });
        } else {
          void hapticTabSelect();
          send();
        }
      }}
      style={({ pressed }) => [buttonStyle, pressed && { transform: [{ scale: 0.9 }] }]}
    >
      <Text maxFontSizeMultiplier={1.1} style={emojiStyle}>{emoji}</Text>
    </FeedbackPressable>
  );
}

export default function MessageActionOverlay({ message, own, pinned, reactionsOnly = false, onClose, onDismiss, onReact, onReply, onPin, onDeleteForMe, onUnsend, onCancelSending, onSaveVideo, onSavePhoto, onSharePhoto, onCopyPhoto, onOpenLink, onCopyLink, onShareLink }: {
  message: RoomMessage | null;
  own: boolean;
  pinned: boolean;
  reactionsOnly?: boolean;
  onClose: () => void;
  onDismiss?: () => void;
  onReact: (emoji: string, options?: { burst?: boolean }) => void;
  onReply: () => void;
  onCancelSending?: () => void;
  onPin: () => void;
  onDeleteForMe: () => void;
  onUnsend: () => void;
  onSaveVideo?: () => void;
  onSavePhoto?: () => void;
  onSharePhoto?: () => void;
  onCopyPhoto?: () => void;
  onOpenLink?: (url: string) => void;
  onCopyLink?: (url: string) => void;
  onShareLink?: (url: string) => void;
}) {
  const scheme = useColorScheme();
  const insets = useSafeAreaInsets();
  const dm = dmChatTheme(scheme);
  const dark = scheme !== 'light';
  const progress = useStableAnimatedValue(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [EmojiPicker, setEmojiPicker] = useState<EmojiPickerComponent | null>(() => cachedEmojiPicker);
  const [quickReactions, setQuickReactions] = useState<string[]>(DEFAULT_QUICK_REACTIONS);
  const [recentReactions, setRecentReactions] = useState<string[]>([]);
  const [chargingEmoji, setChargingEmoji] = useState<string | null>(null);
  // All controls share one claim, including a held emoji whose timer can
  // finish while another finger is tapping an action or the backdrop.
  const interaction = useRef({ actionClaimed: false, dismissed: false });
  const claimAction = () => {
    if (interaction.current.actionClaimed || interaction.current.dismissed) return false;
    interaction.current.actionClaimed = true;
    return true;
  };
  const dismissOverlay = () => {
    // An action may leave the menu open (e.g. a pin already in progress).
    // Back and outside taps must still work, but only deliver Close once.
    if (interaction.current.dismissed) return;
    interaction.current.dismissed = true;
    onClose();
  };
  // Changes made before the stored prefs finish loading must win over the
  // load, otherwise a fast reaction overwrites the saved recent list with
  // a single emoji and a fast customize is silently reverted.
  const quickDirtyRef = useRef(false);
  const recentDirtyRef = useRef(false);
  const prefsLoadedRef = useRef(false);
  const recentRef = useRef<string[]>([]);
  recentRef.current = recentReactions;
  const visible = !!message && !message.deleted && !(reactionsOnly && message.queued);

  useEffect(() => {
    if (visible) Keyboard.dismiss();
  }, [visible, message?.id]);

  useEffect(() => {
    interaction.current = { actionClaimed: false, dismissed: false };
    setPickerOpen(false);
    setChargingEmoji(null);
    progress.setValue(0);
    if (!visible) return;
    Animated.spring(progress, { toValue: 1, damping: 18, stiffness: 260, mass: 0.78, useNativeDriver: true }).start();
  }, [progress, visible, message?.id]);

  useEffect(() => {
    if (!visible) return;
    quickDirtyRef.current = false;
    recentDirtyRef.current = false;
    prefsLoadedRef.current = false;
    let alive = true;
    void loadReactionPrefs().then(prefs => {
      if (!alive) return;
      prefsLoadedRef.current = true;
      if (!quickDirtyRef.current) setQuickReactions(prefs.quick);
      if (!recentDirtyRef.current) setRecentReactions(prefs.recent);
    });
    return () => { alive = false; };
  }, [visible]);

  useEffect(() => {
    if (!pickerOpen) return undefined;
    if (cachedEmojiPicker) {
      const picker = cachedEmojiPicker;
      setEmojiPicker(() => picker);
      return undefined;
    }
    let alive = true;
    void import('./EmojiReactionPicker')
      .then(module => {
        cachedEmojiPicker = module.default;
        if (alive) setEmojiPicker(() => module.default);
      })
      .catch(() => { if (alive) setPickerOpen(false); });
    return () => { alive = false; };
  }, [pickerOpen]);

  const handleReact = (emoji: string, options?: { burst?: boolean }) => {
    recentDirtyRef.current = true;
    setRecentReactions(current => addRecentReaction(current, emoji));
    if (prefsLoadedRef.current) {
      saveRecentReactions(addRecentReaction(recentRef.current, emoji));
    } else {
      // Prefs have not loaded, so the in memory recent list may be empty.
      // Merge into the stored list instead of overwriting its history.
      void loadReactionPrefs()
        .then(prefs => saveRecentReactions(addRecentReaction(prefs.recent, emoji)))
        .catch(() => undefined);
    }
    onReact(emoji, options);
  };

  const handleQuickChange = (next: string[]) => {
    const previous = quickReactions;
    quickDirtyRef.current = true;
    setQuickReactions(next);
    if (prefsLoadedRef.current) {
      saveQuickReactions(next);
      return;
    }
    // Customized before prefs loaded: apply only the changed slots onto
    // the stored quick row so other customized slots are not reset.
    void loadReactionPrefs()
      .then(prefs => {
        let merged = prefs.quick;
        next.forEach((emoji, slot) => {
          if (previous[slot] !== emoji) merged = replaceQuickReaction(merged, slot, emoji);
        });
        saveQuickReactions(merged);
      })
      .catch(() => undefined);
  };

  const linkMenuEnabled = visible && !reactionsOnly && !message?.queued && !!(onOpenLink || onCopyLink || onShareLink);
  const menuText = message?.text ?? '';
  const menuPreview = message?.linkPreview;
  const linkUrl = useMemo(() => linkMenuEnabled
    ? linkPreviewOpenUrl(menuPreview, menuText) || firstChatLinkUrl(menuText)
    : null, [linkMenuEnabled, menuPreview, menuText]);

  // Keep the native modal mounted while dismissing so iOS can signal
  // that presenting the next modal is safe.
  if (!visible || !message) return <Modal visible={false} transparent animationType="fade" onRequestClose={onClose} onDismiss={Platform.OS === 'ios' ? onDismiss : undefined} statusBarTranslucent />;
  // A queued message has no server id yet, so reactions, reply, pin
  // and unsend cannot target it. Its only action is Cancel sending.
  const queued = Boolean(message.queued);
  const align = own ? 'flex-end' : 'flex-start';
  const menuBackground = Platform.OS === 'android' ? (dark ? 'rgba(24,24,32,0.97)' : 'rgba(255,255,255,0.97)') : dark ? 'rgba(24,24,32,0.78)' : 'rgba(255,255,255,0.88)';
  const pillBackground = Platform.OS === 'android' ? (dark ? 'rgba(20,20,28,0.97)' : 'rgba(255,255,255,0.97)') : dark ? 'rgba(20,20,28,0.80)' : 'rgba(255,255,255,0.90)';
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
    <Modal visible transparent animationType="fade" onRequestClose={dismissOverlay} onDismiss={Platform.OS === 'ios' ? onDismiss : undefined} statusBarTranslucent>
      <View
        style={[styles.backdrop, pickerOpen && styles.backdropSheet, { backgroundColor: Platform.OS === 'android' ? (dark ? 'rgba(18,18,24,0.88)' : 'rgba(245,245,248,0.90)') : dark ? 'rgba(18,18,24,0.54)' : 'rgba(245,245,248,0.58)' }, !pickerOpen && {
          paddingTop: Math.max(18, insets.top + 12),
          paddingBottom: Math.max(18, insets.bottom + 12),
          paddingLeft: Math.max(18, insets.left + 12),
          paddingRight: Math.max(18, insets.right + 12),
        }]}
      >
        <GuardedBlurView androidParentSurface intensity={48} tint={dark ? 'dark' : 'light'} fallbackColor={dark ? 'rgba(18,18,24,0.78)' : 'rgba(245,245,248,0.82)'} />
        {/* Catch modal margins and space above the expanded picker. Kept
            outside controls so selecting an emoji never bubbles to Close. */}
        <FeedbackPressable
          feedback={false}
          accessibilityLabel="Close message options"
          onPress={dismissOverlay}
          style={StyleSheet.absoluteFill}
        />
        {pickerOpen ? (
          // Without this the search keyboard covers the category bar and
          // the lower emoji rows, most visibly on iOS inside the modal.
          <KeyboardAvoidingView
            behavior={chatKeyboardBehavior(Platform.OS)}
            pointerEvents="box-none"
            style={styles.pickerAvoider}
          >
            {EmojiPicker ? (
              <EmojiPicker
                quick={quickReactions}
                recent={recentReactions}
                onQuickChange={handleQuickChange}
                onSelect={emoji => { if (claimAction()) handleReact(emoji); }}
                onClose={() => setPickerOpen(false)}
              />
            ) : (
              // Same sheet box the picker will fill, so the one frame
              // while its module evaluates does not jump the layout.
              <View
                accessibilityLabel="Loading emoji reactions"
                style={[styles.pickerPlaceholder, { backgroundColor: dark ? '#0A0A0F' : '#FFFFFF' }]}
              />
            )}
          </KeyboardAvoidingView>
        ) : (
        <KeyboardAvoidingView behavior={chatKeyboardBehavior(Platform.OS)} pointerEvents="box-none" style={styles.contentAvoider}>
        <ScrollView
          pointerEvents="box-none"
          style={styles.contentScroll}
          contentContainerStyle={styles.contentScrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          bounces={false}
          overScrollMode="never"
        >
        {/* ScrollView owns a separate native content container. A backdrop
            behind the scroll view cannot receive taps on its blank pixels.
            Put a hit target beneath the actual controls in that container.
            Pressable yields to the scroll responder on drags. */}
        <FeedbackPressable
          feedback={false}
          accessible={false}
          importantForAccessibility="no"
          testID="message-options-scroll-backdrop"
          hitSlop={0}
          onPress={dismissOverlay}
          style={StyleSheet.absoluteFill}
        />
        <Animated.View key={message.id} pointerEvents="box-none" style={[styles.content, { alignItems: align }, liftStyle]}>
          {!queued && <View style={[styles.reactionPill, { overflow: 'hidden', backgroundColor: pillBackground, borderWidth: StyleSheet.hairlineWidth, borderColor: glassBorder, shadowColor: dark ? '#000000' : '#777777' }]}>
            <GuardedBlurView androidParentSurface intensity={60} tint={dark ? 'dark' : 'light'} fallbackColor={pillBackground} />
            {quickReactions.map((emoji, index) => (
              <EnterMotion key={`${index}-${emoji}`} delay={index * 35} style={{ flex: 1, maxWidth: 48 }}>
                <HoldableReactionButton
                  emoji={emoji}
                  buttonStyle={styles.reactionButton}
                  emojiStyle={styles.reactionEmoji}
                  onReact={handleReact}
                  onChargeChange={setChargingEmoji}
                  claimReaction={claimAction}
                />
              </EnterMotion>
            ))}
            <FeedbackPressable accessibilityLabel="More reactions" onPress={() => { void hapticButtonPress(); setPickerOpen(true); }} style={styles.reactionButton}>
              <Plus size={27} color={mutedColor} strokeWidth={2.2} />
            </FeedbackPressable>
          </View>}

          {!reactionsOnly && <View pointerEvents="none" style={[styles.selectedBubble, { alignSelf: align, backgroundColor: own ? dm.own : dm.other, shadowColor: dark ? '#000000' : '#888888' }]}>
            {!own && <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={[styles.sender, { color: dm.muted }]}>{message.senderName}</Text>}
            <Text numberOfLines={5} maxFontSizeMultiplier={1.3} style={[styles.preview, { color: own ? dm.ownText : dm.otherText }]}>{previewLabel(message)}</Text>
            <Text maxFontSizeMultiplier={1.15} style={[styles.time, { color: own ? dm.ownMeta : dm.otherMeta }]}>
              {chatClockLabel(message.createdAt)}
            </Text>
          </View>}

          {!reactionsOnly && <View style={[styles.menu, { alignSelf: align, overflow: 'hidden', backgroundColor: menuBackground, borderWidth: StyleSheet.hairlineWidth, borderColor: glassBorder, shadowColor: dark ? '#000000' : '#888888' }]}>
            <GuardedBlurView androidParentSurface intensity={65} tint={dark ? 'dark' : 'light'} fallbackColor={menuBackground} />
            {!queued && message.kind === 'video' && message.mediaStatus !== 'processing' && message.mediaStatus !== 'failed' && onSaveVideo && (
              <FeedbackPressable accessibilityLabel="Save video" onPress={() => { if (!claimAction()) return; void hapticStrongSelection(); onSaveVideo(); onClose(); }} style={({ pressed }) => [styles.menuRow, { backgroundColor: '#FFA637', marginHorizontal: 8, marginTop: 2, borderRadius: 18 }, pressed && { opacity: 0.82 }]}>
                <Download size={25} color="#2D1E05" strokeWidth={2.4} />
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} maxFontSizeMultiplier={1.15} style={[styles.menuText, { color: '#2D1E05', fontWeight: '800' }]}>Save video</Text>
              </FeedbackPressable>
            )}
            {!queued && message.kind === 'image' && message.mediaStatus !== 'processing' && message.mediaStatus !== 'failed' && onSavePhoto && (
              <FeedbackPressable accessibilityLabel="Save photo" onPress={() => { if (!claimAction()) return; void hapticStrongSelection(); onClose(); onSavePhoto(); }} style={({ pressed }) => [styles.menuRow, { backgroundColor: '#FFA637', marginHorizontal: 8, marginTop: 2, borderRadius: 18 }, pressed && { opacity: 0.82 }]}>
                <Download size={25} color="#2D1E05" strokeWidth={2.4} />
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} maxFontSizeMultiplier={1.15} style={[styles.menuText, { color: '#2D1E05', fontWeight: '800' }]}>Save photo</Text>
              </FeedbackPressable>
            )}
            {!queued && message.kind === 'image' && message.mediaStatus !== 'processing' && message.mediaStatus !== 'failed' && onSharePhoto && (
              <FeedbackPressable accessibilityLabel="Share photo" onPress={() => { if (!claimAction()) return; void hapticStrongSelection(); onClose(); onSharePhoto(); }} style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: dark ? '#242424' : '#F2F2F5' }]}>
                <Share2 size={24} color={textColor} strokeWidth={2.1} />
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} maxFontSizeMultiplier={1.15} style={[styles.menuText, { color: textColor }]}>Share photo</Text>
              </FeedbackPressable>
            )}
            {!queued && message.kind === 'image' && message.mediaStatus !== 'processing' && message.mediaStatus !== 'failed' && onCopyPhoto && (
              <FeedbackPressable accessibilityLabel="Copy photo" onPress={() => { if (!claimAction()) return; void hapticStrongSelection(); onClose(); onCopyPhoto(); }} style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: dark ? '#242424' : '#F2F2F5' }]}>
                <Copy size={24} color={textColor} strokeWidth={2.1} />
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} maxFontSizeMultiplier={1.15} style={[styles.menuText, { color: textColor }]}>Copy photo</Text>
              </FeedbackPressable>
            )}
            {!queued && !!linkUrl && onOpenLink && (
              <FeedbackPressable accessibilityLabel="Open link" onPress={() => { if (!claimAction()) return; void hapticStrongSelection(); onOpenLink(linkUrl); }} style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: dark ? '#242424' : '#F2F2F5' }]}>
                <ExternalLink size={24} color={textColor} strokeWidth={2.1} />
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} maxFontSizeMultiplier={1.15} style={[styles.menuText, { color: textColor }]}>Open link</Text>
              </FeedbackPressable>
            )}
            {!queued && !!linkUrl && onCopyLink && (
              <FeedbackPressable accessibilityLabel="Copy link" onPress={() => { if (!claimAction()) return; void hapticStrongSelection(); onCopyLink(linkUrl); }} style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: dark ? '#242424' : '#F2F2F5' }]}>
                <Copy size={24} color={textColor} strokeWidth={2.1} />
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} maxFontSizeMultiplier={1.15} style={[styles.menuText, { color: textColor }]}>Copy link</Text>
              </FeedbackPressable>
            )}
            {!queued && !!linkUrl && onShareLink && (
              <FeedbackPressable accessibilityLabel="Share link" onPress={() => { if (!claimAction()) return; void hapticStrongSelection(); onShareLink(linkUrl); }} style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: dark ? '#242424' : '#F2F2F5' }]}>
                <Share2 size={24} color={textColor} strokeWidth={2.1} />
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} maxFontSizeMultiplier={1.15} style={[styles.menuText, { color: textColor }]}>Share link</Text>
              </FeedbackPressable>
            )}
            {queued && onCancelSending && (
              <FeedbackPressable accessibilityLabel="Cancel sending" onPress={() => { if (!claimAction()) return; void hapticButtonPress(); onCancelSending(); }} style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: dark ? '#2A171B' : '#FFF0F2' }]}>
                <XCircle size={24} color="#FF5C73" strokeWidth={2.1} />
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} maxFontSizeMultiplier={1.15} style={[styles.menuText, { color: '#FF5C73' }]}>Cancel sending</Text>
              </FeedbackPressable>
            )}
            {!queued && <FeedbackPressable accessibilityLabel="Reply" onPress={() => { if (!claimAction()) return; void hapticButtonPress(); onReply(); }} style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: dark ? '#242424' : '#F2F2F5' }]}>
              <Reply size={25} color={textColor} strokeWidth={2.1} />
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} maxFontSizeMultiplier={1.15} style={[styles.menuText, { color: textColor }]}>Reply</Text>
            </FeedbackPressable>}
            {!queued && <FeedbackPressable accessibilityLabel={pinned ? 'Unpin' : 'Pin'} onPress={() => { if (!claimAction()) return; void hapticButtonPress(); onPin(); }} style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: dark ? '#242424' : '#F2F2F5' }]}>
              {pinned ? <PinOff size={24} color={textColor} strokeWidth={2.1} /> : <Pin size={24} color={textColor} strokeWidth={2.1} />}
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} maxFontSizeMultiplier={1.15} style={[styles.menuText, { color: textColor }]}>{pinned ? 'Unpin' : 'Pin'}</Text>
            </FeedbackPressable>}
            {!queued && <FeedbackPressable accessibilityLabel={own ? 'Unsend' : 'Delete for me'} onPress={() => { if (!claimAction()) return; void hapticButtonPress(); if (own) onUnsend(); else onDeleteForMe(); }} style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: dark ? '#2A171B' : '#FFF0F2' }]}>
              {own ? <RotateCcw size={24} color="#FF5C73" strokeWidth={2.1} /> : <Trash2 size={24} color="#FF5C73" strokeWidth={2.1} />}
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} maxFontSizeMultiplier={1.15} style={[styles.menuText, { color: '#FF5C73' }]}>{own ? 'Unsend' : 'Delete for me'}</Text>
            </FeedbackPressable>}
          </View>}
        </Animated.View>
        </ScrollView>
        </KeyboardAvoidingView>
        )}
        <ReactionBurstOverlay chargingEmoji={chargingEmoji} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', paddingHorizontal: 18, paddingVertical: 18 },
  backdropSheet: { justifyContent: 'flex-end', paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0 },
  pickerAvoider: { flex: 1, width: '100%', justifyContent: 'flex-end' },
  pickerPlaceholder: { width: '100%', maxWidth: 560, alignSelf: 'center', height: '78%', borderTopLeftRadius: 30, borderTopRightRadius: 30 },
  contentAvoider: { flex: 1, width: '100%' },
  contentScroll: { flex: 1, width: '100%', maxWidth: 430, alignSelf: 'center' },
  contentScrollContent: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 4, paddingVertical: 10 },
  content: { width: '100%', gap: 12 },
  reactionPill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', justifyContent: 'space-between', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 9, shadowOpacity: 0.24, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: Platform.OS === 'android' ? 2 : 8 },
  reactionButton: { flex: 1, maxWidth: 48, height: 43, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  reactionEmoji: { fontSize: 29, lineHeight: 36 },
  selectedBubble: { maxWidth: '84%', minWidth: 92, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12, shadowOpacity: 0.28, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: Platform.OS === 'android' ? 2 : 10 },
  sender: { fontSize: 12, lineHeight: 16, fontWeight: '700', marginBottom: 3 },
  preview: { fontSize: 17, lineHeight: 23 },
  time: { alignSelf: 'flex-end', fontSize: 11, lineHeight: 15, marginTop: 5, fontVariant: ['tabular-nums'] },
  menu: { width: 238, maxWidth: '82%', borderRadius: 25, paddingVertical: 8, overflow: 'hidden', shadowOpacity: 0.26, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: Platform.OS === 'android' ? 2 : 9 },
  menuRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20 },
  menuText: { flex: 1, flexShrink: 1, minWidth: 0, fontSize: 18, lineHeight: 24, fontWeight: '500' },
  pressed: { transform: [{ scale: 0.92 }], opacity: 0.78 },
});
