import { compareMediaBatchOrder, createMediaBatchClientId, mediaBatchInfo, mediaBatchIdentity, sameMinuteChatRun } from '../../shared/mediaBatch';
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ActivityIndicator, Alert, Animated, AppState, BackHandler, Dimensions, Easing, FlatList, Image, InteractionManager, Keyboard, KeyboardAvoidingView, Linking, Modal, PanResponder, Platform, ScrollView, Share, StyleSheet, Text, TextInput, useColorScheme, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createPhotoViewerGestures, type PhotoGestureBridge, type PhotoGestureDiagnostics } from '../photoViewerGestures';
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { attachmentPopoverLayout } from '../../shared/attachmentPopover';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, type RecordingOptions } from 'expo-audio';
import ArrowUp from 'lucide-react-native/icons/arrow-up';
import Ban from 'lucide-react-native/icons/ban';
import Bell from 'lucide-react-native/icons/bell';
import BellOff from 'lucide-react-native/icons/bell-off';
import Camera from 'lucide-react-native/icons/camera';
import Globe from 'lucide-react-native/icons/globe';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import Check from 'lucide-react-native/icons/check';
import CheckCheck from 'lucide-react-native/icons/check-check';
import Download from 'lucide-react-native/icons/download';
import FileText from 'lucide-react-native/icons/file-text';
import ImageIcon from 'lucide-react-native/icons/image';
import Mic from 'lucide-react-native/icons/mic';
import MessageSquare from 'lucide-react-native/icons/message-square';
import MoreHorizontal from 'lucide-react-native/icons/more-horizontal';
import Copy from 'lucide-react-native/icons/copy';
import Pause from 'lucide-react-native/icons/pause';
import Pin from 'lucide-react-native/icons/pin';
import Play from 'lucide-react-native/icons/play';
import RotateCw from 'lucide-react-native/icons/rotate-cw';
import Square from 'lucide-react-native/icons/square';
import Video from 'lucide-react-native/icons/video';
import Plus from 'lucide-react-native/icons/plus';
import Search from 'lucide-react-native/icons/search';
import Send from 'lucide-react-native/icons/send';
import Trash2 from 'lucide-react-native/icons/trash-2';
import Users from 'lucide-react-native/icons/users';
import X from 'lucide-react-native/icons/x';
import Footprints from 'lucide-react-native/icons/footprints';
import Sticker from 'lucide-react-native/icons/sticker';
import Gamepad2 from 'lucide-react-native/icons/gamepad-2';
import Lock from 'lucide-react-native/icons/lock';
import { useNutritionPick } from '../../src/store';
import FastImage from '../FastImage';
import AnimatedChatWallpaper from '../AnimatedChatWallpaper';
import ChatWallpaperPicker from '../ChatWallpaperPicker';
import { readRoomWallpaperPreference, roomWallpaperPreferenceKey, sharedWallpaperVisible, selectionWritesShared, type LegacyWallpaperPreference, type RoomWallpaperPreference, type WallpaperSelection } from '../../shared/chatWallpaperPreference';
import GuardedBlurView from '../GuardedBlurView';
import WaveformScrub from '../WaveformScrub';
import { findChatTheme, premiumBubbleColors, type ChatThemeSpec } from '../../shared/chatThemes';
import { chatRowReceipt, chatTimestampColors, latestOutgoingReceiptId } from '../../shared/chatRowPresentation';
import { useAppTheme } from '../../src/theme/ThemeContext';
import {
  actOnRoomGame, connectRoomSocket, createRoom, createRoomGame, deleteRoomMessage, deleteRoomMessageForMe, undoDeleteRoomMessageForMe, downloadRoomDocument, downloadRoomOriginal, removeRoomDownloadsForMessage, removeRoomDownloadsForRoom, clearRoomDownloadsForAccount, roomDocumentPreview, uploadRoomAudio, roomImagePreviewFileUri, roomImageUsesSafePreview, type RoomDocumentPreview, editRoomMessage, joinRoom, leaveRoom, pasteClipboardText, copyClipboardText, peekRoomLinkPreviewImageUri, roomLinkPreviewImageUri, listRooms,
  markRoomRead, queueRoomDelivered, clearRoomThumbCache, muteChatRoom, setChatSecret, setChatSilentSend, pinChatRoom, pinRoomMessage, reactToMessage, roomImageBase64, roomImageDataUri, roomImageFileInfo, roomImageFileUri, roomImageLocalBase64, roomImageLocalInfo, roomImageThumbDataUri, roomLibrary, roomMessages, roomMessagesAround, roomMusicState, roomVideoSource, roomVideoThumbDataUri, primeRoomMediaCache, primeRoomMediaCacheFromLibrary, removeCachedRoomMedia, removeCachedRoomMediaById, removeCachedRoomMediaByIdentity, evictCachedRoomThumb, evictRoomThumbCache, roomMediaCachedUriSync, roomMediaThumbCachedUriSync, roomImagePreviewCachedUriSync, roomVoiceFileUri, roomWallpaperDataUri, sendRoomMessage, setRoomWallpaperPhoto, setRoomWallpaperPreset, uploadRoomDocument, uploadRoomImage, uploadRoomVideo, ROOM_IMAGE_MAX_BYTES,
  updateRoomProfile, type ChatGameAction, type ChatGameType, type ChatRoom, type RoomMediaFilter, type RoomMessage, type RoomMusicState, type RoomSocket, type RoomWallpaperPresetId,
} from '../../src/lib/roomChat';
import { consumePendingChatRoom, peekPendingChatRoomEntry, registerChatNotifications, setActiveChatRoom, subscribePendingChatRoom } from '../../src/services/chatNotifications';
import { pendingChatRoomForAccount } from '../../shared/pendingChatRoom';
import { createPendingReadBatch } from '../../shared/pendingRead';
import { cachedPhotoBubbleUri, clearPhotoBubbleCache, evictPhotoBubble, evictPhotoBubbleForMessage, evictPhotoBubbleRoom, forgetPhotoBubbleUri, peekPhotoBubbleSize, peekPhotoBubbleUri, photoBubbleIdentity, resolvePhotoBubbleDimensions, rememberPhotoBubbleSize, rememberPhotoBubbleUri, bumpPhotoThumbRetry, subscribePhotoThumbRetry } from '../../shared/photoBubbleCache';
import { socialRowPropsEqual } from '../../shared/socialRowMemo';
import { CHAT_INPUT_STYLE } from '../../shared/chatInput';
import { chatComposerBottomMargin, chatKeyboardAnimationDuration, chatKeyboardBehavior, roomChatListBottomPadding } from '../../shared/chatKeyboard';
import { availableChatKeyboardLayout } from '../../shared/chatKeyboardLayout';
import { setChatFullBleed, setChatImmersive } from '../../shared/chatImmersive';
import { dmChatTheme } from '../../shared/chatContrast';
import Svg, { Path } from 'react-native-svg';
import { groupedTextBubbleCorners, showGroupedTextTail } from '../../shared/chatBubbleGeometry';
import { appendSharedGalleryPhotos, createSharedGalleryWork, nextSharedGalleryCursor, sharedGalleryCount, sharedGalleryJumpAnchor } from '../../shared/sharedPhotoGallery';
import { advanceRoomLibraryCursor } from '../../shared/roomLibraryPage';
import { buildViewerAlbum, createViewerMessageLookup, viewerControlsToggleAllowed, viewerIndex, viewerNavAllowed } from '../../shared/photoViewer';
import { preferAlbumCanonicalMessage, albumCaptionFor, albumDisplayReactions, REACTION_CHIP_RESERVED_SPACE, reactionChipAnchor, reactionChipSummary, resolveAlbumReaction, sameAlbum, withViewerReaction, mapChangedReactionRows } from '../../shared/chatReactions';
import { addVoiceWaveformSample, createVoiceWaveformSummary, liveRecordingBars, LIVE_RECORDING_BAR_COUNT, smoothVoiceAmplitude, smoothVoiceProgress, voiceWaveformSummaryBars, type VoiceWaveformSummary } from '../../shared/voiceWaveform';
import { roomMusicRenderEqual } from '../../shared/roomMusic';
import { applyVoicePlaybackRate, chatVoiceMode, claimActiveVoiceNote, reconcileVoicePlaybackIntent, getSessionVoicePlaybackRate, releaseActiveVoiceNote, loadVoicePlaybackRateForMessage, nextVoicePlaybackRate, saveVoicePlaybackRateForMessage, setSessionVoicePlaybackRate, voicePlaybackProgress, type VoicePlaybackRate } from '../../shared/voicePlaybackRate';
import { hapticButtonPress, hapticStrongSelection, hapticTabSelect } from '../../src/utils/haptics';
import { useScrollEdgeHaptics } from '../../src/utils/scrollEdgeHaptics';
import ChatTransition from '../ChatTransition';
import RoomKeyboardFrame from '../RoomKeyboardFrame';
import PixelAvatar from '../PixelAvatar';
import OrbitCoachBot from '../OrbitCoachBot';
import { ChatCamera } from '../ChatCamera';
import AiChatScreen from './AiChatScreen';
import RoomMusicParty from '../RoomMusicParty';
import { oracleChatConversations, oracleSessionTokenForOwner } from '../../src/lib/oracleAuth';
import { copyRoomImage, copyRoomText, saveRoomImageToGallery, shareRoomImage } from '../../src/lib/roomImageActions';
import { saveRoomPhotoWithProgress, type RoomPhotoSaveProgress } from '../../src/lib/roomPhotoActions';
import { chatImageBubbleSize, isRoomStickerImage, isSupportedRoomImageMimeType, resolveRoomImageMimeType, roomImageMimeType, roomImageNeedsSafePreview } from '../../shared/roomImage';
import { classifyRoomMediaFile, ROOM_MEDIA_LIMITS } from '../../shared/roomMediaFormats';
import { useUserPixelSprite } from '../PixelAvatarPicker';
import ProfileAvatar from '../ProfileAvatar';
import RoomProfile, { type SharedPhotoGallerySeed } from '../RoomProfile';
import RoomVideoModal from '../RoomVideoModal';
import MessageActionOverlay from '../MessageActionOverlay';
import ReactionBurstOverlay, { type ReactionBurstEvent } from '../ReactionBurstOverlay';
import { AnimatedBell, EnterMotion, MotionPressable, PopValue, FeedbackPressable, useReducedMotion, useStableAnimatedValue } from '../Motion';
import MessageSwipe from '../MessageSwipe';
import ReplyPreviewBar from '../ReplyPreviewBar';
import { chatRoomPeer, chatSearchCountLabel, createLibraryDeletionLookup, mayAffectRoomLibrary, memberDisplayName, roomDisplayTitle } from '../../shared/chatProfile';
import { queuedChatLinkPreview, eligibleChatLinkUrl, linkPreviewImageVersion, linkPreviewOpenUrl, linkPreviewStatus } from '../../shared/linkPreview';
import { profilePhotoAvatarRef } from '../../shared/profilePhoto';
import { applyTypingEvent, nextPresenceExpiryAt, presenceListVisibleEqual, pruneTypers, typingLabel, typersVisibleEqual, type TyperPresence, type TypersByRoom } from '../../shared/typingPresence';
import { applyVoiceRecordingEvent, pruneVoiceRecorders, voiceRecordingLabel, VOICE_RECORDING_HEARTBEAT_MS, type VoiceRecorderPresence, type VoiceRecordersByRoom } from '../../shared/voiceRecordingPresence';
import { compactLastSeenLabel, headerPresenceStatus, memberPresenceLabel, presenceMembersEqual } from '../../shared/presenceStatus';
import { floatingChatGlass, floatingChatHeaderClearance, floatingChatHeaderLayout } from '../../shared/floatingChatHeader';
import { openingPositionAction } from '../../shared/chatOpeningPosition';
import { roomVideoChatBadgeLabel, roomVideoChatSizeLabel } from '../../shared/roomVideoSave';
import { albumGridLayout, albumGridModeForOpening, albumIdentity, applyAlbumActualUpdates, chatDisplayItemKey, chatDisplayKeyForMessage, chatDistanceFromEnd, composerFollowEndOffset, createBoundedComposerFollower, createMediaAppendFollower, CHAT_AT_BOTTOM_DISTANCE_PX, CHAT_TRULY_AT_END_DISTANCE_PX, chooseAlbumUploadTrack, firstViewableHeavyAnchor, formatFileSize, heavyBottomExitAnchor, heavyReanchorKey, heavyWindowSlice, isHdRoomImage, latchedHeavyChat, refreshAlbumCountsAfterRemoval, refreshAlbumCountsAfterRestore, mentionQueryForDraft, topMentionSuggestions, foldMentionText, uniqueMentionNames, meteringToLevel, replaceMentionQueryAtCursor, buildChatDisplayOrder, sortChatViewableByDisplayOrder, filterDeletedChatSearchRows, normalizeWaveform, parseRichTextSegments, applyRoomReceipts, mergeEditedRoomMessage, mergeRoomMessageReceiptState, ROOM_ALBUM_MAX_PHOTOS, ROOM_MEDIA_MAX_ITEMS, mixedMediaGroups, shouldFollowAppendedMessage, shouldSnapChatToEndOnLayoutChange, resortQueuedBubbles, sortQueuedEntries, type AlbumUploadTrack, type AlbumGridOpeningMode, type HeavyChatLatch, type QueuedRoomEntry } from '../../shared/roomChatLogic';
import StepsChatCard from '../StepsChatCard';
import ChatGameCard from '../ChatGameCard';
import { CHAT_GAME_HINTS, CHAT_GAME_LABELS, CHAT_GAME_TYPES, isChatGameInviteExpired, optimisticChatGameAction, shouldApplyGameHttpUpdate, shouldRollbackGameAction } from '../../shared/chatGames';
import { getHealthStatus, readHealthSummary, HEALTH_PROVIDER_NAME } from '../../src/services/healthKit';
import { orientedPhotoDisplayUri, preparePhotoBase64 } from '../../src/services/preparePhoto';
import { chatCalendarDateLabel, chatClockLabel, chatDayLabel, chatTimeLabel, localDate, sameChatTimestampMinute } from '../../shared/dates';
import { stepsDistanceKm } from '../../shared/insights';
import { resolveFiberGoalG, resolveWaterGoalMl, stepsKcal, sumMacros } from '../../shared/nutrition';
import { waterIsFloor } from '../../shared/water';
import { buildAiCoachDaySummary } from '../../shared/aiCoach';
import { waterTotalMlForDay } from '../../shared/chatActions';
import { microSummary, useFoodCatalogueReady } from '../MicronutrientsCard';
import { stepsSnapshotText } from '../../shared/stepsCard';
import { REPLY_CARD_HEIGHT, WALLPAPER_CONTRAST, replyCardSummary } from '../../shared/replyCard';
import { silentChatCommand } from '../../shared/silentChat';
import { chatToggleBlockedByQueue, chatToggleCommand } from '../../shared/chatCommands';
import { chatSlideInClaimed, claimChatSlideIn } from '../../shared/chatSlideIn';
import { hiddenSecretRevealTapState, initialSecretRevealTapState, nextSecretRevealTap, SECRET_REVEAL_GRACE_MS, roomVisibleInSocial, secretChatCommand, secretUnreadCount, socialUnreadRoomCount, socialUnreadTotal } from '../../shared/secretChat';
import { registerStrictRoomQueueDraftCleanup, commitRoomQueueEntries, hasUnsettledRoomQueueSave, roomQueueAccountGeneration, removeRoomQueueEntries, claimQueueEntryWithToken, clearPendingMessageUnsends, deferQueueFileCleanup, isQueueEntryClaimed, loadPendingMessageUnsends, recordPendingMessageUnsends, reserveQueueOrder, takeDeferredQueueFileCleanup, clearAllQueueEntryRetries, clearQueueEntryRetriesForAlbum, clearQueueEntryRetry, isPermanentPendingUnsendFailure, isQueueEntryCancelled, isQueueEntryDropped, isQueueEntryTerminal, partitionTerminalRoomQueue, pruneOrphanQueueClaims, releaseQueueEntryClaim, loadRoomQueue, pendingQueueOrderReservationRoomIds, markQueueAlbumCancelled, markQueueClientCancelled, markQueueEntryDone, markQueueEntryDropped, mergeLoadedQueue, newClientMessageId, nextQueuedEntry, persistQueuedBase64, persistQueuedFile, queueEntryRetry, queueSendFailure, recordQueueClaimRacePark, queuedFileBase64, QUEUE_PARK_AFTER_FAILURES, queueRetryDelayMs, recordQueueEntryFailure, removeQueuedFile, saveRoomQueue } from '../../src/lib/roomOfflineQueue';
import { createSwipeScrollLock } from '../../src/lib/messageSwipeAxis';
import { cancelVideoUpload, isMissingVideoUploadSource, isPermanentVideoUploadFailure, loadVideoUploads, pauseVideoUpload, reconcileVideoUploads, resumeVideoUpload, startVideoUpload, watchVideoUploads, type VideoUploadRecord } from '../../src/lib/videoUploadQueue';
import { videoUploadProgress } from '../../shared/videoUpload';
import { captureRoomCacheWriteFence, type RoomCacheWriteFence, clearRoomCache, clearRoomTombstones, flushCachedRooms, loadCachedRoomMessages, loadCachedRooms, recordRoomTombstones, removeCachedRoom, saveCachedRoomMessages, saveCachedRooms } from '../../src/lib/roomCache';
import { activeChatMediaCacheAccount, captureChatMediaSession, clearChatMediaCache, clearChatMediaRoomCache } from '../../src/lib/chatMediaCache';
import { protectRoomReplyQuote, restoreRoomReplyQuotes, scrubRoomReplyQuote, scrubRoomReplyQuotes } from '../../shared/roomReplyPrivacy';
import { applyHiddenToRooms, applyMessageToRooms, applyMessageUpdateToRooms, applyRoomFieldToRooms, clearUnreadInRooms, clientMessageIdentity, compareMessageOrder, contiguousTailAfterGaps, insertMessageInOrder, mergeCachedWithFresh, mergeFetchedMessages, mergeMissingMessages, reconcileRoomHistoryRows, plainValuesEqual, staleRoomCreation, isStaleRoomMessageUpdate, createRoomRemovalTracker, updateHistoryGaps, type HistoryGap, ROOM_CACHE_FIRST_PAGE, ROOM_CACHE_PREFETCH_ROOMS } from '../../shared/roomCacheLogic';
import { arrivalActuallySeen, anchorAfterLoadingOlder, countNotViewed, deriveUnreadAnchor, gatedViewedReadMark, isAtOrAfterUnreadAnchor, isUnreadMessage, messageStartsUnreadDividerGroup, recomputeUnreadUnloaded, reconnectUnreadState, ownReadCursorIds, roomReadCursorCovers, remainingMentionUnread, shouldCountNewBelow, shownAlbumMessages, UNREAD_ACCENT, unreadDividerGroup, unreadMessageIds, unviewedUnreadAfterMark, type UnreadAnchor } from '../../shared/unreadChat';
import { setSocialUnread, subscribeSecretUnreadCount } from '../../shared/socialUnread';
import { isSystemPickerActive, withSystemPicker } from '../../shared/systemPicker';
import { ROOM_RECORDING_INTERVAL_MS, ROOM_RECORDING_LIMIT_MS, confirmRoomRecordingStart, readRoomRecordingStartStatus, roomComposerBottomInset, sampleRoomRecording, stopRoomRecording, waitForRoomRecordingForeground } from '../../shared/roomRecording';


// Nested pressables inside a message bubble render plain, with no
// scale or opacity animation, so pressing a photo, album tile,
// video, document, link card, reply card, reaction chip or avatar
// never wobbles inside the bubble. The ripple stays exactly the
// animated default, and long press and accessibility pass through.
// Small voice buttons keep their animated feedback.
const BUBBLE_NESTED_RIPPLE = { color: 'rgba(127,127,127,0.16)', borderless: false };

function useDebouncedSearchText(value: string, onChange: (next: string) => void, resetKey: string) {
  const [text, setText] = useState(value);
  const emitted = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const lastResetKey = useRef(resetKey);
  useEffect(() => {
    if (lastResetKey.current === resetKey) return;
    lastResetKey.current = resetKey;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    emitted.current = '';
    setText('');
    onChangeRef.current('');
  }, [resetKey]);
  useEffect(() => {
    if (value === emitted.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    emitted.current = value;
    setText(value);
  }, [value]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const change = useCallback((next: string) => {
    setText(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!next) {
      emitted.current = '';
      onChangeRef.current('');
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      emitted.current = next;
      onChangeRef.current(next);
    }, 200);
  }, []);
  return { text, change };
}

const RoomListSearch = React.memo(function RoomListSearch({ value, onChange, resetKey, colors, glassCardBg, glassBorder }: {
  value: string;
  onChange: (next: string) => void;
  resetKey: string;
  colors: ReturnType<typeof useAppTheme>['colors'];
  glassCardBg: string;
  glassBorder: string;
}) {
  const { text, change } = useDebouncedSearchText(value, onChange, resetKey);
  const [focused, setFocused] = useState(false);
  return <View style={[styles.searchBox, { backgroundColor: glassCardBg, borderColor: focused ? colors.text : glassBorder, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' }]}>
    <Search size={16} color={focused ? colors.text : colors.muted} />
    <TextInput
      accessibilityLabel="Search chats or people"
      value={text}
      onChangeText={change}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      placeholder="Search chats or people"
      placeholderTextColor={colors.muted}
      style={{ flex: 1, color: colors.text, fontSize: 15 }}
    />
    {text.length > 0 && (
      <FeedbackPressable accessibilityLabel="Clear search" onPress={() => change('')}>
        <X size={15} color={colors.muted} />
      </FeedbackPressable>
    )}
  </View>;
});

const RoomMessageSearch = React.memo(function RoomMessageSearch({ value, onChange, onClose, resetKey, countLabel, positionStyle, backgroundColor, borderColor, textColor, mutedColor, height = 48 }: {
  value: string;
  onChange: (next: string) => void;
  onClose: () => void;
  resetKey: string;
  countLabel: string;
  positionStyle: { top: number; left: number; right: number };
  height?: number;
  backgroundColor: string;
  borderColor: string;
  textColor: string;
  mutedColor: string;
}) {
  const { text, change } = useDebouncedSearchText(value, onChange, resetKey);
  return <View style={[styles.searchBox, styles.floatingGlass, { position: 'absolute', ...positionStyle, height, marginHorizontal: 0, marginBottom: 0, paddingVertical: 0, zIndex: 39, elevation: 11, backgroundColor, borderColor }]}>
    <Search size={17} color={mutedColor} />
    <TextInput accessibilityLabel="Search messages in chat" autoFocus value={text} onChangeText={change}
      placeholder="Search in chat" placeholderTextColor={mutedColor}
      style={{ flex: 1, flexBasis: 0, minWidth: 0, color: textColor, fontSize: 16, lineHeight: 21, includeFontPadding: true }} />
    <Text style={{ color: mutedColor, fontSize: 12, fontWeight: '700' }}>{countLabel}</Text>
    <FeedbackPressable accessibilityLabel="Close search" hitSlop={8} onPress={() => { change(''); onClose(); }} style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <X size={16} color={mutedColor} strokeWidth={2.4} />
    </FeedbackPressable>
  </View>;
});

function isEmojiOnly(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 24) return false;
  return /^[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D\s]+$/u.test(trimmed);
}
const EMOJIS = ['😀', '😂', '❤️', '👍', '🙏', '😮', '😢', '🔥', '💪', '🥗', '🍎', '☕', '🎉', '👏', '😴', '🤔'];
type ChatRowFlags = { day: string; showDay: boolean; showTime: boolean; firstOfRun: boolean; lastOfRun: boolean; receiptTick: ReturnType<typeof chatRowReceipt> };
type ChatDisplayItem =
  | ({ kind: 'message'; message: RoomMessage } & ChatRowFlags)
  | ({ kind: 'stack'; key: string; messages: RoomMessage[] } & ChatRowFlags)
  | ({ kind: 'album'; key: string; message: RoomMessage; messages: RoomMessage[] } & ChatRowFlags)
  | { kind: 'unread'; key: string; count: number };
// Display row keys come from the shared chatDisplayItemKey
// and chatDisplayKeyForMessage builders, so the list, the
// heavy window anchor and load older all name the same row
// for system stacks, albums and deleted album photos.
interface PickedAlbumPhoto { uri: string; displayUri?: string; exif?: unknown; mimeType: string; fileName: string; size?: number; width: number; height: number }
type CapturedAccount = { accountId: string; generation: number };
type SharedGalleryStatus = { total?: number; hasMore: boolean; loading: boolean; error: boolean };
type SharedGallerySession = {
  roomId: string; token: number; account: CapturedAccount;
  items: RoomMessage[]; cursor: string | null; total?: number;
  hasMore: boolean; loading: boolean; error: boolean;
  controller: AbortController; warming: boolean; advanceFromId?: string; mediaWork: ReturnType<typeof createSharedGalleryWork>;
};
interface FullImageState {
  message: RoomMessage;
  album?: RoomMessage[];
  gallery?: SharedGalleryStatus;
  thumbUri: string | null;
  previewUri: string | null;
  uri: string | null;
  originalLoaded: boolean;
  detectedMimeType: string | null;
  status: 'loading' | 'ready' | 'failed' | 'unsupported';
  attempt: number;
  usingPreview: boolean;
}
type FullImageSaveState = 'idle' | 'saving' | 'saved' | 'permission' | 'error';
const WALLPAPERS = [
  { id: 'farm-night', label: 'Farm Night', bg: '#241631', dot: '#3A2450' },
  { id: 'parchment', label: 'Parchment', bg: '#EFE3C8', dot: '#E2D2AC' },
  { id: 'matcha', label: 'Matcha', bg: '#1E3325', dot: '#2C4A36' },
  { id: 'midnight', label: 'Midnight', bg: '#101014', dot: '#1D1D24' },
  { id: 'sunset', label: 'Sunset', bg: '#3A2130', dot: '#55304A' },
] as const;
// 38-point compact pin strip with a 44-point touch target. Reserve
// room for the strip and breathing space before the first message.
const PINNED_BAR_CLEARANCE = 48;

function timeLabel(at: number): string {
  return chatTimeLabel(at);
}
function dayLabel(at: number): string {
  return chatDayLabel(at, 'weekday');
}
function withReceiptState(current: RoomMessage[], merged: RoomMessage[]): RoomMessage[] {
  if (merged === current) return current;
  const byId = new Map(current.map(message => [message.id, message]));
  // Client ids are sender scoped. Another sender message with
  // the same client id must never donate its receipt state.
  const byClientId = new Map(
    current.flatMap(message => {
      const identity = clientMessageIdentity(message);
      return identity ? [[identity, message] as const] : [];
    }),
  );
  let changed = false;
  const next = merged.map(item => {
    const identity = clientMessageIdentity(item);
    const withReceipt = mergeRoomMessageReceiptState(
      byId.get(item.id) ?? (identity ? byClientId.get(identity) : undefined),
      item,
    );
    if (withReceipt !== item) changed = true;
    return withReceipt;
  });
  return changed ? next : merged;
}
// A local page is not an authoritative server snapshot. Keep socket
// arrivals that landed while storage was slow, and prefer the newer
// live row on ties; server confirmations replace matching queued rows.
function mergeOpeningRoomCache(cached: RoomMessage[], current: RoomMessage[], queued: RoomMessage[], roomId: string): RoomMessage[] {
  const live = current.filter(item => item.roomId === roomId && !item.queued);
  const merged = mergeMissingMessages(cached, live);
  const identities = new Set(merged.map(clientMessageIdentity).filter(Boolean));
  const ids = new Set(merged.map(item => item.id));
  const pending = [...current.filter(item => item.roomId === roomId && item.queued), ...queued].filter(item => {
    const identity = clientMessageIdentity(item);
    if (ids.has(item.id) || (identity && identities.has(identity))) return false;
    ids.add(item.id);
    if (identity) identities.add(identity);
    return true;
  });
  return resortQueuedBubbles(withReceiptState(current, [...merged, ...pending].sort(compareMessageOrder)));
}
function previewText(message: RoomMessage | null, me: string, memberCount = 2, members: ChatRoom['members'] = []): string {
  if (!message) return 'Room created. Send the first message.';
  const who = message.userId === me ? 'You: ' : memberCount > 2 ? `${message.senderName}: ` : '';
  if (message.kind === 'system') return message.text;
  if (message.deleted) return `${who}Message deleted`;
  if (message.kind === 'image') return `${who}📷 ${message.albumCount && message.albumCount > 1 ? `${message.albumCount} photos` : message.text || 'Photo'}`;
  if (message.kind === 'voice') return `${who}🎤 ${message.fileName || 'Voice note'}`;
  if (message.kind === 'video') return `${who}🎬 ${message.text || 'Video'}`;
  if (message.kind === 'document') return `${who}📄 ${message.fileName || 'Document'}`;
  if (message.kind === 'steps') return `${who}👣 ${message.text || 'Steps today'}`;
  if (message.kind === 'game' && message.game) {
    const game = message.game;
    const hostMember = members.find(member => member.userId === game.hostId);
    const hostName = hostMember ? memberDisplayName(hostMember) : game.hostName;
    const guestMember = game.guestId ? members.find(member => member.userId === game.guestId) : undefined;
    const guestName = guestMember ? memberDisplayName(guestMember) : game.guestName;
    const label = CHAT_GAME_LABELS[game.gameType];
    if (isChatGameInviteExpired(game, Date.now())) return `${who}🎮 ${label} invite expired`;
    if (game.status === 'invited') return game.hostId === me ? `${who}🎮 ${label} invite sent` : `${who}🎮 ${label} invite from ${hostName}`;
    if (game.status === 'declined') return `${who}🎮 ${label} invite declined`;
    if (game.status === 'abandoned') return `${who}🎮 ${label} ended`;
    if (game.status === 'finished') {
      if (game.winner === 'draw') return `${who}🎮 ${label} drawn`;
      return `${who}🎮 ${label} won by ${game.winner === 'guest' ? guestName || 'Player two' : hostName}`;
    }
    return `${who}🎮 ${label} with ${game.hostId === me ? guestName || 'Player two' : hostName}`;
  }
  if (message.kind === 'game') return `${who}${message.text || '🎮 Game invite'}`;
  return `${who}${message.text}`;
}

type RoomTrackedField = 'pinned' | 'muted' | 'mentionNotifications' | 'silentSend' | 'secret' | 'members' | 'memberCount' | 'name' | 'wallpaper' | 'icon' | 'pinnedMessageIds' | 'pinnedMessages' | 'lastMessage';
const ROOM_TRACKED_FIELDS: RoomTrackedField[] = ['pinned', 'muted', 'mentionNotifications', 'silentSend', 'secret', 'members', 'memberCount', 'name', 'wallpaper', 'icon', 'pinnedMessageIds', 'pinnedMessages', 'lastMessage'];

function mergeRoomSnapshotFields(current: ChatRoom, snapshot: ChatRoom, fields: RoomTrackedField[]): ChatRoom {
  const next: Record<string, unknown> = { ...current };
  const source = snapshot as unknown as Record<string, unknown>;
  for (const field of fields) {
    if (field in source) next[field] = source[field];
  }
  return next as unknown as ChatRoom;
}

const roomKeyExtractor = (room: ChatRoom) => room.id;

const sortedMediaBatchPreviewCache = new WeakMap<RoomMessage[], RoomMessage[]>();

function sortedMediaBatchPreview(messages: RoomMessage[]): RoomMessage[] {
  let cached = sortedMediaBatchPreviewCache.get(messages);
  if (!cached) {
    cached = [...messages].sort(compareMediaBatchOrder).slice(0, 4);
    sortedMediaBatchPreviewCache.set(messages, cached);
  }
  return cached;
}

function stringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const socialAppStateListeners = new Set<(active: boolean) => void>();
let socialAppStateSub: ReturnType<typeof AppState.addEventListener> | null = null;
let socialAppActive = AppState.currentState === 'active';

function subscribeSocialAppActive(listener: (active: boolean) => void): () => void {
  if (!socialAppStateSub) {
    socialAppActive = AppState.currentState === 'active';
    socialAppStateSub = AppState.addEventListener('change', next => {
      const active = next === 'active';
      if (active === socialAppActive) return;
      socialAppActive = active;
      socialAppStateListeners.forEach(fn => fn(active));
    });
  }
  socialAppStateListeners.add(listener);
  return () => {
    socialAppStateListeners.delete(listener);
    if (socialAppStateListeners.size === 0 && socialAppStateSub) {
      socialAppStateSub.remove();
      socialAppStateSub = null;
    }
  };
}

/** Social stays mounted behind other tabs, so its loops run only while
 *  the tab is focused and the app is active. */
function useSocialAnimationActive(): boolean {
  const focused = useIsFocused();
  const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');
  useEffect(() => {
    setAppActive(AppState.currentState === 'active');
    return subscribeSocialAppActive(setAppActive);
  }, []);
  return focused && appActive;
}

function RecordingMicPulse({ color = '#E5484D', size = 14 }: { color?: string; size?: number }) {
  const active = useSocialAnimationActive();
  const reducedMotion = useReducedMotion();
  const pulse = useStableAnimatedValue(0);
  useEffect(() => {
    if (reducedMotion) { pulse.setValue(0.5); return undefined; }
    if (!active) return undefined;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 650, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 650, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [active, pulse, reducedMotion]);
  return (
    <Animated.View
      accessibilityLabel="Recording audio"
      style={{
        width: size + 8,
        height: size + 8,
        borderRadius: (size + 8) / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(229,72,77,0.16)',
        opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.62, 1] }),
        transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.12] }) }],
      }}
    >
      <Mic size={size} color={color} strokeWidth={2.8} />
    </Animated.View>
  );
}

// The Coach card bot loops only while Social is focused and the app
// is active. Social stays mounted behind other tabs, so an ungated
// loop kept animating a hidden card. The hook lives in this small
// wrapper so focus changes rerender the bot, not the whole screen.
function FocusGatedCoachBot({ volume, reducedMotion, size }: {
  volume: Animated.Value;
  reducedMotion: boolean;
  size: number;
}) {
  const active = useSocialAnimationActive();
  return <OrbitCoachBot state="listening" volume={volume} reducedMotion={reducedMotion} size={size} active={active} />;
}

/**
 * Memoised chat row. Keyboard, typing and toast rerenders of the screen do
 * not rerender visible bubbles while the item and row renderer stay stable.
 */
function displayItemMessageIds(item: ChatDisplayItem): string[] {
  if (item.kind === 'message') return [item.message.id];
  if (item.kind === 'album' || item.kind === 'stack') return item.messages.map(message => message.id);
  return [];
}

function chatItemEqual(a: ChatDisplayItem, b: ChatDisplayItem): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'unread' && b.kind === 'unread') return a.key === b.key && a.count === b.count;
  if (a.kind === 'message' && b.kind === 'message') {
    return a.message === b.message && a.day === b.day && a.showDay === b.showDay && a.showTime === b.showTime && a.firstOfRun === b.firstOfRun && a.lastOfRun === b.lastOfRun && a.receiptTick === b.receiptTick;
  }
  if ((a.kind === 'album' || a.kind === 'stack') && (b.kind === 'album' || b.kind === 'stack')) {
    return a.key === b.key && a.day === b.day && a.showDay === b.showDay && a.showTime === b.showTime
      && a.firstOfRun === b.firstOfRun && a.lastOfRun === b.lastOfRun && a.receiptTick === b.receiptTick
      && (a.kind !== 'album' || b.kind !== 'album' || a.message === b.message)
      && a.messages.length === b.messages.length
      && a.messages.every((message, index) => message === b.messages[index]);
  }
  return false;
}
const MemoChatRow = React.memo(function MemoChatRow({ item, renderRowRef }: {
  item: ChatDisplayItem;
  contextKey: string;
  fresh: boolean;
  highlighted: boolean;
  expanded: boolean;
  jumpHighlighted: boolean;
  pinned: boolean;
  gameBusy: boolean;
  gameNamesKey: string;
  renderRowRef: React.MutableRefObject<(item: ChatDisplayItem) => React.ReactNode>;
}) {
  return <>{renderRowRef.current(item)}</>;
}, (prev, next) => prev.contextKey === next.contextKey && prev.fresh === next.fresh
  && prev.highlighted === next.highlighted && prev.expanded === next.expanded
  && prev.jumpHighlighted === next.jumpHighlighted && prev.pinned === next.pinned
  && prev.gameBusy === next.gameBusy && chatItemEqual(prev.item, next.item)
  && prev.gameNamesKey === next.gameNamesKey);

/**
 * Run non-critical work only after the current interaction and one painted
 * frame. Opening a chat and switching to Social must paint the shell first;
 * music, media priming, profile sync and cache warming wait behind it.
 * Returns a cancel function for effect cleanup and room switches.
 */
function runAfterInteractions(task: () => void): () => void {
  let cancelled = false;
  let frame = 0;
  const handle = InteractionManager.runAfterInteractions(() => {
    frame = requestAnimationFrame(() => { if (!cancelled) task(); });
  });
  return () => {
    cancelled = true;
    handle.cancel();
    if (frame) cancelAnimationFrame(frame);
  };
}

/** Run after the next painted frame (double rAF), never in the same commit. */
function runAfterNextFrame(task: () => void): () => void {
  let cancelled = false;
  let inner = 0;
  const outer = requestAnimationFrame(() => {
    inner = requestAnimationFrame(() => { if (!cancelled) task(); });
  });
  return () => {
    cancelled = true;
    cancelAnimationFrame(outer);
    if (inner) cancelAnimationFrame(inner);
  };
}

type SocialRowRender = (room: ChatRoom, index: number) => React.ReactNode;

/**
 * Memoised Social row. Typing, recording, presence and live-state rerenders
 * of the screen must not rerender every visible glass row. The row body is
 * read through a ref so the latest closures are used, while memo compares
 * only this room, its own typing/recording slice and the theme. Other
 * rooms keep their slice identity when one room starts typing.
 */
const MemoSocialRow = React.memo(function MemoSocialRow({ room, index, actionsOpen, typers, recorders, me, colors, dm, busy, notificationBusy, renderRowRef }: {
  room: ChatRoom;
  index: number;
  actionsOpen: boolean;
  typers: TypersByRoom[string] | undefined;
  recorders: VoiceRecordersByRoom[string] | undefined;
  me: string;
  colors: object;
  dm: object;
  busy: boolean;
  notificationBusy: boolean;
  calendarKey: string;
  renderRowRef: React.MutableRefObject<SocialRowRender>;
}) {
  void typers; void recorders; void me; void colors; void dm; void actionsOpen; void busy; void notificationBusy;
  // Index only sets the first mount stagger. Capture it once and let
  // the compare ignore later index changes, so a reorder does not
  // rerender every visible glass row.
  const firstIndexRef = useRef(index);
  return <>{renderRowRef.current(room, firstIndexRef.current)}</>;
}, socialRowPropsEqual);

function LiveRecordingWaveform({ samples, paused, color }: { samples: number[]; paused: boolean; color: string }) {
  const bars = useMemo(() => liveRecordingBars(samples), [samples]);
  const [animatedBars] = useState(() => Array.from({ length: LIVE_RECORDING_BAR_COUNT }, () => new Animated.Value(0.06)));
  useEffect(() => {
    const animations = bars.map((level, index) => Animated.timing(animatedBars[index]!, {
      toValue: paused ? Math.min(level, 0.18) : level,
      duration: 85,
      useNativeDriver: true,
    }));
    const group = Animated.parallel(animations);
    group.start();
    return () => group.stop();
  }, [animatedBars, bars, paused]);
  return (
    <View
      accessibilityLabel={paused ? 'Voice recording paused' : 'Live voice recording waveform'}
      style={{ flex: 1, minWidth: 0, height: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, overflow: 'hidden' }}
    >
      {animatedBars.map((value, index) => (
        <Animated.View
          key={index}
          style={{
            width: 3,
            height: 30,
            borderRadius: 2,
            backgroundColor: color,
            opacity: paused ? 0.55 : 1,
            transform: [{ scaleY: value.interpolate({ inputRange: [0, 1], outputRange: [0.14, 1] }) }],
          }}
        />
      ))}
    </View>
  );
}
function RecordingBubble({ recorders, members, colors }: { recorders: VoiceRecorderPresence[]; members: ChatRoom['members']; colors: ReturnType<typeof useAppTheme>['colors'] }) {
  const dm = dmChatTheme(useColorScheme());
  if (!recorders.length) return null;
  const first = recorders[0]!;
  const member = members.find(item => item.userId === first.userId);
  return (
    <View
      accessibilityLabel={voiceRecordingLabel(recorders)}
      style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'flex-end', gap: 8, maxWidth: '100%', minWidth: 0 }}
    >
      <View style={{ width: 34, height: 34 }}>
        <View style={{ width: 32, height: 32, borderRadius: 16, overflow: 'hidden', backgroundColor: dm.surfaceStrong, alignItems: 'center', justifyContent: 'center' }}>
          <ProfileAvatar name={first.displayName} userId={first.userId} avatarRef={member?.avatarId} size={30} />
        </View>
        <View style={{ position: 'absolute', right: -5, bottom: -4 }}>
          <RecordingMicPulse size={11} />
        </View>
      </View>
      <View style={{ flexShrink: 1, minWidth: 0, maxWidth: 320, backgroundColor: dm.other, borderRadius: 22, borderBottomLeftRadius: 8, paddingHorizontal: 13, paddingVertical: 9 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <RecordingMicPulse size={13} />
          <Text numberOfLines={1} style={{ flexShrink: 1, minWidth: 0, color: '#E5484D', fontSize: 13, lineHeight: 18, fontWeight: '800' }}>
            {voiceRecordingLabel(recorders)}
          </Text>
        </View>
        <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11, lineHeight: 15, marginTop: 1 }}>
          Voice note is being recorded
        </Text>
      </View>
    </View>
  );
}
function TypingBubble({ typers }: { typers: TyperPresence[] }) {
  const active = useSocialAnimationActive();
  const reducedMotion = useReducedMotion();
  const dm = dmChatTheme(useColorScheme());
  const [shown, setShown] = useState<TyperPresence[]>(typers);
  const anim = useStableAnimatedValue(typers.length ? 1 : 0);
  const [dots] = useState(() => [new Animated.Value(0), new Animated.Value(0), new Animated.Value(0)]);
  const previousTyperCount = useRef(typers.length);
  useEffect(() => {
    const wasEmpty = previousTyperCount.current === 0;
    previousTyperCount.current = typers.length;
    if (reducedMotion) {
      anim.stopAnimation();
      anim.setValue(typers.length ? 1 : 0);
      setShown(current => typersVisibleEqual(current, typers) ? current : typers);
      return;
    }
    if (typers.length) {
      setShown(current => (typersVisibleEqual(current, typers) ? current : typers));
      if (wasEmpty) Animated.timing(anim, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    } else {
      Animated.timing(anim, { toValue: 0, duration: 180, useNativeDriver: true }).start(({ finished }) => {
        if (finished) setShown([]);
      });
    }
  }, [anim, typers, reducedMotion]);
  useEffect(() => {
    if (reducedMotion) { dots.forEach(dot => dot.setValue(0.5)); return undefined; }
    if (!shown.length || !active) return undefined;
    const loops = dots.map((dot, index) => Animated.loop(Animated.sequence([
      Animated.delay(index * 140),
      Animated.timing(dot, { toValue: 1, duration: 280, useNativeDriver: true }),
      Animated.timing(dot, { toValue: 0, duration: 280, useNativeDriver: true }),
      Animated.delay(420 - index * 140),
    ])));
    loops.forEach(loop => loop.start());
    return () => loops.forEach(loop => loop.stop());
  }, [active, dots, shown.length, reducedMotion]);
  if (!shown.length) return null;
  return (
    <Animated.View
      accessibilityLabel={typingLabel(shown)}
      style={{
        alignSelf: 'flex-start',
        marginLeft: 6,
        width: 68,
        height: 32,
        borderRadius: 17,
        backgroundColor: dm.other,
        justifyContent: 'center',
        alignItems: 'center',
        opacity: anim,
        transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }],
      }}
    >
      <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
        style={{ position: 'absolute', left: -5, bottom: 0, width: 0, height: 0, borderTopWidth: 8, borderTopColor: 'transparent', borderRightWidth: 8, borderRightColor: dm.other }} />
      <View accessible={false} style={{ flexDirection: 'row', gap: 5, height: 10, alignItems: 'center' }}>
        {dots.map((dot, index) => (
          <Animated.View key={index} style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: dm.muted, opacity: dot.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }), transform: [{ translateY: dot.interpolate({ inputRange: [0, 1], outputRange: [1, -2] }) }] }} />
        ))}
      </View>
    </Animated.View>
  );
}

const ChatPresenceLane = React.memo(function ChatPresenceLane({ recorders, typers, members, colors, holdRemoval, reducedMotion, captureExpansionFollow }: {
  recorders: VoiceRecorderPresence[];
  typers: TyperPresence[];
  members: ChatRoom['members'];
  colors: ReturnType<typeof useAppTheme>['colors'];
  holdRemoval?: boolean;
  reducedMotion?: boolean;
  captureExpansionFollow?: () => (() => void) | undefined;
}) {
  const { height } = useWindowDimensions();
  const compact = height < 520;
  const active = recorders.length > 0 || typers.length > 0;
  const [shown, setShown] = useState(active);
  const lastPresence = useRef({ recorders, typers });
  if (active) lastPresence.current = { recorders, typers };
  const shownRecorders = active ? recorders : lastPresence.current.recorders;
  const shownTypers = active ? typers : lastPresence.current.typers;
  const recording = shownRecorders.length > 0;
  const minHeight = recording ? (compact ? 60 : 68) : (compact ? 34 : 36);
  const marginTop = compact ? 6 : 8;
  const [measuredHeight, setMeasuredHeight] = useState<{ recording: boolean; height: number } | null>(null);
  const laneHeight = Math.max(minHeight + marginTop, measuredHeight?.recording === recording ? measuredHeight.height : 0);
  const animatedHeight = useStableAnimatedValue(active ? laneHeight : 0);
  const lastLaneTargetRef = useRef(active ? laneHeight : 0);
  const settledLaneHeightRef = useRef<number | null>(null);
  const expansionFollowRef = useRef(captureExpansionFollow);
  const pendingExpansionSettleRef = useRef<(() => void) | undefined>(undefined);
  expansionFollowRef.current = captureExpansionFollow;
  // One real layout height owns show/hide and typing↔recording
  // transitions. Changing the target does not resize the live
  // footer until its animation advances. No manual pre-scroll.
  useEffect(() => {
    if (!active) pendingExpansionSettleRef.current = undefined;
    if (!active && (!shown || holdRemoval)) return;
    // If recording hands off to the smaller typing lane during a
    // drag, keep the current reserved height until the drag ends.
    if (holdRemoval && laneHeight < lastLaneTargetRef.current) return;
    if (active) setShown(true);
    const target = active ? laneHeight : 0;
    lastLaneTargetRef.current = target;
    if (settledLaneHeightRef.current === target) return;
    // An interrupted real transition is not settled even when the
    // same target resumes after a drag or accessibility change.
    settledLaneHeightRef.current = null;
    let cancelled = false;
    // A typing→recording target change may interrupt its own expansion
    // before the throttled native scroll echo. Retain the original
    // scoped true-end intent until an active animation settles.
    if (active && !pendingExpansionSettleRef.current) pendingExpansionSettleRef.current = expansionFollowRef.current?.();
    const animation = Animated.timing(animatedHeight, {
      toValue: active ? laneHeight : 0,
      duration: reducedMotion ? 0 : 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start(({ finished }) => {
      if (finished && !cancelled) settledLaneHeightRef.current = target;
      if (finished && !cancelled && !active) setShown(false);
      if (finished && !cancelled && active) {
        const settleExpansion = pendingExpansionSettleRef.current;
        pendingExpansionSettleRef.current = undefined;
        settleExpansion?.();
      }
    });
    return () => { cancelled = true; animation.stop(); };
  }, [active, holdRemoval, animatedHeight, laneHeight, reducedMotion, shown]);
  if (!shown && !active) return null;
  return (
    <Animated.View pointerEvents="none" style={{
      overflow: 'hidden',
      height: animatedHeight,
      opacity: animatedHeight.interpolate({ inputRange: [0, 36], outputRange: [0, 1], extrapolate: 'clamp' }),
    }}>
      <View
        onLayout={event => {
          const next = event.nativeEvent.layout.height + marginTop;
          setMeasuredHeight(current => current?.recording === recording && Math.abs(current.height - next) <= 1
            ? current : { recording, height: next });
        }}
        style={{
          minHeight,
          justifyContent: 'flex-end',
          marginTop,
          paddingTop: recording ? (compact ? 4 : 6) : (compact ? 0 : 2),
          paddingBottom: recording ? (compact ? 2 : 4) : 2,
        }}
      >
        {recording ? (
          <RecordingBubble recorders={shownRecorders} members={members} colors={colors} />
        ) : (
          <TypingBubble typers={shownTypers} />
        )}
      </View>
    </Animated.View>
  );
}, (prev, next) => prev.members === next.members
  && prev.colors === next.colors
  && prev.holdRemoval === next.holdRemoval
  && prev.reducedMotion === next.reducedMotion
  && prev.captureExpansionFollow === next.captureExpansionFollow
  && presenceListVisibleEqual(prev.recorders, next.recorders)
  && presenceListVisibleEqual(prev.typers, next.typers));

function durationLabel(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
const RichMessageText = React.memo(function RichMessageText({ text, own, memberNames, big, fontSize = 16, theme }: { text: string; own: boolean; memberNames: string[]; big?: boolean; fontSize?: number; theme?: ChatThemeSpec | null }) {
  const dm = dmChatTheme(useColorScheme());
  const premium = premiumBubbleColors(theme, own);
  const segments = useMemo(() => parseRichTextSegments(text, memberNames), [memberNames, text]);
  const emojiCount = big ? Math.max(1, Array.from(text.trim().replace(/\s+/g, '')).length) : 0;
  const emojiSize = emojiCount <= 1 ? 54 : emojiCount === 2 ? 46 : emojiCount === 3 ? 40 : 34;
  return (
    <Text style={{ color: premium?.text ?? (own ? dm.ownText : dm.otherText), fontSize: big ? emojiSize : fontSize, lineHeight: big ? emojiSize + 7 : Math.round(fontSize * 1.38), includeFontPadding: true }}>
      {segments.map((segment, index) => (
        <Text
          key={index}
          onPress={segment.url ? () => void Linking.openURL(segment.url!).catch(() => undefined) : undefined}
          style={segment.mention
            ? { fontWeight: '900', color: premium?.link ?? (own ? '#FFFFFF' : dm.accent), backgroundColor: premium ? 'rgba(0,0,0,0.24)' : own ? 'rgba(255,255,255,0.18)' : dm.surface }
            : segment.url
              ? { color: premium?.link ?? (own ? '#FFFFFF' : dm.accent), textDecorationLine: 'underline', fontWeight: '700' }
              : undefined}
        >
          {segment.text}
        </Text>
      ))}
    </Text>
  );
});
function LinkPreviewCard({ roomId, message, own, onLongPress }: { roomId: string; message: RoomMessage; own: boolean; onLongPress?: () => void }) {
  const dm = dmChatTheme(useColorScheme());
  const preview = message.linkPreview;
  const status = linkPreviewStatus(preview);
  const previewVersion = linkPreviewImageVersion(preview);
  const account = activeChatMediaCacheAccount();
  const identity = JSON.stringify([account, roomId, message.id, previewVersion, status, message.queued]);
  const cachedImage = status === 'ready' && !message.queued && preview?.hasImage
    ? peekRoomLinkPreviewImageUri(roomId, message.id, 'image', previewVersion) : null;
  const cachedFavicon = status === 'ready' && !message.queued && preview?.hasFavicon
    ? peekRoomLinkPreviewImageUri(roomId, message.id, 'favicon', previewVersion) : null;
  const [image, setImage] = useState<{ identity: string; uri: string | null } | null>(null);
  const [favicon, setFavicon] = useState<{ identity: string; uri: string | null } | null>(null);
  const imageUri = image?.identity === identity ? image.uri : cachedImage;
  const faviconUri = favicon?.identity === identity ? favicon.uri : cachedFavicon;
  useEffect(() => {
    let alive = true;
    if (status !== 'ready' || message.queued) return () => { alive = false; };
    const version = previewVersion;
    if (preview?.hasImage) {
      void roomLinkPreviewImageUri(roomId, message.id, 'image', version).then(uri => {
        if (alive) setImage({ identity, uri });
      });
    }
    if (preview?.hasFavicon) {
      void roomLinkPreviewImageUri(roomId, message.id, 'favicon', version).then(uri => {
        if (alive) setFavicon({ identity, uri });
      });
    }
    return () => { alive = false; };
  }, [identity, message.id, message.queued, preview?.hasFavicon, preview?.hasImage, previewVersion, roomId, status]);
  const previewUrl = preview ? eligibleChatLinkUrl(preview.url) : null;
  if (!preview || !status || !previewUrl) return null;
  const openUrl = linkPreviewOpenUrl(preview, message.text) || previewUrl;
  const open = () => void Linking.openURL(openUrl).catch(() => undefined);
  const cardBackground = own ? 'rgba(255,255,255,0.16)' : dm.surface;
  const titleColor = own ? dm.ownText : dm.otherText;
  const metaColor = own ? dm.ownMeta : dm.otherMeta;
  if (status === 'loading') {
    return (
      <FeedbackPressable
        feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} accessibilityLabel={`Loading preview for ${preview.host}`}
        onPress={open}
        onLongPress={onLongPress}
        delayLongPress={350}
        style={{ marginTop: 7, width: 248, maxWidth: '100%', borderRadius: 14, overflow: 'hidden', backgroundColor: cardBackground }}
      >
        <View style={{ height: 92, alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: own ? 'rgba(255,255,255,0.10)' : dm.surfaceStrong }}>
          <ActivityIndicator color={own ? '#FFFFFF' : dm.accent} />
          <Text style={{ color: metaColor, fontSize: 12, fontWeight: '700' }}>Loading preview</Text>
        </View>
        <View style={{ paddingHorizontal: 11, paddingVertical: 9 }}>
          <View style={{ height: 13, width: '82%', borderRadius: 7, backgroundColor: own ? 'rgba(255,255,255,0.28)' : dm.line }} />
          <View style={{ height: 11, width: '58%', borderRadius: 6, marginTop: 7, backgroundColor: own ? 'rgba(255,255,255,0.20)' : dm.line }} />
          <Text numberOfLines={1} style={{ color: own ? '#FFFFFF' : dm.accent, fontSize: 11, fontWeight: '800', marginTop: 8 }}>{preview.host}</Text>
        </View>
      </FeedbackPressable>
    );
  }
  if (status === 'fallback') {
    return (
      <FeedbackPressable
        feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} accessibilityLabel={`Open link ${preview.host}`}
        onPress={open}
        onLongPress={onLongPress}
        delayLongPress={350}
        style={{ marginTop: 7, width: 248, maxWidth: '100%', borderRadius: 14, backgroundColor: cardBackground, paddingHorizontal: 12, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 11 }}
      >
        <View style={{ width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: own ? 'rgba(255,255,255,0.18)' : dm.surfaceStrong }}>
          <Globe size={22} color={own ? '#FFFFFF' : dm.accent} strokeWidth={2.2} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: titleColor, fontSize: 14, fontWeight: '800' }}>{preview.host}</Text>
          <Text numberOfLines={1} style={{ color: metaColor, fontSize: 12, marginTop: 2 }}>Tap to open website</Text>
        </View>
        <ChevronRight size={19} color={metaColor} />
      </FeedbackPressable>
    );
  }
  return (
    <FeedbackPressable
      feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} accessibilityLabel={`Open link ${preview.host}`}
      onPress={open}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={{ marginTop: 7, width: 248, maxWidth: '100%', borderRadius: 14, overflow: 'hidden', backgroundColor: cardBackground }}
    >
      {!!preview.hasImage && (
        <View style={{ width: '100%', height: 132, backgroundColor: own ? 'rgba(255,255,255,0.10)' : dm.surfaceStrong }}>
          {!!imageUri && <FastImage uri={imageUri} style={{ width: '100%', height: 132 }} resizeMode="cover" />}
        </View>
      )}
      <View style={{ paddingHorizontal: 11, paddingVertical: 9 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {faviconUri ? (
            <FastImage uri={faviconUri} style={{ width: 16, height: 16, borderRadius: 4 }} resizeMode="contain" />
          ) : (
            <Globe size={15} color={own ? '#FFFFFF' : dm.accent} strokeWidth={2.2} />
          )}
          <Text numberOfLines={1} style={{ flex: 1, color: own ? '#FFFFFF' : dm.accent, fontSize: 11, fontWeight: '800' }}>
            {preview.siteName || preview.host}
          </Text>
        </View>
        {!!preview.title && (
          <Text numberOfLines={2} style={{ color: titleColor, fontSize: 14, lineHeight: 19, fontWeight: '800', marginTop: 5 }}>{preview.title}</Text>
        )}
        {!!preview.description && (
          <Text numberOfLines={2} style={{ color: metaColor, fontSize: 12, lineHeight: 16, marginTop: 3 }}>{preview.description}</Text>
        )}
        <Text numberOfLines={1} style={{ color: metaColor, fontSize: 11, fontWeight: '700', marginTop: 6 }}>{preview.host}</Text>
      </View>
    </FeedbackPressable>
  );
}
function isHeavyRoom(room?: ChatRoom | null): boolean {
  return Boolean(room?.largeAlbum) || (room?.imageCount ?? 0) >= 50;
}

function RoomPeerAvatar({ room, me, size }: { room: ChatRoom; me: string; size: number }) {
  const peer = chatRoomPeer(room, me);
  return <ProfileAvatar name={peer ? memberDisplayName(peer) : room.name} userId={peer?.userId} avatarRef={peer?.avatarId} size={size} />;
}

type VoicePlayerStatus = { playing?: boolean; currentTime?: number; duration?: number; playbackRate?: number; didJustFinish?: boolean; isBuffering?: boolean; isLoaded?: boolean };

type VoicePlayerHandle = {
  play: () => void;
  pause: () => void;
  remove?: () => void;
  playbackRate?: number;
  shouldCorrectPitch?: boolean;
  setPlaybackRate?: (rate: number, pitchCorrectionQuality?: 'low' | 'medium' | 'high') => void;
  duration?: number;
  currentTime?: number;
  seekTo?: (seconds: number) => Promise<void>;
  addListener?: (event: string, cb: (status: VoicePlayerStatus) => void) => { remove: () => void };
};

async function createVoicePlayer(uri: string, epoch: number, onStatus: (status: VoicePlayerStatus) => void, isCurrent: () => boolean = () => true): Promise<{ player: VoicePlayerHandle; sub: { remove: () => void } | null }> {
  if (!isCurrent()) throw new Error('unmounted');
  const audio = await import('expo-audio').catch(() => null);
  if (!isCurrent()) throw new Error('unmounted');
  if (!audio || typeof audio.createAudioPlayer !== 'function') throw new Error('unavailable');
  if (!await chatVoiceMode.configurePlayback(epoch, async () => {
    // The queued native mode change may execute after a different
    // screen has replaced this player request.
    if (isCurrent()) await audio.setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
  }) || !chatVoiceMode.canPlayback(epoch)) throw new Error('recording');
  if (!isCurrent()) throw new Error('unmounted');
  const player = audio.createAudioPlayer({ uri }, { updateInterval: 100 }) as unknown as VoicePlayerHandle;
  let sub: { remove: () => void } | null = null;
  try { sub = player.addListener?.('playbackStatusUpdate', onStatus) ?? null; } catch { sub = null; }
  return { player, sub };
}

function VoiceBubble({ roomId, message, own, isLiveMessage, isPlaybackCurrent }: { roomId: string; message: RoomMessage; own: boolean; isLiveMessage?: (messageId: string) => boolean; isPlaybackCurrent?: () => boolean }) {
  const dm = dmChatTheme(useColorScheme());
  const { width: windowWidth } = useWindowDimensions();
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [speed, setSpeed] = useState<VoicePlaybackRate>(() => getSessionVoicePlaybackRate(message.id));
  const [error, setError] = useState('');
  const playerRef = useRef<VoicePlayerHandle | null>(null);
  const subRef = useRef<{ remove: () => void } | null>(null);
  const speedRef = useRef<VoicePlaybackRate>(getSessionVoicePlaybackRate(message.id));
  const rateFixesRef = useRef(0);
  const rateTouchedRef = useRef(false);
  const creatingRef = useRef<Promise<VoicePlayerHandle> | null>(null);
  // What the last tap asked for, flipped synchronously. The playing
  // state lags behind player creation, so a double tap used to read
  // the same stale false twice and both taps played.
  const desiredPlayingRef = useRef(false);
  const establishedPlaybackRef = useRef(false);
  const claimedVoiceIdRef = useRef<string | null>(null);
  const toggleSeqRef = useRef(0);
  const bars = useMemo(() => {
    if (message.waveform?.length) return normalizeWaveform(message.waveform, 24);
    return Array.from({ length: 24 }, (_, i) => 0.25 + (((message.id.charCodeAt(i % message.id.length) * (i + 3)) % 16) / 22));
  }, [message.id, message.waveform]);

  const mountedRef = useRef(true);
  const messageIdRef = useRef(message.id);
  messageIdRef.current = message.id;

  const pauseForOtherVoiceNote = useCallback(() => {
    desiredPlayingRef.current = false;
    establishedPlaybackRef.current = false;
    claimedVoiceIdRef.current = null;
    try { playerRef.current?.pause(); } catch { void 0; }
    setPlaying(false);
  }, []);

  const cleanup = useCallback(() => {
    desiredPlayingRef.current = false;
    establishedPlaybackRef.current = false;
    if (claimedVoiceIdRef.current) {
      releaseActiveVoiceNote(claimedVoiceIdRef.current, pauseForOtherVoiceNote);
      claimedVoiceIdRef.current = null;
    }
    try { subRef.current?.remove(); } catch { void 0; }
    subRef.current = null;
    try { playerRef.current?.pause(); } catch { void 0; }
    try { playerRef.current?.remove?.(); } catch { void 0; }
    playerRef.current = null;
    creatingRef.current = null;
    setPlaying(false);
  }, [pauseForOtherVoiceNote]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cleanup();
    };
  }, [cleanup]);

  useEffect(() => {
    if (message.deleted) cleanup();
  }, [message.deleted, cleanup]);

  useEffect(() => {
    cleanup();
    setProgress(0);
    let alive = true;
    rateTouchedRef.current = false;
    const sessionRate = getSessionVoicePlaybackRate(message.id);
    speedRef.current = sessionRate;
    setSpeed(sessionRate);
    void loadVoicePlaybackRateForMessage(AsyncStorage, message.id).then(rate => {
      if (!alive || rateTouchedRef.current || rate === speedRef.current) return;
      speedRef.current = rate;
      rateFixesRef.current = 0;
      setSpeed(rate);
      applyVoicePlaybackRate(playerRef.current, rate);
    });
    return () => { alive = false; };
  }, [message.id]);

  const ensurePlayer = async (epoch: number): Promise<VoicePlayerHandle> => {
    if (!chatVoiceMode.canPlayback(epoch)) throw new Error('recording');
    if (playerRef.current) return playerRef.current;
    if (creatingRef.current) return creatingRef.current;
    const targetId = message.id;
    const current = () => mountedRef.current && messageIdRef.current === targetId
      && (!isLiveMessage || isLiveMessage(targetId)) && (!isPlaybackCurrent || isPlaybackCurrent());
    creatingRef.current = (async () => {
      if (message.mediaStatus === 'processing') throw new Error('preparing');
      const uri = message.localUri || await roomVoiceFileUri(roomId, message);
      if (!uri) throw new Error('queued');
      const created = await createVoicePlayer(uri, epoch, status => {
        setProgress(voicePlaybackProgress(status.currentTime, status.duration, message.durationMs));
        if (status.didJustFinish) { setProgress(0); cleanup(); return; }
        if (status.playing && !desiredPlayingRef.current) {
          try { playerRef.current?.pause(); } catch { void 0; }
          setPlaying(false);
          return;
        }
        const intent = reconcileVoicePlaybackIntent(desiredPlayingRef.current, establishedPlaybackRef.current, status);
        desiredPlayingRef.current = intent.desired;
        establishedPlaybackRef.current = intent.established;
        if (!intent.desired && claimedVoiceIdRef.current) {
          releaseActiveVoiceNote(claimedVoiceIdRef.current, pauseForOtherVoiceNote);
          claimedVoiceIdRef.current = null;
        }
        if (typeof intent.playing === 'boolean') setPlaying(intent.playing);
        if (status.playing && (status.duration ?? 0) > 0 && typeof status.playbackRate === 'number' && status.playbackRate > 0
          && Math.abs(status.playbackRate - speedRef.current) > 0.01 && rateFixesRef.current < 3) {
          rateFixesRef.current += 1;
          applyVoicePlaybackRate(playerRef.current, speedRef.current);
        }
      }, current);
      if (!current() || !chatVoiceMode.canPlayback(epoch)) {
        try { created.sub?.remove(); } catch { void 0; }
        try { created.player.pause(); } catch { void 0; }
        try { created.player.remove?.(); } catch { void 0; }
        throw new Error('unmounted');
      }
      playerRef.current = created.player;
      subRef.current = created.sub;
      rateFixesRef.current = 0;
      applyVoicePlaybackRate(created.player, speedRef.current);
      return created.player;
    })();
    try { return await creatingRef.current; } finally { creatingRef.current = null; }
  };

  const toggle = async () => {
    const seq = ++toggleSeqRef.current;
    const epoch = chatVoiceMode.epoch();
    if (!chatVoiceMode.canPlayback(epoch)) return;
    if (message.deleted || (isLiveMessage && !isLiveMessage(message.id))) { cleanup(); return; }
    const desired = !desiredPlayingRef.current;
    desiredPlayingRef.current = desired;
    establishedPlaybackRef.current = false;
    setPlaying(desired);
    if (!desired) {
      // Pause now if a player exists. If creation is still in
      // flight, the first tap continuation sees desired false and
      // never starts playback.
      try { playerRef.current?.pause(); } catch { void 0; }
      if (claimedVoiceIdRef.current) {
        releaseActiveVoiceNote(claimedVoiceIdRef.current, pauseForOtherVoiceNote);
        claimedVoiceIdRef.current = null;
      }
      return;
    }
    // One voice note at a time: claiming pauses the previous one.
    claimedVoiceIdRef.current = message.id;
    claimActiveVoiceNote(message.id, pauseForOtherVoiceNote);
    try {
      setError('');
      const player = await ensurePlayer(epoch);
      if (toggleSeqRef.current !== seq) return;
      if (!chatVoiceMode.canPlayback(epoch) || !desiredPlayingRef.current || messageIdRef.current !== message.id) {
        try { player.pause(); } catch { void 0; }
        setPlaying(false);
        return;
      }
      rateFixesRef.current = 0;
      player.play();
      applyVoicePlaybackRate(player, speedRef.current);
      setPlaying(true);
    } catch (e) {
      if (toggleSeqRef.current !== seq || messageIdRef.current !== message.id) return;
      const wanted = desiredPlayingRef.current;
      cleanup();
      if (!wanted) return;
      const reason = e instanceof Error ? e.message : '';
      setError(reason === 'unavailable'
        ? 'You need the latest app update to listen to voice notes 🐣'
        : reason === 'preparing'
          ? 'Audio is being prepared. Try again in a moment.'
          : reason === 'queued'
            ? 'Your voice note will send when you are back online 🐣'
          : 'Could not play the voice note 🐣 Tap to try again.');
    }
  };

  const saveOriginal = async () => {
    const owner = activeChatMediaCacheAccount();
    const current = () => mountedRef.current && messageIdRef.current === message.id && !message.deleted
      && owner === activeChatMediaCacheAccount() && (!isLiveMessage || isLiveMessage(message.id));
    const discardIfGone = () => {
      if (owner === activeChatMediaCacheAccount() && isLiveMessage && !isLiveMessage(message.id)) {
        void removeRoomDownloadsForMessage(roomId, message.id, owner);
      }
    };
    if (!current()) return;
    try {
      setError('');
      const uri = message.localUri || await downloadRoomOriginal(roomId, message);
      if (!current()) { discardIfGone(); return; }
      const sharing = await import('expo-sharing').catch(() => null);
      const available = sharing && typeof sharing.shareAsync === 'function' && await sharing.isAvailableAsync().catch(() => false);
      if (!current()) { discardIfGone(); return; }
      if (available && sharing) {
        await sharing.shareAsync(uri, { mimeType: message.originalMimeType || message.mimeType, dialogTitle: message.fileName || 'Save original audio' });
      } else if (Platform.OS === 'ios') {
        await Share.share({ url: uri, title: message.fileName || 'Original audio' });
      } else {
        // Android's React Native Share API sends text, not a file URI.
        setError('File sharing is unavailable on this phone. Update the app and try again.');
      }
    } catch {
      if (current()) setError('Could not save the original audio. Tap download to try again.');
    }
  };

  const seek = (fraction: number) => {
    const targetId = message.id;
    const epoch = chatVoiceMode.epoch();
    const seekCurrent = () => mountedRef.current && messageIdRef.current === targetId && !message.deleted && chatVoiceMode.canPlayback(epoch);
    if (!seekCurrent()) return;
    setProgress(fraction);
    void (async () => {
      try {
        const player = await ensurePlayer(epoch);
        if (!seekCurrent()) return;
        const durationSec = player.duration && player.duration > 0 ? player.duration : message.durationMs / 1000;
        if (Number.isFinite(durationSec) && durationSec > 0) {
          await player.seekTo?.(fraction * durationSec);
        }
      } catch {
        if (seekCurrent()) setError('Could not seek in the voice note 🐣');
      }
    })();
  };

  return (
    <View style={{ width: Math.max(0, Math.min(286, windowWidth - 82)), maxWidth: '100%', minWidth: 0 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 44 }}>
        <FeedbackPressable feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE}
          accessibilityRole="button" accessibilityLabel={playing ? 'Pause voice note' : 'Play voice note'} hitSlop={4} onPress={() => void toggle()}
          style={{ width: 38, height: 38, borderRadius: 19, flexShrink: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: own ? 'rgba(255,255,255,0.20)' : dm.surfaceStrong }}>
          {playing ? <Pause size={18} color={own ? dm.ownText : dm.text} fill={own ? dm.ownText : dm.text} />
            : <Play size={17} color={own ? dm.ownText : dm.text} fill={own ? dm.ownText : dm.text} />}
        </FeedbackPressable>
        <View style={{ flex: 1, minWidth: 0, justifyContent: 'center' }}>
          <View style={{ height: 30, flexDirection: 'row', alignItems: 'center' }}>
            <WaveformScrub bars={bars} progress={progress} own={own} onSeek={seek} />
          </View>
          <Text numberOfLines={1} style={{ color: own ? dm.ownText : dm.otherMeta, fontSize: 11, lineHeight: 14, fontWeight: '600', fontVariant: ['tabular-nums'] }}>
            {progress > 0 ? `${durationLabel(progress * message.durationMs)} / ${durationLabel(message.durationMs)}` : durationLabel(message.durationMs)}
          </Text>
        </View>
        <FeedbackPressable feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE}
          accessibilityRole="button" accessibilityLabel="Voice speed" onPress={() => {
          const next = nextVoicePlaybackRate(speedRef.current);
          rateTouchedRef.current = true;
          speedRef.current = next;
          rateFixesRef.current = 0;
          setSpeed(next);
          applyVoicePlaybackRate(playerRef.current, next);
          setSessionVoicePlaybackRate(message.id, next);
          void saveVoicePlaybackRateForMessage(AsyncStorage, message.id, next);
        }}
          style={[styles.speedChip, { minWidth: 36, height: 30, justifyContent: 'center', borderColor: 'transparent', backgroundColor: own ? 'rgba(255,255,255,0.16)' : dm.surface }]}>
          <Text style={{ color: own ? dm.ownText : dm.otherText, fontSize: 11, lineHeight: 14, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{speed}×</Text>
        </FeedbackPressable>
        {!!message.fileName && !message.queued && (
          <FeedbackPressable feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE}
            accessibilityRole="button" accessibilityLabel="Save original audio" onPress={() => void saveOriginal()} hitSlop={5}
            style={{ width: 30, height: 36, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}>
            <Download size={18} color={own ? dm.ownText : dm.accent} />
          </FeedbackPressable>
        )}
      </View>
      {(!!error || message.mediaStatus === 'processing') && (
        <Text numberOfLines={2} accessibilityRole={error ? 'alert' : 'text'} style={{ color: own ? dm.ownMeta : dm.otherMeta, fontSize: 11, lineHeight: 15, marginTop: 2, marginLeft: 45 }}>
          {error || 'Preparing…'}
        </Text>
      )}
    </View>
  );
}

function VoicePreviewBar({ uri, durationMs, waveform, colors, onDelete, onSend, busy, isPlaybackCurrent }: {
  uri: string;
  durationMs: number;
  waveform: number[];
  colors: ReturnType<typeof useAppTheme>['colors'];
  onDelete: () => void;
  onSend: () => void;
  busy: boolean;
  isPlaybackCurrent?: () => boolean;
}) {
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const playerRef = useRef<VoicePlayerHandle | null>(null);
  const subRef = useRef<{ remove: () => void } | null>(null);
  const bars = useMemo(() => normalizeWaveform(waveform, 28), [waveform]);
  const mountedRef = useRef(true);
  // Same desired tap state as voice bubbles: a double tap during
  // player creation must end paused, and only one note plays.
  const desiredPlayingRef = useRef(false);
  const establishedPlaybackRef = useRef(false);
  const creatingRef = useRef<Promise<VoicePlayerHandle> | null>(null);
  const voiceNoteId = `preview:${uri}`;
  const pauseForOtherVoiceNote = useCallback(() => {
    desiredPlayingRef.current = false;
    establishedPlaybackRef.current = false;
    try { playerRef.current?.pause(); } catch { /* ignore */ }
    setPlaying(false);
  }, []);
  const cleanup = useCallback(() => {
    desiredPlayingRef.current = false;
    establishedPlaybackRef.current = false;
    releaseActiveVoiceNote(voiceNoteId, pauseForOtherVoiceNote);
    try { subRef.current?.remove(); } catch { /* ignore */ }
    subRef.current = null;
    try { playerRef.current?.pause(); } catch { /* ignore */ }
    try { playerRef.current?.remove?.(); } catch { /* ignore */ }
    playerRef.current = null;
    creatingRef.current = null;
    setPlaying(false);
  }, [pauseForOtherVoiceNote, voiceNoteId]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cleanup();
    };
  }, [cleanup]);
  const ensurePlayer = async (epoch: number): Promise<VoicePlayerHandle> => {
    if (!chatVoiceMode.canPlayback(epoch)) throw new Error('recording');
    if (playerRef.current) return playerRef.current;
    if (creatingRef.current) return creatingRef.current;
    const current = () => mountedRef.current && (!isPlaybackCurrent || isPlaybackCurrent());
    creatingRef.current = (async () => {
      const created = await createVoicePlayer(uri, epoch, status => {
        if (status.duration && status.duration > 0) setProgress(Math.min(1, (status.currentTime ?? 0) / status.duration));
        if (status.didJustFinish) { setProgress(0); cleanup(); }
        else if (status.playing && !desiredPlayingRef.current) {
          try { playerRef.current?.pause(); } catch { /* ignore */ }
          setPlaying(false);
        }
        else {
          const intent = reconcileVoicePlaybackIntent(desiredPlayingRef.current, establishedPlaybackRef.current, status);
          desiredPlayingRef.current = intent.desired;
          establishedPlaybackRef.current = intent.established;
          if (!intent.desired) releaseActiveVoiceNote(voiceNoteId, pauseForOtherVoiceNote);
          if (typeof intent.playing === 'boolean') setPlaying(intent.playing);
        }
      }, current);
      if (!current() || !chatVoiceMode.canPlayback(epoch)) {
        try { created.sub?.remove(); } catch { /* ignore */ }
        try { created.player.pause(); } catch { /* ignore */ }
        try { created.player.remove?.(); } catch { /* ignore */ }
        throw new Error('unmounted');
      }
      playerRef.current = created.player;
      subRef.current = created.sub;
      return created.player;
    })();
    try { return await creatingRef.current; } finally { creatingRef.current = null; }
  };
  const dm = dmChatTheme(useColorScheme());
  return (
    <View style={{ marginHorizontal: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: dm.accent, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 12 }}>
        <FeedbackPressable
          accessibilityLabel={playing ? 'Pause voice preview' : 'Play voice preview'}
          onPress={() => void (async () => {
            const epoch = chatVoiceMode.epoch();
            if (!chatVoiceMode.canPlayback(epoch)) return;
            const desired = !desiredPlayingRef.current;
            desiredPlayingRef.current = desired;
            establishedPlaybackRef.current = false;
            setPlaying(desired);
            if (!desired) {
              try { playerRef.current?.pause(); } catch { /* ignore */ }
              releaseActiveVoiceNote(voiceNoteId, pauseForOtherVoiceNote);
              return;
            }
            claimActiveVoiceNote(voiceNoteId, pauseForOtherVoiceNote);
            try {
              const player = await ensurePlayer(epoch);
              if (!chatVoiceMode.canPlayback(epoch) || !desiredPlayingRef.current) {
                try { player.pause(); } catch { /* ignore */ }
                setPlaying(false);
                return;
              }
              player.play();
              setPlaying(true);
            } catch { cleanup(); }
          })()}
          style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}
        >
          {playing ? <Pause size={22} color="#FFFFFF" fill="#FFFFFF" /> : <Play size={20} color="#FFFFFF" fill="#FFFFFF" />}
        </FeedbackPressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <WaveformScrub
            bars={bars}
            progress={progress}
            own
            onSeek={fraction => {
              const epoch = chatVoiceMode.epoch();
              if (!chatVoiceMode.canPlayback(epoch)) return;
              setProgress(fraction);
              void ensurePlayer(epoch)
                .then(player => chatVoiceMode.canPlayback(epoch) ? player.seekTo?.(fraction * ((player.duration && player.duration > 0) ? player.duration : durationMs / 1000)) : undefined)
                .catch(() => undefined);
            }}
          />
        </View>
        <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
          {durationLabel(progress > 0 ? progress * durationMs : durationMs)}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, paddingTop: 10 }}>
        <FeedbackPressable accessibilityLabel="Delete voice preview" onPress={() => { cleanup(); onDelete(); }} style={{ width: 48, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Trash2 size={27} color={dm.text} strokeWidth={1.9} />
        </FeedbackPressable>
        <View accessibilityLabel="Voice preview" style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
          {[12, 22, 16].map((height, index) => <View key={index} style={{ width: 3, height, borderRadius: 2, backgroundColor: dm.text }} />)}
        </View>
        <FeedbackPressable accessibilityLabel="Send voice note" disabled={busy} onPress={() => { cleanup(); onSend(); }} style={{ minWidth: 64, height: 44, borderRadius: 999, backgroundColor: dm.accent, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.55 : 1 }}>
          <Send size={22} color="#FFFFFF" fill="#FFFFFF" />
        </FeedbackPressable>
      </View>
    </View>
  );
}

function DocumentBubble({ roomId, message, own, colors, onLongPress, isLiveMessage }: { roomId: string; message: RoomMessage; own: boolean; colors: ReturnType<typeof useAppTheme>['colors']; onLongPress?: () => void; isLiveMessage?: (messageId: string) => boolean }) {
  const dm = dmChatTheme(useColorScheme());
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle');
  const [error, setError] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [preview, setPreview] = useState<RoomDocumentPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const downloadBusyRef = useRef(false);
  const previewBusyRef = useRef(false);
  const mountedRef = useRef(true);
  const messageIdRef = useRef(message.id);
  messageIdRef.current = message.id;
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  const ext = (message.formatLabel || message.fileName?.split('.').pop() || 'file').toUpperCase().slice(0, 10);
  useEffect(() => {
    if (message.deleted) setPreviewOpen(false);
  }, [message.deleted]);
  const download = async () => {
    if (downloadBusyRef.current) return;
    const owner = activeChatMediaCacheAccount();
    const current = () => mountedRef.current && messageIdRef.current === message.id && !message.deleted
      && owner === activeChatMediaCacheAccount() && (!isLiveMessage || isLiveMessage(message.id));
    const discardIfGone = () => {
      if (owner === activeChatMediaCacheAccount() && isLiveMessage && !isLiveMessage(message.id)) {
        void removeRoomDownloadsForMessage(roomId, message.id, owner);
      }
    };
    if (!current()) return;
    if (message.queued) { setError('This will send when you are back online.'); return; }
    downloadBusyRef.current = true;
    setState('busy');
    setError('');
    try {
      const uri = await downloadRoomDocument(roomId, message);
      if (!current()) { discardIfGone(); if (mountedRef.current) setState('idle'); return; }
      const sharing = await import('expo-sharing').catch(() => null);
      const available = sharing && typeof sharing.shareAsync === 'function' && await sharing.isAvailableAsync().catch(() => false);
      if (!current()) { discardIfGone(); if (mountedRef.current) setState('idle'); return; }
      if (available && sharing) {
        await sharing.shareAsync(uri, { mimeType: message.originalMimeType || message.mimeType, dialogTitle: message.fileName || 'Document' });
      } else if (Platform.OS === 'ios') {
        await Share.share({ url: uri, title: message.fileName || 'Document' });
      } else {
        setState('idle');
        setError('File sharing is unavailable on this phone. Update the app and try again.');
        return;
      }
      if (current()) setState('saved');
      else if (mountedRef.current) setState('idle');
    } catch {
      if (current()) {
        setState('idle');
        setError('Could not download the document. Tap download to try again.');
      } else if (mountedRef.current) {
        setState('idle');
      }
    } finally {
      downloadBusyRef.current = false;
    }
  };
  const openPreview = async () => {
    const owner = activeChatMediaCacheAccount();
    const targetId = message.id;
    const isCurrent = () => mountedRef.current && messageIdRef.current === targetId
      && owner === activeChatMediaCacheAccount() && (!isLiveMessage || isLiveMessage(targetId));
    if (message.deleted || (isLiveMessage && !isLiveMessage(targetId))) return;
    if (message.queued) { setError('This will send when you are back online.'); return; }
    setPreviewOpen(true);
    setError('');
    if (preview || previewBusyRef.current) return;
    previewBusyRef.current = true;
    setPreviewBusy(true);
    try {
      const loaded = await roomDocumentPreview(roomId, targetId);
      if (!isCurrent()) return;
      setPreview(loaded);
    } catch {
      if (!isCurrent()) return;
      setError('Safe preview could not load. You can still download the original.');
      setPreviewOpen(false);
    } finally {
      previewBusyRef.current = false;
      if (isCurrent()) setPreviewBusy(false);
    }
  };
  return (
    <>
      <FeedbackPressable feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} accessibilityLabel={`Open safe preview for ${message.fileName || 'document'}`} onPress={() => void openPreview()} onLongPress={onLongPress} delayLongPress={350} style={{ width: 238, maxWidth: '100%', minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: own ? 'rgba(255,255,255,0.16)' : dm.surface, alignItems: 'center', justifyContent: 'center' }}>
            <FileText size={23} color={own ? '#FFFFFF' : dm.accent} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={2} style={{ color: own ? dm.ownText : dm.otherText, fontSize: 14, lineHeight: 18, fontWeight: '800' }}>
              {message.fileName || 'Document'}
            </Text>
            <Text numberOfLines={2} style={{ color: own ? dm.ownMeta : dm.otherMeta, fontSize: 11, lineHeight: 15, fontWeight: '700', marginTop: 2 }}>
              {ext} · {formatFileSize(message.originalBytes || message.bytes)} · Safe preview · Download{state === 'saved' ? ' · Saved' : ''}
            </Text>
          </View>
          <FeedbackPressable feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} accessibilityLabel={`Download original ${message.fileName || 'document'}`} accessibilityState={{ disabled: state === 'busy', busy: state === 'busy' }} disabled={state === 'busy'} onPress={() => void download()} hitSlop={8} style={{ width: 34, height: 40, alignItems: 'center', justifyContent: 'center', opacity: state === 'busy' ? 0.55 : 1 }}>
            {state === 'busy'
              ? <ActivityIndicator color={own ? '#FFFFFF' : dm.accent} />
              : <Download size={20} color={own ? '#FFFFFF' : dm.accent} />}
          </FeedbackPressable>
        </View>
        {!!error && <Text style={{ color: own ? '#FFD2C4' : colors.danger, fontSize: 11, lineHeight: 15, marginTop: 5 }}>{error}</Text>}
      </FeedbackPressable>
      <Modal visible={previewOpen} transparent statusBarTranslucent animationType="fade" onRequestClose={() => setPreviewOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.58)', justifyContent: 'flex-end' }}>
          <View style={{ maxHeight: '88%', backgroundColor: colors.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 20, paddingBottom: Math.max(26, insets.bottom + 14), gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: colors.cardInner, alignItems: 'center', justifyContent: 'center' }}>
                <FileText size={23} color={colors.blue} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={2} style={{ color: colors.text, fontSize: 17, lineHeight: 22, fontWeight: '900' }}>{message.fileName || 'Document'}</Text>
                <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 16, fontWeight: '700' }}>
                  {ext} · {formatFileSize(message.originalBytes || message.bytes)}{preview?.pageCount ? ` · ${preview.pageCount} pages` : ''}
                </Text>
              </View>
              <FeedbackPressable accessibilityLabel="Close document preview" onPress={() => setPreviewOpen(false)} style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colors.cardInner, alignItems: 'center', justifyContent: 'center' }}>
                <X size={20} color={colors.text} />
              </FeedbackPressable>
            </View>
            <View style={{ backgroundColor: colors.cardInner, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 11 }}>
              <Text style={{ color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '800' }}>Safe preview</Text>
              <Text style={{ color: colors.muted, fontSize: 12.5, lineHeight: 17, marginTop: 2 }}>Files never run inside the app.</Text>
            </View>
            <ScrollView style={{ maxHeight: 430 }} contentContainerStyle={{ paddingVertical: 4 }}>
              {previewBusy ? <ActivityIndicator color={colors.blue} /> : (
                <>
                  {!!preview?.title && <Text style={{ color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '900', marginBottom: 8 }}>{preview.title}</Text>}
                  {!!preview?.warnings?.length && preview.warnings.map(warning => (
                    <Text key={warning} style={{ color: colors.danger, fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginBottom: 8 }}>{warning}</Text>
                  ))}
                  {!!preview?.text && <Text selectable style={{ color: colors.text, fontSize: 14, lineHeight: 21 }}>{preview.text}</Text>}
                  {!preview?.text && !!preview?.entries?.length && preview.entries.map(entry => (
                    <View key={entry.name} style={{ flexDirection: 'row', gap: 10, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line }}>
                      <Text numberOfLines={2} style={{ flex: 1, minWidth: 0, color: colors.text, fontSize: 13, lineHeight: 17 }}>{entry.name}</Text>
                      <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17, fontWeight: '700' }}>{formatFileSize(entry.bytes)}</Text>
                    </View>
                  ))}
                  {!preview?.text && !preview?.entries?.length && (
                    <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>No readable text was found in this file. Download the original to open it in another app.</Text>
                  )}
                  {!!preview?.truncated && <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 16, marginTop: 10 }}>Preview shortened. Download the original for the full file.</Text>}
                </>
              )}
            </ScrollView>
            <FeedbackPressable accessibilityLabel="Download original document" accessibilityState={{ disabled: state === 'busy', busy: state === 'busy' }} disabled={state === 'busy'} onPress={() => void download()} style={{ minHeight: 52, borderRadius: 999, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, opacity: state === 'busy' ? 0.55 : 1 }}>
              <Text style={{ color: '#FFFFFF', fontSize: 15, lineHeight: 20, fontWeight: '900' }}>{state === 'busy' ? 'Downloading' : 'Download original'}</Text>
            </FeedbackPressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

function localPhotoNeedsOrientedDisplay(message: RoomMessage): boolean {
  return Boolean(message.localUri && ['image/jpeg', 'image/heic', 'image/heif'].includes(message.originalMimeType || message.mimeType || ''));
}

function initialPhotoBubbleUri(roomId: string, message: RoomMessage, identity: string, localNeedsPreview: boolean, localNeedsOrientation: boolean): string | null {
  if (localNeedsPreview) return null;
  if (message.localUri && !localNeedsOrientation) return message.localUri;
  if (message.localUri) {
    // Render safe peek, and never the raw local file: that is the
    // unoriented fallback, not the oriented display copy.
    const oriented = peekPhotoBubbleUri(roomId, identity);
    return oriented && oriented !== message.localUri ? oriented : null;
  }
  return roomMediaThumbCachedUriSync(roomId, message)
    ?? peekPhotoBubbleUri(roomId, identity);
}

function ImageBubble({ roomId, message, onOpen, onLongPress, safeMode = false, onSizeKnown }: { roomId: string; message: RoomMessage; onOpen: (message: RoomMessage) => void; onLongPress: (message: RoomMessage) => void; safeMode?: boolean; onSizeKnown?: (size: { width: number; height: number }) => void }) {
  const dm = dmChatTheme(useColorScheme());
  const localNeedsPreview = Boolean(message.localUri && roomImageNeedsSafePreview(message.originalMimeType || message.mimeType));
  const localNeedsOrientation = localPhotoNeedsOrientedDisplay(message);
  // Identity bridges the local queued photo and the server message
  // that replaces it. Size and shown uri cache per message, so a
  // remount paints the real shape and the same image at once, with
  // no square placeholder, height jump or spinner flash.
  const identity = photoBubbleIdentity(message);
  const [shown, setShown] = useState<{ identity: string; uri: string | null }>(() => ({
    identity,
    uri: initialPhotoBubbleUri(roomId, message, identity, localNeedsPreview, localNeedsOrientation),
  }));
  const uri = shown.identity === identity
    ? shown.uri
    : initialPhotoBubbleUri(roomId, message, identity, localNeedsPreview, localNeedsOrientation);
  const [failedState, setFailedState] = useState<{ identity: string; failed: boolean }>({ identity, failed: false });
  const failed = failedState.identity === identity && failedState.failed;
  const [retryState, setRetryState] = useState<{ identity: string; attempt: number }>({ identity, attempt: 0 });
  const retryAttempt = retryState.identity === identity ? retryState.attempt : 0;
  // A thumb fetch that failed offline retries on reconnect and
  // on foreground, instead of staying on the fallback until a
  // remount. Only a failed bubble subscribes.
  useEffect(() => {
    if (!failed) return undefined;
    return subscribePhotoThumbRetry(() => {
      setFailedState({ identity, failed: false });
      setRetryState(current => ({
        identity,
        attempt: (current.identity === identity ? current.attempt : 0) + 1,
      }));
    });
  }, [failed, identity]);
  // A shown uri whose file was pruned or cleared errors here.
  // Evict the stale thumbnail and bubble uri and refetch once
  // or twice instead of leaving a blank bubble forever. A
  // local queued file that is gone falls back to tap to view.
  const handleImageError = () => {
    if (message.localUri || retryAttempt >= 2) {
      forgetPhotoBubbleUri(roomId, identity);
      setShown({ identity, uri: null });
      setFailedState({ identity, failed: true });
      return;
    }
    evictCachedRoomThumb(roomId, message);
    forgetPhotoBubbleUri(roomId, identity);
    setShown({ identity, uri: null });
    setRetryState({ identity, attempt: retryAttempt + 1 });
  };
  const [probed, setProbed] = useState<{ identity: string; size: { width: number; height: number } | null }>(() => ({
    identity,
    size: peekPhotoBubbleSize(roomId, identity),
  }));
  const probedSize = probed.identity === identity ? probed.size : peekPhotoBubbleSize(roomId, identity);
  const actualSize = resolvePhotoBubbleDimensions(roomId, identity, message.width, message.height, probedSize);
  const actualWidth = actualSize?.width;
  const actualHeight = actualSize?.height;
  const needsSizeProbe = !actualSize;
  const bubbleSize = chatImageBubbleSize(actualWidth, actualHeight);
  const bubbleBox = { width: bubbleSize.width, aspectRatio: bubbleSize.width / bubbleSize.height, maxWidth: '100%' as const, borderRadius: 22, backgroundColor: dm.surfaceStrong };
  useEffect(() => {
    rememberPhotoBubbleSize(roomId, identity, message.width, message.height);
  }, [roomId, identity, message.width, message.height]);
  // The caption shares this probed size. It used to read the cache
  // during render, which mutated the cache order and still missed
  // a probe that landed after the caption first painted.
  const onSizeKnownRef = useRef(onSizeKnown);
  onSizeKnownRef.current = onSizeKnown;
  useEffect(() => {
    if (actualWidth && actualHeight) onSizeKnownRef.current?.({ width: actualWidth, height: actualHeight });
  }, [actualWidth, actualHeight]);
  useEffect(() => {
    // Older photos may have no stored dimensions. Probe the shape
    // once per message and cache it, so a wide screenshot is not
    // forced into a square and a remount never jumps height.
    if (!needsSizeProbe || !uri) return;
    let alive = true;
    Image.getSize(uri, (width, height) => {
      if (!alive || width <= 0 || height <= 0) return;
      rememberPhotoBubbleSize(roomId, identity, width, height);
      setProbed({ identity, size: { width, height } });
    }, () => undefined);
    return () => { alive = false; };
  }, [roomId, identity, needsSizeProbe, uri]);
  useEffect(() => {
    let alive = true;
    const show = (value: string | null, remember = true) => {
      if (!alive) return;
      if (value && remember) rememberPhotoBubbleUri(roomId, identity, value);
      setShown(current => (
        current.identity === identity && current.uri === value ? current : { identity, uri: value }
      ));
    };
    const fail = () => {
      // A thumbnail failure never replaces a photo already on
      // screen. Only a bubble with nothing shown falls back.
      if (alive && !initialPhotoBubbleUri(roomId, message, identity, localNeedsPreview, localNeedsOrientation)) {
        setFailedState({ identity, failed: true });
      }
    };
    if (message.localUri) {
      if (localNeedsPreview) { show(null); return () => { alive = false; }; }
      if (localNeedsOrientation) {
        const oriented = cachedPhotoBubbleUri(roomId, identity);
        if (oriented && oriented !== message.localUri) { show(oriented); return () => { alive = false; }; }
        orientedPhotoDisplayUri(message.localUri, { maxSide: 1080, quality: 0.94 })
          .then(value => show(value, value !== message.localUri))
          // The raw local file is only a fallback for this mount.
          // Remembering it poisoned the cache: later mounts took
          // it for the oriented copy and never generated one.
          .catch(() => show(message.localUri ?? null, false));
        return () => { alive = false; };
      }
      show(message.localUri);
      return () => { alive = false; };
    }
    const saved = roomMediaThumbCachedUriSync(roomId, message);
    if (saved) { setFailedState({ identity, failed: false }); show(saved); return () => { alive = false; }; }
    // Keep showing the local uri until the replacement thumbnail
    // is ready, then swap once. Clearing it here flashed a
    // spinner over a photo that was already on screen.
    const kept = cachedPhotoBubbleUri(roomId, identity);
    if (kept) setShown(current => (
      current.identity === identity && current.uri ? current : { identity, uri: kept }
    ));
    // Bubble shows the 720px thumbnail. Tap opens the original.
    roomImageThumbDataUri(roomId, message.id, message)
      .then(value => { if (value) show(value); else fail(); })
      .catch(fail);
    return () => { alive = false; };
  }, [roomId, identity, message.id, message.localUri, localNeedsPreview, localNeedsOrientation, safeMode, retryAttempt]);
  const sticker = isRoomStickerImage(message);
  if (safeMode) return (
    <FeedbackPressable feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} accessibilityLabel="Open photo full screen" hitSlop={0} onPress={() => onOpen(message)} onLongPress={() => onLongPress(message)} delayLongPress={350} style={[bubbleBox, { overflow: 'hidden', backgroundColor: dm.surfaceStrong }]}>
      {!!uri && <FastImage uri={uri} recyclingKey={`${roomId}|${identity}|single`} cachePolicy="memory-disk" style={{ width: '100%', height: '100%' }} resizeMode="contain" onError={handleImageError} />}
      {!uri && <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 }}><Text style={{ color: dm.text, fontSize: 28, lineHeight: 34 }}>📷</Text><Text style={{ color: dm.text, fontSize: 13, lineHeight: 17, fontWeight: '900' }}>Tap to view photo</Text></View>}
    </FeedbackPressable>
  );
  // A failed thumbnail must not dead-end the photo. The original is
  // usually still fine, so the bubble stays tappable like an album tile.
  if ((failed && !uri) || localNeedsPreview) return (
    <FeedbackPressable feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} accessibilityLabel="Open photo full screen. Hold for message options" hitSlop={0} onPress={() => onOpen(message)} onLongPress={() => onLongPress(message)} delayLongPress={350} style={[bubbleBox, { alignItems: 'center', justifyContent: 'center', gap: 8 }]}>
      <Text style={{ color: dm.text, fontSize: 28, lineHeight: 34 }}>📷</Text>
      <Text style={{ color: dm.text, fontSize: 13, lineHeight: 17, fontWeight: '900' }}>{localNeedsPreview ? (message.formatLabel || 'Photo') : 'Tap to view photo'}</Text>
    </FeedbackPressable>
  );
  if (!uri) return (
    <FeedbackPressable feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} accessibilityLabel="Open photo full screen. Hold for message options" hitSlop={0} onPress={() => onOpen(message)} onLongPress={() => onLongPress(message)} delayLongPress={350} style={[bubbleBox, sticker && { backgroundColor: 'transparent' }, { alignItems: 'center', justifyContent: 'center', gap: 8 }]}>
      <ActivityIndicator />
      <Text style={{ color: dm.text, fontSize: 12, lineHeight: 16, fontWeight: '900' }}>{message.formatLabel || 'Photo'} preview</Text>
    </FeedbackPressable>
  );
  return (
    <FeedbackPressable feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} accessibilityLabel="Open photo full screen. Hold for message options" hitSlop={0} onPress={() => onOpen(message)} onLongPress={() => onLongPress(message)} delayLongPress={350}>
      <FastImage uri={uri} recyclingKey={`${roomId}|${identity}|single`} cachePolicy="memory-disk" style={[bubbleBox, sticker && { backgroundColor: 'transparent' }]} resizeMode="contain" onError={handleImageError} />
      {isHdRoomImage(message) && !sticker && (
        <View style={{ position: 'absolute', right: 8, top: 8, backgroundColor: 'rgba(0,0,0,0.78)', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
          <Text style={{ color: '#FFFFFF', fontSize: 10, lineHeight: 13, fontWeight: '900', letterSpacing: 0.6, includeFontPadding: true }}>HD</Text>
        </View>
      )}
    </FeedbackPressable>
  );
}


// Photo plus caption. The caption width shares the size the
// bubble probed, through state, instead of reading the photo
// bubble cache during render. That read mutated the cache order
// on every render and missed a probe landing after first paint,
// so the caption kept the square default width beside a wide or
// narrow photo.
function ImageBubbleWithCaption({ roomId, message, own, memberNames, chatFontSize, theme, safeMode = false, onOpen, onLongPress }: { roomId: string; message: RoomMessage; own: boolean; memberNames: string[]; chatFontSize: number; theme?: ChatThemeSpec | null; safeMode?: boolean; onOpen: (message: RoomMessage) => void; onLongPress: (message: RoomMessage) => void }) {
  const dm = dmChatTheme(useColorScheme());
  const premium = premiumBubbleColors(theme, own);
  const identity = photoBubbleIdentity(message);
  const [known, setKnown] = useState<{ identity: string; size: { width: number; height: number } | null }>(() => ({
    identity,
    size: peekPhotoBubbleSize(roomId, identity),
  }));
  const knownSize = known.identity === identity ? known.size : peekPhotoBubbleSize(roomId, identity);
  const captionSize = resolvePhotoBubbleDimensions(roomId, identity, message.width, message.height, knownSize);
  const captionWidth = chatImageBubbleSize(captionSize?.width, captionSize?.height).width;
  return (
    <View>
      <ImageBubble
        safeMode={safeMode}
        roomId={roomId}
        message={message}
        onOpen={onOpen}
        onLongPress={onLongPress}
        onSizeKnown={size => setKnown(current => (
          current.identity === identity
            && current.size?.width === size.width
            && current.size?.height === size.height
            ? current
            : { identity, size }
        ))}
      />
      {!!(message.text || message.albumCaption) && <View style={{ marginTop: 6, maxWidth: captionWidth, alignSelf: own ? 'flex-end' : 'flex-start', backgroundColor: premium?.background ?? (own ? dm.own : dm.other), borderRadius: 20, paddingHorizontal: 13, paddingVertical: 8 }}><RichMessageText text={message.text || message.albumCaption || ''} own={own} memberNames={memberNames} fontSize={chatFontSize} theme={theme} /></View>}
    </View>
  );
}

function AlbumTile({ roomId, message, style, overlay, individualReaction = false, onPress, onLongPress }: { roomId: string; message: RoomMessage; style: object; overlay?: string; individualReaction?: boolean; onPress: () => void; onLongPress: () => void }) {
  const localNeedsOrientation = localPhotoNeedsOrientedDisplay(message);
  const localNeedsPreview = Boolean(message.localUri && roomImageNeedsSafePreview(message.originalMimeType || message.mimeType));
  // Same per message cache as the single photo bubble. The tile
  // key changes from the local id to the server id on upload, so
  // the remounted tile paints the local image from cache and
  // keeps it until the replacement thumbnail is ready.
  const identity = photoBubbleIdentity(message);
  const [shown, setShown] = useState<{ identity: string; uri: string | null }>(() => ({
    identity,
    uri: initialPhotoBubbleUri(roomId, message, identity, localNeedsPreview, localNeedsOrientation),
  }));
  const uri = shown.identity === identity
    ? shown.uri
    : initialPhotoBubbleUri(roomId, message, identity, localNeedsPreview, localNeedsOrientation);
  const [failedState, setFailedState] = useState<{ identity: string; failed: boolean }>({ identity, failed: false });
  const failed = failedState.identity === identity && failedState.failed;
  const [retryState, setRetryState] = useState<{ identity: string; attempt: number }>({ identity, attempt: 0 });
  const retryAttempt = retryState.identity === identity ? retryState.attempt : 0;
  // A thumb fetch that failed offline retries on reconnect and
  // on foreground, instead of staying on the fallback until a
  // remount. Only a failed bubble subscribes.
  useEffect(() => {
    if (!failed) return undefined;
    return subscribePhotoThumbRetry(() => {
      setFailedState({ identity, failed: false });
      setRetryState(current => ({
        identity,
        attempt: (current.identity === identity ? current.attempt : 0) + 1,
      }));
    });
  }, [failed, identity]);
  const handleImageError = () => {
    if (message.localUri || retryAttempt >= 2) {
      forgetPhotoBubbleUri(roomId, identity);
      setShown({ identity, uri: null });
      setFailedState({ identity, failed: true });
      return;
    }
    evictCachedRoomThumb(roomId, message);
    forgetPhotoBubbleUri(roomId, identity);
    setShown({ identity, uri: null });
    setRetryState({ identity, attempt: retryAttempt + 1 });
  };
  useEffect(() => {
    let alive = true;
    const show = (value: string | null, remember = true) => {
      if (!alive) return;
      if (value && remember) rememberPhotoBubbleUri(roomId, identity, value);
      setShown(current => (
        current.identity === identity && current.uri === value ? current : { identity, uri: value }
      ));
    };
    const fail = () => {
      if (alive && !initialPhotoBubbleUri(roomId, message, identity, localNeedsPreview, localNeedsOrientation)) {
        setFailedState({ identity, failed: true });
      }
    };
    if (message.localUri) {
      if (localNeedsPreview) { show(null); return () => { alive = false; }; }
      if (localNeedsOrientation) {
        const oriented = cachedPhotoBubbleUri(roomId, identity);
        if (oriented && oriented !== message.localUri) { show(oriented); return () => { alive = false; }; }
        orientedPhotoDisplayUri(message.localUri, { maxSide: 1080, quality: 0.92 })
          .then(value => show(value, value !== message.localUri))
          // The raw local file is only a fallback for this mount.
          // Remembering it poisoned the cache: later mounts took
          // it for the oriented copy and never generated one.
          .catch(() => show(message.localUri ?? null, false));
        return () => { alive = false; };
      }
      show(message.localUri);
      return () => { alive = false; };
    }
    const saved = roomMediaThumbCachedUriSync(roomId, message);
    if (saved) { setFailedState({ identity, failed: false }); show(saved); return () => { alive = false; }; }
    const kept = cachedPhotoBubbleUri(roomId, identity);
    if (kept) setShown(current => (
      current.identity === identity && current.uri ? current : { identity, uri: kept }
    ));
    roomImageThumbDataUri(roomId, message.id, message)
      .then(value => { if (value) show(value); else fail(); })
      .catch(fail);
    return () => { alive = false; };
  }, [roomId, identity, message.id, message.localUri, localNeedsPreview, localNeedsOrientation, retryAttempt]);
  return (
    <FeedbackPressable feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} accessibilityLabel={individualReaction && overlay ? "Show all media" : "Open album photo"} hitSlop={0} onPress={onPress} onLongPress={onLongPress} delayLongPress={350} style={[style, { overflow: 'hidden', backgroundColor: '#111111' }]}>
      {!!uri && !(message.localUri && roomImageNeedsSafePreview(message.originalMimeType || message.mimeType)) && <FastImage uri={uri} recyclingKey={`${roomId}|${identity}|album`} cachePolicy="memory-disk" style={{ width: '100%', height: '100%' }} resizeMode="cover" onError={handleImageError} />}
      {(!uri || (message.localUri && roomImageNeedsSafePreview(message.originalMimeType || message.mimeType))) && (
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          {(failed && !uri) || (message.localUri && roomImageNeedsSafePreview(message.originalMimeType || message.mimeType)) ? (
            <>
              <Text style={{ color: '#FFFFFF', fontSize: 20, lineHeight: 24 }}>📷</Text>
              <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 11, lineHeight: 14, fontWeight: '900' }}>{message.localUri ? (message.formatLabel || 'Photo') : 'Tap to view'}</Text>
            </>
          ) : (
            <>
              <ActivityIndicator color="#FFFFFF" />
              <Text style={{ color: '#FFFFFF', fontSize: 11, lineHeight: 14, fontWeight: '900' }}>{message.formatLabel || 'Photo'}</Text>
            </>
          )}
        </View>
      )}
      {individualReaction && !!message.reactions?.length && <Text style={{position:'absolute',top:5,left:5,color:'#FFFFFF',fontSize:10,backgroundColor:'rgba(0,0,0,0.65)',padding:3,borderRadius:8}}>{reactionChipSummary(message.reactions).label}</Text>}
      {!!overlay && (
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.52)', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#FFFFFF', fontSize: 26, lineHeight: 32, fontWeight: '900', includeFontPadding: true }}>{overlay}</Text>
        </View>
      )}
      {!!message.queued && (
        <View style={{ position: 'absolute', left: 6, top: 6, backgroundColor: 'rgba(0,0,0,0.66)', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 }}>
          <Text style={{ color: '#FFFFFF', fontSize: 10, lineHeight: 13, fontWeight: '800', includeFontPadding: true }}>Queued</Text>
        </View>
      )}
    </FeedbackPressable>
  );
}

// Keyed by account/room/message at each call site. Native decode callbacks can arrive
// twice, after a new poster was installed, or after the row unmounted.
function ChatVideoPoster({ roomId, message, album = false }: { roomId: string; message: RoomMessage; album?: boolean }) {
  const session = useMemo(captureChatMediaSession, []);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const ready = !message.queued && !message.deleted && message.mediaStatus !== 'processing' && message.mediaStatus !== 'failed';
  const [shown, setShown] = useState(() => ({ uri: roomMediaThumbCachedUriSync(roomId, message) }));
  const current = useRef(shown);
  const handled = useRef<typeof shown | null>(null);
  current.current = shown;
  const messageRef = useRef(message);
  messageRef.current = message;
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!ready || !failed) return;
    return subscribePhotoThumbRetry(() => {
      if (!mounted.current || !session()) return;
      setFailed(false);
      setRetry(value => value + 1);
    });
  }, [failed, ready, session]);
  useEffect(() => {
    const item = messageRef.current;
    let alive = true;
    const show = (uri: string | null) => {
      if (alive && session()) setShown(previous => previous.uri === uri ? previous : { uri });
    };
    if (!session()) return;
    const saved = roomMediaThumbCachedUriSync(roomId, item);
    if (saved) { show(saved); setFailed(false); }
    else if (ready) {
      void roomVideoThumbDataUri(roomId, item.id, item).then(uri => {
        if (alive && session()) { show(uri); setFailed(false); }
      }).catch(() => { if (alive && session()) setFailed(true); });
    }
    return () => { alive = false; };
  }, [roomId, ready, retry, session]);
  if (!shown.uri) return album ? null : <View style={[styles.imageBox, { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.35)' }]} />;
  const handleError = () => {
    if (!mounted.current || !session() || handled.current === shown || current.current !== shown) return;
    handled.current = shown;
    const item = messageRef.current;
    const saved = roomMediaThumbCachedUriSync(roomId, item);
    if (saved && saved !== shown.uri) { setShown({ uri: saved }); return; }
    // Even after exhausting immediate retries, evict the broken version.
    // Reconnect must be able to fetch a healthy copy rather than reuse it.
    evictCachedRoomThumb(roomId, item);
    setShown({ uri: null });
    if (ready && retry < 2) setRetry(value => value + 1);
    else if (ready) setFailed(true);
  };
  return <FastImage uri={shown.uri} recyclingKey={album ? `${roomId}|${message.id}|album-video` : message.id}
    cachePolicy="memory-disk" style={album ? StyleSheet.absoluteFillObject : [styles.imageBox, { position: 'absolute' }]}
    resizeMode="cover" onError={handleError} />;
}

function AlbumVideoTile({ roomId, message, overlay, onPress, onLongPress }: { roomId: string; message: RoomMessage; overlay?: string; onPress: () => void; onLongPress: () => void }) {
  const unavailable = message.mediaStatus === 'processing' || message.mediaStatus === 'failed';
  const statusLabel = message.mediaStatus === 'failed' ? 'Video unavailable' : 'Video processing';
  return <FeedbackPressable feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} accessibilityLabel={overlay ? 'Show all media' : unavailable ? statusLabel : 'Open video'} hitSlop={0} onPress={overlay || !unavailable ? onPress : undefined} onLongPress={onLongPress} delayLongPress={350} style={{ flex: 1, height: '100%', overflow: 'hidden', backgroundColor: '#111111', alignItems: 'center', justifyContent: 'center' }}>
    <ChatVideoPoster key={JSON.stringify([activeChatMediaCacheAccount(), roomId, message.id])} roomId={roomId} message={message} album />
    {message.mediaStatus === 'processing' ? <ActivityIndicator color="#FFFFFF" /> : message.mediaStatus === 'failed' ? <Text style={{color:'#FFFFFF',fontSize:11}}>Video unavailable</Text> : <View style={{width:38,height:38,borderRadius:19,backgroundColor:'rgba(0,0,0,0.55)',alignItems:'center',justifyContent:'center'}}><Play size={19} color="#FFFFFF" /></View>}
    <Text style={{position:'absolute',bottom:5,right:6,color:'#FFFFFF',fontSize:11,fontWeight:'800',backgroundColor:'rgba(0,0,0,0.55)',borderRadius:8,paddingHorizontal:4}}>{durationLabel(message.durationMs)}</Text>
    {!!message.reactions?.length && <Text style={{position:'absolute',top:5,left:5,color:'#FFFFFF',fontSize:10,backgroundColor:'rgba(0,0,0,0.65)',padding:3,borderRadius:8}}>{reactionChipSummary(message.reactions).label}</Text>}
    {!!overlay && <View style={[StyleSheet.absoluteFillObject,{backgroundColor:'rgba(0,0,0,0.55)',alignItems:'center',justifyContent:'center'}]}><Text style={{color:'#FFFFFF',fontSize:26,fontWeight:'900'}}>{overlay}</Text></View>}
  </FeedbackPressable>;
}

function AlbumBubble({ roomId, messages, onOpen, onOpenVideo, onLongPress, safeMode = false }: { roomId: string; messages: RoomMessage[]; onOpen: (message: RoomMessage, album: RoomMessage[]) => void; onOpenVideo: (message: RoomMessage) => void; onLongPress: (message: RoomMessage) => void; safeMode?: boolean }) {
  const batch = messages[0] && mediaBatchInfo(messages[0]);
  const mixed = !!batch;
  const [expanded, setExpanded] = useState(false);
  const [page, setPage] = useState(0);
  const sorted = useMemo(() => [...messages].sort(mixed ? compareMediaBatchOrder : (a, b) => (a.albumIndex ?? 0) - (b.albumIndex ?? 0) || a.createdAt - b.createdAt), [messages, mixed]);
  const photos = useMemo(() => sorted.filter(message => message.kind === 'image'), [sorted]);
  const albumTotal = mixed ? sorted.length : Math.max(sorted.length, ...sorted.map(message => message.albumCount ?? 0));
  // Grid shape and height come from the album total, capped at
  // the tiles shown, four in safe mode and five otherwise. A
  // partly loaded album reserves the full layout height with
  // blank slots, so the row never jumps as photos arrive. The
  // overlay counts the photos past the layout, not past the
  // photos loaded so far.
  const { layoutCount, extra, height: loadedHeight } = albumGridLayout(albumTotal, safeMode || mixed);
  // A mixed batch arrives one file at a time. Reserve its final collapsed
  // height immediately, but lay out only present tiles: unsent/deleted items
  // must not produce phantom tiles, a +N badge, or empty gallery pages.
  // A removed or never-delivered sibling can leave a single tile forever.
  // It fills its frame, never larger than the normal single-tile frame.
  const height = batch ? Math.min(albumGridLayout(batch.count, true).height, albumGridLayout(1, true).height) : loadedHeight;
  const lastPage = Math.max(0, Math.ceil(sorted.length / 4) - 1);
  const currentPage = Math.min(lastPage, page);
  const shown = expanded && mixed ? sorted.slice(currentPage * 4, currentPage * 4 + 4) : sorted.slice(0, layoutCount);
  const width = 264;
  const gap = 3;
  const tile = (index: number) => {
    const message = shown[index];
    if (!message) {
      // Blank reserved slot. No placeholder design beyond the
      // reserved area itself.
      return <View key={`reserved-${index}`} style={{ flex: 1, height: '100%' }} />;
    }
    const overlay = !expanded && index === layoutCount - 1 && extra > 0 ? `+${extra}` : undefined;
    const open = () => {
      if (mixed && overlay) { setPage(0); setExpanded(true); return; }
      if (message.kind === 'video') onOpenVideo(message);
      else onOpen(message, mixed ? photos : sorted);
    };
    if (message.kind === 'video') return (
      <AlbumVideoTile key={`${roomId}:${message.id}`} roomId={roomId} message={message}
        overlay={overlay} onPress={open} onLongPress={() => onLongPress(message)} />
    );
    return (
      <AlbumTile
        key={photoBubbleIdentity(message)}
        roomId={roomId}
        message={message}
        overlay={overlay}
        individualReaction={mixed}
        onPress={open}
        onLongPress={() => onLongPress(message)}
        style={{ flex: 1, height: '100%' }}
      />
    );
  };
  let grid: React.ReactNode;
  if (mixed && expanded) {
    grid = <View style={{ gap }}>{Array.from({length: Math.ceil(shown.length / 2)}, (_, row) => (
      <View key={row} style={{ flexDirection: 'row', gap, height: 124 }}>{tile(row * 2)}{tile(row * 2 + 1)}</View>
    ))}<View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',padding:5,backgroundColor:'#111111'}}>
      <FeedbackPressable feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} disabled={currentPage===0} onPress={() => setPage(currentPage-1)} accessibilityLabel="Previous media page" style={{padding:8}}><Text style={{color:currentPage===0?'#888888':'#FFFFFF'}}>‹</Text></FeedbackPressable>
      <FeedbackPressable feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} onPress={() => {setExpanded(false);setPage(0);}} accessibilityLabel="Collapse media group" style={{padding:8}}><Text style={{color:'#FFFFFF',fontSize:12,fontWeight:'700'}}>{currentPage+1}/{lastPage+1} · Show less</Text></FeedbackPressable>
      <FeedbackPressable feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} disabled={currentPage===lastPage} onPress={() => setPage(currentPage+1)} accessibilityLabel="Next media page" style={{padding:8}}><Text style={{color:currentPage===lastPage?'#888888':'#FFFFFF'}}>›</Text></FeedbackPressable>
    </View></View>;
  } else if (layoutCount <= 1) {
    grid = <View style={{ height }}>{tile(0)}</View>;
  } else if (layoutCount === 2) {
    grid = <View style={{ flexDirection: 'row', gap, height }}>{tile(0)}{tile(1)}</View>;
  } else if (layoutCount === 3) {
    grid = (
      <View style={{ flexDirection: 'row', gap, height }}>
        <View style={{ flex: 1.25 }}>{tile(0)}</View>
        <View style={{ flex: 1, gap }}><View style={{ flex: 1 }}>{tile(1)}</View><View style={{ flex: 1 }}>{tile(2)}</View></View>
      </View>
    );
  } else if (layoutCount === 4) {
    grid = (
      <View style={{ gap, height }}>
        <View style={{ flex: 1, flexDirection: 'row', gap }}>{tile(0)}{tile(1)}</View>
        <View style={{ flex: 1, flexDirection: 'row', gap }}>{tile(2)}{tile(3)}</View>
      </View>
    );
  } else {
    grid = (
      <View style={{ gap, height }}>
        <View style={{ flex: 1.15, flexDirection: 'row', gap }}>{tile(0)}{tile(1)}</View>
        <View style={{ flex: 1, flexDirection: 'row', gap }}>{tile(2)}{tile(3)}{tile(4)}</View>
      </View>
    );
  }
  return (
    <View style={{ width, maxWidth: '100%', borderRadius: 22, overflow: 'hidden' }}>
      {grid}
      {!mixed && <View style={{ position: 'absolute', right: 8, top: 8, backgroundColor: 'rgba(0,0,0,0.78)', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
        <Text style={{ color: '#FFFFFF', fontSize: 10, lineHeight: 13, fontWeight: '900', letterSpacing: 0.6, includeFontPadding: true }}>HD</Text>
      </View>}
    </View>
  );
}

function VideoBubble({ roomId, message, colors, onOpen, onLongPress }: { roomId: string; message: RoomMessage; colors: ReturnType<typeof useAppTheme>['colors']; onOpen: (message: RoomMessage) => void; onLongPress?: (message: RoomMessage) => void }) {
  const dm = dmChatTheme(useColorScheme());
  if (message.mediaStatus === 'processing') {
    return (
      <View style={[styles.imageBox, { alignItems: 'center', justifyContent: 'center', gap: 8 }]}>
        <ActivityIndicator color={dm.accent} />
        <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>Preparing video preview</Text>
        <Text style={{ color: colors.muted, fontSize: 11 }}>{roomVideoChatSizeLabel(message) || 'Video'} · Original preserved · Fast quality preview</Text>
      </View>
    );
  }
  if (message.mediaStatus === 'failed') {
    return <Text style={{ color: colors.danger, fontSize: 13 }}>Video could not be processed. Please send it again.</Text>;
  }
  return (
    <FeedbackPressable feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} accessibilityLabel="Open video full screen. Hold for message options" onPress={() => onOpen(message)} onLongPress={onLongPress ? () => onLongPress(message) : undefined} delayLongPress={350} style={styles.imageBox}>
      <ChatVideoPoster key={JSON.stringify([activeChatMediaCacheAccount(), roomId, message.id])} roomId={roomId} message={message} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <View style={[styles.voicePlay, { backgroundColor: 'rgba(0,0,0,0.55)', width: 52, height: 52, borderRadius: 26 }]}>
          <Play size={24} color="#fff" />
        </View>
      </View>
      <View style={{ position: 'absolute', right: 8, top: 8, backgroundColor: 'rgba(0,0,0,0.78)', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
        <Text style={{ color: '#FFFFFF', fontSize: 11, lineHeight: 14, fontWeight: '800', fontVariant: ['tabular-nums'], includeFontPadding: true }}>{roomVideoChatBadgeLabel(message)}</Text>
      </View>
    </FeedbackPressable>
  );
}


function SheetModal({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: React.ReactNode }) {
  const { colors } = useAppTheme();
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const keyboardPadding = useStableAnimatedValue(0);
  const translateY = useStableAnimatedValue(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!visible) { setKeyboardHeight(0); translateY.setValue(0); return; }
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', event => setKeyboardHeight(event.endCoordinates?.height ?? 0));
    const frame = Platform.OS === 'ios' ? Keyboard.addListener('keyboardWillChangeFrame', event => setKeyboardHeight(event.endCoordinates?.height ?? 0)) : null;
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardHeight(0));
    return () => { show.remove(); frame?.remove(); hide.remove(); };
  }, [visible, translateY]);
  useEffect(() => {
    keyboardPadding.stopAnimation();
    keyboardPadding.setValue(keyboardHeight);
  }, [keyboardHeight, keyboardPadding]);
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => gesture.dy > 8 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
    onPanResponderMove: (_event, gesture) => { if (gesture.dy > 0) translateY.setValue(gesture.dy); },
    onPanResponderRelease: (_event, gesture) => {
      if (gesture.dy > 72 || gesture.vy > 0.9) {
        Animated.timing(translateY, { toValue: 420, duration: 160, useNativeDriver: true }).start(() => {
          translateY.setValue(0);
          onCloseRef.current();
        });
      } else {
        Animated.spring(translateY, { toValue: 0, damping: 20, stiffness: 260, useNativeDriver: true }).start();
      }
    },
    onPanResponderTerminate: () => {
      Animated.spring(translateY, { toValue: 0, damping: 20, stiffness: 260, useNativeDriver: true }).start();
    },
  })).current;
  return (
    <Modal visible={visible} transparent statusBarTranslucent animationType="slide" onRequestClose={onClose}>
      <Animated.View style={[styles.modalWrap, { paddingBottom: keyboardPadding, backgroundColor: colors.bg }]}>
        <FeedbackPressable feedback={false} accessibilityLabel="Close sheet" onPress={onClose} style={StyleSheet.absoluteFill} />
        <Animated.View style={{ transform: [{ translateY }] }}>
          <View {...pan.panHandlers} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 30, zIndex: 5, alignItems: 'center', paddingTop: 9 }}>
            <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: colors.muted }} />
          </View>
          {children}
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

function CloseSheetButton({ onPress, colors }: { onPress: () => void; colors: ReturnType<typeof useAppTheme>['colors'] }) {
  return (
    <FeedbackPressable
      accessibilityLabel="Close"
      onPress={onPress}
      style={{ alignItems: 'center', paddingVertical: 13, borderRadius: 999, borderWidth: 0, borderColor: 'transparent', backgroundColor: colors.cardInner }}
    >
      <Text style={{ color: colors.text, fontWeight: '900', fontSize: 15 }}>Close</Text>
    </FeedbackPressable>
  );
}

function ReplyComposerCard({ roomId, message, editing, onCancel, compactHeight }: {
  roomId: string;
  message: RoomMessage;
  editing: boolean;
  onCancel: () => void;
  compactHeight?: number;
}) {
  const scheme = useColorScheme();
  const dm = dmChatTheme(scheme);
  const dark = scheme !== 'light';
  const summary = replyCardSummary(message, editing);
  // Compact reply chrome has no thumbnail surface. Do not start cache or
  // disk/network work for it, nor for ordinary text/deleted rows. State is
  // keyed so replacing the reply target cannot paint the previous photo for
  // even one frame before the effect runs.
  const thumbnailKey = summary.showThumbnail && compactHeight === undefined && roomId === message.roomId
    ? JSON.stringify([roomId, message.id, message.kind, message.localUri, message.queued, message.mediaStatus]) : null;
  const messageRef = useRef(message);
  messageRef.current = message;
  const [thumbState, setThumbState] = useState<{ key: string | null; uri: string | null }>(() => ({
    key: thumbnailKey,
    uri: thumbnailKey ? message.localUri ?? roomMediaThumbCachedUriSync(roomId, message) : null,
  }));
  const thumb = thumbnailKey && thumbState.key === thumbnailKey ? thumbState.uri : null;
  useEffect(() => {
    let alive = true;
    const setThumb = (uri: string | null) => setThumbState(current =>
      current.key === thumbnailKey && current.uri === uri ? current : { key: thumbnailKey, uri });
    if (!thumbnailKey) { setThumb(null); return; }
    const current = messageRef.current;
    if (current.localUri) { setThumb(current.localUri); return; }
    const saved = roomMediaThumbCachedUriSync(roomId, current);
    if (saved) { setThumb(saved); return; }
    setThumb(null);
    // An upload with no local file or a server video not yet ready cannot
    // provide a useful thumbnail. A readiness transition changes the key.
    if (current.queued || current.mediaStatus === 'processing' || current.mediaStatus === 'failed') return;
    const load = current.kind === 'video' ? roomVideoThumbDataUri : roomImageThumbDataUri;
    load(roomId, current.id, current).then(value => { if (alive) setThumb(value); }).catch(() => { if (alive) setThumb(null); });
    return () => { alive = false; };
  }, [thumbnailKey, roomId]);
  const waveform = message.waveform;
  const showVoiceBars = compactHeight === undefined && message.kind === 'voice' && !message.deleted;
  const voiceBars = useMemo(() => showVoiceBars
    ? normalizeWaveform(waveform?.length ? waveform : [0.3, 0.6, 0.9, 0.5, 0.75, 1, 0.55, 0.8, 0.4, 0.65, 0.3], 11)
    : [], [showVoiceBars, waveform]);
  if (compactHeight !== undefined) return (
    <ReplyPreviewBar style={{ ...styles.replyCard, height: compactHeight, marginBottom: 4, paddingVertical: 4,
      backgroundColor: dm.surfaceStrong, borderColor: dark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.08)' }}>
      <View style={[styles.replyAccentBar, { backgroundColor: dm.muted }]} />
      <Text accessibilityLabel={`${summary.label}: ${summary.sender}: ${summary.text}`} numberOfLines={1}
        style={{ flex: 1, minWidth: 0, color: dm.text, fontSize: 13.5, lineHeight: 18, fontWeight: '600' }}>
        {summary.label}: {summary.sender} · {summary.text}
      </Text>
      <FeedbackPressable accessibilityLabel="Cancel reply or edit" onPress={onCancel} hitSlop={6}
        style={[styles.replyClose, { backgroundColor: dark ? 'rgba(255,255,255,0.13)' : 'rgba(0,0,0,0.07)' }]}>
        <X size={15} color={dm.text} strokeWidth={2.6} />
      </FeedbackPressable>
    </ReplyPreviewBar>
  );
  return (
    <ReplyPreviewBar style={{
      ...styles.replyCard,
      backgroundColor: dm.surfaceStrong,
      borderColor: dark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.08)',
    }}>
      <View style={[styles.replyAccentBar, { backgroundColor: dm.muted }]} />
      <View style={{ flex: 1, minWidth: 0, justifyContent: 'center' }}>
        <Text numberOfLines={1} style={{ color: dm.muted, fontSize: 11, lineHeight: 14, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase' }}>
          {summary.label}
        </Text>
        <Text numberOfLines={1} style={{ color: dm.text, fontSize: 13.5, lineHeight: 18, fontWeight: '800' }}>
          {summary.sender}
        </Text>
        {message.kind === 'voice' && !message.deleted ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 22 }}>
            <Mic size={14} color={dark ? '#C084FC' : '#9333EA'} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2.5 }}>
              {voiceBars.map((level, index) => (
                <View key={index} style={{ width: 3.5, height: 5 + Math.round(level * 16), borderRadius: 2, backgroundColor: dark ? '#C084FC' : '#9333EA' }} />
              ))}
            </View>
            <Text style={{ color: dm.muted, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
              {durationLabel(message.durationMs)}
            </Text>
          </View>
        ) : (
          <Text
            numberOfLines={2}
            ellipsizeMode="tail"
            style={{
              color: dm.muted,
              fontSize: summary.emojiOnly ? 19 : 13.5,
              lineHeight: summary.emojiOnly ? 24 : 18,
              fontVariant: ['tabular-nums'],
            }}
          >
            {summary.text}
          </Text>
        )}
      </View>
      {summary.showThumbnail && (
        <View style={styles.replyThumb}>
          {thumb
            ? <FastImage uri={thumb} style={StyleSheet.absoluteFill} resizeMode="cover" />
            : <LinearGradient colors={message.kind === 'video' ? ['#06B6D4', '#8B5CF6'] : ['#F59E0B', '#EC4899']} style={StyleSheet.absoluteFill} />}
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            {message.kind === 'video'
              ? <Play size={19} color="#FFFFFF" fill="#FFFFFF" />
              : <ImageIcon size={19} color="#FFFFFF" />}
          </View>
        </View>
      )}
      {message.kind === 'document' && !message.deleted && (
        <View style={[styles.replyThumb, { backgroundColor: 'rgba(59,130,246,0.14)', alignItems: 'center', justifyContent: 'center' }]}>
          <FileText size={22} color="#3B82F6" />
        </View>
      )}
      {message.kind === 'steps' && !message.deleted && (
        <LinearGradient colors={['#F97316', '#EF4444']} style={[styles.replyThumb, { alignItems: 'center', justifyContent: 'center' }]}>
          <Footprints size={22} color="#FFFFFF" />
        </LinearGradient>
      )}
      <FeedbackPressable
        accessibilityLabel="Cancel reply or edit"
        onPress={onCancel}
        hitSlop={10}
        style={[styles.replyClose, { backgroundColor: dark ? 'rgba(255,255,255,0.13)' : 'rgba(0,0,0,0.07)' }]}
      >
        <X size={15} color={dm.text} strokeWidth={2.6} />
      </FeedbackPressable>
    </ReplyPreviewBar>
  );
}


// Skeleton bubbles show only on a first open with no cache at all.
function SkeletonBubbles({ topPadding = 14 }: { topPadding?: number }) {
  const active = useSocialAnimationActive();
  const reducedMotion = useReducedMotion();
  const dm = dmChatTheme(useColorScheme());
  const pulse = useStableAnimatedValue(0.45);
  useEffect(() => {
    if (!active || reducedMotion) { pulse.setValue(0.55); return undefined; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 0.9, duration: 620, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0.45, duration: 620, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [active, pulse, reducedMotion]);
  const rows = [
    { own: false, width: '58%', height: 44 },
    { own: true, width: '46%', height: 40 },
    { own: false, width: '68%', height: 58 },
    { own: true, width: '38%', height: 40 },
    { own: false, width: '52%', height: 44 },
    { own: true, width: '62%', height: 52 },
  ] as const;
  return (
    <View accessibilityLabel="Loading messages" style={{ paddingHorizontal: 14, paddingTop: topPadding, gap: 12 }}>
      {rows.map((row, index) => (
        <Animated.View key={index} style={{ alignSelf: row.own ? 'flex-end' : 'flex-start', width: row.width, height: row.height, borderRadius: 20, backgroundColor: row.own ? dm.own : dm.other, opacity: pulse }} />
      ))}
    </View>
  );
}

// New messages that arrive from the background refresh slide in once.
// Cached messages render still so opening a DM never jumps.
// The claim survives a remount inside the fresh window so an
// Android row recycled while scrolling starts settled.
function SlideInMessage({ fresh, slideKey, children }: { fresh: boolean; slideKey: string; children: React.ReactNode }) {
  const reducedMotion = useReducedMotion();
  const [playedBeforeMount] = useState(() => chatSlideInClaimed(slideKey));
  const progress = useStableAnimatedValue(fresh && !playedBeforeMount && !reducedMotion ? 0 : 1);
  useEffect(() => {
    if (!fresh || reducedMotion) {
      // Fresh expiry keeps the same wrapper and settles at full
      // opacity. Children never remount when the fresh window ends.
      progress.setValue(1);
      return undefined;
    }
    if (!claimChatSlideIn(slideKey)) {
      progress.setValue(1);
      return undefined;
    }
    progress.setValue(0);
    const animation = Animated.timing(progress, { toValue: 1, duration: 160, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [fresh, progress, slideKey, reducedMotion]);
  const style = useMemo(() => ({
    opacity: progress,
    transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [5, 0] }) }],
  }), [progress]);
  // Always the same wrapper, fresh or not, on Android and iOS alike.
  return <Animated.View style={style}>{children}</Animated.View>;
}


type RoomComposerHandle = {
  setText: (value: string, cursor?: number) => void;
  focus: () => void;
};

const RoomComposer = forwardRef<RoomComposerHandle, {
  initialValue: string;
  busy: boolean;
  attachOpen: boolean;
  composerBottom: Animated.Value;
  dm: ReturnType<typeof dmChatTheme>;
  floatingGlass: ReturnType<typeof floatingChatGlass>;
  blurTint: 'dark' | 'light';
  safeMode?: boolean;
  keyboardOpen: boolean;
  inputMaxHeight?: number;
  keyboardDismissOnly?: boolean;
  keyboardDismissLabel?: string;
  onFocus: () => void;
  onBlur: () => void;
  onChangeText: (value: string) => void;
  onSelectionChange: (cursor: number) => void;
  onSend: () => void;
  onRecord: () => void;
  onAttach: () => void;
  onAttachmentAnchorLayout: (height: number) => void;
}>(function RoomComposer({
  initialValue, busy, attachOpen, composerBottom, dm, floatingGlass, blurTint, safeMode = false,
  keyboardOpen, inputMaxHeight, keyboardDismissOnly = false, keyboardDismissLabel, onFocus, onBlur, onChangeText, onSelectionChange, onSend, onRecord, onAttach, onAttachmentAnchorLayout,
}, ref) {
  const [text, setText] = useState(initialValue);
  const [selectionOverride, setSelectionOverride] = useState<{ start: number; end: number }>();
  // A programmatic mention replacement supplies the new value and caret in
  // the same native TextInput commit. Release the selection immediately
  // after that commit so ordinary taps, scrolling and selection stay native.
  useLayoutEffect(() => {
    if (selectionOverride) setSelectionOverride(undefined);
  }, [selectionOverride]);
  const inputRef = useRef<TextInput | null>(null);
  const reducedMotion = useReducedMotion();
  const plusTurn = useStableAnimatedValue(0);
  useEffect(() => {
    const animation = reducedMotion
      ? Animated.timing(plusTurn, { toValue: attachOpen ? 1 : 0, duration: 90, easing: Easing.out(Easing.quad), useNativeDriver: true })
      : Animated.spring(plusTurn, { toValue: attachOpen ? 1 : 0, damping: 16, stiffness: 260, mass: 0.7, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [attachOpen, plusTurn, reducedMotion]);
  useImperativeHandle(ref, () => ({
    setText: (value, cursor) => {
      setText(value);
      if (typeof cursor === 'number' && Number.isFinite(cursor)) {
        const at = Math.max(0, Math.min(value.length, Math.floor(cursor)));
        setSelectionOverride({ start: at, end: at });
      } else setSelectionOverride(undefined);
    },
    focus: () => inputRef.current?.focus(),
  }), []);
  const hasText = text.trim().length > 0;
  return (
    <Animated.View onLayout={event => onAttachmentAnchorLayout(event.nativeEvent.layout.height)} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginHorizontal: 12, marginBottom: composerBottom, ...(inputMaxHeight !== undefined ? { flexShrink: 0 } : {}) }}>
      <FeedbackPressable accessibilityLabel={keyboardDismissOnly ? keyboardDismissLabel ?? 'Hide keyboard to show chat controls' : attachOpen ? 'Close attachments' : 'Add to chat'} accessibilityState={{ expanded: !keyboardDismissOnly && attachOpen }} onPress={keyboardDismissOnly ? Keyboard.dismiss : onAttach} style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: floatingGlass.border, backgroundColor: floatingGlass.circle, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        {!safeMode && !keyboardOpen && <GuardedBlurView intensity={36} tint={blurTint} fallbackColor={floatingGlass.circle} />}
        {keyboardDismissOnly ? <ChevronDown size={24} color={floatingGlass.text} strokeWidth={2.4} /> : (
          <Animated.View style={{ transform: [{ rotate: plusTurn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '45deg'] }) }] }}>
            <Plus size={24} color={floatingGlass.text} strokeWidth={2.4} />
          </Animated.View>
        )}
      </FeedbackPressable>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', borderRadius: 24, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: floatingGlass.border, backgroundColor: floatingGlass.composer }}>
      {!safeMode && !keyboardOpen && <GuardedBlurView intensity={36} tint={blurTint} fallbackColor={floatingGlass.composer} />}
      <TextInput
        ref={inputRef}
        accessibilityLabel="Type a message"
        value={text}
        selection={selectionOverride}
        multiline
        maxLength={2000}
        placeholder="Message"
        placeholderTextColor={floatingGlass.muted}
        selectionColor={dm.accent}
        style={{ flex: 1, flexBasis: 0, flexShrink: 1, minWidth: 0, color: floatingGlass.text, ...CHAT_INPUT_STYLE, fontSize: 16, lineHeight: 22, minHeight: 44, maxHeight: inputMaxHeight ?? (keyboardOpen ? 66 : 106), paddingTop: 10, paddingBottom: 10, paddingLeft: 14, paddingRight: 4 }}
        onFocus={onFocus}
        onBlur={onBlur}
        onChangeText={value => {
          setText(value);
          setSelectionOverride(undefined);
          onChangeText(value);
        }}
        onSelectionChange={event => {
          const { start, end } = event.nativeEvent.selection;
          onSelectionChange(start === end ? start : -1);
        }}
      />
      {hasText ? (
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Send message" accessibilityState={{ disabled: busy }} disabled={busy} onPress={onSend} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: dm.accent, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.5 : 1 }}>
            <ArrowUp size={21} color={dm.accentText} strokeWidth={2.7} />
          </View>
        </FeedbackPressable>
      ) : (
        <FeedbackPressable accessibilityLabel="Record voice note" disabled={busy} onPress={onRecord} style={[styles.iconButton, styles.composerIcon]}>
          <Mic size={23} color={floatingGlass.muted} strokeWidth={2.1} />
        </FeedbackPressable>
      )}
      </View>
    </Animated.View>
  );
});

const ROOM_VOICE_RECORDING_OPTIONS: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  sampleRate: 48000,
  numberOfChannels: 1,
  bitRate: 128000,
  isMeteringEnabled: true,
  android: {
    ...RecordingPresets.HIGH_QUALITY.android,
    audioSource: 'mic',
  },
  web: {
    ...RecordingPresets.HIGH_QUALITY.web,
    bitsPerSecond: 128000,
  },
};

function RecordingComposer({ recorder, paused, busy, composerBottom, dm, dataRef, onStopPreview, onCancel, onTogglePause, onSend, onAutoStop }: {
  recorder: ReturnType<typeof useAudioRecorder>;
  paused: boolean;
  busy: boolean;
  composerBottom: Animated.Value;
  dm: ReturnType<typeof dmChatTheme>;
  dataRef: React.MutableRefObject<{ durationMs: number; summary: VoiceWaveformSummary }>;
  onStopPreview: () => void;
  onCancel: () => void;
  onTogglePause: () => void;
  onSend: () => void;
  onAutoStop: () => void;
}) {
  const [recordElapsedMs, setRecordElapsedMs] = useState(0);
  const [recordSamples, setRecordSamples] = useState<number[]>([]);
  const samplesRef = useRef<number[]>([]);
  const autoStoppedRef = useRef(false);

  useEffect(() => {
    // Expo's recorder-state hook reads the native bridge eagerly in render
    // and polls without a catch. Guard initial and subsequent samples so
    // an interrupted iOS audio session cannot unmount the entire chat.
    let previousTickAt = Date.now();
    const tick = () => {
      const now = Date.now();
      const recorderState = sampleRoomRecording(
        () => recorder.getStatus(),
        dataRef.current.durationMs,
        now - previousTickAt,
        paused,
      );
      previousTickAt = now;
      const elapsed = recorderState.durationMillis;
      setRecordElapsedMs(current => current === elapsed ? current : elapsed);
      if (!paused) {
        const level = meteringToLevel(recorderState.metering);
        // Only the latest visible bars can affect the live waveform.
        // The separate peak summary below retains all recording history.
        const nextSamples = [...samplesRef.current.slice(-(LIVE_RECORDING_BAR_COUNT - 1)), level];
        samplesRef.current = nextSamples;
        setRecordSamples(nextSamples);
        // Bounded summary covers the full recording, even after one
        // interrupted status poll.
        addVoiceWaveformSample(dataRef.current.summary, level);
      }
      dataRef.current = { durationMs: elapsed, summary: dataRef.current.summary };
    };
    tick();
    if (paused) return undefined;
    const timer = setInterval(tick, ROOM_RECORDING_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [dataRef, paused, recorder]);

  useEffect(() => {
    if (recordElapsedMs >= ROOM_RECORDING_LIMIT_MS && !busy && !autoStoppedRef.current) {
      autoStoppedRef.current = true;
      onAutoStop();
    }
  }, [busy, onAutoStop, recordElapsedMs]);

  return (
    <Animated.View style={{ marginHorizontal: 10, marginBottom: composerBottom }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 18, paddingHorizontal: 12, minHeight: 44, backgroundColor: dm.surfaceStrong }}>
        <View accessibilityLabel={paused ? 'Recording paused' : 'Recording'} style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: '#FF453A', flexShrink: 0, opacity: paused ? 0.45 : 1 }} />
        <Text numberOfLines={1} style={{ color: dm.text, fontSize: 15, lineHeight: 21, fontWeight: '800', fontVariant: ['tabular-nums'], minWidth: 42, flexShrink: 0 }}>{durationLabel(recordElapsedMs)}</Text>
        <LiveRecordingWaveform samples={recordSamples} paused={paused} color={dm.text} />
        <FeedbackPressable accessibilityLabel="Stop and preview voice note" disabled={busy} onPress={onStopPreview} style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <View style={{ width: 19, height: 19, borderRadius: 5, backgroundColor: dm.text }} />
        </FeedbackPressable>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, paddingTop: 3 }}>
        <FeedbackPressable accessibilityLabel="Cancel voice note" onPress={onCancel} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: dm.surfaceStrong, borderWidth: 1, borderColor: dm.line, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <Trash2 size={23} color="#FF453A" strokeWidth={2} />
        </FeedbackPressable>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <FeedbackPressable accessibilityLabel={paused ? 'Resume recording' : 'Pause recording'} onPress={onTogglePause} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: dm.surfaceStrong, borderWidth: 1, borderColor: dm.line, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {paused ? <Play size={24} color={dm.text} fill={dm.text} /> : <Pause size={24} color={dm.text} fill={dm.text} />}
          </FeedbackPressable>
          <FeedbackPressable accessibilityLabel="Send voice note" disabled={busy} onPress={onSend} style={{ minWidth: 96, height: 44, borderRadius: 999, backgroundColor: dm.text, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7, paddingHorizontal: 18, opacity: busy ? 0.55 : 1 }}>
            <Send size={21} color={dm.bg} fill={dm.bg} />
            <Text style={{ color: dm.bg, fontSize: 15, lineHeight: 21, fontWeight: '800' }}>Send</Text>
          </FeedbackPressable>
        </View>
      </View>
    </Animated.View>
  );
}

function useChatCoachSummary() {
  const n = useNutritionPick(['goals', 'logs', 'profile', 'streak', 'todayDate', 'waterLogs', 'weights']);
  const catalogueReady = useFoodCatalogueReady();
  return useMemo(() => {
    const today = n.todayDate;
    const todayLogs = n.logs.filter(log => log.date === today);
    const todayMacros = sumMacros(todayLogs);
    // Same sources as Home and the Coach screen. A custom profile
    // goal wins over a stale saved goal, fiber coverage comes
    // from the micro summary, and catalogueReady is a real
    // dependency because microSummary reads the lazily loaded
    // catalogue for fiber.
    const fiberGoal = resolveFiberGoalG(n.profile, n.goals);
    const waterGoal = resolveWaterGoalMl(n.profile, n.goals);
    const micros = microSummary(todayLogs);
    let latestWeightLog: (typeof n.weights)[number] | undefined;
    for (const log of n.weights) {
      if (log.date <= today && (!latestWeightLog || log.date.localeCompare(latestWeightLog.date) >= 0)) {
        latestWeightLog = log;
      }
    }
    const latestWeight = latestWeightLog?.weight ?? n.profile.weight;
    return buildAiCoachDaySummary({
      calories: todayMacros.calories, calorieGoal: n.goals.calories,
      protein: todayMacros.protein, proteinGoal: n.goals.protein,
      fiber: micros.fiberG, fiberGoal,
      fiberCoveragePct: todayLogs.length
        ? micros.rows.find(item => item.key === 'fiber_g')?.coveragePct ?? 0
        : 100,
      waterMl: waterTotalMlForDay(n.waterLogs, n.logs, today), waterGoalMl: waterGoal,
      waterIsFloor: waterIsFloor(todayLogs),
      steps: null, stepsGoal: n.profile.dailyStepsGoal && n.profile.dailyStepsGoal > 0 ? n.profile.dailyStepsGoal : 8000,
      weightKg: latestWeight, goalWeightKg: n.profile.targetWeight,
      streakDays: n.streak.current,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n.goals, n.logs, n.profile, n.streak.current, n.todayDate, n.waterLogs, n.weights, catalogueReady]);
}

type ChatCoachSummary = ReturnType<typeof useChatCoachSummary>;

const ChatCoachSummaryContext = React.createContext<ChatCoachSummary | null | undefined>(undefined);

function ChatCoachSummaryProvider({ children }: { children: React.ReactNode }) {
  const focused = useIsFocused();
  return focused
    ? <VisibleChatCoachSummaryProvider>{children}</VisibleChatCoachSummaryProvider>
    : <ChatCoachSummaryContext.Provider value={null}>{children}</ChatCoachSummaryContext.Provider>;
}

function VisibleChatCoachSummaryProvider({ children }: { children: React.ReactNode }) {
  const summary = useChatCoachSummary();
  return <ChatCoachSummaryContext.Provider value={summary}>{children}</ChatCoachSummaryContext.Provider>;
}

function ChatCoachFocusLabel({ summary: summaryProp }: { summary?: ChatCoachSummary }) {
  const contextSummary = React.useContext(ChatCoachSummaryContext);
  if (summaryProp !== undefined) return <ChatCoachFocusLabelText summary={summaryProp} />;
  if (contextSummary !== undefined) return contextSummary ? <ChatCoachFocusLabelText summary={contextSummary} /> : null;
  return <StandaloneChatCoachFocusLabel />;
}

function StandaloneChatCoachFocusLabel() {
  const focused = useIsFocused();
  return focused ? <VisibleChatCoachFocusLabel /> : null;
}

function VisibleChatCoachFocusLabel() {
  const summary = useChatCoachSummary();
  return <ChatCoachFocusLabelText summary={summary} />;
}

function ChatCoachFocusLabelText({ summary }: { summary: ChatCoachSummary }) {
  const { colors } = useAppTheme();
  return <Text numberOfLines={1} style={{ color: colors.text, fontSize: 11, fontWeight: '700' }}>● {summary.focusLabel}</Text>;
}

function ChatCoachInsight({ muted, summary: summaryProp }: { muted: string; summary?: ChatCoachSummary }) {
  const contextSummary = React.useContext(ChatCoachSummaryContext);
  if (summaryProp !== undefined) return <ChatCoachInsightText muted={muted} summary={summaryProp} />;
  if (contextSummary !== undefined) return contextSummary ? <ChatCoachInsightText muted={muted} summary={contextSummary} /> : null;
  return <StandaloneChatCoachInsight muted={muted} />;
}

function StandaloneChatCoachInsight({ muted }: { muted: string }) {
  const focused = useIsFocused();
  return focused ? <VisibleChatCoachInsight muted={muted} /> : null;
}

function VisibleChatCoachInsight({ muted }: { muted: string }) {
  const summary = useChatCoachSummary();
  return <ChatCoachInsightText muted={muted} summary={summary} />;
}

function ChatCoachInsightText({ muted, summary }: { muted: string; summary: ChatCoachSummary }) {
  const { colors } = useAppTheme();
  return <>
    <Text style={{ color: colors.text, fontWeight: '700' }}>● {summary.focusLabel} · </Text>
    <Text style={{ color: muted }}>{summary.insight}</Text>
  </>;
}

// Queue details live in a bounded modal, not in the chat's flex column.
// A hundred waiting uploads must occupy the same space as one.
function VideoUploadCards({ accountId, roomId, heavyChat, customWallpaper, glass, accent, danger, blurTint, scheme, bottomInset = 0, onExpandedChange }: {
  accountId: string; roomId: string; heavyChat: boolean; customWallpaper: boolean;
  glass: { pill: string; border: string; text: string; muted: string };
  accent: string; danger: string;
  blurTint: React.ComponentProps<typeof GuardedBlurView>['tint'];
  scheme: ReturnType<typeof useColorScheme>;
  bottomInset?: number;
  onExpandedChange?: (roomId: string, expanded: boolean) => void;
}) {
  const focused = useIsFocused();
  const scope = useMemo(() => ({ accountId, roomId, focused }), [accountId, roomId, focused]);
  const [snapshot, setSnapshot] = useState<{ scope: typeof scope; items: VideoUploadRecord[] } | null>(null);
  const [opened, setOpened] = useState<typeof scope | null>(null);
  const onExpandedRef = useRef(onExpandedChange);
  onExpandedRef.current = onExpandedChange;
  useEffect(() => {
    setSnapshot(null);
    setOpened(null);
    if (!scope.focused || !scope.accountId) return;
    let previous: VideoUploadRecord[] = [];
    let pending: VideoUploadRecord[] | null = null;
    let lastPaint = -Infinity;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let alive = true;
    const publish = () => {
      timer = null;
      if (!alive || !pending) return;
      const items = pending;
      pending = null;
      lastPaint = Date.now();
      setSnapshot({ scope, items });
      if (!items.length) {
        setOpened(null);
        onExpandedRef.current?.(scope.roomId, false);
      }
    };
    const unsubscribe = watchVideoUploads(scope.accountId, items => {
      if (!alive) return;
      const visible = items.filter(item => item.accountId === scope.accountId
        && item.roomId === scope.roomId && item.state !== 'done' && item.state !== 'cancelled');
      if (visible.length === previous.length && visible.every((item, i) => item === previous[i])) return;
      const firstOrLast = !previous.length || !visible.length;
      previous = visible;
      pending = visible;
      // Progress and bulk enqueues may emit many times per second. One
      // latest snapshot every 180ms is enough for display; first/last
      // visibility is immediate. Durable queue/network updates are untouched.
      const elapsed = Date.now() - lastPaint;
      if (firstOrLast || elapsed < 0 || elapsed >= 180) {
        if (timer !== null) clearTimeout(timer);
        publish();
      } else if (timer === null) timer = setTimeout(publish, 180 - elapsed);
    });
    return () => {
      alive = false;
      if (timer !== null) clearTimeout(timer);
      unsubscribe();
      onExpandedRef.current?.(scope.roomId, false);
    };
  }, [scope]);
  const videoUploads = snapshot?.scope === scope ? snapshot.items : EMPTY_VIDEO_UPLOADS;
  const summary = useMemo(() => {
    let uploading = 0, waiting = 0, paused = 0, failed = 0, processing = 0;
    let sentBytes = 0, totalBytes = 0, fractions = 0, allSizesKnown = true;
    for (const record of videoUploads) {
      // Paused/failed items retain confirmed progress; a processing item is
      // already fully transferred. Count the rest of the pending batch too.
      const fraction = videoUploadProgress(record);
      fractions += fraction;
      if (videoUploads.length > 1) {
        const size = record.sourceBytes;
        if (Number.isFinite(size) && size > 0) {
          totalBytes += size;
          sentBytes += size * fraction;
        } else allSizesKnown = false;
      }
      if (record.pausedByUser || record.state === 'paused') paused++;
      else if (record.state === 'failed') failed++;
      else if (record.state === 'processing') processing++;
      else if (record.state === 'preparing') waiting++;
      else uploading++;
    }
    return { uploading, waiting, paused, failed, processing,
      // Unknown sizes cannot be byte-weighted: use mean per-item progress.
      percent: Math.round(100 * (allSizesKnown && totalBytes > 0 ? sentBytes / totalBytes
        : videoUploads.length ? fractions / videoUploads.length : 0)) };
  }, [videoUploads]);
  const close = () => { setOpened(null); onExpandedRef.current?.(roomId, false); };
  const open = () => { setOpened(scope); onExpandedRef.current?.(roomId, true); void hapticButtonPress(); };
  if (!videoUploads.length) return null;
  const single = videoUploads.length === 1;
  const headline = single
    ? summary.paused ? 'Video upload paused' : summary.failed ? 'Video upload needs attention'
      : summary.processing ? 'Preparing video' : summary.waiting ? 'Waiting to upload'
        : `Uploading video ${summary.percent}%`
    : `${videoUploads.length} videos · ${summary.uploading} uploading`;
  const details = [
    summary.waiting ? `${summary.waiting} waiting` : '',
    summary.processing ? `${summary.processing} preparing` : '',
    summary.paused ? `${summary.paused} paused` : '',
    summary.failed ? `${summary.failed} need attention` : '',
  ].filter(Boolean).join(' · ');
  const track = scheme === 'light' ? 'rgba(15,23,42,0.10)' : 'rgba(255,255,255,0.12)';
  const detailGlass = scheme === 'light'
    ? VIDEO_UPLOAD_DETAIL_LIGHT : VIDEO_UPLOAD_DETAIL_DARK;
  return <>
    <FeedbackPressable accessibilityRole="button" accessibilityLabel="Manage video upload queue"
      onPress={open} style={{ ...styles.replyBar, height: 48, paddingVertical: 0, overflow: 'hidden', backgroundColor: glass.pill, borderColor: glass.border, borderWidth: StyleSheet.hairlineWidth }}>
      {!heavyChat && customWallpaper && <GuardedBlurView intensity={48} tint={blurTint} fallbackColor={glass.pill} />}
      <View style={{ flex: 1, minWidth: 0, justifyContent: 'center', gap: 3 }}>
        <Text numberOfLines={1} style={{ color: glass.text, fontSize: 13, fontWeight: '800' }}>{headline}</Text>
        {!!details && <Text numberOfLines={1} style={{ color: glass.muted, fontSize: 10 }}>{details}</Text>}
        <View style={{ height: 3, borderRadius: 2, overflow: 'hidden', backgroundColor: track }}>
          <View style={{ height: 3, backgroundColor: accent, width: `${summary.percent}%` }} />
        </View>
      </View>
      <Text style={{ color: accent, fontSize: 12, fontWeight: '800' }}>Manage</Text>
    </FeedbackPressable>
    {opened === scope && (
      <Modal visible transparent statusBarTranslucent animationType="fade" onRequestClose={close}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' }}>
          <FeedbackPressable feedback={false} accessibilityLabel="Close upload queue" onPress={close} style={StyleSheet.absoluteFill} />
          <View style={{ height: '65%', borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: scheme === 'light' ? '#F7F7FA' : '#161618', paddingTop: 18, paddingBottom: Math.max(16, bottomInset + 8), paddingHorizontal: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingBottom: 14 }}>
              <Text numberOfLines={1} style={{ flex: 1, fontWeight: '900', fontSize: 19, color: scheme === 'light' ? '#111114' : '#FFFFFF' }}>Video uploads · {videoUploads.length}</Text>
              <FeedbackPressable accessibilityLabel="Close upload details" onPress={close} style={{ padding: 10 }}>
                <Text style={{ color: accent, fontSize: 14, fontWeight: '800' }}>Done</Text>
              </FeedbackPressable>
            </View>
            <FlatList data={videoUploads} keyExtractor={record => record.clientMessageId}
              initialNumToRender={6} maxToRenderPerBatch={6} windowSize={5}
              renderItem={({ item }) => <VideoUploadDetailRow record={item} glass={detailGlass} accent={accent} danger={danger} track={track} />} />
          </View>
        </View>
      </Modal>
    )}
  </>;
}

const EMPTY_VIDEO_UPLOADS: VideoUploadRecord[] = [];
const VIDEO_UPLOAD_DETAIL_LIGHT = { pill: '#FFFFFF', border: '#E1E1E6', text: '#111114', muted: '#64646C' };
const VIDEO_UPLOAD_DETAIL_DARK = { pill: '#222225', border: '#353538', text: '#FFFFFF', muted: '#A5A5AC' };

const VideoUploadDetailRow = React.memo(function VideoUploadDetailRow({ record, glass, accent, danger, track }: {
  record: VideoUploadRecord; glass: { pill: string; border: string; text: string; muted: string }; accent: string; danger: string; track: string;
}) {
  const percent = Math.round(videoUploadProgress(record) * 100);
  const paused = record.pausedByUser || record.state === 'paused';
  const label = paused ? 'Paused' : record.state === 'processing' ? 'Preparing video'
    : record.state === 'failed' ? isMissingVideoUploadSource(record) ? 'Video source missing'
      : isPermanentVideoUploadFailure(record) ? 'Upload stopped' : 'Will retry while app is open'
      : record.state === 'preparing' ? 'Waiting to upload' : 'Uploading';
  return (
    <View style={{ ...styles.replyBar, marginHorizontal: 0, backgroundColor: glass.pill, borderColor: glass.border, borderWidth: StyleSheet.hairlineWidth }}>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text numberOfLines={1} style={{ color: glass.text, fontSize: 13, fontWeight: '800' }}>{record.fileName || 'Video'}</Text>
        <Text numberOfLines={2} style={{ color: glass.muted, fontSize: 11 }}>{label} · {percent}%</Text>
        <View style={{ height: 3, borderRadius: 2, backgroundColor: track, overflow: 'hidden' }}>
          <View style={{ height: 3, borderRadius: 2, backgroundColor: accent, width: `${percent}%` }} />
        </View>
      </View>
      {record.state !== 'processing' && <>
        <FeedbackPressable accessibilityLabel={record.state === 'failed' ? 'Retry video upload' : paused ? 'Resume video upload' : 'Pause video upload'}
          onPress={() => { void hapticButtonPress(); void (paused || record.state === 'failed' ? resumeVideoUpload(record) : pauseVideoUpload(record)); }} style={{ paddingVertical: 8, paddingHorizontal: 10 }}>
          <Text style={{ color: accent, fontSize: 13, fontWeight: '900' }}>{record.state === 'failed' ? 'Retry' : paused ? 'Resume' : 'Pause'}</Text>
        </FeedbackPressable>
        <FeedbackPressable accessibilityLabel="Cancel video upload" onPress={() => { void hapticButtonPress(); void cancelVideoUpload(record); }} style={{ paddingVertical: 8, paddingHorizontal: 10 }}>
          <Text style={{ color: danger, fontSize: 13, fontWeight: '900' }}>Cancel</Text>
        </FeedbackPressable>
      </>}
    </View>
  );
});

// A menu completion owns the exact panel session it started from.
function useRoomListPanel() {
  const [id, setIdState] = useState<string | null>(null);
  const currentRef = useRef<{ id: string | null; revision: number }>({ id: null, revision: 0 });
  const setId = useCallback((next: string | null | ((current: string | null) => string | null)) => {
    const value = typeof next === 'function' ? next(currentRef.current.id) : next;
    if (value === currentRef.current.id) return;
    currentRef.current = { id: value, revision: currentRef.current.revision + 1 };
    setIdState(value);
  }, []);
  const closeFor = useCallback((roomId: string) => {
    const captured = currentRef.current;
    return () => {
      if (captured.id === roomId && currentRef.current === captured) setId(null);
    };
  }, [setId]);
  return [id, setId, closeFor] as const;
}

export default function RoomChatScreen() {
  const n = useNutritionPick(['authKind', 'profile', 'user', 'calendarDate', 'calendarTimezoneOffset', 'calendarTimezoneId']);
  const chatCalendarKey = `${n.calendarDate}:${n.calendarTimezoneOffset}:${n.calendarTimezoneId}`;
  const colorScheme = useColorScheme();
  const dm = useMemo(() => dmChatTheme(colorScheme), [colorScheme]);
  const { colors: appColors } = useAppTheme();
  const colors = useMemo(() => ({
    ...appColors,
    bg: dm.bg,
    card: dm.bg,
    cardInner: dm.surface,
    line: dm.line,
    text: dm.text,
    muted: dm.muted,
    coral: dm.accent,
    green: dm.online,
    blue: dm.accent,
    yellow: dm.muted,
    danger: dm.danger,
    onAccent: '#FFFFFF',
  }), [appColors, dm]);
  const signedIn = n.authKind === 'oracle' && !!n.user;
  const { spriteId } = useUserPixelSprite(n.user?.id ?? n.profile.displayName, n.profile.avatarId);
  const ownAvatarRef = profilePhotoAvatarRef(n.profile.profilePhotoUpdatedAt);
  const currentRoomProfileRef = useRef({ name: n.profile.displayName, avatar: ownAvatarRef });
  currentRoomProfileRef.current = { name: n.profile.displayName, avatar: ownAvatarRef };
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [me, setMe] = useState('');
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [heavyDisplayLimit, setHeavyDisplayLimit] = useState(25);
  // Window start pinned while scrolled up in a heavy chat, so
  // arrivals grow below the viewport instead of dropping the
  // oldest visible row and jumping the scroll position.
  const [heavyAnchorKey, setHeavyAnchorKey] = useState<string | null>(null);
  const previousDisplayItemsRef = useRef<{ roomId: string | null; items: ChatDisplayItem[] }>({ roomId: null, items: [] });
  // Message ids the anchor names, so a load older album page
  // that merges into a differently keyed row can still be
  // followed by identity in the render it lands.
  const heavyAnchorIdentityRef = useRef<string[]>([]);
  // Heavy performance mode may latch after reveal; album geometry
  // freezes independently for that opening.
  // Handlers defined before the heavy memo read the ref.
  const albumGridModeRef = useRef<AlbumGridOpeningMode | null>(null);
  const heavyLatchRef = useRef<HeavyChatLatch>({ roomId: null, heavy: false });
  const heavyChatRef = useRef(false);
  // Anchor taken in the render heavy latches on while scrolled
  // up, from the first viewable row, then promoted to state.
  const heavyLatchAnchorRef = useRef<{ roomId: string; key: string; ids: string[] } | null>(null);
  const previousHeavyChatRef = useRef(false);
  // A sheet, viewer, panel, search or another tab covering
  // the chat means arrivals are not seen, however the list
  // underneath reports viewable rows or the bottom position.
  const chatCoveredRef = useRef(false);
  const applyViewedChangeRef = useRef<(roomId: string, messagesOverride?: RoomMessage[]) => void>(() => undefined);
  const [hasMore, setHasMore] = useState(false);
  // History gaps left by a jump to an old message. The merged list
  // may hold two segments with missing rows between them, so the
  // cache save below only stores the contiguous tail segment.
  const historyGapsRef = useRef<{ roomId: string; gaps: HistoryGap[] } | null>(null);
  // Every contiguous page merge updates the recorded gaps: a
  // fresh page disjoint from the cache, a reconnect page after
  // many missed messages and an around window all split the
  // list the same way, and a partial fill only moves or splits
  // a gap. The cache save stores the contiguous tail only.
  const recordHistoryGaps = useCallback((
    roomId: string,
    current: RoomMessage[],
    incoming: RoomMessage[],
    options: Parameters<typeof updateHistoryGaps>[3],
  ): HistoryGap[] => {
    const existing = historyGapsRef.current?.roomId === roomId
      ? historyGapsRef.current.gaps
      : [];
    const gaps = updateHistoryGaps(existing, current, incoming, options);
    historyGapsRef.current = gaps.length ? { roomId, gaps } : null;
    return gaps;
  }, []);
  const draftRef = useRef('');
  const draftsByRoomRef = useRef(new Map<string, string>());
  const composerRef = useRef<RoomComposerHandle | null>(null);
  const replyFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const mentionQueryRef = useRef<string | null>(null);
  const draftCursorRef = useRef<number | null>(null);
  const stopTypingRef = useRef<() => void>(() => undefined);
  const updateMentionQuery = useCallback((value: string, cursor?: number | null) => {
    const nextMentionQuery = cursor === -1
      ? null
      : mentionQueryForDraft(value, cursor ?? undefined);
    if (nextMentionQuery !== mentionQueryRef.current) {
      mentionQueryRef.current = nextMentionQuery;
      setMentionQuery(nextMentionQuery);
    }
  }, []);
  const setDraft = useCallback((
    value: string | ((current: string) => string),
    cursor?: number,
  ) => {
    const next = typeof value === 'function' ? value(draftRef.current) : value;
    draftRef.current = next;
    draftCursorRef.current = cursor ?? null;
    if (!next) stopTypingRef.current();
    composerRef.current?.setText(next, cursor);
    updateMentionQuery(next, cursor ?? null);
  }, [updateMentionQuery]);
  const [search, setSearch] = useState('');
  const [roomSearch, setRoomSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [freshIds, setFreshIds] = useState<Set<string>>(new Set());
  const [unreadAnchor, setUnreadAnchor] = useState<(UnreadAnchor & { roomId: string; unloadedCount?: number }) | null>(null);
  const [unreadHighlight, setUnreadHighlight] = useState<Set<string>>(new Set());
  const [newBelowCount, setNewBelowCountState] = useState(0);
  const [unreadRemaining, setUnreadRemaining] = useState(0);
  const [unreadDividerVisible, setUnreadDividerVisible] = useState(false);
  const [chatAtBottom, setChatAtBottom] = useState(true);
  const newBelowIdsRef = useRef<Set<string>>(new Set());
  const noAnchorUnreadRoomRef = useRef<string | null>(null);
  const newBelowCountRef = useRef(0);
  const setNewBelowCount = useCallback((value: number | ((current: number) => number)) => {
    const next = typeof value === 'function' ? value(newBelowCountRef.current) : value;
    if (next === newBelowCountRef.current) return;
    newBelowCountRef.current = next;
    setNewBelowCountState(next);
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [live, setLive] = useState(false);
  const [typersByRoom, setTypersByRoom] = useState<TypersByRoom>({});
  const [voiceRecorders, setVoiceRecorders] = useState<VoiceRecordersByRoom>({});
  const [replyTo, setReplyTo] = useState<RoomMessage | null>(null);
  const replyTargetRef = useRef(replyTo);
  replyTargetRef.current = replyTo;
  const [editing, setEditing] = useState<RoomMessage | null>(null);
  const [actionFor, setActionFor] = useState<RoomMessage | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [stickerMode, setStickerMode] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [attachMounted, setAttachMounted] = useState(false);
  const [attachPanel, setAttachPanel] = useState<'main' | 'games'>('main');
  const [attachmentAnchorHeight, setAttachmentAnchorHeight] = useState(44);
  const onAttachmentAnchorLayout = useCallback((height: number) => {
    if (Number.isFinite(height) && height > 0) setAttachmentAnchorHeight(current => Math.abs(current - height) < 1 ? current : height);
  }, []);
  // Busy is per game message, never room wide: one slow move
  // used to grey every game card in the chat and block a move
  // on any other game until it landed.
  const [gameBusyIds, setGameBusyIds] = useState<ReadonlySet<string>>(new Set());
  const gameInFlightRef = useRef<Set<string>>(new Set());
  const attachAnim = useStableAnimatedValue(0);
  const coachVolume = useStableAnimatedValue(0);
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    if (showAttach) {
      setAttachMounted(true);
      const animation = reducedMotion
        ? Animated.timing(attachAnim, { toValue: 1, duration: 140, easing: Easing.out(Easing.quad), useNativeDriver: true })
        : Animated.spring(attachAnim, { toValue: 1, damping: 19, stiffness: 240, mass: 0.8, useNativeDriver: true });
      animation.start();
      return () => animation.stop();
    }
    const animation = Animated.timing(attachAnim, { toValue: 0, duration: reducedMotion ? 90 : 170, easing: Easing.in(Easing.quad), useNativeDriver: true });
    let current = true;
    animation.start(({ finished }) => { if (finished && current) setAttachMounted(false); });
    return () => { current = false; animation.stop(); };
  }, [showAttach, attachAnim, reducedMotion]);
  const [showCreate, setShowCreateState] = useState(false);
  const createSheetRef = useRef({ visible: false, revision: 0 });
  const setShowCreate = useCallback((visible: boolean) => {
    createSheetRef.current = { visible, revision: createSheetRef.current.revision + 1 };
    setShowCreateState(visible);
  }, []);
  const [notificationRoomId, setNotificationRoomId, closeNotificationRoom] = useRoomListPanel();
  const [notificationBusy, setNotificationBusy] = useState(false);
  const notificationBusyRef = useRef(false);
  const [showJoin, setShowJoinState] = useState(false);
  const joinSheetRef = useRef({ visible: false, revision: 0 });
  const setShowJoin = useCallback((visible: boolean) => {
    joinSheetRef.current = { visible, revision: joinSheetRef.current.revision + 1 };
    setShowJoinState(visible);
  }, []);
  const [showMembers, setShowMembers] = useState(false);
  const [pfpView, setPfpView] = useState<{ name: string; userId?: string; avatarRef?: string } | null>(null);
  const [chatFontSize, setChatFontSize] = useState(16);
  const [showWallpaper, setShowWallpaper] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [cameraSession, setCameraSession] = useState(0);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const wallpaperPhotoJobsRef = useRef(new Map<string, Promise<string>>());
  const [wallpaperPhoto, setWallpaperPhoto] = useState<{ roomId: string; updatedAt: number; uri: string } | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [showRoomSearch, setShowRoomSearch] = useState(false);
  const [reactionFor, setReactionFor] = useState<RoomMessage | null>(null);
  const [reactionBurst, setReactionBurst] = useState<ReactionBurstEvent | null>(null);
  const triggerReactionBurst = useCallback((emoji: string) => {
    setReactionBurst({ id: `${Date.now()}-${Math.random()}`, emoji });
  }, []);
  const clearReactionBurst = useCallback(() => setReactionBurst(null), []);
  const [toastText, setToastText] = useState('');
  const [toastAction, setToastAction] = useState<{ label: string; onPress: () => void } | null>(null);
  const [pinCycle, setPinCycle] = useState(0);
  // Tagged with the room and query they answer, so results from a
  // previous search never show under a new room or query while the
  // next fetch is still in flight.
  const [searchResults, setSearchResults] = useState<{ roomId: string; query: string; messages: RoomMessage[]; total?: number; hasMore?: boolean; nextCursor?: string | null } | null>(null);
  const [queue, setQueue] = useState<QueuedRoomEntry[]>([]);
  const queuedPhotosByRoom = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of queue) {
      if (entry.kind === 'image') counts.set(entry.roomId, (counts.get(entry.roomId) ?? 0) + 1);
    }
    return counts;
  }, [queue]);
  const [showAiChat, setShowAiChat] = useState(false);
  // Disguised unread number beside AI Coach. It mirrors the secret
  // count in the shared store, the same count added once into the
  // Social tab total, so both numbers always agree. AI Coach has no
  // real unread of its own, and opening Coach clears nothing. Only
  // reading the secret room clears it, through applyRooms below.
  const [coachUnreadCount, setCoachUnreadCount] = useState(0);
  useEffect(() => subscribeSecretUnreadCount(setCoachUnreadCount), []);
  const showAiChatRef = useRef(showAiChat);
  showAiChatRef.current = showAiChat;
  const roomNavigationIntentRef = useRef(0);
  const [aiInitialPrompt, setAiInitialPrompt] = useState<string | undefined>(undefined);
  const [roomFilter, setRoomFilter] = useState<'all' | 'unread' | 'groups'>('all');
  // Secret reveal is memory only. It is never stored, and every exit
  // path below hides it again.
  const [secretRevealed, setSecretRevealed] = useState(false);
  const secretTapRef = useRef(initialSecretRevealTapState());
  const secretRevealedRef = useRef(false);
  secretRevealedRef.current = secretRevealed;
  const secretHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The open room can be secret even before any unlock, for example
  // right after /secret inside a normal chat. Background and grace
  // expiry must still close it to the list. This ref is refreshed
  // from the open room on every render below.
  const secretActiveRoomRef = useRef(false);
  // True only while the secret list itself is on screen. Grace
  // expiry uses it to tell a secret surface from a normal room,
  // AI Coach or the normal list, where expiry must touch nothing
  // but the secret tap state. Refreshed from render below.
  const secretListShowingRef = useRef(false);
  // True on a secret surface only: the secret list, Coach over
  // it, or an open secret room. Background cleanup runs in
  // full only there. In a normal room or on the normal list
  // during the grace, backgrounding resets the secret tap
  // state and touches nothing else: reply, edit, sheets, the
  // open photo and an album draft are normal work and used to
  // be wiped by the full cleanup. Refreshed from render below.
  const secretSurfaceRef = useRef(false);
  // Sheets, actions, search and the open secret room itself are
  // cleared through this ref. It is registered below once every
  // setter it needs exists, and hide or expiry call the latest one.
  const secretHideCleanupRef = useRef<(closeSecretRoom: boolean) => void>(() => undefined);
  const clearSecretHideTimer = useCallback(() => {
    if (secretHideTimerRef.current) clearTimeout(secretHideTimerRef.current);
    secretHideTimerRef.current = null;
  }, []);
  // Backgrounding or closing hides and resets at once. On a
  // secret surface the full cleanup runs: an open secret chat
  // closes back to the normal list, and every sheet, expanded
  // action and search that could still name a secret room
  // clears with it. In a normal room or on the normal list
  // only the secret unlock resets and normal work survives.
  // Inactive never calls this: a banner or call screen over
  // the app is not leaving.
  const hideSecretReveal = useCallback(() => {
    clearSecretHideTimer();
    const wasRevealed = secretTapRef.current.revealed || secretRevealedRef.current;
    const closeSecretRoom = secretActiveRoomRef.current;
    secretTapRef.current = hiddenSecretRevealTapState();
    secretRevealedRef.current = false;
    setSecretRevealed(false);
    // Full cleanup only on a secret surface. A normal room or
    // list keeps its reply, edit, sheets and drafts; only the
    // secret unlock resets there.
    if ((wasRevealed || closeSecretRoom) && secretSurfaceRef.current) {
      setRoomFilter('all');
      secretHideCleanupRef.current(closeSecretRoom);
    }
  }, [clearSecretHideTimer]);
  // Grace expiry in a normal room, in AI Coach or on the normal
  // list resets only the secret tap state. Reply, edit, sheets,
  // the open photo and an album draft there belong to normal work
  // and must survive the timer. Full cleanup runs only while the
  // secret list is showing or a secret room is open, where those
  // surfaces can still name a secret room.
  const expireSecretGrace = useCallback(() => {
    if (secretActiveRoomRef.current || secretListShowingRef.current) {
      hideSecretReveal();
      return;
    }
    secretTapRef.current = hiddenSecretRevealTapState();
    secretRevealedRef.current = false;
    setSecretRevealed(false);
  }, [hideSecretReveal]);
  // Leaving the secret list keeps the unlock for ten minutes while
  // the app stays open. Returning to the secret list or opening a
  // secret chat again cancels the timer. The
  // first leave starts the grace and later All, Unread or tab
  // moves never renew it, so the unlock cannot be kept forever
  // without going back into the secret list or chat. Expiry hides
  // and closes a secret room still open behind another tab.
  const scheduleSecretHide = useCallback(() => {
    if (!secretTapRef.current.revealed && !secretActiveRoomRef.current) return;
    if (secretHideTimerRef.current) return;
    secretHideTimerRef.current = setTimeout(() => {
      secretHideTimerRef.current = null;
      expireSecretGrace();
    }, SECRET_REVEAL_GRACE_MS);
  }, [expireSecretGrace]);
  const [expandedRoomActionsId, setExpandedRoomActionsId, closeExpandedRoomActions] = useRoomListPanel();
  const openAiCoach = useCallback((prompt?: string) => {
    // Leaving the secret list into AI Coach starts the ten minute
    // grace. Opening Coach during a running grace never renews it.
    // Coming back to the secret list inside the grace cancels it.
    scheduleSecretHide();
    roomNavigationIntentRef.current += 1;
    showAiChatRef.current = true;
    setNotificationRoomId(null);
    setExpandedRoomActionsId(null);
    setAiInitialPrompt(prompt);
    setLeavingChat(false);
    setShowAiChat(true);
  }, [scheduleSecretHide, setNotificationRoomId, setExpandedRoomActionsId]);
  const routeParams = useLocalSearchParams<{ coach?: string }>();
  useEffect(() => {
    if (routeParams.coach === '1') openAiCoach();
  }, [openAiCoach, routeParams.coach]);
  const [music, setMusic] = useState<RoomMusicState | null>(null);
  const [musicExpanded, setMusicExpanded] = useState(false);
  const [leavingChat, setLeavingChat] = useState(false);
  const roomListScroll = useScrollEdgeHaptics();
  const messageScroll = useScrollEdgeHaptics();
  const [aiPreview, setAiPreview] = useState<{ text: string; time: number } | null>(null);
  const [newRoomName, setNewRoomNameState] = useState('');
  const [joinCode, setJoinCodeState] = useState('');
  const setNewRoomName = useCallback((value: string) => {
    createSheetRef.current.revision += 1;
    setNewRoomNameState(value);
  }, []);
  const setJoinCode = useCallback((value: string) => {
    joinSheetRef.current.revision += 1;
    setJoinCodeState(value);
  }, []);
  const [joinError, setJoinError] = useState('');
  const joinShake = useStableAnimatedValue(0);
  const [fullImage, setFullImage] = useState<FullImageState | null>(null);
  const viewerAlbum = fullImage?.album;
  const viewerMessageId = fullImage?.message.id;
  const fullImageIndex = useMemo(() => viewerMessageId ? viewerIndex(viewerAlbum, viewerMessageId) : -1, [viewerAlbum, viewerMessageId]);
  const fullImageCanPrev = fullImageIndex > 0;
  const fullImageCanNext = fullImageIndex >= 0 && !!viewerAlbum && fullImageIndex < viewerAlbum.length - 1;
  const sharedGalleryRef = useRef<SharedGallerySession | null>(null);
  type GalleryJumpRequest = { controller: AbortController; messageId: string; ready?: () => void; timer?: ReturnType<typeof setTimeout> };
  const galleryJumpRef = useRef<GalleryJumpRequest | null>(null);
  const [galleryJumpBusy, setGalleryJumpBusy] = useState(false);
  const [galleryJumpError, setGalleryJumpError] = useState('');
  const cancelGalleryJump = useCallback(() => {
    const pending = galleryJumpRef.current;
    galleryJumpRef.current = null;
    if (pending) {
      pending.controller.abort();
      if (pending.timer) clearTimeout(pending.timer);
      if (pending.ready) {
        manualJumpRequestRef.current += 1;
        manualJumpTargetRef.current = null;
        if (jumpTimerRef.current) { clearTimeout(jumpTimerRef.current); jumpTimerRef.current = null; }
      }
    }
    setGalleryJumpBusy(false);
    setGalleryJumpError('');
  }, []);
  const clearSharedGallery = useCallback(() => {
    cancelGalleryJump();
    sharedGalleryRef.current?.controller.abort();
    sharedGalleryRef.current?.mediaWork.close();
    sharedGalleryRef.current = null;
  }, [cancelGalleryJump]);
  const [fullVideo, setFullVideo] = useState<{ message: RoomMessage; autoSave: boolean } | null>(null);
  const albumDraftSequenceRef = useRef(0);
  const [albumDraft, setAlbumDraftState] = useState<{ id: number; roomToken: number; photos: PickedAlbumPhoto[]; caption: string; sourceDraft: string; accountId: string; generation: number; roomId: string; replyToId?: string } | null>(null);
  // Keep the latest sheet identity synchronous across native callbacks
  // and asynchronous command/upload completion, even before a render.
  const albumDraftRef = useRef<typeof albumDraft>(null);
  const setAlbumDraft = useCallback((next: typeof albumDraft | ((current: typeof albumDraft) => typeof albumDraft)) => {
    const value = typeof next === 'function' ? next(albumDraftRef.current) : next;
    albumDraftRef.current = value;
    setAlbumDraftState(value);
  }, []);
  const [activeAlbumUpload, setActiveAlbumUpload] = useState<AlbumUploadTrack | null>(null);
  const fullImageRequestRef = useRef(0);
  const renderedFullImageRequest = fullImageRequestRef.current;
  const fullImageOpenedAtRef = useRef(0);
  const fullImageLastNavRef = useRef(0);
  const [fullImageControlsVisible, setFullImageControlsVisible] = useState(true);
  const fullImageControlsVisibleRef = useRef(true);
  const fullImageControlsOpacity = useStableAnimatedValue(1);
  const fullImageOriginalOpacity = useStableAnimatedValue(0);
  const fullImageTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const manualJumpRequestRef = useRef(0);
  const manualJumpTargetRef = useRef<{ token: number; request: number; messageId: string } | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
  }, []);
  const fullImageLastTapRef = useRef(0);
  const [fullImageDiagnostics, setFullImageDiagnostics] = useState<PhotoGestureDiagnostics | null>(null);
  const [fullImageSaveState, setFullImageSaveState] = useState<FullImageSaveState>('idle');
  const [fullImageSaveProgress, setFullImageSaveProgress] = useState<RoomPhotoSaveProgress>({ writtenBytes: 0, totalBytes: 0, fraction: 0 });
  const [fullImageSaveError, setFullImageSaveError] = useState('');
  const [fullImageReply, setFullImageReplyState] = useState('');
  const [fullImageReplyError, setFullImageReplyError] = useState('');
  const fullImageReplyRef = useRef('');
  const fullImageReplyRevisionRef = useRef(0);
  const fullImageReplySendRef = useRef<{ request: number; roomId: string; messageId: string } | null>(null);
  const setFullImageReply = useCallback((value: string) => {
    fullImageReplyRef.current = value;
    fullImageReplyRevisionRef.current += 1;
    setFullImageReplyState(value);
    setFullImageReplyError('');
  }, []);
  const [fullImageReplySending, setFullImageReplySending] = useState(false);
  const [fullImageReplySent, setFullImageReplySent] = useState(false);
  const fullImageSaveMessageRef = useRef<{ pending: boolean; controller: AbortController } | null>(null);
  const fullImageScale = useStableAnimatedValue(1);
  const fullImageTranslateX = useStableAnimatedValue(0);
  const fullImageTranslateY = useStableAnimatedValue(0);
  const fullImageScaleValueRef = useRef(1);
  const fullImageTranslateValueRef = useRef({ x: 0, y: 0 });
  const [legacyWallpaperState, setLegacyWallpaperState] = useState<{ key: string; value: LegacyWallpaperPreference | null } | null>(null);
  const [roomWallpaperState, setRoomWallpaperState] = useState<{ key: string; value: RoomWallpaperPreference | null } | null>(null);
  const wallpaperPreferenceRevisionRef = useRef(0);
  const [wallpaperSelection, setWallpaperSelection] = useState<WallpaperSelection | null>(null);
  const [wallpaperDraftPreference, setWallpaperDraftPreference] = useState<RoomWallpaperPreference>({ mode: 'clean', dimness: 0, animation: true });
  const [wallpaperBusy, setWallpaperBusy] = useState(false);
  const [wallpaperError, setWallpaperError] = useState('');
  const wallpaperBusyRef = useRef(false);
  const wallpaperSessionRef = useRef<{ captured: CapturedAccount; roomId: string; token: number; wasSecret: boolean; key: string } | null>(null);
  const wallpaperVisibleRef = useRef(showWallpaper);
  wallpaperVisibleRef.current = showWallpaper;
  const discardWallpaperDraft = useCallback(() => {
    wallpaperSessionRef.current = null;
    wallpaperVisibleRef.current = false;
    wallpaperBusyRef.current = false;
    setWallpaperBusy(false);
    setWallpaperSelection(null);
    setWallpaperError('');
    setShowWallpaper(false);
  }, []);
  const socketRef = useRef<RoomSocket | null>(null);
  const queueRef = useRef<QueuedRoomEntry[]>([]);
  const queueOwnerRef = useRef<string>('');
  const flushingRef = useRef(false);
  // A flush asked for while one is already running, above all
  // a manual retry tap, reruns when the running flush ends
  // instead of being swallowed by the in flight guard.
  const flushAgainRef = useRef<{ retryAlbumId: string | null } | null>(null);
  const queueRetryAtRef = useRef(0);
  const queueClaimRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queueClaimRetryAtRef = useRef(0);
  const queueLoadedOwnerRef = useRef<string | null>(null);
  const landedAlbumRef = useRef(new Map<string, { roomId: string; ids: Set<string> }>());
  const seenSocketMessageRef = useRef(new Set<string>());
  const [roomRemovalTracker] = useState(createRoomRemovalTracker);
  const albumSendingRef = useRef(new Set<number>());
  const [, setAlbumSendRevision] = useState(0);
  const markAlbumSending = (id: number, sending: boolean) => {
    if (sending) albumSendingRef.current.add(id);
    else albumSendingRef.current.delete(id);
    setAlbumSendRevision(current => current + 1);
  };
  const albumDraftSending = !!albumDraft && albumSendingRef.current.has(albumDraft.id);
  // Cancelled and parked queue state lives in the shared
  // roomOfflineQueue registry, so the headless bridge flush
  // rechecks the same stamps this screen sets.
  const flushQueueRef = useRef<(retryAlbumId?: string) => Promise<void>>(async () => undefined);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyRef = useRef(false);
  const reactionSeqRef = useRef(new Map<string, number>());
  // Reaction requests serialize per message or whole sender-scoped album. Rapid taps used to race
  // on the server, so an earlier emoji could land last and flip the
  // chip back on the next refresh.
  type ViewerReactionSnapshot = { mine: RoomMessage['reactions'][number] | undefined; index: number; album: RoomMessage['albumMyReaction'] };
  const reactionChainRef = useRef(new Map<string, { job: Promise<unknown>; confirmed: Map<string, ViewerReactionSnapshot> }>());
  const pinSeqRef = useRef(0);
  const pinPendingRef = useRef(0);
  // Socket freshness is separate from local action sequence: the
  // server emits our own pin event before the HTTP response.
  const pinSnapshotRevisionRef = useRef(0);
  const deferredPinsRef = useRef<{ roomId: string; token: number; ids: string[] } | null>(null);
  const deletePendingRef = useRef<Set<string>>(new Set());
  const activeRoomRef = useRef<string | null>(null);
  const openRoomTokenRef = useRef(0);
  const openingPageRef = useRef<{ token: number; request: number; applied: number; error: string } | null>(null);
  // Scope search deletion fences to this opening/account. A later
  // server page for the same opening cannot revive a removed result.
  const searchDeletedRef = useRef<{ roomId: string; token: number; ids: Set<string> } | null>(null);
  const searchEditedRef = useRef<{ roomId: string; token: number; messages: Map<string, RoomMessage> } | null>(null);
  const searchAuthoritativeRows = useCallback((roomId: string | null, rows: RoomMessage[]) => {
    const edits = searchEditedRef.current;
    return edits && edits.roomId === roomId && edits.token === openRoomTokenRef.current
      ? [...rows, ...edits.messages.values()] : rows;
  }, []);
  const searchDeletedIds = useCallback((roomId: string | null) => {
    const fence = searchDeletedRef.current;
    return fence && fence.roomId === roomId && fence.token === openRoomTokenRef.current ? fence.ids : undefined;
  }, []);
  const safeHistoryPage = useCallback((roomId: string, rows: RoomMessage[]) => {
    const edits = searchEditedRef.current;
    return reconcileRoomHistoryRows(rows, roomId, searchDeletedIds(roomId),
      edits?.roomId === roomId && edits.token === openRoomTokenRef.current ? edits.messages : undefined);
  }, [searchDeletedIds]);
  const accountId = n.user?.id ?? '';
  const accountRef = useRef('');
  // Every async chat completion captures this generation. A switch
  // bumps it during render so old work can never show or cache
  // under the new account even before effects run.
  const accountGenerationRef = useRef(0);
  const generationAccountRef = useRef('');
  if (generationAccountRef.current !== accountId) {
    generationAccountRef.current = accountId;
    accountGenerationRef.current += 1;
  }
  const captureAccount = useCallback((): CapturedAccount => ({
    accountId: generationAccountRef.current,
    generation: accountGenerationRef.current,
  }), []);
  const isCapturedAccountCurrent = useCallback((captured: CapturedAccount): boolean => (
    captured.accountId === generationAccountRef.current
    && captured.generation === accountGenerationRef.current
  ), []);
  const capturePinPage = useCallback((roomId: string) => ({
    roomId, token: openRoomTokenRef.current, revision: pinSnapshotRevisionRef.current,
    pending: pinPendingRef.current > 0, account: captureAccount(),
  }), [captureAccount]);
  const applyPinPage = useCallback((stamp: ReturnType<typeof capturePinPage>, ids: string[]) => {
    if (isCapturedAccountCurrent(stamp.account) && activeRoomRef.current === stamp.roomId
      && openRoomTokenRef.current === stamp.token && pinSnapshotRevisionRef.current === stamp.revision
      && !stamp.pending && pinPendingRef.current === 0) setPinnedIds(ids);
  }, [isCapturedAccountCurrent]);
  const settlePinOperation = useCallback((captured: CapturedAccount) => {
    if (!isCapturedAccountCurrent(captured)) return;
    pinPendingRef.current = Math.max(0, pinPendingRef.current - 1);
    if (pinPendingRef.current > 0) return;
    const deferred = deferredPinsRef.current;
    deferredPinsRef.current = null;
    if (!deferred || activeRoomRef.current !== deferred.roomId || openRoomTokenRef.current !== deferred.token) return;
    // A newer socket event may be our own or a peer's. Show the
    // latest known server state and reconcile once, fenced against
    // any subsequent event or operation.
    setPinnedIds(deferred.ids);
    const stamp = capturePinPage(deferred.roomId);
    void roomMessages(deferred.roomId, undefined, undefined, 1)
      .then(result => applyPinPage(stamp, result.pinnedMessageIds ?? []))
      .catch(() => undefined);
  }, [capturePinPage, applyPinPage, isCapturedAccountCurrent]);
  const videoSaveHandoffRef = useRef<(() => void) | null>(null);
  const finishVideoSaveHandoff = useCallback(() => {
    const pending = videoSaveHandoffRef.current;
    videoSaveHandoffRef.current = null;
    pending?.();
  }, []);
  const profileHandoffRef = useRef<(() => void) | null>(null);
  const finishProfileHandoff = useCallback(() => {
    const action = profileHandoffRef.current;
    profileHandoffRef.current = null;
    action?.();
  }, []);
  const handoffRoomProfile = useCallback((action: () => void) => {
    const captured = captureAccount();
    const roomId = activeRoomRef.current;
    const token = openRoomTokenRef.current;
    if (!roomId || profileHandoffRef.current) return;
    const pending = () => {
      if (isCapturedAccountCurrent(captured) && activeRoomRef.current === roomId && openRoomTokenRef.current === token) action();
    };
    profileHandoffRef.current = pending;
    setShowMembers(false);
    // iOS must wait for native dismissal; Android has no onDismiss.
    if (Platform.OS !== 'ios') requestAnimationFrame(() => {
      if (profileHandoffRef.current === pending) finishProfileHandoff();
    });
  }, [captureAccount, finishProfileHandoff, isCapturedAccountCurrent]);
  const fullImageRef = useRef<FullImageState | null>(null);
  fullImageRef.current = fullImage;
  const fullVideoRef = useRef<{ message: RoomMessage; autoSave: boolean } | null>(null);
  fullVideoRef.current = fullVideo;
  const cameraContextRef = useRef<(CapturedAccount & { roomId: string; token: number; replyToId?: string; sourceDraft: string }) | null>(null);
  const musicExpandFetchRef = useRef('');
  // Deleted media closes its viewer and player at once and drops
  // every reply or action target pointing at it.
  const handleDeletedMessage = useCallback((
    roomId: string,
    messageId: string,
    identity?: { id: string; userId?: string; clientMessageId?: string },
    persistTombstone = true,
  ) => {
    void removeRoomDownloadsForMessage(roomId, messageId);
    // Saved media, thumbnail fallback and photo bubble entries
    // go with the deleted or hidden message, on every path.
    // The full sender and client id identity evicts the bubble
    // entry a message id only evict cannot reach.
    if (identity) removeCachedRoomMediaByIdentity(roomId, identity);
    else removeCachedRoomMediaById(roomId, messageId);
    // Tombstone the id in the room cache, so an old cached
    // list or a stale save can never bring it back on the
    // next instant open.
    if (persistTombstone && generationAccountRef.current) {
      void recordRoomTombstones(generationAccountRef.current, roomId, [messageId]);
    }
    if (activeRoomRef.current === roomId) {
      const token = openRoomTokenRef.current;
      if (searchDeletedRef.current?.roomId !== roomId || searchDeletedRef.current.token !== token) {
        searchDeletedRef.current = { roomId, token, ids: new Set() };
      }
      searchDeletedRef.current.ids.add(messageId);
      const gone = new Set([messageId]);
      if (persistTombstone) {
        setMessages(current => scrubRoomReplyQuotes(current, gone));
        setSearchResults(current => current?.roomId === roomId
          ? { ...current, messages: scrubRoomReplyQuotes(current.messages.filter(item => item.id !== messageId), gone) } : current);
      }
    }
    setReplyTo(current => current?.id === messageId ? null : current);
    setEditing(current => current?.id === messageId ? null : current);
    setActionFor(current => current?.id === messageId ? null : current);
    setReactionFor(current => current?.id === messageId ? null : current);
    if (fullVideoRef.current?.message.id === messageId) setFullVideo(null);
    const viewer = fullImageRef.current;
    const gallery = sharedGalleryRef.current;
    if (gallery?.roomId === roomId && gallery.items.some(item => item.id === messageId)) {
      gallery.items = gallery.items.filter(item => item.id !== messageId);
      if (gallery.total !== undefined) gallery.total = Math.max(0, gallery.total - 1);
    }
    if (viewer?.message.id === messageId) {
      clearSharedGallery();
      fullImageRequestRef.current += 1;
      fullImageSaveMessageRef.current?.controller.abort();
      fullImageSaveMessageRef.current = null;
      setFullImage(null);
      setFullImageReply('');
      setFullImageReplySent(false);
      setFullImageReplySending(false);
      setFullImageSaveState('idle');
      setFullImageSaveError('');
    } else if (viewer?.album?.some(item => item.id === messageId)) {
      setFullImage(current => current
        ? { ...current, album: current.album?.filter(item => item.id !== messageId), gallery: current.gallery && gallery ? { ...current.gallery, total: gallery.total } : current.gallery }
        : current);
    }
  }, [clearSharedGallery, setFullImageReply]);
  const roomsRef = useRef<ChatRoom[]>([]);
  // A system picker is part of sending media, not closing the
  // app, so the background handler below leaves secret chat
  // open while a picker is active. The result still rechecks
  // the room on return in case account or room changed while
  // the picker was in front.
  const secretPickerStillOpen = useCallback((roomId: string, wasSecret: boolean) => (
    !wasSecret
    || (activeRoomRef.current === roomId && secretActiveRoomRef.current)
  ), []);
  const meRef = useRef('');
  const prefetchAtRef = useRef(0);
  const cacheSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRoomMessageCacheRef = useRef<{
    firstAt: number;
    captured: CapturedAccount;
    roomId: string;
    writeFence: RoomCacheWriteFence;
    messages: RoomMessage[];
    hasMore: boolean;
    pinnedIds: string[];
    gaps: HistoryGap[];
  } | null>(null);
  // The message cache save debounces while messages land.
  // Leaving the room or the tab or backgrounding the app
  // flushes the pending save at once so a kill inside the
  // debounce window cannot revive an older cached list.
  const flushRoomMessageCache = useCallback(() => {
    if (cacheSaveTimerRef.current) {
      clearTimeout(cacheSaveTimerRef.current);
      cacheSaveTimerRef.current = null;
    }
    const pending = pendingRoomMessageCacheRef.current;
    pendingRoomMessageCacheRef.current = null;
    if (!pending || !isCapturedAccountCurrent(pending.captured)) return;
    // Never cache a holed list. Only the contiguous newest
    // segment saves while a jump gap is open and a tail with
    // no server rows saves nothing instead of wiping cache.
    const tail = contiguousTailAfterGaps(pending.messages, pending.gaps);
    if (tail.gapActive
      && !tail.messages.some(item => !item.queued && !item.id.startsWith('local-'))) return;
    void saveCachedRoomMessages(
      pending.captured.accountId,
      pending.roomId,
      tail.messages,
      tail.gapActive ? true : pending.hasMore,
      pending.pinnedIds,
      { writeFence: pending.writeFence },
    );
  }, [isCapturedAccountCurrent]);
  const cancelRoomMessageCache = useCallback((roomId: string) => {
    if (pendingRoomMessageCacheRef.current?.roomId !== roomId) return;
    pendingRoomMessageCacheRef.current = null;
    if (cacheSaveTimerRef.current) {
      clearTimeout(cacheSaveTimerRef.current);
      cacheSaveTimerRef.current = null;
    }
  }, []);
  useEffect(() => () => flushRoomMessageCache(), [flushRoomMessageCache]);
  const musicRef = useRef<RoomMusicState | null>(null);
  const applyMusic = useCallback((next: RoomMusicState) => {
    const current = musicRef.current;
    if (current && current.roomId === next.roomId && next.version < current.version) return;
    if (current && roomMusicRenderEqual(current, next)) {
      musicRef.current = { ...current, serverNow: next.serverNow, effectivePositionMs: next.effectivePositionMs };
      return;
    }
    musicRef.current = next;
    setMusic(next);
  }, []);
  const listRef = useRef<FlatList<ChatDisplayItem>>(null);
  // Counted swipe scroll lock. One row releasing must not
  // unlock the list while another swipe still holds it, and
  // leaving the room resets every held lock at once. Finger
  // right is Reply and finger left is Reactions, unchanged.
  const [swipeScrollLock] = useState(createSwipeScrollLock);
  const swipeScrollLockRef = useRef(swipeScrollLock);
  const handleSwipeLockChange = useCallback((locked: boolean) => {
    const flipped = locked
      ? swipeScrollLockRef.current.acquire()
      : swipeScrollLockRef.current.release();
    if (flipped) listRef.current?.setNativeProps({ scrollEnabled: !locked });
  }, []);
  const resetSwipeScrollLock = useCallback(() => {
    swipeScrollLockRef.current.reset();
    listRef.current?.setNativeProps({ scrollEnabled: true });
  }, []);
  const listLayoutHeightRef = useRef(0);
  const listContentHeightRef = useRef(0);
  const listOffsetYRef = useRef(0);
  const searchViewportRef = useRef<{ roomId: string; token: number; intent: number; offset: number; atEnd: boolean; limit: number; restoring: boolean } | null>(null);
  const atBottomRef = useRef(true);
  // The truly end is tighter than the near bottom band.
  // Follow scrolls use this so reading a little above the
  // end never gets yanked down by a new arrival.
  const trulyAtEndRef = useRef(true);
  // Composer focus opts into following the latest row; explicit scrolling
  // or jumping to history always cancels that intent.
  const composerFollowRoomRef = useRef<string | null>(null);
  const composerFollowFrameRef = useRef<number | null>(null);
  const pendingPresenceFollowRef = useRef<(() => void) | null>(null);
  const [androidComposerFollower] = useState(createBoundedComposerFollower);
  const androidProgrammaticFollowRef = useRef(false);
  const [composerFollowRoom, setComposerFollowRoom] = useState<string | null>(null);
  const armComposerFollow = useCallback((roomId: string) => {
    composerFollowRoomRef.current = roomId;
    setComposerFollowRoom(roomId);
    if (Platform.OS === 'android') androidComposerFollower.arm();
  }, [androidComposerFollower]);
  const cancelComposerFollow = useCallback(() => {
    composerFollowRoomRef.current = null;
    pendingPresenceFollowRef.current = null;
    androidComposerFollower.cancel();
    androidProgrammaticFollowRef.current = false;
    setComposerFollowRoom(null);
    if (composerFollowFrameRef.current !== null) cancelAnimationFrame(composerFollowFrameRef.current);
    composerFollowFrameRef.current = null;
  }, [androidComposerFollower]);
  useEffect(() => () => {
    androidComposerFollower.cancel();
    if (composerFollowFrameRef.current !== null) cancelAnimationFrame(composerFollowFrameRef.current);
  }, [androidComposerFollower]);
  const mediaAppendFollowRef = useRef<{ roomId: string; token: number; intent: number; follower: ReturnType<typeof createMediaAppendFollower> } | null>(null);
  const mediaAppendFrameRef = useRef<number | null>(null);
  const mediaAppendExpiryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [mediaAppendFollowRoom, setMediaAppendFollowRoom] = useState<string | null>(null);
  const cancelMediaAppendFollow = useCallback(() => {
    mediaAppendFollowRef.current = null;
    if (mediaAppendFrameRef.current !== null) cancelAnimationFrame(mediaAppendFrameRef.current);
    mediaAppendFrameRef.current = null;
    if (mediaAppendExpiryRef.current !== null) clearTimeout(mediaAppendExpiryRef.current);
    mediaAppendExpiryRef.current = null;
    setMediaAppendFollowRoom(null);
  }, []);
  useEffect(() => () => {
    mediaAppendFollowRef.current = null;
    if (mediaAppendFrameRef.current !== null) cancelAnimationFrame(mediaAppendFrameRef.current);
    if (mediaAppendExpiryRef.current !== null) clearTimeout(mediaAppendExpiryRef.current);
  }, []);
  const viewedIdsRef = useRef<Set<string>>(new Set());
  const lastMarkedReadRef = useRef(0);
  const lastMarkedReadSeqRef = useRef<number | undefined>(undefined);
  const showRoomSearchRef = useRef(false);
  const lastViewableRef = useRef<{ roomId: string; info: { viewableItems: { item: ChatDisplayItem }[] } } | null>(null);
  // Read marks batch for 450ms into one request. Viewed messages
  // and socket arrivals at the bottom queue through the same batch,
  // so twenty arrivals are one request with the newest mark, not
  // twenty. Leaving or switching rooms flushes at once. A failed
  // send rolls the in memory mark back, only while this room is
  // still open and nothing newer was marked since.
  const [pendingReadBatch] = useState(() => createPendingReadBatch({
    send: (mark, isBatchCurrent) => {
      const captured = captureAccount();
      return markRoomRead(mark.roomId, mark.at, mark.seq, () => isBatchCurrent()
        && accountRef.current === captured.accountId && isCapturedAccountCurrent(captured));
    },
    onRollback: mark => {
      // Hole clears and send failures both land here. Roll back
      // only the exact optimistic mark, time and sequence, so a
      // newer mark at the same time is never clobbered.
      if (activeRoomRef.current === mark.roomId
        && lastMarkedReadRef.current === mark.at
        && (mark.seq === undefined || lastMarkedReadSeqRef.current === mark.seq)) {
        lastMarkedReadRef.current = mark.prevReadAt;
        lastMarkedReadSeqRef.current = mark.prevReadSeq;
      }
    },
  }));
  const pendingReadBatchRef = useRef(pendingReadBatch);
  const flushPendingRead = useCallback(() => {
    pendingReadBatchRef.current.flush();
  }, []);
  // A failed read mark rolls back and then sits there: with
  // no new viewable change nothing ever resends it, so the
  // badge stays wrong until the room reopens. Foreground and
  // socket reconnect retry the failed mark. Hole blocked
  // marks are skipped inside the batch.
  const retryPendingRead = useCallback(() => {
    const requeued = pendingReadBatchRef.current.retryFailed();
    for (const mark of requeued) {
      if (activeRoomRef.current !== mark.roomId) continue;
      lastMarkedReadRef.current = Math.max(lastMarkedReadRef.current, mark.at);
      if (typeof mark.seq === 'number') {
        lastMarkedReadSeqRef.current = Math.max(lastMarkedReadSeqRef.current ?? 0, mark.seq);
      }
    }
  }, []);
  const retryPendingReadRef = useRef(retryPendingRead);
  retryPendingReadRef.current = retryPendingRead;
  const queuePendingRead = useCallback((roomId: string, at: number, seq?: number) => {
    if (!(at > lastMarkedReadRef.current)
      && !(typeof seq === 'number' && seq > (lastMarkedReadSeqRef.current ?? 0))) return;
    const pending = pendingReadBatchRef.current.peek();
    if (pending && pending.roomId !== roomId) pendingReadBatchRef.current.flush();
    const prevReadAt = pending?.roomId === roomId ? pending.prevReadAt : lastMarkedReadRef.current;
    const prevReadSeq = pending?.roomId === roomId ? pending.prevReadSeq : lastMarkedReadSeqRef.current;
    lastMarkedReadRef.current = Math.max(lastMarkedReadRef.current, at);
    if (typeof seq === 'number') {
      lastMarkedReadSeqRef.current = Math.max(lastMarkedReadSeqRef.current ?? 0, seq);
    }
    pendingReadBatchRef.current.queue({
      roomId,
      at: lastMarkedReadRef.current,
      seq: lastMarkedReadSeqRef.current,
      prevReadAt,
      prevReadSeq,
    });
  }, []);
  const positionedKeyRef = useRef('');
  const jumpToMessageRef = useRef<(messageId: string, opening?: boolean) => void>(() => undefined);
  const [revealedOpeningToken, setRevealedOpeningToken] = useState<number | null>(null);
  const revealedOpeningRef = useRef<number | null>(null);
  const openingFrameRef = useRef<number | null>(null);
  const openingRetryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unreadHighlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openingWatchRef = useRef<{
    token: number; started: number; requested: string | null;
    anchorIndices?: WeakMap<readonly ChatDisplayItem[], { id: string; index: number; length: number }>;
  } | null>(null);
  const openingVisibleRef = useRef<{ token: number; keys: Set<string> } | null>(null);
  const openingLatestRef = useRef({ token: 0, ready: false, warmCache: false, loading: true, awaitingUnread: false, anchorId: null as string | null });
  const warmCacheOpeningRef = useRef<number | null>(null);
  const [openingSkeletonToken, setOpeningSkeletonToken] = useState<number | null>(null);
  const clearOpeningWork = useCallback(() => {
    if (openingFrameRef.current !== null) cancelAnimationFrame(openingFrameRef.current);
    if (openingRetryRef.current !== null) clearTimeout(openingRetryRef.current);
    openingFrameRef.current = null;
    openingRetryRef.current = null;
  }, []);
  const clearUnreadHighlightTimer = useCallback(() => {
    if (unreadHighlightTimerRef.current !== null) clearTimeout(unreadHighlightTimerRef.current);
    unreadHighlightTimerRef.current = null;
  }, []);
  const revealOpeningPosition = useCallback((token: number) => {
    if (openRoomTokenRef.current !== token || revealedOpeningRef.current === token) return;
    clearOpeningWork();
    positionedKeyRef.current = activeRoomRef.current ?? '';
    revealedOpeningRef.current = token;
    setRevealedOpeningToken(token);
  }, [clearOpeningWork]);
  useEffect(() => () => {
    clearOpeningWork();
    clearUnreadHighlightTimer();
  }, [clearOpeningWork, clearUnreadHighlightTimer]);
  const scrollToIndexRetryRef = useRef(0);
  const anchorRef = useRef<(UnreadAnchor & { roomId: string; unloadedCount?: number }) | null>(null);
  const messagesRef = useRef<RoomMessage[]>([]);
  const latestLiveMessage = useCallback((messageId: string): RoomMessage | null => {
    const latest = messagesRef.current.find(message => message.id === messageId);
    return latest && !latest.deleted && latest.roomId === activeRoomRef.current ? latest : null;
  }, []);
  // Shared-library and reply viewers can legitimately contain older
  // messages outside the loaded chat page. Keep those usable while
  // still rejecting known deletions and stale cross-room callbacks.
  const resolveViewerMessage = useCallback((input: RoomMessage, lookup?: (id: string) => RoomMessage | undefined): RoomMessage | null => {
    const roomId = activeRoomRef.current;
    if (!roomId || input.roomId !== roomId || input.deleted || searchDeletedIds(roomId)?.has(input.id)) return null;
    const latest = lookup ? lookup(input.id) : messagesRef.current.find(item => item.id === input.id);
    if (latest) return !latest.deleted && latest.roomId === roomId ? latest : null;
    return input;
  }, [searchDeletedIds]);
  // A fresh immutable history snapshot per synchronous gallery pass; do not
  // retain old chat history or change single-message interaction costs.
  const viewerBatchAvailable = useCallback((count: number) => {
    // Tiny albums retain direct lookup; building an index for one or two
    // candidates would only add allocations on a common navigation path.
    const lookup = count > 8 && messagesRef.current.length > 8
      ? createViewerMessageLookup(messagesRef.current) : undefined;
    return (item: RoomMessage) => !!resolveViewerMessage(item, lookup);
  }, [resolveViewerMessage]);
  const liveOpeningToken = openRoomTokenRef.current;
  const liveAccountGeneration = accountGenerationRef.current;
  const isLiveMessage = useCallback((messageId: string): boolean =>
    openRoomTokenRef.current === liveOpeningToken && accountGenerationRef.current === liveAccountGeneration
    && latestLiveMessage(messageId) !== null, [latestLiveMessage, liveOpeningToken, liveAccountGeneration]);
  const prevFollowMessagesRef = useRef<{ roomId: string | null; messages: RoomMessage[] }>({ roomId: null, messages: [] });
  const deferredMediaFollowRef = useRef(false);
  const [mediaFollowResumeTick, setMediaFollowResumeTick] = useState(0);
  const displayItemsRef = useRef<ChatDisplayItem[]>([]);
  const latestHeavyHeadRef = useRef<{ roomId: string | null; token: number; key: string | null } | null>(null);
  const displayOrderRef = useRef<{ rows: readonly ChatDisplayItem[]; order: ReadonlyMap<string, number> } | null>(null);
  const heavyCappedRef = useRef(false);
  type ApplyRoomsOptions = { unread?: 'local' | 'server'; unreadSeqAtStart?: number; fieldSeqAtStart?: number; fieldRevision?: 'pending' | 'confirmed' | 'none'; confirmRoomFields?: { roomId: string; fields: RoomTrackedField[] }; captured?: CapturedAccount };
  const applyRoomsRef = useRef<(next: ChatRoom[], nextMe?: string, options?: ApplyRoomsOptions) => void>(() => undefined);
  // Badge revision tracking. Local unread changes (socket, viewed,
  // read elsewhere) stamp the room with a rising sequence. A room list
  // refresh that started before the stamp keeps the local unread for
  // that room instead of reviving the stale server count.
  const localUnreadSeqRef = useRef(0);
  const localUnreadRef = useRef(new Map<string, { unread: number; mentionUnread?: number; seq: number }>());
  const localRoomFieldSeqRef = useRef(0);
  const localRoomFieldRef = useRef(new Map<string, Map<RoomTrackedField, { seq: number; pending: boolean }>>());
  const localRoomExistenceRef = useRef(new Map<string, { seq: number; present: boolean; at: number }>());
  const librarySnapshotDeleted = useMemo(createLibraryDeletionLookup, []);
  const [libraryRevision, setLibraryRevision] = useState(0);
  const refreshRoomsSeqRef = useRef(0);
  const freshRoomListGenerationRef = useRef(-1);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (toastTimer.current) { clearTimeout(toastTimer.current); toastTimer.current = null; }
    if (secretHideTimerRef.current) { clearTimeout(secretHideTimerRef.current); secretHideTimerRef.current = null; }
    if (fullImageTapTimerRef.current) { clearTimeout(fullImageTapTimerRef.current); fullImageTapTimerRef.current = null; }
    if (typingTimer.current) { clearTimeout(typingTimer.current); typingTimer.current = null; }
  }, []);
  const recordingNativeErrorRef = useRef<(() => void) | null>(null);
  const recorder = useAudioRecorder(ROOM_VOICE_RECORDING_OPTIONS, status => {
    if (status.hasError || status.mediaServicesDidReset) recordingNativeErrorRef.current?.();
  });
  const [recording, setRecording] = useState(false);
  const [recordPaused, setRecordPausedState] = useState(false);
  const recordDataRef = useRef<{ durationMs: number; summary: VoiceWaveformSummary }>({ durationMs: 0, summary: createVoiceWaveformSummary() });
  type VoicePreviewDraft = { uri: string; durationMs: number; waveform: number[]; roomId: string };
  type PendingVoiceDraft = { preview: VoicePreviewDraft; entry: QueuedRoomEntry; copied: boolean; state: 'copying' | 'committing' | 'uncertain' | 'failed'; deleted?: boolean; unregister?: () => void };
  const pendingVoiceDraftRef = useRef(new Map<string, PendingVoiceDraft>());
  const [voicePreview, setVoicePreview] = useState<VoicePreviewDraft | null>(null);
  // Voice session tracking so a room switch cancels recording and
  // preview instead of carrying them into the next room. The session
  // number also drops start and stop work that finishes after a switch.
  const recordingRef = useRef(false);
  const recordPausedRef = useRef(false);
  // True while a stop to preview, a send stop or a cancel stop is
  // in flight. Cancel and pause taps land in that window because
  // the recording bar stays up until the stop settles.
  const voiceStoppingRef = useRef(false);
  const voicePreviewRef = useRef<VoicePreviewDraft | null>(null);
  const voiceSessionRef = useRef(0);
  const voiceStartingRef = useRef<number | null>(null);
  const voiceCleanupRef = useRef<Promise<void>>(Promise.resolve());
  const voiceCaptureLeaseRef = useRef<symbol | null>(null);
  const recorderRef = useRef(recorder);
  recorderRef.current = recorder;
  const setRecordingBoth = useCallback((value: boolean) => {
    recordingRef.current = value;
    setRecording(value);
  }, []);
  const setRecordPaused = useCallback((value: boolean) => {
    recordPausedRef.current = value;
    setRecordPausedState(value);
  }, []);
  const setVoicePreviewBoth = useCallback((value: VoicePreviewDraft | null) => {
    voicePreviewRef.current = value;
    setVoicePreview(value);
  }, []);
  const deleteVoiceFile = useCallback((uri: string) => (
    import('expo-file-system').then(({ File }) => {
      try {
        const file = new File(uri);
        if (file.exists) file.delete();
      } catch { /* voice file cleanup is optional */ }
    }).catch(() => undefined)
  ), []);
  const restoreVoicePlayback = useCallback(async () => {
    const lease = voiceCaptureLeaseRef.current;
    try { await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }); }
    finally {
      if (lease) chatVoiceMode.endCapture(lease);
      if (voiceCaptureLeaseRef.current === lease) voiceCaptureLeaseRef.current = null;
    }
  }, []);
  const cancelVoiceSession = useCallback((updateUi = true) => {
    recordingNativeErrorRef.current = null;
    voiceSessionRef.current += 1;
    const preview = voicePreviewRef.current;
    // A failed/uncertain durable commit still owns its source. Keep
    // that draft scoped to its original account/chat while switching.
    if (preview && ![...pendingVoiceDraftRef.current.values()].some(item => item.preview === preview)) deleteVoiceFile(preview.uri);
    if (recordingRef.current && !voiceStoppingRef.current) {
      // Own the old stop until it releases the audio session and deletes
      // its cache file. A mic tap in the next room must wait for it.
      voiceCleanupRef.current = stopRoomRecording(recorderRef.current, restoreVoicePlayback).then(({ uri }) => {
        if (uri) return deleteVoiceFile(uri);
        return undefined;
      });
    }
    if (updateUi) {
      setVoicePreviewBoth(null);
      setRecordingBoth(false);
      setRecordPaused(false);
    } else {
      voicePreviewRef.current = null;
      recordingRef.current = false;
      recordPausedRef.current = false;
    }
    recordDataRef.current = { durationMs: 0, summary: createVoiceWaveformSummary() };
  }, [deleteVoiceFile, restoreVoicePlayback, setRecordPaused, setRecordingBoth, setVoicePreviewBoth]);
  useLayoutEffect(() => () => cancelVoiceSession(false), [cancelVoiceSession]);
  const videoUploadsRef = useRef<VideoUploadRecord[]>([]);
  const [videoQueueOpenRoom, setVideoQueueOpenRoom] = useState<string | null>(null);
  const setVideoQueueExpanded = useCallback((roomId: string, expanded: boolean) => {
    setVideoQueueOpenRoom(current => expanded ? roomId : current === roomId ? null : current);
  }, []);
  const [expandedStacks, setExpandedStacks] = useState<Set<string>>(new Set());
  // Upload progress is tagged with the entry, album and room
  // it belongs to. One untagged fraction let an upload in
  // another room, or a single photo behind an album, drive
  // this room album bar and show its bar in the wrong room.
  const [uploadProgress, setUploadProgress] = useState<{
    clientId: string;
    albumId?: string;
    roomId: string;
    label: string;
    fraction: number;
  } | null>(null);
  // Failed state is per album id. One shared slot let a second
  // album clear or overwrite the first album paused state.
  const [uploadFailedAlbumIds, setUploadFailedAlbumIds] = useState<Set<string>>(new Set());
  const uploadProgressOwnerRef = useRef<{ clientId: string; roomId: string; lastPaint: number; fraction: number; label: string } | null>(null);
  const reportUploadProgress = useCallback((
    entry: Pick<QueuedRoomEntry, 'clientId' | 'albumId' | 'roomId'>,
    label: string,
  ) => {
    // The callback belongs to this exact attempt, not a later retry or
    // another item in the batch. Only the visual updates are rate-limited.
    const owner = uploadProgressOwnerRef.current;
    return (value: number) => {
      if (!owner || uploadProgressOwnerRef.current !== owner || owner.clientId !== entry.clientId
        || owner.roomId !== entry.roomId || !Number.isFinite(value)) return;
      const fraction = Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
      if (owner.fraction === fraction && owner.label === label) return;
      const now = Date.now();
      const elapsed = now - owner.lastPaint;
      if (fraction < 1 && elapsed >= 0 && elapsed < 180 && owner.label === label) return;
      owner.lastPaint = now;
      owner.fraction = fraction;
      owner.label = label;
      setUploadProgress({ clientId: entry.clientId, albumId: entry.albumId, roomId: entry.roomId, label, fraction });
    };
  }, []);
  const startUploadProgress = useCallback((
    entry: Pick<QueuedRoomEntry, 'clientId' | 'albumId' | 'roomId'>,
    label: string,
  ) => {
    uploadProgressOwnerRef.current = { clientId: entry.clientId, roomId: entry.roomId, lastPaint: -Infinity, fraction: 0, label };
    setUploadProgress({
      clientId: entry.clientId, albumId: entry.albumId, roomId: entry.roomId, label, fraction: 0,
    });
  }, []);
  const clearUploadProgress = useCallback((clientId: string) => {
    if (uploadProgressOwnerRef.current?.clientId === clientId) uploadProgressOwnerRef.current = null;
    setUploadProgress(current => (current?.clientId === clientId ? null : current));
  }, []);
  useEffect(() => {
    if (!accountId) { videoUploadsRef.current = []; return; }
    const refreshedDoneIds = new Set<string>();
    const effectAccount = captureAccount();
    let alive = true;
    let pendingRefresh: { roomId: string; token: number } | null = null;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    let refreshing = false;
    const scheduleRefresh = () => {
      if (!alive || refreshing || refreshTimer !== null || !pendingRefresh) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        const target = pendingRefresh;
        pendingRefresh = null;
        if (!target || !alive || !isCapturedAccountCurrent(effectAccount)
          || activeRoomRef.current !== target.roomId || openRoomTokenRef.current !== target.token) return;
        refreshing = true;
        const atFetchStart = messagesRef.current;
        void roomMessages(target.roomId, undefined, undefined, ROOM_CACHE_FIRST_PAGE).then(result => {
          if (!alive || !isCapturedAccountCurrent(effectAccount) || activeRoomRef.current !== target.roomId || openRoomTokenRef.current !== target.token) return;
          const incoming = safeHistoryPage(target.roomId, result.messages);
          recordHistoryGaps(target.roomId, messagesRef.current, incoming, {
            hasMoreBefore: result.hasMore, hasMoreAfter: false,
          });
          setMessages(current => withReceiptState(current, mergeFetchedMessages(current, incoming, atFetchStart, { freshComplete: !result.hasMore })));
        }).catch(() => undefined).finally(() => {
          refreshing = false;
          scheduleRefresh(); // at most one trailing fetch for completions while busy
        });
      }, 220);
    };
    const unsubscribe = watchVideoUploads(accountId, records => {
      if (!alive || !isCapturedAccountCurrent(effectAccount)) return;
      const mine = records.filter(record => record.accountId === accountId);
      videoUploadsRef.current = mine;
      if (refreshedDoneIds.size) {
        const liveIds = new Set(mine.map(record => record.clientMessageId));
        for (const id of refreshedDoneIds) if (!liveIds.has(id)) refreshedDoneIds.delete(id);
      }
      const roomId = activeRoomRef.current;
      if (!roomId) return;
      let hasNewDone = false;
      // A bulk upload can complete several videos in one emission. Mark
      // each and fetch one latest page, rather than one overlapping
      // full-page request per video while the list is still settling.
      for (const record of mine) {
        if (record.state !== 'done' || record.roomId !== roomId || refreshedDoneIds.has(record.clientMessageId)) continue;
        refreshedDoneIds.add(record.clientMessageId);
        hasNewDone = true;
      }
      if (hasNewDone) {
        pendingRefresh = { roomId, token: openRoomTokenRef.current };
        scheduleRefresh();
      }
    });
    void reconcileVideoUploads(accountId);
    return () => {
      alive = false;
      pendingRefresh = null;
      if (refreshTimer !== null) clearTimeout(refreshTimer);
      unsubscribe();
    };
  }, [accountId, captureAccount, isCapturedAccountCurrent, recordHistoryGaps, safeHistoryPage]);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();
  const [chatBodySize, setChatBodySize] = useState({ width: 0, height: 0 });
  type OpeningMeasurement = { token: number; height: number };
  const [accessoryTopMeasure, setAccessoryTopMeasure] = useState<OpeningMeasurement | null>(null);
  const [accessoryBottomMeasure, setAccessoryBottomMeasure] = useState<OpeningMeasurement | null>(null);
  const accessoryTopRef = useRef<View | null>(null);
  const accessoryBottomRef = useRef<View | null>(null);
  const [composerMeasure, setComposerMeasure] = useState<OpeningMeasurement | null>(null);
  const fullImageViewportRef = useRef<{ width: number; height: number } | null>(null);
  const fullImageWindowRef = useRef({ width: windowWidth, height: windowHeight });
  fullImageWindowRef.current = { width: windowWidth, height: windowHeight };
  const insets = useSafeAreaInsets();
  const floatingHeader = floatingChatHeaderLayout(windowWidth);
  const floatingHeaderClearance = floatingChatHeaderClearance(windowWidth, insets.top);
  const composerBottomTarget = roomComposerBottomInset(Platform.OS, keyboardOpen, keyboardHeight, insets.bottom, recording || !!voicePreview);
  const composerBottom = useStableAnimatedValue(Math.max(14, insets.bottom + 8));
  const keyboardDurationRef = useRef(240);
  useEffect(() => {
    const animation = Animated.timing(composerBottom, {
      toValue: composerBottomTarget,
      duration: Platform.OS === 'android' || recording || !!voicePreview ? 0 : keyboardDurationRef.current,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [composerBottom, composerBottomTarget, recording, voicePreview]);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', event => {
      keyboardDurationRef.current = chatKeyboardAnimationDuration(Platform.OS, event.duration);
      setKeyboardOpen(true);
      if (Platform.OS === 'android' && composerFollowRoomRef.current) androidComposerFollower.arm();
      const nextHeight = event.endCoordinates?.height ?? 0;
      setKeyboardHeight(current => Math.abs(current - nextHeight) > 0.5 ? nextHeight : current);
    });
    const frame = Keyboard.addListener('keyboardWillChangeFrame', event => {
      const nextHeight = event.endCoordinates?.height ?? 0;
      setKeyboardHeight(current => Math.abs(current - nextHeight) > 0.5 ? nextHeight : current);
    });
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', event => {
      keyboardDurationRef.current = chatKeyboardAnimationDuration(Platform.OS, event.duration);
      setKeyboardOpen(false);
      setKeyboardHeight(0);
      // Android Back can hide the IME without firing TextInput onBlur.
      cancelComposerFollow();
    });
    return () => { show.remove(); frame.remove(); hide.remove(); };
  }, [androidComposerFollower, cancelComposerFollow]);
  const recordStartRef = useRef(0);
  const pendingMediaPrimeRef = useRef<{ signature: string; cancel?: () => void } | null>(null);
  const typingActiveRef = useRef(false);
  const typingRoomRef = useRef<string | null>(null);
  const lastTypingSentAtRef = useRef(0);
  stopTypingRef.current = () => {
    if (typingTimer.current) { clearTimeout(typingTimer.current); typingTimer.current = null; }
    if (typingActiveRef.current && typingRoomRef.current) {
      socketRef.current?.sendTyping(typingRoomRef.current, false);
    }
    typingActiveRef.current = false;
    typingRoomRef.current = null;
    lastTypingSentAtRef.current = 0;
  };
  showRoomSearchRef.current = showRoomSearch;
  const screenFocused = useIsFocused();
  const screenFocusedRef = useRef(screenFocused);
  screenFocusedRef.current = screenFocused;
  useEffect(() => {
    if (!screenFocused) fullImageSaveMessageRef.current?.controller.abort();
    return () => { fullImageSaveMessageRef.current?.controller.abort(); };
  }, [screenFocused]);
  useLayoutEffect(() => {
    if (!screenFocused && (recordingRef.current || voiceStartingRef.current !== null) && !voicePreviewRef.current) cancelVoiceSession();
  }, [cancelVoiceSession, screenFocused]);
  // Emoji and sticker panels remain in flow. The attachment popover
  // now floats over the chat, so pause viewability/read tracking while
  // it covers messages without moving the message list.
  const renderedOpeningToken = openRoomTokenRef.current;
  // A reused native View with an identical frame does not necessarily
  // emit onLayout on a new chat opening. Renew its intrinsic accessory
  // measurement once after commit, without remounting its stateful
  // music/upload children. Real onLayout always wins over this fallback.
  useLayoutEffect(() => {
    if (!activeRoomId || !screenFocused || showAiChat) return;
    const token = renderedOpeningToken;
    const roomId = activeRoomId;
    const captured = captureAccount();
    let alive = true;
    const renew = (ref: { current: View | null }, setter: (update: (current: OpeningMeasurement | null) => OpeningMeasurement | null) => void) => {
      const node = ref.current;
      if (!node) return;
      try {
        node.measure((_x, _y, _width, height) => {
          if (!alive || ref.current !== node || openRoomTokenRef.current !== token || activeRoomRef.current !== roomId
            || !screenFocusedRef.current || !isCapturedAccountCurrent(captured) || !Number.isFinite(height) || height <= 0) return;
          // A clipped-zero measure is left unknown; the
          // 1pt probe can report natural height when there is room.
          // Do not replace any actual onLayout measurement for this token.
          setter(current => current?.token === token ? current : { token, height });
        });
      } catch { /* the view can disappear during a navigation commit */ }
    };
    renew(accessoryTopRef, setAccessoryTopMeasure);
    renew(accessoryBottomRef, setAccessoryBottomMeasure);
    return () => { alive = false; };
  }, [activeRoomId, screenFocused, showAiChat, renderedOpeningToken, captureAccount, isCapturedAccountCurrent]);
  const openingHidden = !!activeRoomId && revealedOpeningToken !== renderedOpeningToken;
  // Fast warm opens never flash a skeleton: keep the list hidden until
  // measured, but only paint placeholders for an opening that lasts.
  useEffect(() => {
    if (!openingHidden) return undefined;
    const token = renderedOpeningToken;
    const timer = setTimeout(() => {
      if (openRoomTokenRef.current === token && revealedOpeningRef.current !== token) setOpeningSkeletonToken(token);
    }, 120);
    return () => clearTimeout(timer);
  }, [openingHidden, renderedOpeningToken]);
  const chatCovered = openingHidden || !screenFocused || showAiChat || showRoomSearch || showAttach
    || !!actionFor || !!reactionFor || !!fullImage || !!fullVideo
    || !!albumDraft || !!pfpView || showMembers || showWallpaper
    || (!!activeRoomId && videoQueueOpenRoom === activeRoomId)
    || showCamera || !!notificationRoomId
    || musicExpanded
    || !!voicePreview;
  chatCoveredRef.current = chatCovered;
  // Search is a different data set, not the bottom of real history.
  // Preserve the pre-search viewport and restore it only on a plain
  // close (an explicit jump owns its own positioning).
  useLayoutEffect(() => {
    if (showRoomSearch && activeRoomId) {
      if (!searchViewportRef.current || searchViewportRef.current.token !== renderedOpeningToken || searchViewportRef.current.restoring) {
        // Delayed pin/reply jumps belong to history, not the new search.
        manualJumpRequestRef.current += 1;
        manualJumpTargetRef.current = null;
        searchViewportRef.current = { roomId: activeRoomId, token: renderedOpeningToken, intent: manualJumpRequestRef.current,
          offset: listOffsetYRef.current, atEnd: trulyAtEndRef.current, limit: heavyDisplayLimit, restoring: false };
        // A fling from history may never end after the list switches to
        // search results. Search gestures must not pause the real chat.
        if (chatScrollResumeRef.current) clearTimeout(chatScrollResumeRef.current);
        chatScrollResumeRef.current = null;
        chatDraggingRef.current = false;
        setChatScrolling(false);
        cancelComposerFollow();
        // Never merge a new viewport with one source's old pre-search
        // coverage. Keep lastViewableRef as the last genuine history view.
        viewableBySourceRef.current = null;
      }
      return;
    }
    const snapshot = searchViewportRef.current;
    if (!snapshot) return;
    if (snapshot.roomId !== activeRoomId || snapshot.token !== renderedOpeningToken || snapshot.intent !== manualJumpRequestRef.current) {
      searchViewportRef.current = null;
      return;
    }
    snapshot.restoring = true;
    setHeavyDisplayLimit(snapshot.limit);
    let secondFrame: number | null = null;
    const frame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        if (searchViewportRef.current !== snapshot) return;
        if (showRoomSearchRef.current || activeRoomRef.current !== snapshot.roomId
          || openRoomTokenRef.current !== snapshot.token || manualJumpRequestRef.current !== snapshot.intent) {
          searchViewportRef.current = null;
          return;
        }
        const end = Math.max(0, listContentHeightRef.current - listLayoutHeightRef.current);
        const offset = snapshot.atEnd ? end : Math.min(snapshot.offset, end);
        listOffsetYRef.current = offset;
        listRef.current?.scrollToOffset({ offset, animated: false });
        searchViewportRef.current = null;
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      if (secondFrame !== null) cancelAnimationFrame(secondFrame);
      if (searchViewportRef.current === snapshot && snapshot.restoring) searchViewportRef.current = null;
    };
  // The display limit is captured at search entry, not on every search result.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showRoomSearch, activeRoomId, renderedOpeningToken]);
  useEffect(() => {
    if (!screenFocused || !activeRoomId || recording || voicePreview) setShowAttach(false);
  }, [screenFocused, activeRoomId, recording, voicePreview]);
  useEffect(() => {
    if (!showAttach) return;
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') setShowAttach(false); });
    return () => listener.remove();
  }, [showAttach]);

  useEffect(() => {
    const nextExpiryAt = nextPresenceExpiryAt(typersByRoom, voiceRecorders);
    if (nextExpiryAt === null) return undefined;
    const timer = setTimeout(() => {
      setVoiceRecorders(current => pruneVoiceRecorders(current));
      setTypersByRoom(current => pruneTypers(current));
    }, Math.max(0, nextExpiryAt - Date.now()) + 20);
    return () => clearTimeout(timer);
  }, [typersByRoom, voiceRecorders]);
  useEffect(() => {
    if (!recording || !activeRoomId) return;
    const roomId = activeRoomId;
    // A paused recording is not recording. Presence goes false and
    // the heartbeat stops until resume sends true again.
    if (recordPaused) {
      socketRef.current?.sendRecording(roomId, false);
      return undefined;
    }
    socketRef.current?.sendRecording(roomId, true);
    const heartbeat = setInterval(() => socketRef.current?.sendRecording(roomId, true), VOICE_RECORDING_HEARTBEAT_MS);
    return () => {
      clearInterval(heartbeat);
      socketRef.current?.sendRecording(roomId, false);
    };
  }, [recording, recordPaused, activeRoomId, live]);

  const activeRoom = useMemo(() => activeRoomId
    ? rooms.find(room => room.id === activeRoomId) ?? null : null, [rooms, activeRoomId]);
  const activeTyperSlice = activeRoomId ? typersByRoom[activeRoomId] : undefined;
  const activeTypers = useMemo(
    () => (activeTyperSlice ? Object.values(activeTyperSlice) : []),
    [activeTyperSlice],
  );
  const activeRecorderSlice = activeRoomId ? voiceRecorders[activeRoomId] : undefined;
  const activeRecorders = useMemo(
    () => (activeRecorderSlice ? Object.values(activeRecorderSlice) : []),
    [activeRecorderSlice],
  );
  // Chat open paints header, wallpaper tint and composer first. The message
  // list, animated wallpaper and music party mount one frame later, so the
  // tap never waits on bubble, media and blur mount cost in the same commit.
  const [chatListReadyRoomId, setChatListReadyRoomId] = useState<string | null>(null);
  const [chatScrolling, setChatScrolling] = useState(false);
  const chatScrollResumeRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatDraggingRef = useRef(false);
  const resetChatViewport = useCallback(() => {
    cancelComposerFollow();
    cancelMediaAppendFollow();
    if (replyFocusTimerRef.current) clearTimeout(replyFocusTimerRef.current);
    replyFocusTimerRef.current = null;
    cameraContextRef.current = null;
    setShowCamera(false);
    searchViewportRef.current = null;
    if (chatScrollResumeRef.current) clearTimeout(chatScrollResumeRef.current);
    chatScrollResumeRef.current = null;
    chatDraggingRef.current = false;
    setChatScrolling(false);
  }, [cancelComposerFollow, cancelMediaAppendFollow]);
  useEffect(() => () => {
    if (replyFocusTimerRef.current) clearTimeout(replyFocusTimerRef.current);
    replyFocusTimerRef.current = null;
    if (chatScrollResumeRef.current) clearTimeout(chatScrollResumeRef.current);
  }, []);
  useEffect(() => {
    if (!activeRoomId) { setChatListReadyRoomId(null); return undefined; }
    if (chatListReadyRoomId === activeRoomId) return undefined;
    // Android already hides the list behind the opening-position gate.
    // Do not spend a second frame waiting to begin native measurement.
    if (Platform.OS === 'android') {
      const frame = requestAnimationFrame(() => setChatListReadyRoomId(activeRoomId));
      return () => cancelAnimationFrame(frame);
    }
    return runAfterNextFrame(() => setChatListReadyRoomId(activeRoomId));
  }, [activeRoomId, chatListReadyRoomId]);
  const chatListReady = !!activeRoomId && chatListReadyRoomId === activeRoomId;
  const wallpaperKey = `reshape.chatWallpaper.${n.user?.id ?? 'guest'}`;
  const roomWallpaperKey = activeRoomId && accountId ? roomWallpaperPreferenceKey(accountId, activeRoomId) : null;
  const legacyWallpaper = legacyWallpaperState?.key === wallpaperKey ? legacyWallpaperState.value : null;
  const roomWallpaperPreference = roomWallpaperState?.key === roomWallpaperKey ? roomWallpaperState?.value ?? null : null;
  const wallpaperPreferenceReady = legacyWallpaperState?.key === wallpaperKey && !!roomWallpaperKey && roomWallpaperState?.key === roomWallpaperKey;
  const showSharedWallpaper = wallpaperPreferenceReady && sharedWallpaperVisible(roomWallpaperPreference, legacyWallpaper, activeRoom?.wallpaper);
  useLayoutEffect(() => {
    const session = wallpaperSessionRef.current;
    if (session && (!showWallpaper || !screenFocused || session.roomId !== activeRoomId || !isCapturedAccountCurrent(session.captured) || session.token !== openRoomTokenRef.current)) discardWallpaperDraft();
  }, [showWallpaper, screenFocused, activeRoomId, accountId, renderedOpeningToken, isCapturedAccountCurrent, discardWallpaperDraft]);
  useEffect(() => {
    if (showWallpaper && wallpaperPreferenceReady && !wallpaperSelection) {
      setWallpaperDraftPreference(roomWallpaperPreference ?? { mode: showSharedWallpaper ? 'shared' : 'clean', dimness: 0, animation: true });
    }
  }, [showWallpaper, wallpaperPreferenceReady, wallpaperSelection, roomWallpaperPreference, showSharedWallpaper]);
  useEffect(() => () => { wallpaperSessionRef.current = null; wallpaperVisibleRef.current = false; }, []);

  useEffect(() => {
    if (!signedIn || activeRoomId || showAiChat) return undefined;
    // AI Coach preview refresh waits behind the Social first frame.
    const captured = captureAccount();
    return runAfterInteractions(() => {
      oracleChatConversations().then(result => {
        if (!isCapturedAccountCurrent(captured)) return;
        const latest = result.conversations[0];
        if (latest) setAiPreview({ text: latest.lastMessage ?? latest.title, time: latest.updatedAt });
      }).catch(() => undefined);
    });
  }, [signedIn, activeRoomId, showAiChat, captureAccount, isCapturedAccountCurrent]);
  secretActiveRoomRef.current = activeRoom?.secret === true;
  secretListShowingRef.current = secretRevealed && !activeRoomId && !showAiChat;
  secretSurfaceRef.current = secretActiveRoomRef.current
    || (secretRevealed && !activeRoomId);
  useLayoutEffect(() => {
    activeRoomRef.current = activeRoomId;
    // The focus lifecycle owns global tab chrome and notification
    // presence. A hidden mounted screen may receive late room data.
    if (!screenFocused) return;
    setActiveChatRoom(showAiChat ? null : activeRoomId, !showAiChat && secretActiveRoomRef.current);
    setChatImmersive(!!activeRoomId || showAiChat);
    setChatFullBleed(!!activeRoomId || showAiChat);
  }, [activeRoomId, activeRoom?.secret, showAiChat, screenFocused]);
  // The open room can become secret in place through the
  // secret command or a socket update from another device.
  // That return to a secret surface cancels a grace timer
  // started earlier or expiry would close the room while it
  // is being read.
  useEffect(() => {
    if (!activeRoomId || !activeRoom?.secret) return;
    if (showAiChat || !screenFocused) scheduleSecretHide();
    else clearSecretHideTimer();
  }, [activeRoomId, activeRoom?.secret, showAiChat, screenFocused, clearSecretHideTimer, scheduleSecretHide]);
  useEffect(() => () => { setChatImmersive(false); setChatFullBleed(false); }, []);
  // Back is instant with no reverse animation. The back button, swipe back
  // and Android back all land on the Social list right away. Leaving
  // never hides the secret unlock here: the exit below shows the
  // secret list and starts the ten minute grace. Backgrounding is
  // the path that hides at once.
  const leaveChat = useCallback(() => {
    roomNavigationIntentRef.current += 1;
    flushRoomMessageCache();
    flushPendingRead();
    resetSwipeScrollLock();
    resetChatViewport();
    Keyboard.dismiss();
    void hapticTabSelect();
    // Restore tab chrome only after the room/Coach has actually exited.
    setLeavingChat(true);
  }, [flushPendingRead, flushRoomMessageCache, resetSwipeScrollLock, resetChatViewport]);
  // Registered every render so hide and grace expiry always clear
  // the latest sheets, actions and search. Closing a secret room
  // mirrors the normal exit cleanup, only without the transition,
  // so returning to Social lands on the normal list.
  secretHideCleanupRef.current = (closeSecretRoom: boolean) => {
    setSearch('');
    setRoomSearch('');
    setSearchResults(null);
    setShowRoomSearch(false);
    setExpandedRoomActionsId(null);
    setNotificationRoomId(null);
    setShowCreate(false);
    setShowJoin(false);
    setNewRoomName('');
    setJoinCode('');
    setJoinError('');
    setActionFor(null);
    setReactionFor(null);
    setReactionBurst(null);
    setShowMembers(false);
    setPfpView(null);
    discardWallpaperDraft();
    cameraContextRef.current = null;
    setShowCamera(false);
    setShowAttach(false);
    setShowEmoji(false);
    setStickerMode(false);
    setReplyTo(null);
    setEditing(null);
    setHighlightId(null);
    setToastText('');
    setToastAction(null);
    fullImageRequestRef.current += 1;
    fullImageSaveMessageRef.current?.controller.abort();
    fullImageSaveMessageRef.current = null;
    setFullImageReplySending(false);
    setFullImageSaveState('idle');
    setFullImage(null);
    setFullVideo(null);
    setAlbumDraft(null);
    setExpandedStacks(new Set());
    if (!closeSecretRoom) return;
    resetChatViewport();
    flushRoomMessageCache();
    flushPendingRead();
    resetSwipeScrollLock();
    openRoomTokenRef.current += 1;
    if (typingTimer.current) { clearTimeout(typingTimer.current); typingTimer.current = null; }
    if (activeRoomRef.current) {
      draftsByRoomRef.current.set(activeRoomRef.current, draftRef.current);
      if (typingActiveRef.current) {
        typingActiveRef.current = false;
        socketRef.current?.sendTyping(typingRoomRef.current ?? activeRoomRef.current, false);
        typingRoomRef.current = null;
        lastTypingSentAtRef.current = 0;
      }
    }
    cancelVoiceSession();
    setDraft('');
    setError('');
    prevFollowMessagesRef.current = { roomId: null, messages: [] };
    positionedKeyRef.current = '';
    setMessages([]);
    messagesRef.current = [];
    setPinnedIds([]);
    setMusic(null);
    setMusicExpanded(false);
    musicRef.current = null;
    activeRoomRef.current = null;
    secretActiveRoomRef.current = false;
    setActiveRoomId(null);
    // Expiry still clears the hidden room, but only the focused
    // Social surface owns global navigation chrome and presence.
    if (screenFocusedRef.current) {
      setActiveChatRoom(null);
      setChatImmersive(showAiChatRef.current);
      setChatFullBleed(showAiChatRef.current);
    }
    setLeavingChat(false);
    setNewBelowCount(0);
    newBelowIdsRef.current = new Set();
    noAnchorUnreadRoomRef.current = null;
    setUnreadRemaining(0);
    setUnreadDividerVisible(false);
    setUnreadAnchor(null);
    anchorRef.current = null;
  };
  // Social stays mounted behind other tabs. Its custom Android Back
  // handler must exist only while the room/Coach is actually focused.
  useFocusEffect(useCallback(() => {
    if (!activeRoomId && !showAiChat) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (showAttach) {
        if (attachPanel === 'games') setAttachPanel('main');
        else setShowAttach(false);
        return true;
      }
      if (Platform.OS === 'android' && !showAiChat && showRoomSearch) {
        setRoomSearch('');
        setShowRoomSearch(false);
        return true;
      }
      if (Platform.OS === 'android' && !showAiChat && showEmoji) {
        setShowEmoji(false);
        setStickerMode(false);
        return true;
      }
      leaveChat();
      return true;
    });
    return () => subscription.remove();
  }, [activeRoomId, showAiChat, leaveChat, showAttach, attachPanel, showRoomSearch, showEmoji]));

  useEffect(() => {
    const captured = captureAccount();
    let alive = true;
    const commit = (value: LegacyWallpaperPreference | null) => {
      if (alive && isCapturedAccountCurrent(captured)) setLegacyWallpaperState({ key: wallpaperKey, value });
    };
    void AsyncStorage.getItem(wallpaperKey).then(saved => {
      try {
        const parsed = saved ? JSON.parse(saved) : null;
        commit(parsed && typeof parsed === 'object' ? parsed : null);
      } catch { commit(null); }
    }).catch(() => commit(null));
    return () => { alive = false; };
  }, [wallpaperKey, captureAccount, isCapturedAccountCurrent]);
  useEffect(() => {
    if (!roomWallpaperKey) return;
    let alive = true;
    const captured = captureAccount();
    const revision = wallpaperPreferenceRevisionRef.current;
    const commit = (raw: string | null) => {
      if (alive && revision === wallpaperPreferenceRevisionRef.current && isCapturedAccountCurrent(captured)) setRoomWallpaperState({ key: roomWallpaperKey, value: readRoomWallpaperPreference(raw) });
    };
    void AsyncStorage.getItem(roomWallpaperKey).then(commit).catch(() => commit(null));
    return () => { alive = false; };
  }, [roomWallpaperKey, captureAccount, isCapturedAccountCurrent]);

  useEffect(() => {
    void AsyncStorage.getItem('oakawol.chatFontSize').then(saved => {
      const size = Number(saved);
      if ([14, 16, 18].includes(size)) setChatFontSize(size);
    }).catch(() => undefined);
  }, []);
  const saveChatFontSize = (size: number) => {
    setChatFontSize(size);
    void AsyncStorage.setItem('oakawol.chatFontSize', String(size)).catch(() => undefined);
    void hapticButtonPress();
  };
  const saveRoomWallpaperPreference = (key: string, next: RoomWallpaperPreference) => {
    wallpaperPreferenceRevisionRef.current += 1;
    setRoomWallpaperState({ key, value: next });
    const captured = captureAccount();
    void AsyncStorage.setItem(key, JSON.stringify(next)).catch(() => {
      if (isCapturedAccountCurrent(captured) && activeRoomRef.current && roomWallpaperPreferenceKey(captured.accountId, activeRoomRef.current) === key) showToast('Display preference could not be saved on this device.');
    });
  };

  useEffect(() => {
    let alive = true;
    const captured = captureAccount();
    if (showSharedWallpaper && activeRoom?.wallpaper?.kind === 'photo') {
      const roomId = activeRoom.id;
      const updatedAt = activeRoom.wallpaper.updatedAt ?? 0;
      setWallpaperPhoto(current => (current?.roomId === roomId && current.updatedAt === updatedAt ? current : null));
      const cancel = runAfterInteractions(() => {
        const ownerCurrent = () => isCapturedAccountCurrent(captured);
        if (!alive || !ownerCurrent()) return;
        const key = JSON.stringify([captured.accountId, captured.generation, roomId, updatedAt]);
        const jobs = wallpaperPhotoJobsRef.current;
        let job = jobs.get(key);
        if (!job) {
          const pending = roomWallpaperDataUri(roomId, ownerCurrent).finally(() => {
            if (jobs.get(key) === pending) jobs.delete(key);
          });
          jobs.set(key, pending);
          job = pending;
        }
        job.then(uri => { if (alive && ownerCurrent() && uri) setWallpaperPhoto({ roomId, updatedAt, uri }); }).catch(() => { if (alive && ownerCurrent()) setWallpaperPhoto(null); });
      });
      return () => { alive = false; cancel(); };
    }
    setWallpaperPhoto(null);
    return () => { alive = false; };
  }, [accountId, activeRoom?.id, activeRoom?.wallpaper?.kind, activeRoom?.wallpaper?.updatedAt, captureAccount, isCapturedAccountCurrent, showSharedWallpaper]);

  const queuedToMessage = useCallback((entry: QueuedRoomEntry): RoomMessage => {
    const replyTarget = entry.replyTo
      ? messagesRef.current.find(item => item.id === entry.replyTo)
      : undefined;
    return {
      id: `local-${entry.clientId}`,
      roomId: entry.roomId,
      // Signed in user id first, so the local queued photo bubble
      // identity matches the server message that replaces it.
      userId: n.user?.id || me || 'me',
      senderName: n.profile.displayName,
      senderAvatar: ownAvatarRef,
      kind: entry.kind,
      text: entry.text,
      replyTo: replyTarget ? {
        id: replyTarget.id,
        userId: replyTarget.userId,
        senderName: replyTarget.senderName,
        kind: replyTarget.kind,
        text: replyTarget.text,
        deleted: replyTarget.deleted,
        durationMs: replyTarget.durationMs,
        bytes: replyTarget.bytes,
        fileName: replyTarget.fileName,
      } : null,
      mimeType: entry.mimeType,
      bytes: entry.size ?? 0,
      durationMs: entry.durationMs ?? 0,
      createdAt: entry.createdAt,
      deleted: false,
      reactions: [],
      delivered: false,
      read: false,
      fileName: entry.fileName,
      originalMimeType: entry.mimeType,
      originalBytes: entry.size,
      formatLabel: classifyRoomMediaFile(entry.mimeType, entry.fileName)?.label,
      width: entry.width,
      height: entry.height,
      original: entry.original,
      albumId: entry.albumId,
      albumIndex: entry.albumIndex,
      albumCount: entry.albumCount,
      clientMessageId: entry.clientId,
      waveform: entry.waveform,
      steps: entry.steps,
      linkPreview: entry.kind === 'text'
        ? queuedChatLinkPreview(entry.text, entry.roomId, messagesRef.current)
        : undefined,
      voiceNote: entry.kind === 'voice' && !entry.audioFile ? true : undefined,
      queued: true,
      queueSeq: entry.queueSeq,
      localUri: entry.fileUri,
    };
  }, [me, n.profile.displayName, n.user?.id, ownAvatarRef]);


  const applyRooms = useCallback((next: ChatRoom[], nextMe?: string, options?: ApplyRoomsOptions) => {
    if (options?.captured && !isCapturedAccountCurrent(options.captured)) return;
    if (next === roomsRef.current && !options?.confirmRoomFields
      && (nextMe === undefined || nextMe === meRef.current)) return;
    const previousById = new Map(roomsRef.current.map(room => [room.id, room]));
    const nextIds = new Set(next.map(room => room.id));
    let merged: ChatRoom[];
    if (options?.unread === 'server') {
      const fieldSeqAtStart = options.fieldSeqAtStart ?? 0;
      merged = next
        .filter(room => {
          const existence = localRoomExistenceRef.current.get(room.id);
          if (!existence) return true;
          if (existence.present) {
            localRoomExistenceRef.current.delete(room.id);
            return true;
          }
          return !(existence.seq > fieldSeqAtStart || Date.now() - existence.at < 30000);
        })
        .map(room => {
          const previous = previousById.get(room.id);
          if (!previous) return room;
          let withFields: Record<string, unknown> | undefined;
          const stamps = localRoomFieldRef.current.get(room.id);
          if (stamps) {
            for (const field of ROOM_TRACKED_FIELDS) {
              const stamp = stamps.get(field);
              if (!stamp) continue;
              if (stamp.pending || stamp.seq > fieldSeqAtStart) {
                // Only clone a server row if a newer local value must survive.
                if (previous[field] !== room[field]) {
                  withFields ??= { ...room };
                  withFields[field] = previous[field];
                }
              } else {
                stamps.delete(field);
              }
            }
            if (!stamps.size) localRoomFieldRef.current.delete(room.id);
          }
          const fieldRoom = withFields ? withFields as unknown as ChatRoom : room;
          const local = localUnreadRef.current.get(room.id);
          const keepLocalPreview = previous.lastMessage
            && (!fieldRoom.lastMessage
              || isStaleRoomMessageUpdate(previous.lastMessage, fieldRoom.lastMessage)
              || (typeof previous.lastMessage.seq === 'number' && typeof fieldRoom.lastMessage.seq === 'number'
                ? previous.lastMessage.seq > fieldRoom.lastMessage.seq
                : previous.lastMessage.createdAt > fieldRoom.lastMessage.createdAt))
            ? previous.lastMessage
            : fieldRoom.lastMessage;
          let candidate: ChatRoom;
          if (local && local.seq > (options.unreadSeqAtStart ?? 0)) {
            candidate = { ...fieldRoom, lastMessage: keepLocalPreview, unread: local.unread, mentionUnread: local.mentionUnread };
          } else {
            localUnreadRef.current.delete(room.id);
            candidate = keepLocalPreview === fieldRoom.lastMessage ? fieldRoom : { ...fieldRoom, lastMessage: keepLocalPreview };
          }
          return plainValuesEqual(previous, candidate) ? previous : candidate;
        });
      for (const previous of roomsRef.current) {
        if (nextIds.has(previous.id)) continue;
        const existence = localRoomExistenceRef.current.get(previous.id);
        if (existence?.present && (existence.seq > fieldSeqAtStart || Date.now() - existence.at < 30000)) {
          merged.push(previous);
        } else if (existence?.present) {
          localRoomExistenceRef.current.delete(previous.id);
        }
      }
      for (const [roomId, existence] of localRoomExistenceRef.current) {
        if (!existence.present && !nextIds.has(roomId)) localRoomExistenceRef.current.delete(roomId);
      }
    } else {
      if (options?.fieldRevision !== 'none') {
        for (const room of next) {
          const previous = previousById.get(room.id);
          if (!previous) {
            localRoomFieldSeqRef.current += 1;
            localRoomExistenceRef.current.set(room.id, { seq: localRoomFieldSeqRef.current, present: true, at: Date.now() });
            continue;
          }
          // Local socket updates share every untouched room object. Identical
          // rows cannot have a changed field or need a stamp.
          if (previous === room) continue;
          for (const field of ROOM_TRACKED_FIELDS) {
            if (previous[field] === room[field]) continue;
            localRoomFieldSeqRef.current += 1;
            const stamps = localRoomFieldRef.current.get(room.id) ?? new Map();
            stamps.set(field, {
              seq: localRoomFieldSeqRef.current,
              pending: options?.fieldRevision === 'pending',
            });
            localRoomFieldRef.current.set(room.id, stamps);
          }
        }
        for (const previous of roomsRef.current) {
          if (nextIds.has(previous.id)) continue;
          localRoomFieldSeqRef.current += 1;
          localRoomExistenceRef.current.set(previous.id, { seq: localRoomFieldSeqRef.current, present: false, at: Date.now() });
        }
        if (options?.confirmRoomFields) {
          const stamps = localRoomFieldRef.current.get(options.confirmRoomFields.roomId) ?? new Map();
          for (const field of options.confirmRoomFields.fields) {
            localRoomFieldSeqRef.current += 1;
            stamps.set(field, { seq: localRoomFieldSeqRef.current, pending: false });
          }
          localRoomFieldRef.current.set(options.confirmRoomFields.roomId, stamps);
        }
      }
      merged = next.map(room => {
        const previous = previousById.get(room.id);
        if (!previous || previous === room) return room;
        let candidate: ChatRoom;
        if (options?.unread === 'local') {
          if (previous.unread !== room.unread || previous.mentionUnread !== room.mentionUnread) {
            localUnreadSeqRef.current += 1;
            localUnreadRef.current.set(room.id, {
              unread: room.unread, mentionUnread: room.mentionUnread, seq: localUnreadSeqRef.current,
            });
          }
          candidate = room;
        } else {
          candidate = previous.unread === room.unread && previous.mentionUnread === room.mentionUnread
            ? room
            : { ...room, unread: previous.unread, mentionUnread: previous.mentionUnread };
        }
        return plainValuesEqual(previous, candidate) ? previous : candidate;
      });
    }
    if (merged.length === roomsRef.current.length
      && merged.every((room, index) => room === roomsRef.current[index])
      && (nextMe === undefined || nextMe === meRef.current)) {
      setSocialUnread(socialUnreadTotal(merged), undefined, secretUnreadCount(merged));
      return;
    }
    // Secret, mute and leave changes write the rooms cache at
    // once. Debouncing them let a busy list starve the save and
    // a kill revived the stale list, secret room visible in the
    // normal list included. Ordinary updates still debounce.
    const mergedById = new Map(merged.map(room => [room.id, room]));
    const urgentCacheSave = roomsRef.current.some(previous => {
      const room = mergedById.get(previous.id);
      if (!room) return true;
      return room !== previous && (
        room.secret !== previous.secret
        || room.muted !== previous.muted
        || room.mentionNotifications !== previous.mentionNotifications
      );
    });
    roomsRef.current = merged;
    setRooms(merged);
    setSocialUnread(socialUnreadTotal(merged), undefined, secretUnreadCount(merged));
    if (nextMe !== undefined) { meRef.current = nextMe; setMe(nextMe); }
    const cacheOwner = options?.captured?.accountId ?? generationAccountRef.current;
    if (cacheOwner && cacheOwner === generationAccountRef.current) {
      void saveCachedRooms(
        cacheOwner, merged, nextMe ?? meRef.current,
        urgentCacheSave ? { immediate: true } : undefined,
      );
    }
  }, [isCapturedAccountCurrent]);

  applyRoomsRef.current = applyRooms;

  const refreshRooms = useCallback(async (stillCurrent?: () => boolean): Promise<ChatRoom[] | null> => {
    if (!signedIn || (stillCurrent && !stillCurrent())) return null;
    const captured = captureAccount();
    const seq = ++refreshRoomsSeqRef.current;
    const unreadSeqAtStart = localUnreadSeqRef.current;
    const fieldSeqAtStart = localRoomFieldSeqRef.current;
    const removalRevision = roomRemovalTracker.revision();
    const result = await listRooms();
    // An older refresh resolving after a newer one must not revive
    // its stale room list or badge. An account switch drops it too.
    // Null tells a caller that this list never became current.
    if (seq !== refreshRoomsSeqRef.current || !isCapturedAccountCurrent(captured) || (stillCurrent && !stillCurrent())) return null;
    if (captured.accountId && result.me && result.me !== captured.accountId) return null;
    freshRoomListGenerationRef.current = captured.generation;
    if (roomRemovalTracker.hasHidden()) for (const room of result.rooms) {
      if (room.lastMessage && !room.lastMessage.deleted) roomRemovalTracker.confirmVisible(room.id, room.lastMessage.id, removalRevision);
    }
    applyRooms(result.rooms, result.me, { unread: 'server', unreadSeqAtStart, fieldSeqAtStart, captured });
    // Even an authoritative empty list must displace a stale local
    // cache. The generic identical-list fast path may skip its save.
    if (captured.accountId && !result.rooms.length && !roomsRef.current.length) {
      void saveCachedRooms(captured.accountId, [], result.me, { immediate: true });
    }
    result.rooms
      .filter(room => room.lastMessage && room.lastMessage.userId !== result.me)
      .forEach(room => queueRoomDelivered(room.id, room.lastMessage!.createdAt, room.lastMessage!.seq));
    // Warm the recent DM caches so the next tap opens instantly.
    const now = Date.now();
    if (captured.accountId && now - prefetchAtRef.current > 60000) {
      prefetchAtRef.current = now;
      const warmRooms = result.rooms.slice(0, ROOM_CACHE_PREFETCH_ROOMS);
      // Cache warming is never on the tab-switch or chat-open path.
      runAfterInteractions(() => {
        if (!isCapturedAccountCurrent(captured) || (stillCurrent && !stillCurrent())) return;
        warmRooms.forEach(room => {
          // The active chat already loads/refreshes its own first page.
          if (activeRoomRef.current === room.id) return;
          const writeFence = captureRoomCacheWriteFence(captured.accountId, room.id);
          void roomMessages(room.id, undefined, undefined, ROOM_CACHE_FIRST_PAGE)
            .then(page => {
              if (isCapturedAccountCurrent(captured) && (!stillCurrent || stillCurrent())) {
                // A slow page merges into any cache saved after
                // this refresh began instead of overwriting it.
                return saveCachedRoomMessages(
                  captured.accountId, room.id, page.messages, page.hasMore, page.pinnedMessageIds,
                  { prefetchStartedAt: now, writeFence, verifiedMembership: true },
                );
              }
              return undefined;
            })
            .catch(() => undefined);
        });
      });
    }
    return result.rooms;
  }, [signedIn, applyRooms, captureAccount, isCapturedAccountCurrent, roomRemovalTracker]);

  // A socket message or a notification tap can name a room this
  // phone has not loaded yet (joined or created on another device).
  // Refresh the room list so it appears, throttled so a burst of
  // messages in that room is one fetch, not one per message.
  const unknownRoomRefreshAtRef = useRef(0);
  const refreshForUnknownRoom = useCallback(() => {
    const now = Date.now();
    if (now - unknownRoomRefreshAtRef.current < 5000) return;
    unknownRoomRefreshAtRef.current = now;
    void refreshRooms().catch(() => undefined);
  }, [refreshRooms]);

  const openRoom = useCallback(async (room: ChatRoom) => {
    const captured = captureAccount();
    roomNavigationIntentRef.current += 1;
    showAiChatRef.current = false;
    setShowAiChat(false);
    setNotificationRoomId(null);
    setExpandedRoomActionsId(null);
    setAiInitialPrompt(undefined);
    setLeavingChat(false);
    flushRoomMessageCache();
    // Send the previous room's pending read mark now, before its
    // timer or in-memory mark is replaced by the new room.
    flushPendingRead();
    resetSwipeScrollLock();
    scrollToIndexRetryRef.current = 0;
    // Each new opening token invalidates the previous composer timer,
    // including a same-chat reopen. Clear presence before replacing it
    // so a stale timer cannot leave ghost typing active.
    stopTypingRef.current();
    if (activeRoomRef.current) draftsByRoomRef.current.set(activeRoomRef.current, draftRef.current);
    // A voice recording or preview belongs to the previous room.
    // Switching rooms cancels it instead of sending it to the new
    // room or showing the recording presence there.
    if (activeRoomRef.current !== room.id) cancelVoiceSession();
    const token = ++openRoomTokenRef.current;
    const openingPage = { token, request: 0, applied: 0, error: '' };
    openingPageRef.current = openingPage;
    resetChatViewport();
    // Room switch clears the old room rows at once. Keeping them
    // painted the previous room under the new header, and the
    // debounced cache save then wrote room A messages under
    // room B. Reopening the same room keeps its rows for the
    // instant paint.
    if ((activeRoomRef.current && activeRoomRef.current !== room.id)
      || messagesRef.current.some(message => message.roomId && message.roomId !== room.id)) {
      messagesRef.current = [];
      setMessages([]);
    }
    activeRoomRef.current = room.id;
    warmCacheOpeningRef.current = null;
    // Hide app tab chrome in the same tap commit as entering the room.
    if (screenFocusedRef.current && isCapturedAccountCurrent(captured)) {
      setChatImmersive(true);
      setChatFullBleed(true);
    }
    // The first frame must already know that cache/history is loading.
    setLoading(true);
    setUpdating(false);
    setActiveRoomId(room.id);
    if (room.secret) {
      // Secret room return cancels the grace.
      clearSecretHideTimer();
    } else if (secretRevealedRef.current) {
      // Leaving the secret list, or a secret room, into a normal
      // room starts the ten minute grace and lands back on the
      // normal list after. Later normal room moves never renew it
      // because the revealed list is already hidden by then and a
      // running timer is kept as is.
      setSecretRevealed(false);
      scheduleSecretHide();
    }
    setDraft(draftsByRoomRef.current.get(room.id) ?? '');
    const pendingVoice = pendingVoiceDraftRef.current.get(JSON.stringify([captured.accountId, room.id]));
    if (pendingVoice) {
      if (isQueueEntryTerminal(pendingVoice.entry) && !isQueueEntryDropped(pendingVoice.entry) && !isQueueEntryCancelled(pendingVoice.entry)) {
        pendingVoiceDraftRef.current.delete(JSON.stringify([captured.accountId, room.id]));
        pendingVoice.unregister?.();
        void deleteVoiceFile(pendingVoice.preview.uri);
        if (voicePreviewRef.current === pendingVoice.preview) setVoicePreviewBoth(null);
      } else setVoicePreviewBoth(pendingVoice.preview);
    }
    setHeavyDisplayLimit(25);
    setHeavyAnchorKey(null);
    setReplyTo(null);
    setEditing(null);
    setPinnedIds(room.pinnedMessageIds ?? []);
    setHasMore(false);
    historyGapsRef.current = null;
    setSearchResults(null);
    setShowRoomSearch(false);
    setShowAttach(false);
    setShowEmoji(false);
    setStickerMode(false);
    setActionFor(null);
    setReactionFor(null);
    setReactionBurst(null);
    // The viewer and album draft belong to the previous room. Leaving
    // them open let a reply or save target the new room with the old
    // room photo, and a notification tap could switch rooms under them.
    fullImageRequestRef.current += 1;
    fullImageSaveMessageRef.current?.controller.abort();
    fullImageSaveMessageRef.current = null;
    setFullImageReplySending(false);
    setFullImageSaveState('idle');
    setFullImage(null);
    setFullVideo(null);
    setAlbumDraft(null);
    // A notification can open another chat while contact details are
    // still open. Close the previous participant's photo and handoff.
    profileHandoffRef.current = null;
    videoSaveHandoffRef.current = null;
    setShowMembers(false);
    setPfpView(null);
    setExpandedStacks(new Set());
    setHighlightId(null);
    setRoomSearch('');
    setError('');
    setFreshIds(new Set());
    // Unread chats open at the first unread message, not the bottom.
    viewedIdsRef.current = new Set();
    lastMarkedReadRef.current = room.lastReadAt ?? 0;
    lastMarkedReadSeqRef.current = room.lastReadSeq;
    positionedKeyRef.current = '';
    clearOpeningWork();
    clearUnreadHighlightTimer();
    openingWatchRef.current = null;
    openingVisibleRef.current = null;
    chatCoveredRef.current = true;
    revealedOpeningRef.current = null;
    setRevealedOpeningToken(null);
    listLayoutHeightRef.current = 0;
    listContentHeightRef.current = 0;
    listOffsetYRef.current = 0;
    lastViewableRef.current = null;
    atBottomRef.current = true;
    trulyAtEndRef.current = false;
    setChatAtBottom(true);
    setNewBelowCount(0);
    newBelowIdsRef.current = new Set();
    noAnchorUnreadRoomRef.current = null;
    setUnreadDividerVisible(false);
    const pinSeqAtOpen = pinSeqRef.current;
    const pinPageAtOpen = capturePinPage(room.id);
    const openingAnchor = room.unread > 0
      ? deriveUnreadAnchor([], meRef.current, room.lastReadAt ?? 0, { firstUnreadId: room.firstUnreadId, firstUnreadAt: room.firstUnreadAt, firstUnreadSeq: room.firstUnreadSeq, count: room.unread, lastReadSeq: room.lastReadSeq })
      : null;
    anchorRef.current = openingAnchor ? { ...openingAnchor, roomId: room.id } : null;
    setUnreadAnchor(anchorRef.current);
    setUnreadRemaining(openingAnchor?.count ?? 0);
    setUnreadHighlight(new Set());
    setMusic(null);
    setMusicExpanded(false);
    musicRef.current = null;
    if (!isHeavyRoom(room)) {
      // Music state and media library priming wait behind the chat shell
      // and first message frame. The token drops them on a room switch.
      runAfterInteractions(() => {
        if (openRoomTokenRef.current !== token || !isCapturedAccountCurrent(captured)) return;
        roomMusicState(room.id).then(next => { if (openRoomTokenRef.current === token && isCapturedAccountCurrent(captured)) applyMusic(next); }).catch(() => undefined);
        void primeRoomMediaCacheFromLibrary(room.id, () => openRoomTokenRef.current === token
          && isCapturedAccountCurrent(captured) && activeRoomRef.current === room.id
          && screenFocusedRef.current && AppState.currentState === 'active').catch(() => undefined);
      });
    }
    // Cached messages show instantly. Fresh messages refresh behind.
    const queuedHere = () => queueRef.current
      .filter(entry => entry.roomId === room.id)
      .map(entry => queuedToMessage(entry));
    let cachedMessages: RoomMessage[] = [];
    const cached = captured.accountId ? await loadCachedRoomMessages(captured.accountId, room.id).catch(() => null) : null;
    if (openRoomTokenRef.current !== token || !isCapturedAccountCurrent(captured)) return;
    // A reconnect can finish while AsyncStorage is still loading.
    // Its authoritative page already owns the list and metadata.
    if (openingPage.applied > 0) { setLoading(false); setUpdating(false); return; }
    if (cached) cachedMessages = safeHistoryPage(room.id, cached.messages);
    if (cached && cachedMessages.length) {
      warmCacheOpeningRef.current = token;
      // Cached content can mount with the same state update instead of
      // waiting an extra scheduled frame. The position gate stays active.
      setChatListReadyRoomId(room.id);
      setMessages(current => mergeOpeningRoomCache(cachedMessages, current, queuedHere(), room.id));
      if (anchorRef.current?.roomId === room.id) {
        anchorRef.current = { ...recomputeUnreadUnloaded(anchorRef.current, cachedMessages, meRef.current), roomId: room.id };
        setUnreadAnchor(anchorRef.current);
      } else if (room.unread > 0) {
        // Old room summaries may lack firstUnreadId. A complete local
        // unread range can still position immediately; otherwise wait
        // for the fresh summary or the bounded offline fallback.
        const candidate = deriveUnreadAnchor(cachedMessages, meRef.current, room.lastReadAt ?? 0, {
          count: room.unread, lastReadSeq: room.lastReadSeq,
        });
        if (candidate) {
          const localAnchor = recomputeUnreadUnloaded(candidate, cachedMessages, meRef.current);
          if (!localAnchor.unloadedCount) {
            anchorRef.current = { ...localAnchor, roomId: room.id };
            setUnreadAnchor(anchorRef.current);
            setUnreadRemaining(localAnchor.count);
          }
        }
      }
      setHasMore(cached.hasMore);
      applyPinPage(pinPageAtOpen, cached.pinnedMessageIds ?? room.pinnedMessageIds ?? []);
      setLoading(false);
      setUpdating(true);
    } else {
      setMessages(current => mergeOpeningRoomCache([], current, queuedHere(), room.id));
      setLoading(true);
      setUpdating(false);
    }
    const atFetchStart = mergeOpeningRoomCache(cachedMessages, messagesRef.current, queuedHere(), room.id);
    const request = ++openingPage.request;
    const writeFence = captureRoomCacheWriteFence(captured.accountId, room.id);
    const removalRevision = roomRemovalTracker.revision();
    try {
      const result = await roomMessages(room.id, undefined, undefined, ROOM_CACHE_FIRST_PAGE);
      if (openRoomTokenRef.current !== token || !isCapturedAccountCurrent(captured) || request < openingPage.applied) return;
      openingPage.applied = request;
      const incoming = safeHistoryPage(room.id, result.messages);
      if (roomRemovalTracker.hasHidden()) for (const message of incoming) {
        if (!message.deleted) roomRemovalTracker.confirmVisible(room.id, message.id, removalRevision);
      }
      // An edit/hide during this fetch must also fence cached rows.
      const safeCachedMessages = safeHistoryPage(room.id, cachedMessages);
      const merged = mergeCachedWithFresh(safeCachedMessages, incoming, queuedHere(), { freshComplete: !result.hasMore });
      // A fresh page disjoint from the cached segment splits
      // the list. Record the gap so neither this direct save
      // nor the debounced save caches the split list as if it
      // were contiguous history.
      const openGaps = recordHistoryGaps(room.id, safeCachedMessages, incoming, {
        hasMoreBefore: result.hasMore, hasMoreAfter: false,
      });
      // Fresh rows validate the cache. A live row the server
      // still returns was restored, so its tombstone goes and
      // the cache can hold it again. Deleted placeholders keep
      // their tombstone and stay out of the instant cache.
      if (captured.accountId) {
        const liveIds = incoming.filter(item => !item.deleted).map(item => item.id);
        if (liveIds.length) void clearRoomTombstones(captured.accountId, room.id, liveIds);
      }
      setFreshIds(new Set(cachedMessages.length ? merged.freshIds : []));
      setTimeout(() => { if (openRoomTokenRef.current === token && isCapturedAccountCurrent(captured)) setFreshIds(new Set()); }, 700);
      setMessages(current => {
        // Socket updates that landed while this fetch was in flight
        // are newer than its snapshot and must not be overwritten.
        const withFreshness = mergeFetchedMessages(current, merged.messages, atFetchStart, { freshComplete: !result.hasMore });
        return withReceiptState(current, withFreshness);
      });
      setHasMore(result.hasMore);
      if (pinSeqRef.current === pinSeqAtOpen) applyPinPage(pinPageAtOpen, result.pinnedMessageIds ?? room.pinnedMessageIds ?? []);
      if (captured.accountId && isCapturedAccountCurrent(captured)) {
        const tail = contiguousTailAfterGaps(merged.messages, openGaps);
        if (!tail.gapActive
          || tail.messages.some(item => !item.queued && !item.id.startsWith('local-'))) {
          void saveCachedRoomMessages(
            captured.accountId, room.id, tail.messages,
            tail.gapActive ? true : result.hasMore,
            result.pinnedMessageIds ?? [],
            { writeFence, verifiedMembership: true },
          );
        }
      }
      // Fresh unread info wins. Nothing is marked read on open. Only
      // messages the user actually views clear the badge.
      if (typeof result.lastReadSeq === 'number') {
        lastMarkedReadSeqRef.current = Math.max(lastMarkedReadSeqRef.current ?? 0, result.lastReadSeq);
      }
      const freshAnchor = deriveUnreadAnchor(merged.messages, meRef.current, result.lastReadAt ?? room.lastReadAt ?? 0, {
        firstUnreadId: result.firstUnreadId, firstUnreadAt: result.firstUnreadAt, firstUnreadSeq: result.firstUnreadSeq, count: result.unread ?? room.unread, lastReadSeq: result.lastReadSeq ?? room.lastReadSeq,
      });
      const freshUnreadIds = freshAnchor ? unreadMessageIds(merged.messages, meRef.current, freshAnchor) : [];
      anchorRef.current = freshAnchor
        ? { ...recomputeUnreadUnloaded(freshAnchor, merged.messages, meRef.current), roomId: room.id }
        : null;
      setUnreadAnchor(anchorRef.current);
      setUnreadRemaining(anchorRef.current
        ? countNotViewed(freshUnreadIds, viewedIdsRef.current) + (anchorRef.current.unloadedCount ?? 0)
        : 0);
      // A fresh-page summary can arrive after cached content was
      // revealed and socket arrivals were tracked. Preserve those IDs.
      setNewBelowCount(newBelowIdsRef.current.size);
      if (freshAnchor) {
        // A late server summary cannot override the measured position of
        // a chat already revealed to the user.
        if (revealedOpeningRef.current !== token) {
          atBottomRef.current = true;
          trulyAtEndRef.current = false;
        }
        setUnreadHighlight(new Set(freshUnreadIds));
        if (unreadHighlightTimerRef.current !== null) clearTimeout(unreadHighlightTimerRef.current);
        unreadHighlightTimerRef.current = setTimeout(() => {
          unreadHighlightTimerRef.current = null;
          if (openRoomTokenRef.current === token && isCapturedAccountCurrent(captured)) setUnreadHighlight(new Set());
        }, 3200);
      }
    } catch (e) {
      // Offline with cache keeps the chat readable. No error wall.
      if (openRoomTokenRef.current === token && isCapturedAccountCurrent(captured) && !cachedMessages.length && openingPage.applied === 0) {
        openingPage.error = e instanceof Error ? e.message : 'Could not open the chat.';
        setError(openingPage.error);
      }
    } finally {
      if (openRoomTokenRef.current === token && isCapturedAccountCurrent(captured)) { setLoading(false); setUpdating(false); }
    }
  }, [applyMusic, applyRooms, cancelVoiceSession, flushPendingRead, resetSwipeScrollLock, queuedToMessage, captureAccount, isCapturedAccountCurrent, clearSecretHideTimer, scheduleSecretHide, recordHistoryGaps, flushRoomMessageCache, resetChatViewport, clearOpeningWork, clearUnreadHighlightTimer, safeHistoryPage, capturePinPage, applyPinPage, deleteVoiceFile, setVoicePreviewBoth, setAlbumDraft, setNotificationRoomId, setExpandedRoomActionsId, roomRemovalTracker]);
  // Layout effect so old account rooms and messages and music and
  // replies and camera clear before the new account paints.
  useLayoutEffect(() => {
    const previous = accountRef.current;
    if (previous && previous !== accountId) {
      resetChatViewport();
      void clearRoomCache(previous);
      clearChatMediaCache(previous);
      clearRoomThumbCache();
      clearPhotoBubbleCache();
      void clearRoomDownloadsForAccount(previous);
      openRoomTokenRef.current += 1;
      refreshRoomsSeqRef.current += 1;
      fullImageRequestRef.current += 1;
      cameraContextRef.current = null;
      musicExpandFetchRef.current = '';
      roomsRef.current = [];
      meRef.current = '';
      messagesRef.current = [];
      anchorRef.current = null;
      viewedIdsRef.current = new Set();
      lastMarkedReadRef.current = 0;
      lastMarkedReadSeqRef.current = undefined;
      lastViewableRef.current = null;
      pendingRoomMessageCacheRef.current = null;
      if (cacheSaveTimerRef.current) { clearTimeout(cacheSaveTimerRef.current); cacheSaveTimerRef.current = null; }
      pendingReadBatchRef.current.clear();
      if (typingTimer.current) { clearTimeout(typingTimer.current); typingTimer.current = null; }
      typingActiveRef.current = false;
      typingRoomRef.current = null;
      lastTypingSentAtRef.current = 0;
      localUnreadRef.current.clear();
      localRoomFieldRef.current.clear();
      localRoomExistenceRef.current.clear();
      setLibraryRevision(0);
      clearAllQueueEntryRetries();
      landedAlbumRef.current.clear();
      seenSocketMessageRef.current.clear();
      roomRemovalTracker.clear();
      reactionSeqRef.current.clear();
      reactionChainRef.current.clear();
      pinSeqRef.current += 1;
      pinSnapshotRevisionRef.current += 1;
      pinPendingRef.current = 0;
      deferredPinsRef.current = null;
      gameInFlightRef.current.clear();
      setGameBusyIds(new Set());
      draftsByRoomRef.current.clear();
      queueRef.current = [];
      busyRef.current = false;
      // No zero badge write here. The layout reset on account
      // change drops back to unhydrated until the new account poll
      // lands. Writing zero would hydrate it and clear the OS badge.
      setActiveChatRoom(null);
      cancelVoiceSession();
      setRooms([]);
      setMe('');
      setMessages([]);
      setActiveRoomId(null);
      activeRoomRef.current = null;
      setChatListReadyRoomId(null);
      setHeavyDisplayLimit(25);
      setHeavyAnchorKey(null);
      setHasMore(false);
      setDraft('');
      setSearch('');
      setRoomSearch('');
      setSearchResults(null);
      setShowRoomSearch(false);
      setLoading(false);
      setUpdating(false);
      setFreshIds(new Set());
      setUnreadAnchor(null);
      setUnreadHighlight(new Set());
      setNewBelowCount(0);
      newBelowIdsRef.current = new Set();
      setUnreadRemaining(0);
      setUnreadDividerVisible(false);
      setBusy(false);
      setError('');
      setLive(false);
      setTypersByRoom({});
      setVoiceRecorders({});
      setReplyTo(null);
      setEditing(null);
      setActionFor(null);
      setReactionFor(null);
      setReactionBurst(null);
      setShowEmoji(false);
      setStickerMode(false);
      setShowAttach(false);
      setAttachMounted(false);
      setAttachPanel('main');
      setGameBusyIds(new Set());
      setShowCreate(false);
      setNotificationRoomId(null);
      notificationBusyRef.current = false;
      setNotificationBusy(false);
      setShowJoin(false);
      setShowMembers(false);
      setPfpView(null);
      discardWallpaperDraft();
      setShowCamera(false);
      setPinnedIds([]);
      setPinCycle(0);
      setWallpaperPhoto(null);
      setLegacyWallpaperState(null);
      setRoomWallpaperState(null);
      setHighlightId(null);
      setToastText('');
      setToastAction(null);
      setQueue([]);
      hideSecretReveal();
      setRoomFilter('all');
      setShowAiChat(false);
      setAiInitialPrompt(undefined);
      setAiPreview(null);
      setExpandedRoomActionsId(null);
      setMusic(null);
      setMusicExpanded(false);
      musicRef.current = null;
      setLeavingChat(false);
      setNewRoomName('');
      setJoinCode('');
      setJoinError('');
      setFullImage(null);
      setFullVideo(null);
      setAlbumDraft(null);
      setActiveAlbumUpload(null);
      uploadProgressOwnerRef.current = null;
      setUploadProgress(null);
      setVideoQueueOpenRoom(null);
      setUploadFailedAlbumIds(new Set());
      videoUploadsRef.current = [];
      setExpandedStacks(new Set());
      setFullImageReply('');
      setFullImageReplySending(false);
      setFullImageReplySent(false);
      fullImageSaveMessageRef.current?.controller.abort();
      fullImageSaveMessageRef.current = null;
      setFullImageSaveState('idle');
      setFullImageSaveError('');
    }
    accountRef.current = accountId;
  }, [accountId, cancelVoiceSession, discardWallpaperDraft, hideSecretReveal, setDraft, setNewBelowCount, resetChatViewport, setFullImageReply, setAlbumDraft, setNotificationRoomId, setExpandedRoomActionsId, setJoinCode, setNewRoomName, setShowCreate, setShowJoin, roomRemovalTracker]);

  useEffect(() => {
    if (!signedIn) return undefined;
    const captured = captureAccount();
    const current = () => isCapturedAccountCurrent(captured);
    return runAfterInteractions(() => {
      if (current()) void updateRoomProfile(n.profile.displayName, ownAvatarRef, current).catch(() => undefined);
    });
  }, [n.profile.displayName, ownAvatarRef, signedIn, accountId, captureAccount, isCapturedAccountCurrent]);

  // Pure unread check for one loaded message. An edit uses it
  // to move the mention badge; a delete or hide uses the
  // wrapper below, which also settles the in room counters.
  const messageUnreadInfo = useCallback((roomId: string, candidate: RoomMessage | null | undefined) => {
    if (!candidate || candidate.deleted || candidate.userId === meRef.current) {
      return { wasUnread: false, mentioned: false };
    }
    if (activeRoomRef.current === roomId && viewedIdsRef.current.has(candidate.id)) {
      return { wasUnread: false, mentioned: false };
    }
    const room = roomsRef.current.find(item => item.id === roomId);
    const anchor = anchorRef.current?.roomId === roomId ? anchorRef.current : null;
    const afterRead = anchor
      ? isAtOrAfterUnreadAnchor(candidate, anchor)
      : typeof candidate.seq === 'number' && typeof room?.lastReadSeq === 'number'
        ? candidate.seq > room.lastReadSeq
        : candidate.createdAt > (room?.lastReadAt ?? 0);
    const wasUnread = Boolean(afterRead && (room?.unread ?? 0) > 0);
    return {
      wasUnread,
      mentioned: Boolean(wasUnread && candidate.mentions?.includes(meRef.current)),
    };
  }, []);

  const removedUnreadInfo = useCallback((roomId: string, candidate: RoomMessage | null | undefined, messageId: string, kind: 'hidden' | 'deleted') => {
    // Both callbacks can read the same pre-render row; the tracker
    // distinguishes reversible hides from final tombstones.
    if (!roomRemovalTracker.remove(roomId, messageId, kind)) return { wasUnread: false, mentioned: false };
    const { wasUnread, mentioned } = messageUnreadInfo(roomId, candidate);
    const anchor = anchorRef.current?.roomId === roomId ? anchorRef.current : null;
    if (candidate && activeRoomRef.current === roomId && newBelowIdsRef.current.delete(candidate.id)) {
      setNewBelowCount(newBelowIdsRef.current.size);
    }
    if (wasUnread && candidate && activeRoomRef.current === roomId) {
      setUnreadRemaining(count => Math.max(0, count - 1));
      if (anchor && anchor.count > 0) {
        anchorRef.current = { ...anchor, count: anchor.count - 1 };
        setUnreadAnchor(anchorRef.current);
      }
    }
    return { wasUnread, mentioned };
  }, [messageUnreadInfo, roomRemovalTracker]);

  const pendingRefreshKeyRef = useRef('');
  const tryOpenPendingRoom = useCallback(() => {
    // Native navigation stamps the entry just before focusing Social.
    // Defer hidden-screen opens to the actual focus lifecycle.
    if (!signedIn || !screenFocusedRef.current) return;
    // Expiry lives in the store peek. A stale tap never opens late.
    const entry = peekPendingChatRoomEntry();
    if (!entry) return;
    if (!pendingChatRoomForAccount(entry, accountId)) {
      // An unstamped cold start hold waits for the bridge to stamp
      // the loaded account. A pending room stamped for another
      // account never opens here and drops at once.
      if (entry.accountId) consumePendingChatRoom();
      return;
    }
    const pending = entry.roomId;
    if (activeRoomRef.current === pending && !showAiChatRef.current) { consumePendingChatRoom(); return; }
    const room = roomsRef.current.find(item => item.id === pending);
    if (room?.secret) {
      // Secret rooms open only from the triple tap reveal in Social.
      // A local secret mark refuses the tap at once. Cache can
      // refuse but cache can never approve an open.
      consumePendingChatRoom();
      return;
    }
    // Only a fresh server list may approve this open. The loaded
    // list can be cache from before the room turned secret on
    // another device. A fresh list with no such room means it
    // was deleted or left so the entry drops. A failed refresh
    // keeps the entry for a later retry.
    const refreshKey = `${pending}:${entry.setAt}`;
    if (pendingRefreshKeyRef.current === refreshKey) return;
    pendingRefreshKeyRef.current = refreshKey;
    const seqBefore = refreshRoomsSeqRef.current;
    const navigationAtStart = roomNavigationIntentRef.current;
    const openingAtStart = openRoomTokenRef.current;
    void refreshRooms().then(freshRooms => {
      if (pendingRefreshKeyRef.current === refreshKey) pendingRefreshKeyRef.current = '';
      // Recheck the exact entry and the account now signed in. An
      // account switch during the refresh or a newer tap replacing
      // this entry must never open the room under the new account
      // from the stale completion.
      const currentEntry = peekPendingChatRoomEntry();
      if (!currentEntry || currentEntry.roomId !== pending || currentEntry.setAt !== entry.setAt) return;
      if (!pendingChatRoomForAccount(currentEntry, generationAccountRef.current)) {
        if (currentEntry.accountId) consumePendingChatRoom();
        return;
      }
      if (roomNavigationIntentRef.current !== navigationAtStart || openRoomTokenRef.current !== openingAtStart) {
        consumePendingChatRoom();
        return;
      }
      if (!screenFocusedRef.current) return;
      if (!freshRooms) {
        // A refresh overtaken by a newer one never became
        // current. Retry through the same guard. A list for
        // another account waits for a later trigger instead.
        if (refreshRoomsSeqRef.current !== seqBefore + 1) {
          tryOpenPendingRoomRef.current();
        }
        return;
      }
      const freshRoom = freshRooms.find(item => item.id === pending);
      const localRoom = roomsRef.current.find(item => item.id === pending);
      consumePendingChatRoom();
      if (freshRoom && !freshRoom.secret && !localRoom?.secret) void openRoom(freshRoom);
    }).catch(() => {
      if (pendingRefreshKeyRef.current === refreshKey) pendingRefreshKeyRef.current = '';
    });
  }, [signedIn, accountId, openRoom, refreshRooms]);
  const tryOpenPendingRoomRef = useRef(tryOpenPendingRoom);
  tryOpenPendingRoomRef.current = tryOpenPendingRoom;

  useEffect(() => {
    tryOpenPendingRoom();
  }, [tryOpenPendingRoom, rooms, screenFocused]);

  // A tap while Social is already focused opens at once. Setting
  // the pending room notifies this listener synchronously, with no
  // wait for the next focus, foreground or room list refresh. A
  // secret tap clears pending and opens Home, so it lands here as
  // an empty entry and does nothing.
  useEffect(() => subscribePendingChatRoom(() => {
    tryOpenPendingRoomRef.current();
  }), []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      // Only background hides and resets, closing an open secret
      // chat to the normal list. Inactive is a banner, call screen
      // or app switcher peek over the app and never hides.
      if (state === 'background') { stopTypingRef.current(); flushRoomMessageCache(); }
      if (state === 'background' && !isSystemPickerActive()) hideSecretReveal();
      // Normal rooms stay open, but a foreground-only microphone
      // must not silently pause and resume after backgrounding.
      if (state === 'background' && activeRoomRef.current && !isSystemPickerActive()
        && (recordingRef.current || voiceStartingRef.current !== null) && !voicePreviewRef.current) cancelVoiceSession();
      // No debounced rooms change stays behind on background,
      // where the app may be killed before the timer lands.
      if (state === 'background' && generationAccountRef.current) {
        void flushCachedRooms(generationAccountRef.current);
      }
      if (state === 'active') tryOpenPendingRoom();
    });
    return () => sub.remove();
  }, [cancelVoiceSession, flushRoomMessageCache, hideSecretReveal, tryOpenPendingRoom]);

  useFocusEffect(useCallback(() => {
    if (!signedIn) return;
    const captured = captureAccount();
    let focusAlive = true;
    const focusCurrent = () => focusAlive && isCapturedAccountCurrent(captured);
    let initialListSettled = false;
    let initialListSucceeded = false;
    let hasBeenLive = false;
    let initialReadySequence = 0;
    let initialListError: string | null = null;
    let initialRecoveryRequested = false;
    let reconnectSequence = 0;
    let successfulReconnectSequence = 0;
    let cancelReconnectRefresh: (() => void) | undefined;
    // Back on the secret list or in the open secret chat inside
    // the grace: the leave is undone, so the timer stops. Back on
    // the normal list keeps the original expiry running. AI
    // Coach keeps secretRevealed set while it covers the list,
    // so a tab return into Coach must not cancel the grace the
    // Coach open started: only the secret list itself showing,
    // or an open secret room, cancels it.
    if (!showAiChatRef.current && (secretListShowingRef.current || secretActiveRoomRef.current)) clearSecretHideTimer();
    setActiveChatRoom(showAiChatRef.current ? null : activeRoomRef.current, !showAiChatRef.current && secretActiveRoomRef.current);
    setChatImmersive(!!activeRoomRef.current || showAiChatRef.current);
    setChatFullBleed(!!activeRoomRef.current || showAiChatRef.current);
    tryOpenPendingRoom();
    if (accountRef.current && !roomsRef.current.length && freshRoomListGenerationRef.current !== captured.generation) {
      setLoading(true);
      void loadCachedRooms(captured.accountId).then(cached => {
        if (!focusCurrent() || freshRoomListGenerationRef.current === captured.generation) return;
        if (cached?.me && cached.me !== captured.accountId) return;
        if (cached?.rooms.length && !roomsRef.current.length) {
          applyRooms(cached.rooms, cached.me, { captured, fieldRevision: 'none' });
          setLoading(false);
        }
      }).catch(() => undefined);
    }
    // Tab switch paints the cached Social list first. Profile sync,
    // notification registration and the rooms refresh run behind it.
    // A cold start with no rooms still loads right away.
    const recoverInitialList = () => {
      if (initialRecoveryRequested || !focusCurrent() || !initialReadySequence || reconnectSequence !== initialReadySequence) return;
      initialRecoveryRequested = true;
      const guard = () => focusCurrent() && reconnectSequence === initialReadySequence;
      void refreshRooms(guard).then(result => {
        if (result !== null && guard() && initialListError) {
          setError(current => current === initialListError ? '' : current);
        }
      }).catch(() => undefined);
    };
    const loadRooms = () => {
      if (!focusCurrent()) return Promise.resolve();
      return refreshRooms(focusCurrent)
        .then(result => { initialListSucceeded = result !== null; })
        .catch(e => {
          if (focusCurrent() && successfulReconnectSequence === 0) {
            initialListError = e instanceof Error ? e.message : 'Could not load chats.';
            setError(initialListError);
          }
        })
        .finally(() => {
          initialListSettled = true;
          if (focusCurrent()) {
            setLoading(false);
            if (!initialListSucceeded && hasBeenLive) recoverInitialList();
          }
        });
    };
    const syncCurrentProfile = () => {
      if (!focusCurrent()) return;
      const { name, avatar } = currentRoomProfileRef.current;
      void updateRoomProfile(name, avatar, focusCurrent).catch(() => undefined);
    };
    const cancelDeferredFocus = roomsRef.current.length
      ? runAfterInteractions(() => {
          if (!focusCurrent()) return;
          syncCurrentProfile();
          void registerChatNotifications().catch(() => undefined);
          void loadRooms();
        })
      : (() => {
          syncCurrentProfile();
          void registerChatNotifications().catch(() => undefined);
          void loadRooms();
          return () => undefined;
        })();
    const socket = connectRoomSocket(event => {
      if (!focusAlive || !isCapturedAccountCurrent(captured)) return;
      if (event.type === 'message' || event.type === 'message_update') {
        const removed = searchDeletedIds(event.roomId);
        if (!event.message.deleted && removed?.has(event.message.id)) return;
        const clean = scrubRoomReplyQuote(event.message, removed);
        if (clean !== event.message) event = { ...event, message: clean };
      }
      if (event.type === 'message') {
        // Refreshing a loaded library tab resets its pagination. A plain
        // text arrival cannot add an item to Media, Documents or Links.
        // Do retain server-provided previews and explicit http(s) links.
        if (activeRoomRef.current === event.roomId && mayAffectRoomLibrary(event.message)) setLibraryRevision(value => value + 1);
        const seenKey = `${event.roomId}:${event.message.id}`;
        const duplicateSocket = seenSocketMessageRef.current.has(seenKey);
        seenSocketMessageRef.current.add(seenKey);
        while (seenSocketMessageRef.current.size > 600) {
          const oldest = seenSocketMessageRef.current.values().next().value;
          if (oldest === undefined) break;
          seenSocketMessageRef.current.delete(oldest);
        }
        const knownRoom = roomsRef.current.find(room => room.id === event.roomId);
        const staleSocket = staleRoomCreation(knownRoom?.lastMessage, event.message);
        socketRef.current?.sendDelivered(event.roomId, event.message.createdAt, event.message.seq);
        if (activeRoomRef.current !== event.roomId && !knownRoom) {
          refreshForUnknownRoom();
        }
        if (!duplicateSocket && !staleSocket && !event.message.deleted && !isHeavyRoom(knownRoom)) primeRoomMediaCache(event.roomId, [event.message], { media: false });
        if (activeRoomRef.current === event.roomId) {
          const messagesBeforeArrival = messagesRef.current;
          setMessages(current => {
            const existingIndex = current.findIndex(item => item.id === event.message.id);
            if (existingIndex >= 0 && !current[existingIndex]!.queued) {
              const existing = current[existingIndex]!;
              // A creation frame can arrive after history/HTTP already
              // exposed a newer copy. It is not a mutation, even on the
              // first socket delivery for this ID. Only advance receipts
              // on a confirmed row; message_update owns subsequent changes.
              let mergedMessage = mergeRoomMessageReceiptState(event.message, existing);
              // Older caches may lack stable server identifiers. Backfill
              // those for paging/dedupe, but never refill mutable content.
              if ((!existing.seq && event.message.seq) || (!existing.clientMessageId && event.message.clientMessageId)) {
                mergedMessage = { ...mergedMessage, seq: existing.seq || event.message.seq,
                  clientMessageId: existing.clientMessageId || event.message.clientMessageId };
              }
              if (mergedMessage === existing) return current;
              const next = [...current];
              next[existingIndex] = mergedMessage;
              return next;
            }
            const localIndex = existingIndex >= 0 ? existingIndex : event.message.clientMessageId
              ? current.findIndex(item => item.queued
                && item.clientMessageId === event.message.clientMessageId
                && item.userId === event.message.userId)
              : -1;
            if (localIndex >= 0) {
              const local = current[localIndex]!;
              const confirmed = mergeRoomMessageReceiptState(local, event.message);
              const next = [...current];
              next[localIndex] = confirmed;
              // Own socket acknowledgements commonly beat HTTP. Apply the
              // same tap-order rules whichever arrives first.
              return typeof confirmed.queueSeq === 'number' ? resortQueuedBubbles(next) : next;
            }
            // Distinct server IDs are distinct events, even when the same
            // person changes two photo wallpapers with identical log text.
            return insertMessageInOrder(current, event.message);
          });
          // A new message at the bottom is seen at once, unless
          // a sheet, viewer, panel, search or another tab covers
          // the chat, the arrival is an album photo hidden
          // behind the +N overlay, or it joined an album row or
          // system stack that is not actually viewable. Those
          // stay unread and join the new messages pill instead,
          // even at the bottom. A seen arrival joins
          // the viewed set and the gated walk queues the read
          // mark, so an unseen hole above it, hidden album
          // photos included, is never cleared on the server by
          // marking the newest message read.
          const anchor = anchorRef.current?.roomId === event.roomId ? anchorRef.current : null;
          const arrivalShown = true; // Album bubble seen counts the whole album, hidden tiles included.
          // Album and system arrivals join an existing grouped
          // row wherever it sits. At the bottom alone never
          // proved that row was seen: an album or stack above
          // the viewport cleared unread nobody saw, and a stack
          // already viewable never refired viewability for its
          // new message. Seen needs the actual viewable row, or
          // that row last at the bottom where it follows in.
          const arrivalAlbumIdentity = mediaBatchIdentity(event.message) ?? (event.message.kind === 'image'
            && event.message.albumId && (event.message.albumCount ?? 0) > 1
            ? albumIdentity(event.message)
            : null);
          const previousMessage = messagesRef.current[messagesRef.current.length - 1];
          const joinsAlbumRow = !!arrivalAlbumIdentity && messagesRef.current.some(
            message => (mediaBatchIdentity(message) ?? albumIdentity(message)) === arrivalAlbumIdentity,
          );
          const joinsSystemStack = event.message.kind === 'system'
            && previousMessage?.kind === 'system';
          const viewableItems = (joinsAlbumRow || joinsSystemStack) && lastViewableRef.current?.roomId === event.roomId
            ? lastViewableRef.current.info.viewableItems
            : [];
          const lastDisplayItem = displayItemsRef.current[displayItemsRef.current.length - 1];
          const arrivalRowViewable = joinsAlbumRow
            ? viewableItems.some(({ item }) => item.kind === 'album'
                && (mediaBatchIdentity(item.message) ?? albumIdentity(item.message)) === arrivalAlbumIdentity)
              || (trulyAtEndRef.current && !chatDraggingRef.current && lastDisplayItem?.kind === 'album'
                && (mediaBatchIdentity(lastDisplayItem.message) ?? albumIdentity(lastDisplayItem.message)) === arrivalAlbumIdentity)
            : joinsSystemStack
              ? viewableItems.some(({ item }) => item.kind === 'stack'
                  && item.messages.some(message => message.id === previousMessage?.id))
                || (trulyAtEndRef.current && !chatDraggingRef.current && lastDisplayItem?.kind === 'stack'
                  && lastDisplayItem.messages.some(message => message.id === previousMessage?.id))
              : false;
          const seenAtBottom = !duplicateSocket && !staleSocket
            && arrivalActuallySeen({
              grouped: joinsAlbumRow || joinsSystemStack,
              rowViewable: arrivalRowViewable,
              tileShown: arrivalShown,
              atBottom: trulyAtEndRef.current && !chatDraggingRef.current,
              covered: chatCoveredRef.current,
              appActive: AppState.currentState === 'active',
            });
          // Own and deleted arrivals never mark read. A system
          // arrival in an actually viewable stack does: the row
          // viewability does not refire for the joined message,
          // so excluding it left the unread and pill stuck.
          const countableSeen = seenAtBottom
            && event.message.userId !== meRef.current
            && !event.message.deleted;
          // Only a seen arrival can clear room unread. Off-bottom, covered and
          // duplicate deliveries never need an O(history) read-hole walk.
          let hasUnviewedHole = false;
          if (seenAtBottom) {
            const anchorIds = anchor ? unreadMessageIds(messagesRef.current, meRef.current, anchor) : [];
            const hole = anchor
              ? countNotViewed(anchorIds, viewedIdsRef.current)
                + (anchor.unloadedCount ?? Math.max(0, anchor.count - anchorIds.length))
              : 0;
            hasUnviewedHole = hole > 0 || messagesRef.current.some(message => (
              message.id !== event.message.id
              && !viewedIdsRef.current.has(message.id)
              && isUnreadMessage(message, meRef.current, lastMarkedReadRef.current, lastMarkedReadSeqRef.current)
            ));
          }
          // Badges are incremented only for a new, unseen, non-deleted peer
          // message. Check both identities in one pass on the pre-insert snapshot.
          const isNewArrival = !countableSeen && !duplicateSocket && !staleSocket
            && !event.message.deleted && event.message.userId !== meRef.current
            && !messagesBeforeArrival.some(item => item.id === event.message.id || (
              event.message.clientMessageId && item.queued
              && item.clientMessageId === event.message.clientMessageId
              && item.userId === event.message.userId
            ));
          if (isNewArrival && shouldCountNewBelow({
            atBottom: atBottomRef.current,
            appActive: AppState.currentState === 'active',
            searchOpen: showRoomSearchRef.current,
            own: event.message.userId === meRef.current,
            deleted: event.message.deleted,
            duplicate: duplicateSocket,
            stale: staleSocket,
            covered: chatCoveredRef.current,
            unseenArrival: !seenAtBottom,
          })) {
            newBelowIdsRef.current.add(event.message.id);
            setNewBelowCount(newBelowIdsRef.current.size);
          }
          if (isNewArrival) {
            if (!anchor) noAnchorUnreadRoomRef.current = event.roomId;
            setUnreadRemaining(count => count + 1);
          }
          if (!duplicateSocket && !staleSocket) {
            applyRooms(
              applyMessageToRooms(
                roomsRef.current,
                event.message,
                meRef.current,
                seenAtBottom && !hasUnviewedHole ? activeRoomRef.current : null,
              ),
              undefined,
              { unread: 'local' },
            );
          }
          if (countableSeen) {
            viewedIdsRef.current.add(event.message.id);
            if (hasUnviewedHole && !anchor) noAnchorUnreadRoomRef.current = event.roomId;
            const mergedMessages = messagesRef.current.some(message => message.id === event.message.id)
              ? messagesRef.current
              : insertMessageInOrder(messagesRef.current, event.message);
            applyViewedChangeRef.current(event.roomId, mergedMessages);
          }
        } else if (!duplicateSocket && !staleSocket) {
          applyRooms(
            applyMessageToRooms(roomsRef.current, event.message, meRef.current, null),
            undefined,
            { unread: 'local' },
          );
        }
      }
      if (event.type === 'message_update') {
        const roomBefore = roomsRef.current.find(room => room.id === event.roomId);
        const previous = activeRoomRef.current === event.roomId
          ? messagesRef.current.find(item => item.id === event.message.id)
          : roomBefore?.lastMessage?.id === event.message.id ? roomBefore.lastMessage : undefined;
        const staleUpdate = isStaleRoomMessageUpdate(previous, event.message)
          || (roomBefore?.lastMessage?.id === event.message.id && isStaleRoomMessageUpdate(roomBefore.lastMessage, event.message));
        if (!staleUpdate) {
          if (activeRoomRef.current === event.roomId && event.message.editedAt && !event.message.deleted) {
            const token = openRoomTokenRef.current;
            if (searchEditedRef.current?.roomId !== event.roomId || searchEditedRef.current.token !== token) {
              searchEditedRef.current = { roomId: event.roomId, token, messages: new Map() };
            }
            const previous = searchEditedRef.current.messages.get(event.message.id);
            if (!previous || (event.message.editedAt ?? 0) >= (previous.editedAt ?? 0)) {
              searchEditedRef.current.messages.set(event.message.id, event.message);
            }
            setSearchResults(current => current?.roomId === event.roomId
              ? { ...current, messages: filterDeletedChatSearchRows(current.messages, searchAuthoritativeRows(event.roomId, messagesRef.current), event.roomId, searchDeletedIds(event.roomId), current.query) }
              : current);
          }
          if (event.message.deleted) {
            removeCachedRoomMedia(event.roomId, event.message);
            handleDeletedMessage(event.roomId, event.message.id, event.message);
          }
          if (activeRoomRef.current === event.roomId && (!previous || mayAffectRoomLibrary(previous) || mayAffectRoomLibrary(event.message))) {
            setLibraryRevision(value => value + 1);
          }
          const firstDelete = Boolean(event.message.deleted && !roomRemovalTracker.hasDeleted(event.roomId, event.message.id));
          // A delete settles the in room counters. An edit only
          // moves the mention badge, so it reads the pure check
          // and never touches the new below or anchor counters.
          const removed = event.message.deleted
            ? removedUnreadInfo(event.roomId, previous ?? null, event.message.id, 'deleted')
            : messageUnreadInfo(event.roomId, previous ?? null);
          applyRooms(
            applyMessageUpdateToRooms(roomsRef.current, event.message, { me: meRef.current, message: previous ?? null, ...removed }),
            undefined,
            { unread: 'local' },
          );
          if (firstDelete && (!previous || roomBefore?.lastMessage?.id === event.message.id)) {
            refreshForUnknownRoom();
          }
          // An edit for a message this phone never loaded can add
          // or remove my mention unseen. The exact badge comes
          // from a throttled room refresh instead of a guess.
          if (!previous && !event.message.deleted && event.message.editedAt) {
            refreshForUnknownRoom();
          }
        }
        if (activeRoomRef.current === event.roomId) {
          setMessages(current => {
            const index = current.findIndex(item => item.id === event.message.id);
            const local = current[index];
            // React can have already queued a newer row without committing
            // messagesRef yet. Preserve newer content even in that update.
            if (staleUpdate || isStaleRoomMessageUpdate(local, event.message)) {
              if (!local) return current;
              const withReceipt = mergeRoomMessageReceiptState(event.message, local);
              if (withReceipt === local) return current;
              const next = [...current];
              next[index] = withReceipt;
              return next;
            }
            // A deleted album photo refreshes its siblings to the
            // server actual count, canonical and caption, so the
            // grid stops reserving height and overlay for the
            // deleted photo. This runs even when the deleted
            // photo itself was never loaded on this phone.
            const base = event.message.deleted
              ? refreshAlbumCountsAfterRemoval(current, [event.message.id], [event.message])
              : event.message.albumId
                && event.message.albumMyReaction?.userId === meRef.current
                // My reaction changed on another device. Sync
                // the state across loaded siblings so the next
                // toggle reads the truth on a partial page.
                ? applyAlbumActualUpdates(current, [event.message])
                : current;
            if (index < 0) return base;
            const mergedMessage = mergeRoomMessageReceiptState(current[index], event.message);
            if (plainValuesEqual(current[index], mergedMessage) && base === current) return current;
            const next = [...base];
            next[index] = mergedMessage;
            return next;
          });
          if (!staleUpdate && event.reactionBurst && event.reactionBurst.userId !== meRef.current) {
            triggerReactionBurst(event.reactionBurst.emoji);
          }
        }
      }
      if (event.type === 'message_hidden') {
        if (roomRemovalTracker.hasDeleted(event.roomId, event.messageId)) return;
        if (!event.hidden && !roomRemovalTracker.restore(event.roomId, event.messageId)) return;
        if (activeRoomRef.current === event.roomId) setLibraryRevision(value => value + 1);
        if (event.hidden) {
          // Full identity from the event, or the loaded copy
          // on an older server: the bubble entry keyed by
          // sender and client id must go in full.
          const loaded = messagesRef.current.find(item => item.id === event.messageId)
            ?? roomsRef.current.find(room => room.id === event.roomId)?.lastMessage;
          const identity = event.identity
            ?? (loaded && loaded.id === event.messageId ? loaded : undefined);
          if (identity) removeCachedRoomMediaByIdentity(event.roomId, identity);
          else removeCachedRoomMediaById(event.roomId, event.messageId);
          handleDeletedMessage(event.roomId, event.messageId, identity);
        } else if (captured.accountId) {
          searchDeletedIds(event.roomId)?.delete(event.messageId);
          // Undo restore: the tombstone goes so the cache can
          // hold the restored row again.
          void clearRoomTombstones(captured.accountId, event.roomId, [event.messageId]);
        }
        if (activeRoomRef.current === event.roomId) {
          setMessages(current => {
            if (event.hidden) {
              // Album actual state rides on the event, so loaded
              // siblings refresh even when the hidden photo was
              // never loaded here.
              return refreshAlbumCountsAfterRemoval(
                current,
                [event.messageId],
                event.album ? [event.album] : [],
              ).filter(item => item.id !== event.messageId);
            }
            if (!event.message) return current;
            return restoreRoomReplyQuotes(refreshAlbumCountsAfterRestore(
              insertMessageInOrder(current, event.message),
              event.message,
            ), event.message);
          });
          if (event.hidden) {
            pinSnapshotRevisionRef.current += 1;
            setPinnedIds(current => (current.includes(event.messageId)
              ? current.filter(id => id !== event.messageId)
              : current));
          }
        }
        if (event.hidden) {
          const roomBefore = roomsRef.current.find(room => room.id === event.roomId);
          const candidate = activeRoomRef.current === event.roomId
            ? messagesRef.current.find(item => item.id === event.messageId)
            : roomBefore?.lastMessage?.id === event.messageId ? roomBefore.lastMessage : undefined;
          const removed = removedUnreadInfo(event.roomId, candidate ?? null, event.messageId, 'hidden');
          applyRooms(
            applyHiddenToRooms(roomsRef.current, event.roomId, event.messageId, { me: meRef.current, message: candidate ?? null, ...removed }),
            undefined,
            { unread: 'local' },
          );
          if (roomBefore?.lastMessage?.id === event.messageId || !candidate) refreshForUnknownRoom();
        }
      }
      if (event.type === 'message_cleanup') {
        if (activeRoomRef.current === event.roomId) setLibraryRevision(value => value + 1);
        const gone = new Set(event.messageIds);
        const identityById = new Map((event.identities ?? []).map(item => [item.id, item]));
        const loadedById = new Map(activeRoomRef.current === event.roomId ? messagesRef.current.map(item => [item.id, item]) : []);
        // A server retention batch performs one durable privacy fence,
        // not hundreds of serialized storage read/write jobs.
        if (captured.accountId) void recordRoomTombstones(captured.accountId, event.roomId, event.messageIds);
        for (const messageId of event.messageIds) {
          if (roomRemovalTracker.needsRetentionStamp(event.roomId, messageId)) roomRemovalTracker.remove(event.roomId, messageId, 'deleted');
          handleDeletedMessage(event.roomId, messageId, identityById.get(messageId) ?? loadedById.get(messageId), false);
        }
        if (activeRoomRef.current === event.roomId) {
          setMessages(current => scrubRoomReplyQuotes(refreshAlbumCountsAfterRemoval(
            current,
            gone,
            event.albums ?? [],
          ).filter(item => !gone.has(item.id)), gone));
          setSearchResults(current => current?.roomId === event.roomId
            ? { ...current, messages: scrubRoomReplyQuotes(current.messages.filter(item => !gone.has(item.id)), gone) } : current);
          pinSnapshotRevisionRef.current += 1;
          setPinnedIds(current => (current.some(id => gone.has(id))
            ? current.filter(id => !gone.has(id))
            : current));
        }
        refreshForUnknownRoom();
      }
      if (event.type === 'typing') {
        setTypersByRoom(current => applyTypingEvent(current, event));
      }
      if (event.type === 'recording') {
        setVoiceRecorders(current => applyVoiceRecordingEvent(current, event));
      }
      if ((event.type === 'read' || event.type === 'delivered') && activeRoomRef.current === event.roomId) {
        if (event.receipts?.length) {
          setMessages(current => applyRoomReceipts(current, event.receipts!));
        } else if (event.type === 'delivered') {
          setMessages(current => {
            const qualifies = (item: RoomMessage) => !item.queued && !item.delivered && item.userId !== event.userId
              && (typeof event.seq === 'number' && event.seq > 0 && typeof item.seq === 'number'
                ? item.seq <= event.seq
                : item.createdAt <= event.at);
            if (!current.some(qualifies)) return current;
            return current.map(item => (qualifies(item) ? { ...item, delivered: true } : item));
          });
        }
      }
      if (event.type === 'presence') {
        const names = new Map(event.members.map(member => [member.userId, memberDisplayName(member)]));
        const presenceRoom = roomsRef.current.find(room => room.id === event.roomId);
        const lastSenderName = presenceRoom?.lastMessage
          ? names.get(presenceRoom.lastMessage.userId)
          : undefined;
        if (presenceRoom && (!presenceMembersEqual(presenceRoom.members, event.members)
          || presenceRoom.memberCount !== event.members.length
          || (lastSenderName !== undefined && lastSenderName !== presenceRoom.lastMessage?.senderName))) {
          applyRooms(roomsRef.current.map(room => room.id === event.roomId
            ? {
                ...room,
                members: event.members,
                memberCount: event.members.length,
                lastMessage: room.lastMessage && names.has(room.lastMessage.userId)
                  ? { ...room.lastMessage, senderName: names.get(room.lastMessage.userId)! }
                  : room.lastMessage,
              }
            : room));
        }
        if (activeRoomRef.current === event.roomId) {
          setMessages(current => {
            const renamed = (item: RoomMessage) => (names.get(item.userId) ?? item.senderName) !== item.senderName;
            if (!current.some(renamed)) return current;
            return current.map(item => (renamed(item) ? { ...item, senderName: names.get(item.userId)! } : item));
          });
        }
      }
      if (event.type === 'read' && event.userId === meRef.current && activeRoomRef.current === event.roomId) {
        // Read on another device while this chat is open. Apply
        // the cursor here too, or the unread pill stays stuck.
        lastMarkedReadRef.current = Math.max(lastMarkedReadRef.current, event.at);
        if (typeof event.seq === 'number') {
          lastMarkedReadSeqRef.current = Math.max(lastMarkedReadSeqRef.current ?? 0, event.seq);
        }
        for (const id of ownReadCursorIds(messagesRef.current, meRef.current, event.at, event.seq)) {
          viewedIdsRef.current.add(id);
          newBelowIdsRef.current.delete(id);
        }
        setNewBelowCount(newBelowIdsRef.current.size);
        const anchor = anchorRef.current?.roomId === event.roomId ? anchorRef.current : null;
        if (anchor) {
          const ids = unreadMessageIds(messagesRef.current, meRef.current, anchor);
          const earliest = messagesRef.current[0];
          const coversUnloaded = !!earliest && roomReadCursorCovers(earliest, event.at, event.seq);
          const unloadedCount = coversUnloaded ? 0 : anchor.unloadedCount ?? Math.max(0, anchor.count - ids.length);
          const remaining = countNotViewed(ids, viewedIdsRef.current) + unloadedCount;
          if (remaining <= 0) {
            anchorRef.current = null;
            setUnreadAnchor(null);
            setUnreadRemaining(0);
            applyRooms(clearUnreadInRooms(roomsRef.current, event.roomId), undefined, { unread: 'local' });
          } else {
            anchorRef.current = { ...anchor, unloadedCount };
            setUnreadAnchor(anchorRef.current);
            applyViewedChangeRef.current(event.roomId);
          }
        } else {
          applyViewedChangeRef.current(event.roomId);
        }
      }
      if (event.type === 'read' && event.userId === meRef.current && activeRoomRef.current !== event.roomId) {
        const room = roomsRef.current.find(item => item.id === event.roomId);
        if (!room) {
          refreshForUnknownRoom();
        } else if (!room.lastMessage || roomReadCursorCovers(room.lastMessage, event.at, event.seq)) {
          applyRooms(clearUnreadInRooms(roomsRef.current, event.roomId), undefined, { unread: 'local' });
        } else {
          // Partial read on another device: newer messages are still
          // unread. Refresh for the exact counts instead of clearing
          // the whole badge.
          void refreshRooms().catch(() => undefined);
        }
      }
      if (event.type === 'room_secret') {
        if (!roomsRef.current.some(room => room.id === event.roomId)) refreshForUnknownRoom();
        else applyRooms(applyRoomFieldToRooms(roomsRef.current, event.roomId, 'secret', event.secret));
      }
      if (event.type === 'wallpaper') {
        const existing = roomsRef.current.find(room => room.id === event.roomId)?.wallpaper?.updatedAt;
        const incoming = event.wallpaper?.updatedAt;
        // A queued older socket event cannot rewind a confirmed newer
        // wallpaper. Unversioned/legacy events still use the normal path.
        if (!(typeof existing === 'number' && Number.isFinite(existing)
          && typeof incoming === 'number' && Number.isFinite(incoming)
          && existing > incoming)) {
          applyRooms(applyRoomFieldToRooms(roomsRef.current, event.roomId, 'wallpaper', event.wallpaper));
        }
      }
      if (event.type === 'room_icon') applyRooms(applyRoomFieldToRooms(roomsRef.current, event.roomId, 'icon', event.icon));
      if (event.type === 'pins') {
        applyRooms(roomsRef.current.map(room => (room.id === event.roomId
          ? { ...room, pinnedMessageIds: event.pinnedMessageIds }
          : room)));
        if (activeRoomRef.current === event.roomId) {
          pinSnapshotRevisionRef.current += 1;
          if (pinPendingRef.current > 0) {
            deferredPinsRef.current = { roomId: event.roomId, token: openRoomTokenRef.current, ids: event.pinnedMessageIds };
            return;
          }
          setPinnedIds(current => (current.length === event.pinnedMessageIds.length
            && current.every((id, index) => id === event.pinnedMessageIds[index])
            ? current
            : event.pinnedMessageIds));
        }
      }
      if (event.type === 'music' && activeRoomRef.current === event.roomId) applyMusic(event.music);
    }, liveNow => {
      if (!focusAlive || !isCapturedAccountCurrent(captured)) return;
      const reconnectRequest = ++reconnectSequence;
      cancelReconnectRefresh?.();
      setLive(liveNow);
      if (!liveNow) return;
      if (typingActiveRef.current && typingRoomRef.current) {
        socketRef.current?.sendTyping(typingRoomRef.current, true);
        lastTypingSentAtRef.current = Date.now();
      }
      void flushQueueRef.current();
      retryPendingReadRef.current();
      bumpPhotoThumbRetry();
      // A late-ready replay on initial focus does not need a
      // second list request if the scheduled focus refresh is
      // pending or already succeeded. A real reconnect still does.
      const refreshOnLive = hasBeenLive;
      if (!hasBeenLive) initialReadySequence = reconnectRequest;
      hasBeenLive = true;
      if (!refreshOnLive && initialListSettled && !initialListSucceeded) recoverInitialList();
      if (refreshOnLive) cancelReconnectRefresh = runAfterInteractions(() => {
        if (focusCurrent() && reconnectSequence === reconnectRequest) {
          const guard = () => focusCurrent() && reconnectSequence === reconnectRequest;
          void refreshRooms(guard).then(result => {
            if (result === null || !guard()) return;
            successfulReconnectSequence = reconnectRequest;
            if (initialListError) setError(current => current === initialListError ? '' : current);
          }).catch(() => undefined);
        }
      });
      const roomId = activeRoomRef.current;
      if (roomId) {
        const token = openRoomTokenRef.current;
        const currentReconnect = () => focusAlive && isCapturedAccountCurrent(captured) && reconnectSequence === reconnectRequest
          && activeRoomRef.current === roomId && openRoomTokenRef.current === token;
        void roomMusicState(roomId).then(next => {
          if (currentReconnect()) applyMusic(next);
        }).catch(() => undefined);
        const atFetchStart = messagesRef.current;
        const pinPage = capturePinPage(roomId);
        const openingPage = openingPageRef.current?.token === token ? openingPageRef.current : null;
        const pageRequest = openingPage ? ++openingPage.request : 0;
        void roomMessages(roomId, undefined, undefined, ROOM_CACHE_FIRST_PAGE).then(result => {
          if (!currentReconnect() || (openingPage && pageRequest < openingPage.applied)) return;
          if (openingPage) {
            openingPage.applied = pageRequest;
            if (openingPage.error) {
              const error = openingPage.error;
              openingPage.error = '';
              setError(current => current === error ? '' : current);
            }
          }
          setLoading(false);
          setUpdating(false);
          const incoming = safeHistoryPage(roomId, result.messages);
          recordHistoryGaps(roomId, messagesRef.current, incoming, {
            hasMoreBefore: result.hasMore, hasMoreAfter: false,
          });
          const merged = mergeFetchedMessages(messagesRef.current, incoming, atFetchStart, { freshComplete: !result.hasMore });
          setMessages(current => withReceiptState(current, current === messagesRef.current ? merged : mergeFetchedMessages(current, incoming, atFetchStart, { freshComplete: !result.hasMore })));
          setHasMore(result.hasMore);
          applyPinPage(pinPage, result.pinnedMessageIds ?? []);
          if (typeof result.lastReadAt === 'number') {
            lastMarkedReadRef.current = Math.max(lastMarkedReadRef.current, result.lastReadAt);
          }
          if (typeof result.lastReadSeq === 'number') {
            lastMarkedReadSeqRef.current = Math.max(lastMarkedReadSeqRef.current ?? 0, result.lastReadSeq);
          }
          const existingAnchor = anchorRef.current?.roomId === roomId ? anchorRef.current : null;
          if (existingAnchor && typeof result.unread === 'number') {
            const reconnect = reconnectUnreadState(
              existingAnchor, merged, meRef.current, viewedIdsRef.current,
              result.unread, result.lastReadAt, result.lastReadSeq,
            );
            anchorRef.current = { ...existingAnchor, count: reconnect.count, unloadedCount: reconnect.unloadedCount };
            setUnreadAnchor(anchorRef.current);
            setUnreadRemaining(reconnect.remaining);
          } else if (!existingAnchor && (result.unread ?? 0) > 0) {
            const freshAnchor = deriveUnreadAnchor(merged, meRef.current, result.lastReadAt ?? 0, {
              firstUnreadId: result.firstUnreadId, firstUnreadAt: result.firstUnreadAt, firstUnreadSeq: result.firstUnreadSeq, count: result.unread, lastReadSeq: result.lastReadSeq,
            });
            if (freshAnchor) {
              anchorRef.current = { ...recomputeUnreadUnloaded(freshAnchor, merged, meRef.current), roomId };
              setUnreadAnchor(anchorRef.current);
              setUnreadRemaining(countNotViewed(unreadMessageIds(merged, meRef.current, freshAnchor), viewedIdsRef.current)
                + (anchorRef.current.unloadedCount ?? 0));
            }
          } else if (result.unread === 0 && !existingAnchor) {
            setUnreadRemaining(0);
          }
        }).catch(() => undefined);
      }
    });
    socketRef.current = socket;
    // Leaving Social for another tab starts the same ten minute
    // grace, open secret chat included. Expiry closes that room
    // behind the tab and hides. Returning inside the grace cancels.
    return () => { focusAlive = false; cancelReconnectRefresh?.(); cancelDeferredFocus(); if (isCapturedAccountCurrent(captured)) stopTypingRef.current(); flushRoomMessageCache(); scheduleSecretHide(); socket.close(); socketRef.current = null; resetChatViewport(); setChatImmersive(false); setChatFullBleed(false); setActiveChatRoom(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, accountId, roomRemovalTracker]));

  // Music polls only while a song plays or pauses or the panel is
  // open. Idle music with a closed panel sends nothing. Expanding
  // the panel fetches once so the open panel is never stale.
  const musicStatus = music?.status ?? null;
  useEffect(() => {
    if (!activeRoomId || (!screenFocused && musicStatus !== 'playing')) return undefined;
    const roomId = activeRoomId;
    const captured = captureAccount();
    const refreshMusic = () => {
      void roomMusicState(roomId).then(next => {
        if (isCapturedAccountCurrent(captured) && activeRoomRef.current === roomId) applyMusic(next);
      }).catch(() => undefined);
    };
    if (musicExpanded) {
      const expandKey = `${captured.accountId}:${captured.generation}:${roomId}`;
      if (musicExpandFetchRef.current !== expandKey) {
        musicExpandFetchRef.current = expandKey;
        refreshMusic();
      }
    } else {
      musicExpandFetchRef.current = '';
    }
    if (!musicExpanded && musicStatus !== 'playing' && musicStatus !== 'paused') return undefined;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') refreshMusic();
    }, 25000);
    return () => clearInterval(timer);
  }, [activeRoomId, applyMusic, musicExpanded, musicStatus, captureAccount, isCapturedAccountCurrent, screenFocused]);

  useEffect(() => {
    if (!activeRoomId || !accountId) return;
    if (!messages.length
      || messages.some(message => message.roomId && message.roomId !== activeRoomId)) {
      // A list still tagged with another room never saves here.
      // An emptied list drops its pending save for this room so
      // the older list cannot land after the room cleared.
      if (pendingRoomMessageCacheRef.current?.roomId === activeRoomId) {
        pendingRoomMessageCacheRef.current = null;
        if (cacheSaveTimerRef.current) {
          clearTimeout(cacheSaveTimerRef.current);
          cacheSaveTimerRef.current = null;
        }
      }
      return;
    }
    const previous = pendingRoomMessageCacheRef.current;
    const captured = captureAccount();
    const firstAt = previous?.roomId === activeRoomId && previous.captured.accountId === captured.accountId
      && previous.captured.generation === captured.generation ? previous.firstAt : Date.now();
    if (cacheSaveTimerRef.current) clearTimeout(cacheSaveTimerRef.current);
    pendingRoomMessageCacheRef.current = {
      firstAt,
      captured,
      roomId: activeRoomId,
      writeFence: captureRoomCacheWriteFence(captured.accountId, activeRoomId),
      messages: safeHistoryPage(activeRoomId, messages),
      hasMore,
      pinnedIds: pinnedIds.filter(id => !searchDeletedIds(activeRoomId)?.has(id)),
      gaps: historyGapsRef.current?.roomId === activeRoomId
        ? historyGapsRef.current.gaps
        : [],
    };
    cacheSaveTimerRef.current = setTimeout(flushRoomMessageCache, Math.min(600, Math.max(0, firstAt + 3000 - Date.now())));
  }, [messages, activeRoomId, hasMore, pinnedIds, accountId, captureAccount, flushRoomMessageCache, safeHistoryPage, searchDeletedIds]);

  useEffect(() => { messagesRef.current = messages; }, [messages]);
  // Only replacement media, a different opening/account, or unmount owns
  // this task. A text/receipt render during its deferred frame does not.
  useEffect(() => () => {
    pendingMediaPrimeRef.current?.cancel?.();
    pendingMediaPrimeRef.current = null;
  }, [accountId, activeRoomId, renderedOpeningToken]);
  useEffect(() => {
    if (!activeRoomId || !messages.length) {
      pendingMediaPrimeRef.current?.cancel?.();
      pendingMediaPrimeRef.current = null;
      return;
    }
    // Incremental hash over media rows only. No filtered or mapped
    // arrays and no long joined string on every message change.
    let first = 0x811c9dc5;
    let second = 5381;
    let mediaCount = 0;
    for (let index = 0; index < activeRoomId.length; index += 1) {
      const code = activeRoomId.charCodeAt(index);
      first = Math.imul(first ^ code, 0x01000193);
      second = Math.imul(second, 33) ^ code;
    }
    for (const message of messages) {
      if (message.kind !== 'image' && message.kind !== 'video') continue;
      mediaCount += 1;
      first = Math.imul(first ^ 124, 0x01000193);
      second = Math.imul(second, 33) ^ 124;
      const id = message.id;
      for (let index = 0; index < id.length; index += 1) {
        const code = id.charCodeAt(index);
        first = Math.imul(first ^ code, 0x01000193);
        second = Math.imul(second, 33) ^ code;
      }
      const flag = message.deleted ? 49 : 48;
      first = Math.imul(first ^ flag, 0x01000193);
      second = Math.imul(second, 33) ^ flag;
      const status = message.mediaStatus;
      if (status) {
        for (let index = 0; index < status.length; index += 1) {
          const code = status.charCodeAt(index);
          first = Math.imul(first ^ code, 0x01000193);
          second = Math.imul(second, 33) ^ code;
        }
      }
    }
    const signature = `${mediaCount}:${(first >>> 0).toString(36)}:${(second >>> 0).toString(36)}`;
    if (pendingMediaPrimeRef.current?.signature === signature) return;
    pendingMediaPrimeRef.current?.cancel?.();
    const task: { signature: string; cancel?: () => void } = { signature };
    pendingMediaPrimeRef.current = task;
    for (const message of messages) {
      if (message.deleted) removeCachedRoomMedia(activeRoomId, message);
    }
    if (isHeavyRoom(roomsRef.current.find(room => room.id === activeRoomId))) return undefined;
    const captured = captureAccount();
    // Thumbnail and media priming never compete with the open frame.
    task.cancel = runAfterInteractions(() => {
      task.cancel = undefined;
      if (pendingMediaPrimeRef.current !== task || !isCapturedAccountCurrent(captured) || activeRoomRef.current !== activeRoomId
        || openRoomTokenRef.current !== renderedOpeningToken) return;
      // Use the latest committed window; a plain text arrival or receipt
      // during the transition must not cancel or stale this media task.
      const messages = messagesRef.current;
      primeRoomMediaCache(activeRoomId, messages.slice(-8));
    });
  }, [accountId, activeRoomId, messages, renderedOpeningToken, captureAccount, isCapturedAccountCurrent]);

  useEffect(() => {
    if (!activeRoomId) return;
    const viewerId = fullImageRef.current?.message.id;
    const playerId = fullVideoRef.current?.message.id;
    // No viewer or player open means no scan. The reply target
    // check below still runs on every message change.
    if (viewerId || playerId) {
      for (const message of messages) {
        if (!message.deleted) continue;
        if (message.id === viewerId || message.id === playerId) {
          handleDeletedMessage(activeRoomId, message.id, message);
        }
      }
    }
    setReplyTo(current => {
      if (!current) return current;
      const latest = messages.find(message => message.id === current.id);
      return latest?.deleted ? null : current;
    });
  }, [messages, activeRoomId, handleDeletedMessage]);

  // A photo append owns only its own measured layout settling window.
  // Never let native anchor maintenance, composer following and delayed
  // media timers all move the same list. A finger/jump/room switch wins.
  const followMediaAppendViewport = useCallback(() => {
    const owner = mediaAppendFollowRef.current;
    if (!owner) return false;
    const current = () => mediaAppendFollowRef.current === owner
      && activeRoomRef.current === owner.roomId && openRoomTokenRef.current === owner.token
      && revealedOpeningRef.current === owner.token && manualJumpRequestRef.current === owner.intent
      && !chatDraggingRef.current && !showRoomSearchRef.current && !chatCoveredRef.current
      && !galleryJumpRef.current?.ready && AppState.currentState === 'active';
    if (!current()) { cancelMediaAppendFollow(); return false; }
    if (!owner.follower.hasBudget() || mediaAppendFrameRef.current !== null) return true;
    mediaAppendFrameRef.current = requestAnimationFrame(() => {
      mediaAppendFrameRef.current = null;
      if (!current()) { if (mediaAppendFollowRef.current === owner) cancelMediaAppendFollow(); return; }
      if (heavyCappedRef.current) return;
      const target = owner.follower.take(listContentHeightRef.current, listLayoutHeightRef.current, listOffsetYRef.current);
      if (target !== null) listRef.current?.scrollToOffset({ offset: target, animated: false });
    });
    return true;
  }, [cancelMediaAppendFollow]);

  const followComposerViewport = useCallback(() => {
    if (followMediaAppendViewport()) return true;
    const roomId = composerFollowRoomRef.current;
    if (!roomId || activeRoomRef.current !== roomId || chatDraggingRef.current || heavyCappedRef.current || showRoomSearchRef.current || chatCoveredRef.current || AppState.currentState !== 'active') return false;
    // Opening already owns positioning until it reveals. Never start a
    // competing correction while its hidden list is being measured.
    if (revealedOpeningRef.current !== openRoomTokenRef.current) return true;
    if (Platform.OS === 'android' && !androidComposerFollower.hasBudget()) return true;
    if (composerFollowFrameRef.current === null) {
      const token = openRoomTokenRef.current;
      const stillFollowing = () => composerFollowRoomRef.current === roomId && activeRoomRef.current === roomId && !chatDraggingRef.current && !heavyCappedRef.current && !showRoomSearchRef.current && !chatCoveredRef.current && AppState.currentState === 'active' && openRoomTokenRef.current === token && revealedOpeningRef.current === token;
      const scroll = (stableGeometry: boolean) => {
        composerFollowFrameRef.current = null;
        if (!stillFollowing()) return;
        if (Platform.OS === 'android') {
          const move = androidComposerFollower.takeScroll(listContentHeightRef.current, listLayoutHeightRef.current, listOffsetYRef.current, stableGeometry, reducedMotion);
          if (move) {
            androidProgrammaticFollowRef.current = move.animated;
            listRef.current?.scrollToOffset(move);
          }
        } else {
          const offset = composerFollowEndOffset(listContentHeightRef.current, listLayoutHeightRef.current, listOffsetYRef.current);
          if (offset !== null) listRef.current?.scrollToOffset({ offset, animated: false });
        }
      };
      composerFollowFrameRef.current = requestAnimationFrame(() => {
        if (!stillFollowing()) { composerFollowFrameRef.current = null; return; }
        if (Platform.OS === 'android' && androidComposerFollower.wantsTextAnimation() && !reducedMotion) {
          // Wait at most one extra frame for the same optimistic row +
          // composer clear layout. This is not a delayed second scroll.
          const content = listContentHeightRef.current;
          const viewport = listLayoutHeightRef.current;
          composerFollowFrameRef.current = requestAnimationFrame(() => scroll(
            Math.abs(content - listContentHeightRef.current) < 1
            && Math.abs(viewport - listLayoutHeightRef.current) < 1,
          ));
        } else scroll(false);
      });
    }
    return true;
  }, [androidComposerFollower, reducedMotion, followMediaAppendViewport]);

  // The short-text Android glide spends its entire follow budget.
  // If typing expands afterwards, rearm exactly once when the
  // footer has reached its real height. This is tied to the
  // original follow intent rather than a free-running timer.
  const capturePresenceExpansionFollow = useCallback(() => {
    const roomId = activeRoomRef.current;
    const token = openRoomTokenRef.current;
    const intent = manualJumpRequestRef.current;
    const composerRoom = composerFollowRoomRef.current;
    const focused = composerRoom === roomId;
    const current = () => !!roomId && activeRoomRef.current === roomId
      && composerFollowRoomRef.current === composerRoom
      && openRoomTokenRef.current === token && revealedOpeningRef.current === token
      && manualJumpRequestRef.current === intent && !chatDraggingRef.current
      && !chatCoveredRef.current && !heavyCappedRef.current && !showRoomSearchRef.current
      && !mediaAppendFollowRef.current && AppState.currentState === 'active';
    // When the composer is not following, only the true end opts
    // into a final correction, never a reader in the near-end band.
    if (!current() || (focused
      ? Platform.OS !== 'android' || (!trulyAtEndRef.current && !atBottomRef.current)
      : !trulyAtEndRef.current)) return undefined;
    let settled = false;
    const settle = () => {
      if (!current() || settled) return;
      if (focused && androidProgrammaticFollowRef.current) {
        pendingPresenceFollowRef.current = settle;
        return;
      }
      settled = true;
      if (focused) {
        if (chatDistanceFromEnd(listContentHeightRef.current, listLayoutHeightRef.current, listOffsetYRef.current) < CHAT_TRULY_AT_END_DISTANCE_PX) return;
        androidComposerFollower.arm();
        followComposerViewport();
      } else {
        // Footer layout and the throttled scroll echo can settle
        // in separate frames. One measured correction after the
        // expansion lands keeps the true end without a stale timer.
        requestAnimationFrame(() => {
          if (!current()) return;
          const offset = composerFollowEndOffset(listContentHeightRef.current, listLayoutHeightRef.current, listOffsetYRef.current);
          if (offset !== null) listRef.current?.scrollToOffset({ offset, animated: false });
        });
      }
    };
    return settle;
  }, [androidComposerFollower, followComposerViewport]);

  const scrollChatToEndIfNeeded = useCallback((animated: boolean, distanceBefore: number) => {
    if (galleryJumpRef.current?.ready) return;
    if (followMediaAppendViewport()) return;
    if (followComposerViewport()) {
      // Actual viewability, not a scheduled snap, determines read receipts.
      trulyAtEndRef.current = !heavyCappedRef.current && listLayoutHeightRef.current > 0
        && chatDistanceFromEnd(listContentHeightRef.current, listLayoutHeightRef.current, listOffsetYRef.current) < CHAT_TRULY_AT_END_DISTANCE_PX;
      return;
    }
    if (!atBottomRef.current || revealedOpeningRef.current !== openRoomTokenRef.current) return;
    const layoutHeight = listLayoutHeightRef.current;
    const contentHeight = listContentHeightRef.current;
    if (!layoutHeight || !contentHeight) return;
    if (contentHeight <= layoutHeight + 1) {
      trulyAtEndRef.current = !heavyCappedRef.current;
      return;
    }
    // Within the 90px at bottom band is not truly the end.
    // Snapping from there on every content or layout change
    // yanked rows being read and wobbled on Android. Only
    // a list truly at the end before the change keeps the
    // end after it, for example keyboard open at the end.
    const distanceAfter = chatDistanceFromEnd(
      contentHeight, layoutHeight, listOffsetYRef.current,
    );
    if (!shouldSnapChatToEndOnLayoutChange({
      atBottom: atBottomRef.current, distanceBefore, distanceAfter,
      dragging: chatDraggingRef.current,
    })) return;
    listRef.current?.scrollToOffset({ offset: Math.max(0, contentHeight - layoutHeight), animated });
  }, [followComposerViewport, followMediaAppendViewport]);

  // The native list may measure virtual rows in several passes. Keep
  // those intermediate offsets behind a skeleton, then reveal from
  // the measured target. No opening scroll survives the reveal.
  const openingAnchorId = unreadAnchor?.roomId === activeRoomId ? unreadAnchor.firstUnreadId : null;
  openingLatestRef.current = { token: renderedOpeningToken, ready: chatListReady, warmCache: warmCacheOpeningRef.current === renderedOpeningToken, loading, awaitingUnread: !!activeRoom?.unread && !openingAnchorId && (loading || updating), anchorId: openingAnchorId };
  const requestOpeningPosition = useCallback((token: number) => {
    if (token !== openRoomTokenRef.current || revealedOpeningRef.current === token || openingFrameRef.current !== null) return;
    openingFrameRef.current = requestAnimationFrame(() => {
      openingFrameRef.current = null;
      const latest = openingLatestRef.current;
      if (token !== openRoomTokenRef.current || latest.token !== token || revealedOpeningRef.current === token || !latest.ready) return;
      const rows = displayItemsRef.current;
      const roomId = activeRoomRef.current;
      if (!roomId) return;
      // Wall-clock corrections cannot postpone or prematurely expose a chat.
      const now = globalThis.performance?.now?.() ?? Date.now();
      let watch = openingWatchRef.current;
      if (!watch || watch.token !== token) {
        if (!rows.length && latest.loading) return;
        watch = { token, started: now, requested: null };
        openingWatchRef.current = watch;
      }
      const elapsed = now - watch.started;
      // If an unread anchor is not locally available and history cannot
      // be reached promptly, show the measured cached end. Unread badge
      // and manual jump remain; never pretend the missing row was seen.
      // The warm cached history may lack the exact unread anchor. Do not
      // wait the cold-open 1.6s for network when a measured safe end exists.
      // An already loaded unread anchor still gets its full positioning window.
      const stored = lastViewableRef.current?.roomId === roomId ? lastViewableRef.current.info.viewableItems : [];
      const readKeys = new Set(stored.map(entry => chatDisplayItemKey(entry.item)));
      // A very tall album can exceed the normal percentage used for
      // read receipts. A separate 1%-viewport probe confirms placement
      // without changing what is considered actually read.
      const keys = openingVisibleRef.current?.token === token ? openingVisibleRef.current.keys : readKeys;
      let anchorIndex = -1;
      if (latest.anchorId) {
        // A native measurement or 32ms retry does not change immutable rows.
        // Cache missing anchors as well, without retaining an old room's array.
        const lookup = watch.anchorIndices ??= new WeakMap();
        const cached = lookup.get(rows);
        if (cached?.id === latest.anchorId && cached.length === rows.length) anchorIndex = cached.index;
        else {
          anchorIndex = rows.findIndex(item => displayItemMessageIds(item).includes(latest.anchorId!));
          lookup.set(rows, { id: latest.anchorId, index: anchorIndex, length: rows.length });
        }
      }
      const latestRow = rows.at(-1);
      const missingUnreadTarget = (latest.awaitingUnread && !latest.anchorId) || (!!latest.anchorId && anchorIndex < 0);
      const fallback = elapsed >= (latest.warmCache && missingUnreadTarget ? 350 : 1600);
      const action = openingPositionAction({
        pending: true, listReady: latest.ready, loading: latest.loading, awaitingUnread: latest.awaitingUnread, rows: rows.length,
        anchorId: latest.anchorId, anchorIndex,
        targetVisible: anchorIndex >= 0 && keys.has(chatDisplayItemKey(rows[anchorIndex]!)),
        latestVisible: !!latestRow && keys.has(chatDisplayItemKey(latestRow)),
        viewport: listLayoutHeightRef.current, content: listContentHeightRef.current, offset: listOffsetYRef.current,
        fallback,
      });
      if (action === 'reveal' || (elapsed >= 2400 && rows.length > 0)) {
        // Native viewability can fail on unusual zero-sized/virtualized
        // content. The bounded fail-open keeps the chat usable, after
        // trying the latest measured position, rather than trapping it.
        const confirmedTarget = latest.anchorId && anchorIndex >= 0 && keys.has(chatDisplayItemKey(rows[anchorIndex]!)) ? rows[anchorIndex] : latestRow;
        if (action !== 'reveal' || (confirmedTarget && !readKeys.has(chatDisplayItemKey(confirmedTarget)))) {
          // The normal read threshold has not caught up to the intro
          // probe. Never replay its stale pre-position rows as seen.
          lastViewableRef.current = null;
        }
        positionedKeyRef.current = roomId;
        const atEnd = !rows.length || (!heavyCappedRef.current && listLayoutHeightRef.current > 0
          && chatDistanceFromEnd(listContentHeightRef.current, listLayoutHeightRef.current, listOffsetYRef.current) < CHAT_TRULY_AT_END_DISTANCE_PX);
        atBottomRef.current = atEnd; trulyAtEndRef.current = atEnd;
        setChatAtBottom(atEnd);
        revealOpeningPosition(token);
        return;
      }
      if (action === 'loadUnread' && latest.anchorId && watch.requested !== latest.anchorId) {
        watch.requested = latest.anchorId;
        jumpToMessageRef.current(latest.anchorId, true);
      } else if (action === 'unread') {
        try { listRef.current?.scrollToIndex({ index: anchorIndex, animated: false, viewPosition: 0.35 }); } catch { /* retry once measured */ }
      } else if (action === 'bottom') {
        // Both platforms' scrollToEnd estimates omit trailing padding.
        // Use the actual native measurements for the hidden opening.
        const offset = Math.max(0, listContentHeightRef.current - listLayoutHeightRef.current);
        if (Math.abs(offset - listOffsetYRef.current) > 2) {
          listRef.current?.scrollToOffset({ offset, animated: false });
        }
      }
      if (openingRetryRef.current === null) {
        openingRetryRef.current = setTimeout(() => {
          openingRetryRef.current = null;
          requestOpeningPosition(token);
        }, latest.warmCache ? 32 : 80);
      }
    });
  }, [revealOpeningPosition]);
  useEffect(() => {
    if (!activeRoomId || !chatListReady || !openingHidden) return;
    requestOpeningPosition(renderedOpeningToken);
  }, [activeRoomId, chatListReady, openingHidden, renderedOpeningToken, loading, updating, messages, openingAnchorId, requestOpeningPosition]);
  useEffect(() => {
    if (openingHidden && showRoomSearch) revealOpeningPosition(renderedOpeningToken);
  }, [openingHidden, showRoomSearch, renderedOpeningToken, revealOpeningPosition]);

  // Media appends acquire positioning before native layout. Leave ordinary
  // text/voice/document following in its original passive effect below.
  useLayoutEffect(() => {
    const previous = prevFollowMessagesRef.current;
    const last = messages[messages.length - 1];
    if (!activeRoomId || !last || (last.kind !== 'image' && last.kind !== 'video')
      || previous.roomId !== activeRoomId || !chatListReady || openingHidden
      || galleryJumpRef.current?.ready || chatCoveredRef.current || showRoomSearchRef.current
      || AppState.currentState !== 'active') return;
    const own = last.userId === meRef.current;
    const activeOwner = mediaAppendFollowRef.current;
    // A burst of received album parts may arrive before the preceding native
    // scroll echo reaches the true end. Only an existing, valid media-follow
    // intent carries forward; neither a near-end reader nor a capped window
    // may acquire a receive-side follow merely because another photo arrived.
    const followingMedia = activeOwner?.roomId === activeRoomId
      && activeOwner.token === openRoomTokenRef.current
      && activeOwner.intent === manualJumpRequestRef.current;
    if ((!own && heavyCappedRef.current) || !shouldFollowAppendedMessage(
      previous.messages, messages, meRef.current,
      trulyAtEndRef.current || composerFollowRoomRef.current === activeRoomId || followingMedia,
      chatDraggingRef.current,
    )) return;
    // A queued image already present in history is not another send,
    // even when the server confirmation changes its ordering.
    const known = previous.messages.some(item => item.userId === last.userId
      && (last.clientMessageId ? item.clientMessageId === last.clientMessageId : item.id === last.id));
    if (known) return;
    if (heavyCappedRef.current) {
      setHeavyAnchorKey(null);
      setHeavyDisplayLimit(25);
      atBottomRef.current = true;
      trulyAtEndRef.current = false;
      setChatAtBottom(true);
    }
    cancelMediaAppendFollow();
    if (composerFollowFrameRef.current !== null) cancelAnimationFrame(composerFollowFrameRef.current);
    composerFollowFrameRef.current = null;
    androidComposerFollower.cancel();
    const follower = !own && activeOwner && followingMedia
      ? activeOwner.follower : createMediaAppendFollower();
    follower.renew();
    const owner = { roomId: activeRoomId, token: openRoomTokenRef.current,
      intent: manualJumpRequestRef.current, follower };
    mediaAppendFollowRef.current = owner;
    setMediaAppendFollowRoom(activeRoomId);
    // Timeout releases ownership only. It never issues a scroll.
    mediaAppendExpiryRef.current = setTimeout(() => {
      if (mediaAppendFollowRef.current !== owner) return;
      cancelMediaAppendFollow();
      if (activeRoomRef.current !== owner.roomId || openRoomTokenRef.current !== owner.token
        || manualJumpRequestRef.current !== owner.intent || chatDraggingRef.current
        || chatCoveredRef.current || AppState.currentState !== 'active') return;
      const distance = chatDistanceFromEnd(listContentHeightRef.current, listLayoutHeightRef.current, listOffsetYRef.current);
      const atBottom = !heavyCappedRef.current && listLayoutHeightRef.current > 0 && distance < CHAT_AT_BOTTOM_DISTANCE_PX;
      const wasAtBottom = atBottomRef.current;
      atBottomRef.current = atBottom;
      trulyAtEndRef.current = atBottom && distance < CHAT_TRULY_AT_END_DISTANCE_PX;
      setChatAtBottom(atBottom);
      if (!wasAtBottom && atBottom) {
        heavyLatchAnchorRef.current = null;
        setHeavyAnchorKey(null);
        setHeavyDisplayLimit(25);
      }
    }, 700);
    followMediaAppendViewport();
  }, [messages, activeRoomId, chatListReady, openingHidden, chatCovered, mediaFollowResumeTick, androidComposerFollower, cancelMediaAppendFollow, followMediaAppendViewport]);

  // New messages follow only when already at the bottom or
  // sent by me. My own queued message confirming under the
  // same client id is not a new send and never yanks the list
  // to the bottom after I scrolled up waiting for the upload.
  useEffect(() => {
    const previous = prevFollowMessagesRef.current;
    const last = messages[messages.length - 1];
    const deferMedia = !!activeRoomId
      && previous.roomId === activeRoomId
      && previous.messages !== messages
      && chatListReady && !openingHidden
      && !galleryJumpRef.current?.ready
      && (last?.kind === 'image' || last?.kind === 'video')
      && (chatCoveredRef.current || showRoomSearchRef.current || AppState.currentState !== 'active');
    if (deferMedia) {
      deferredMediaFollowRef.current = true;
      return;
    }
    deferredMediaFollowRef.current = false;
    prevFollowMessagesRef.current = { roomId: activeRoomId, messages };
    if (last?.kind === 'image' || last?.kind === 'video') return;
    const follow = previous.roomId === activeRoomId
      && shouldFollowAppendedMessage(
        previous.messages, messages, meRef.current,
        trulyAtEndRef.current || composerFollowRoomRef.current === activeRoomId, chatDraggingRef.current,
      );
    if (!follow || !activeRoomId || !chatListReady || openingHidden || galleryJumpRef.current?.ready) return;
    if (trulyAtEndRef.current || composerFollowRoomRef.current === activeRoomId || last?.userId === meRef.current) {
      if (last?.userId === meRef.current && heavyCappedRef.current) {
        // My own send past a capped anchored window is not
        // rendered yet. Clear the anchor so the scroll lands on it;
        // keep unseen IDs until viewability confirms them.
        setHeavyAnchorKey(null);
        setHeavyDisplayLimit(25);
        atBottomRef.current = true;
        trulyAtEndRef.current = false;
        setChatAtBottom(true);
      }
      const ownLast = last?.userId === meRef.current;
      const ownMedia = ownLast && !!last && last.kind !== 'text';
      if (mediaAppendFollowRef.current) cancelMediaAppendFollow();
      // Composer and list geometry settle together. Never schedule a second
      // animation 80ms later for the same text send/arrival.
      if (Platform.OS === 'android' && composerFollowRoomRef.current === activeRoomId) {
        androidComposerFollower.arm(ownLast && last?.kind === 'text');
        if (followComposerViewport()) return;
      }
      if (!ownMedia && followComposerViewport()) return;
      const followToken = openRoomTokenRef.current;
      const followIntent = manualJumpRequestRef.current;
      const timers = [80, ...(ownMedia ? [260] : [])].map(delay => setTimeout(() => {
        // Recheck at scroll time. A drag that began after
        // the arrival still wins over the follow scroll.
        if (activeRoomRef.current !== activeRoomId || openRoomTokenRef.current !== followToken || revealedOpeningRef.current !== followToken
          || manualJumpRequestRef.current !== followIntent || chatCoveredRef.current || AppState.currentState !== 'active' || chatDraggingRef.current) return;
        if (!ownLast && !trulyAtEndRef.current && composerFollowRoomRef.current !== activeRoomId) return;
        if (followMediaAppendViewport()) return;
        if (Platform.OS === 'android' && followComposerViewport()) return;
        if (!ownMedia && followComposerViewport()) return;
        // Nonvisual attachments keep their existing direct settling.
        // Photos and videos are owned by the measured path above.
        listRef.current?.scrollToOffset({ offset: Math.max(0, listContentHeightRef.current - listLayoutHeightRef.current), animated: !ownMedia });
      }, delay));
      return () => timers.forEach(clearTimeout);
    }
  }, [messages, activeRoomId, chatListReady, openingHidden, chatCovered, mediaFollowResumeTick, followComposerViewport, androidComposerFollower, cancelMediaAppendFollow, followMediaAppendViewport]);

  const applyViewedChange = useCallback((roomId: string, messagesOverride?: RoomMessage[]) => {
    // A socket arrival seen at the bottom is not in messagesRef
    // yet. Its merged list lets the gated walk and the badge
    // count that arrival in the same pass.
    const viewedMessages = messagesOverride ?? messagesRef.current;
    for (const id of [...newBelowIdsRef.current]) {
      if (viewedIdsRef.current.has(id)) newBelowIdsRef.current.delete(id);
    }
    setNewBelowCount(newBelowIdsRef.current.size);
    const anchor = anchorRef.current;
    const ids = anchor?.roomId === roomId ? unreadMessageIds(viewedMessages, meRef.current, anchor) : null;
    const anchorUnloaded = anchor && ids
      ? anchor.unloadedCount ?? Math.max(0, anchor.count - ids.length)
      : 0;
    // Unloaded unread is an unseen hole before the loaded page. The
    // read mark must not jump it, and a pending mark queued before
    // the hole was known must not flush over it either.
    if (anchorUnloaded > 0) {
      pendingReadBatchRef.current.clearIfRoom(roomId);
    }
    const mark = gatedViewedReadMark(
      viewedMessages, viewedIdsRef.current, lastMarkedReadRef.current, meRef.current, lastMarkedReadSeqRef.current, anchorUnloaded,
    );
    // Viewing an outgoing or already-read row can move the receipt cursor
    // without changing either badge. Preserve the native badge refresh, but
    // skip reconciling every conversation when this room did not change.
    const roomIndex = ids || noAnchorUnreadRoomRef.current === roomId
      ? roomsRef.current.findIndex(room => room.id === roomId) : -1;
    const currentRoom = roomsRef.current[roomIndex];
    const updateBadges = (unread: number, mentionUnread: number) => {
      if (!currentRoom || (currentRoom.unread === unread && currentRoom.mentionUnread === mentionUnread)) {
        setSocialUnread(socialUnreadTotal(roomsRef.current), undefined, secretUnreadCount(roomsRef.current));
        return;
      }
      const next = roomsRef.current.slice();
      next[roomIndex] = { ...currentRoom, unread, mentionUnread };
      applyRoomsRef.current(next, undefined, { unread: 'local' });
    };
    if (ids) {
      const remaining = countNotViewed(ids, viewedIdsRef.current) + anchorUnloaded;
      setUnreadRemaining(remaining);
      updateBadges(remaining, currentRoom ? remainingMentionUnread(
        viewedMessages, ids, viewedIdsRef.current, meRef.current, currentRoom.mentionUnread ?? 0, anchorUnloaded,
      ) : 0);
    } else if (noAnchorUnreadRoomRef.current === roomId) {
      // No opening anchor: arrivals while scrolled up raised the
      // badge, and viewing them clears it again. Without a counted
      // arrival the badge may hold unloaded unread, so leave it.
      const remaining = unviewedUnreadAfterMark(
        viewedMessages, meRef.current, viewedIdsRef.current, mark.at, mark.seq,
      );
      setUnreadRemaining(remaining.count);
      updateBadges(remaining.count, remaining.mentions);
    }
    queuePendingRead(roomId, mark.at, mark.seq);
  }, [queuePendingRead, setNewBelowCount]);
  applyViewedChangeRef.current = applyViewedChange;
  const markMessagesViewed = useCallback((ids: string[]) => {
    const roomId = activeRoomRef.current;
    if (!roomId || AppState.currentState !== 'active') return;
    let changed = false;
    for (const id of ids) {
      if (!viewedIdsRef.current.has(id)) { viewedIdsRef.current.add(id); changed = true; }
    }
    if (changed) applyViewedChange(roomId);
  }, [applyViewedChange]);

  // Two viewability pairs feed one union. The item pair needs
  // 35 percent of a row visible, which a row taller than the
  // viewport can never reach: a long message or tall album
  // filling the screen never counted as read. The tall pair
  // needs the row to cover 60 percent of the view area, which
  // only a screen filling row does. Each pair replaces its
  // own set and the union is what counts as viewable.
  const viewableBySourceRef = useRef<{
    roomId: string;
    token: number;
    bySource: Map<string, { item: ChatDisplayItem }[]>;
  } | null>(null);
  const handleViewableItems = useRef((
    info: { viewableItems: { item: ChatDisplayItem }[] },
    source: 'item' | 'tall' | 'replay' = 'replay',
  ) => {
    const roomId = activeRoomRef.current;
    if (!roomId || showRoomSearchRef.current || searchViewportRef.current?.restoring) return;
    const token = openRoomTokenRef.current;
    if (viewableBySourceRef.current?.roomId !== roomId || viewableBySourceRef.current.token !== token) {
      viewableBySourceRef.current = { roomId, token, bySource: new Map() };
    }
    // A replay is the previous union, not a new native item observation.
    // Writing it into either source leaves rows stuck after the other one empties.
    if (source !== 'replay') viewableBySourceRef.current.bySource.set(source, info.viewableItems);
    const unionByKey = new Map<string, { item: ChatDisplayItem }>();
    for (const entries of viewableBySourceRef.current.bySource.values()) {
      for (const entry of entries) unionByKey.set(chatDisplayItemKey(entry.item), entry);
    }
    // Source order is not display order. The union sorts by
    // the rendered display order so the first viewable row
    // is the topmost row for the heavy anchor.
    // The rendered rows are immutable for a given array identity.
    // Rebuild the ordering index only when that identity changes.
    if (unionByKey.size > 1 && displayOrderRef.current?.rows !== displayItemsRef.current) {
      displayOrderRef.current = { rows: displayItemsRef.current, order: buildChatDisplayOrder(displayItemsRef.current, chatDisplayItemKey) };
    }
    info = {
      viewableItems: sortChatViewableByDisplayOrder(
        [...unionByKey.values()].map(entry => entry.item),
        displayItemsRef.current,
        chatDisplayItemKey,
        displayOrderRef.current?.order,
      ).map(item => unionByKey.get(chatDisplayItemKey(item))!),
    };
    lastViewableRef.current = { roomId, info };
    // A covered gallery-to-chat handoff can position the actual list
    // underneath the viewer without issuing read receipts until visible.
    const galleryJump = galleryJumpRef.current;
    if (source !== 'replay' && galleryJump?.ready && info.viewableItems.some(entry => displayItemMessageIds(entry.item).includes(galleryJump.messageId))
      && displayItemsRef.current.some(item => displayItemMessageIds(item).includes(galleryJump.messageId))) {
      galleryJump.ready();
    }
    if (revealedOpeningRef.current !== token) { requestOpeningPosition(token); return; }
    // Rows can report viewable while the app is in background
    // or while a sheet, viewer, panel, search or another tab
    // covers the chat. Neither counts as seen. The stored rows
    // run again on foreground and when the cover closes.
    if (AppState.currentState !== 'active' || chatCoveredRef.current) return;
    const dividerVisible = info.viewableItems.some(entry => entry.item.kind === 'unread');
    setUnreadDividerVisible(current => (current === dividerVisible ? current : dividerVisible));
    let changed = false;
    const viewableMessages: RoomMessage[] = [];
    // Album grid shows only the first tiles (4 in heavy safe mode).
    // A visible album counts as one conversation row for receipts, but
    // prime only its visible tiles. The latched heavy value matches the
    // rendered grid even after deletions drop below the threshold.
    const heavy = heavyChatRef.current;
    for (const entry of info.viewableItems) {
      const item = entry.item;
      let shownAlbum: RoomMessage[] | null = null;
      if (item.kind === 'message') viewableMessages.push(item.message);
      else if (item.kind === 'album') {
        shownAlbum = mediaBatchIdentity(item.message) ? sortedMediaBatchPreview(item.messages) : shownAlbumMessages(item.messages, heavy);
        viewableMessages.push(...shownAlbum);
      }
      const ids = item.kind === 'message' ? [item.message.id]
        : item.kind === 'album' ? item.messages.map(message => message.id)
        : item.kind === 'stack' ? item.messages.map(message => message.id)
        : [];
      for (const id of ids) {
        if (!viewedIdsRef.current.has(id)) { viewedIdsRef.current.add(id); changed = true; }
      }
    }
    if (viewableMessages.length) primeRoomMediaCache(roomId, viewableMessages, { media: false });
    if (!changed) return;
    applyViewedChange(roomId);
  }).current;
  const viewabilityConfigCallbackPairs = useMemo(() => [
    {
      viewabilityConfig: { viewAreaCoveragePercentThreshold: 1 },
      onViewableItemsChanged: (info: { viewableItems: { item: ChatDisplayItem }[] }) => {
        if (openRoomTokenRef.current !== renderedOpeningToken || revealedOpeningRef.current === renderedOpeningToken) return;
        openingVisibleRef.current = { token: renderedOpeningToken, keys: new Set(info.viewableItems.map(entry => chatDisplayItemKey(entry.item))) };
        requestOpeningPosition(renderedOpeningToken);
      },
    },
    {
      viewabilityConfig: { itemVisiblePercentThreshold: 35 },
      onViewableItemsChanged: (info: { viewableItems: { item: ChatDisplayItem }[] }) => {
        if (openRoomTokenRef.current === renderedOpeningToken) handleViewableItems(info, 'item');
      },
    },
    {
      viewabilityConfig: { viewAreaCoveragePercentThreshold: 60 },
      onViewableItemsChanged: (info: { viewableItems: { item: ChatDisplayItem }[] }) => {
        if (openRoomTokenRef.current === renderedOpeningToken) handleViewableItems(info, 'tall');
      },
    },
  ], [renderedOpeningToken, handleViewableItems, requestOpeningPosition]);
  useEffect(() => {
    if (chatCovered) return undefined;
    const stored = lastViewableRef.current;
    if (stored && stored.roomId === activeRoomRef.current && AppState.currentState === 'active') {
      handleViewableItems(stored.info);
    }
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active' || chatCoveredRef.current) return;
      const current = lastViewableRef.current;
      if (current && current.roomId === activeRoomRef.current) handleViewableItems(current.info);
      // Foreground retry: a read mark that failed in the
      // background resends now, even when no row newly
      // became viewable. Failed photo thumbs retry too.
      retryPendingReadRef.current();
      bumpPhotoThumbRetry();
      if (deferredMediaFollowRef.current && prevFollowMessagesRef.current.roomId === activeRoomRef.current && !showRoomSearchRef.current) {
        setMediaFollowResumeTick(value => value + 1);
      }
    });
    return () => sub.remove();
  }, [chatCovered, handleViewableItems]);
  const act = async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    const captured = captureAccount();
    busyRef.current = true;
    setBusy(true); setError('');
    try { await fn(); } catch (e) { if (isCapturedAccountCurrent(captured)) setError(e instanceof Error ? e.message : 'Something went wrong.'); }
    finally {
      if (isCapturedAccountCurrent(captured)) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  function showToast(text: string, action?: { label: string; onPress: () => void }) {
    const captured = captureAccount();
    setToastText(text);
    setToastAction(action ?? null);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => {
      if (!isCapturedAccountCurrent(captured)) return;
      setToastText(''); setToastAction(null);
    }, action ? 6000 : 2200);
  }

  async function updateRoomNotifications(room: ChatRoom, muted: boolean, mentionNotifications: boolean) {
    if (notificationBusyRef.current) return;
    const captured = captureAccount();
    const previousRoom = roomsRef.current.find(item => item.id === room.id) ?? room;
    notificationBusyRef.current = true;
    setNotificationBusy(true);
    setError('');
    applyRooms(
      roomsRef.current.map(item => item.id === room.id ? { ...item, muted, mentionNotifications } : item),
      undefined,
      { captured, fieldRevision: 'pending' },
    );
    void hapticStrongSelection();
    try {
      const result = await muteChatRoom(room.id, muted, mentionNotifications);
      if (!isCapturedAccountCurrent(captured)) return;
      applyRooms(
        roomsRef.current.map(item => item.id === room.id
          ? mergeRoomSnapshotFields(item, result.room, ['muted', 'mentionNotifications'])
          : item),
        undefined,
        { captured, confirmRoomFields: { roomId: room.id, fields: ['muted', 'mentionNotifications'] } },
      );
      showToast(muted ? `Notifications off for ${roomDisplayTitle(previousRoom, me)}` : `Notifications on for ${roomDisplayTitle(previousRoom, me)}`);
    } catch (e) {
      if (!isCapturedAccountCurrent(captured)) return;
      applyRooms(
        roomsRef.current.map(item => item.id === room.id
          && item.muted === muted
          && item.mentionNotifications === mentionNotifications
          ? { ...item, muted: previousRoom.muted, mentionNotifications: previousRoom.mentionNotifications }
          : item),
        undefined,
        { captured, confirmRoomFields: { roomId: room.id, fields: ['muted', 'mentionNotifications'] } },
      );
      setError(e instanceof Error ? e.message : 'Notifications could not be changed.');
    } finally {
      if (isCapturedAccountCurrent(captured)) {
        notificationBusyRef.current = false;
        setNotificationBusy(false);
      }
    }
  }

  const toggleRoomPin = (room: ChatRoom, onDone?: () => void) => act(async () => {
    const captured = captureAccount();
    const previousPinned = roomsRef.current.find(item => item.id === room.id)?.pinned ?? room.pinned;
    const pinned = !previousPinned;
    applyRooms(
      roomsRef.current.map(item => item.id === room.id ? { ...item, pinned } : item),
      undefined,
      { captured, fieldRevision: 'pending' },
    );
    try {
      await pinChatRoom(room.id, pinned);
      if (!isCapturedAccountCurrent(captured)) return;
      applyRooms(
        roomsRef.current.map(item => item.id === room.id ? { ...item, pinned } : item),
        undefined,
        { captured, confirmRoomFields: { roomId: room.id, fields: ['pinned'] } },
      );
      onDone?.();
      void refreshRooms().catch(() => undefined);
    } catch (e) {
      if (isCapturedAccountCurrent(captured)) {
        applyRooms(
          roomsRef.current.map(item => item.id === room.id && item.pinned === pinned
            ? { ...item, pinned: previousPinned }
            : item),
          undefined,
          { captured, confirmRoomFields: { roomId: room.id, fields: ['pinned'] } },
        );
      }
      throw e;
    }
  });

  const persistQueue = useCallback((entries: QueuedRoomEntry[], options?: { alreadyCommitted?: true }) => {
    // Queue order is send order, album photos as one block.
    // Every snapshot sorts here so no flusher or reload can
    // interleave a later message into an album. The save
    // merges into storage on a serialized chain, so this
    // snapshot going stale while the headless flush removes
    // or updates an entry cannot lose that change.
    const sorted = sortQueuedEntries(entries);
    queueRef.current = sorted;
    setQueue(sorted);
    const owner = queueOwnerRef.current || n.user?.id || 'guest';
    // Saving before the saved queue loads would erase entries from
    // the last session. The load merge saves the full queue once.
    if (queueLoadedOwnerRef.current !== owner) return;
    // Strict voice enqueue has already durably merged its new entry.
    // All other live changes use this ordinary serialized save path.
    // Do not write the same full queue again unless another ordinary
    // snapshot is pending, in flight, or failed and needs a retry.
    if (options?.alreadyCommitted && !hasUnsettledRoomQueueSave(owner)) return;
    void saveRoomQueue(owner, sorted);
  }, [n.user?.id]);

  // Unsend landed messages with a persisted retry. The record
  // lands in storage before the delete runs, and only a server
  // confirmed delete clears it: an offline cancel of a landed
  // album used to drop the record and leave the photos behind.
  const unsendRetryInFlightRef = useRef(false);
  const unsendMessagesPersisted = useCallback(async (
    owner: string,
    items: { roomId: string; messageId: string }[],
  ) => {
    if (!owner || !items.length) return;
    const generation = roomQueueAccountGeneration(owner);
    const current = () => roomQueueAccountGeneration(owner) === generation;
    await recordPendingMessageUnsends(owner, items);
    if (!current()) return;
    // The record is scoped to its owner. After an account switch
    // the delete must not run under the new account session: it
    // stays persisted and retries when the owner returns.
    if (owner && queueOwnerRef.current && queueOwnerRef.current !== owner) return;
    const token = await oracleSessionTokenForOwner(owner).catch(() => null);
    if (!token || !current() || queueOwnerRef.current !== owner) return;
    const done: typeof items = [];
    await Promise.all(items.map(async item => {
      try {
        await deleteRoomMessage(item.roomId, item.messageId, token);
        done.push(item);
      } catch (error) {
        // A permanent answer clears the record. Every other
        // failure stays persisted for the next retry.
        if (isPermanentPendingUnsendFailure(error)) done.push(item);
      }
    }));
    if (done.length && current()) await clearPendingMessageUnsends(owner, done);
  }, []);
  const retryPendingUnsends = useCallback(async () => {
    const owner = queueOwnerRef.current;
    if (!owner || unsendRetryInFlightRef.current) return;
    const generation = roomQueueAccountGeneration(owner);
    unsendRetryInFlightRef.current = true;
    try {
      const pending = await loadPendingMessageUnsends(owner);
      if (pending.length && queueOwnerRef.current === owner && roomQueueAccountGeneration(owner) === generation) {
        await unsendMessagesPersisted(owner, pending);
      }
    } finally {
      unsendRetryInFlightRef.current = false;
    }
  }, [unsendMessagesPersisted]);

  const uploadProgressLabelFor = (entry: QueuedRoomEntry): string => (
    entry.kind === 'document' ? 'Uploading document'
      : entry.kind === 'image'
        ? (entry.albumCount && entry.albumCount > 1
          ? `Uploading photo ${(entry.albumIndex ?? 0) + 1} of ${entry.albumCount}`
          : 'Uploading HD photo')
        : entry.kind === 'voice' ? 'Uploading audio' : 'Uploading video'
  );

  const flushQueue = useCallback(async (retryAlbumId?: string) => {
    // A manual retry names one album only. Only its entries
    // lose their park and only its failed state clears.
    // Other albums and other rooms keep theirs untouched.
    const clearAlbumRetryState = (albumId: string) => {
      clearQueueEntryRetriesForAlbum(queueRef.current, albumId);
      setUploadFailedAlbumIds(current => {
        if (!current.has(albumId)) return current;
        const next = new Set(current);
        next.delete(albumId);
        return next;
      });
    };
    if (flushingRef.current) {
      // Manual retry during a running flush clears that
      // album park now so the running loop can pick it up.
      // The rerun at the end covers whatever it passed.
      if (retryAlbumId) clearAlbumRetryState(retryAlbumId);
      flushAgainRef.current = {
        retryAlbumId: retryAlbumId ?? flushAgainRef.current?.retryAlbumId ?? null,
      };
      return;
    }
    if (!retryAlbumId && Date.now() < queueRetryAtRef.current) return;
    const owner = queueOwnerRef.current;
    if (!owner) return;
    const generation = roomQueueAccountGeneration(owner);
    const queueCurrent = () => roomQueueAccountGeneration(owner) === generation;
    const captured = captureAccount();
    if (!queueLoadedOwnerRef.current) return;
    if (owner && queueLoadedOwnerRef.current !== owner) return;
    if (retryAlbumId) clearAlbumRetryState(retryAlbumId);
    flushingRef.current = true;
    void retryPendingUnsends();
    let uploadedAny = false;
    let claimedEntry: { clientId: string; token: string } | null = null;
    pruneOrphanQueueClaims();
    try {
      while (queueRef.current.length > 0) {
        if (!queueCurrent() || queueOwnerRef.current !== owner || !isCapturedAccountCurrent(captured)) break;
        if (claimedEntry) {
          releaseQueueEntryClaim(claimedEntry.clientId, claimedEntry.token);
          claimedEntry = null;
        }
        // Terminal entries leave the in memory queue without
        // sending again: cancelled by me, dropped as poison by
        // either flusher, or already landed headless. A landed
        // bubble stays until its confirmation or a refresh
        // replaces it; cancelled and dropped bubbles go now.
        const terminal = partitionTerminalRoomQueue(queueRef.current);
        if (terminal) {
          persistQueue(terminal.remaining);
          terminal.terminal.forEach(entry => {
            clearQueueEntryRetry(entry.clientId);
            void removeQueuedFile(entry.fileUri);
            void removeQueuedFile(entry.lensOverlayUri);
          });
          if (terminal.hasDone) uploadedAny = true;
          if (terminal.goneClientIds.size) {
            setMessages(current => current.filter(item => !(item.queued
              && item.clientMessageId !== undefined && terminal.goneClientIds.has(item.clientMessageId))));
          }
          if (terminal.hasDropped) setError('Message did not send 🐣');
          continue;
        }
        // Shared park registry, including failures the headless
        // flush recorded while this screen was away. The planner
        // reads it only for each room head, not the whole queue.
        const picked = nextQueuedEntry(queueRef.current, null, Date.now());
        if (!picked) break;
        // Account switch mid-flush: stop before sending the old account
        // queue with the new account session or writing it into the new
        // account storage. Entries stay saved under the old account and
        // the server dedupes by client id if one already landed.
        if (queueOwnerRef.current !== owner || !isCapturedAccountCurrent(captured)) break;
        const entry = picked;
        // Claim before sending so the headless bridge flush
        // does not upload the same entry at the same time. A
        // live headless claim owns this room head only: the
        // pick skips claimed heads so other rooms keep sending.
        // Only this claim owner token releases it at the top of
        // the next loop and in the finally, and an orphan claim
        // is pruned past its window.
        const claimToken = claimQueueEntryWithToken(entry.clientId, owner);
        // Lost the claim race to the headless flush. That room
        // head is uploading there; other rooms still send. The
        // pick above skips claimed heads, so this only fires on
        // a race, and the short park stops a spin on this room.
        if (!claimToken) {
          const retryAt = recordQueueClaimRacePark(entry.clientId);
          // One wake at park expiry. The plain interval
          // beat could leave this entry sitting long past
          // the short claim race park.
          if (!queueClaimRetryTimerRef.current
            || retryAt < queueClaimRetryAtRef.current) {
            if (queueClaimRetryTimerRef.current) {
              clearTimeout(queueClaimRetryTimerRef.current);
            }
            queueClaimRetryAtRef.current = retryAt;
            queueClaimRetryTimerRef.current = setTimeout(() => {
              queueClaimRetryTimerRef.current = null;
              queueClaimRetryAtRef.current = 0;
              void flushQueueRef.current();
            }, Math.max(0, retryAt - Date.now()));
          }
          continue;
        }
        claimedEntry = { clientId: entry.clientId, token: claimToken };
        // A new OTP can replace the token before the UI/account refs
        // update. Pin the verified owner token through all media awaits.
        const token = await oracleSessionTokenForOwner(owner).catch(() => null);
        if (!token || !queueCurrent() || queueOwnerRef.current !== owner || !isCapturedAccountCurrent(captured)) break;
        if (isQueueEntryTerminal(entry)) continue;
        try {
          let message: RoomMessage;
          if (entry.kind === 'text') {
            message = await sendRoomMessage(entry.roomId, {
              kind: 'text', text: entry.text, replyTo: entry.replyTo, clientMessageId: entry.clientId,
            }, token);
          } else if (entry.kind === 'steps') {
            if (!entry.steps) throw new Error('Steps could not be read. Please try again.');
            message = await sendRoomMessage(entry.roomId, {
              kind: 'steps', text: entry.text, steps: entry.steps,
              replyTo: entry.replyTo, clientMessageId: entry.clientId,
            }, token);
          } else if (entry.kind === 'document') {
            if (!entry.fileUri) throw new Error('Document file not found.');
            startUploadProgress(entry, 'Uploading document');
            try {
              message = await uploadRoomDocument(
                entry.roomId, entry.fileUri, entry.mimeType || 'application/octet-stream',
                entry.fileName || 'document.bin', entry.text, entry.replyTo, entry.clientId, reportUploadProgress(entry, uploadProgressLabelFor(entry)), token,
              );
            } finally { clearUploadProgress(entry.clientId); }
          } else if (entry.kind === 'image') {
            if (!entry.fileUri) throw new Error('Media file not found.');
            startUploadProgress(entry, entry.albumCount && entry.albumCount > 1 ? `Uploading photo ${(entry.albumIndex ?? 0) + 1} of ${entry.albumCount}` : 'Uploading HD photo');
            try {
              message = await uploadRoomImage(
                entry.roomId, entry.fileUri, entry.mimeType || 'image/jpeg',
                entry.text, entry.replyTo, reportUploadProgress(entry, uploadProgressLabelFor(entry)),
                {
                  filter: entry.filter as RoomMediaFilter | undefined,
                  filterIntensity: entry.filterIntensity,
                  lensSpec: entry.lensSpec,
                  lensOverlayBase64: entry.lensOverlayUri ? await queuedFileBase64(entry.lensOverlayUri) : undefined,
                  clientMessageId: entry.clientId,
                  width: entry.width,
                  height: entry.height,
                  original: entry.original,
                  albumId: entry.albumId,
                  albumIndex: entry.albumIndex,
                  albumCount: entry.albumCount,
                  fileName: entry.fileName,
                }, token,
              );
            } finally { clearUploadProgress(entry.clientId); }
          } else if (entry.kind === 'voice' && entry.audioFile) {
            if (!entry.fileUri) throw new Error('Audio file not found.');
            startUploadProgress(entry, 'Uploading audio');
            try {
              message = await uploadRoomAudio(
                entry.roomId, entry.fileUri, entry.mimeType || 'application/octet-stream',
                entry.fileName || 'audio.bin', entry.text, entry.replyTo, entry.clientId, reportUploadProgress(entry, uploadProgressLabelFor(entry)), undefined, token,
              );
            } finally { clearUploadProgress(entry.clientId); }
          } else if (entry.kind === 'video') {
            if (!entry.fileUri) throw new Error('Video file not found.');
            startUploadProgress(entry, 'Uploading video');
            try {
              message = await uploadRoomVideo(
                entry.roomId, entry.fileUri, entry.mimeType || 'video/mp4',
                entry.text, entry.durationMs || 0, entry.replyTo, reportUploadProgress(entry, uploadProgressLabelFor(entry)),
                { fileName: entry.fileName || 'video.mp4', clientMessageId: entry.clientId }, token,
              );
            } finally { clearUploadProgress(entry.clientId); }
          } else if (entry.kind === 'voice') {
            if (!entry.fileUri) throw new Error('Voice file not found.');
            startUploadProgress(entry, 'Uploading voice note');
            try {
              message = await uploadRoomAudio(
                entry.roomId, entry.fileUri, entry.mimeType || 'audio/mp4',
                entry.fileName || 'voice.m4a', entry.text, entry.replyTo, entry.clientId, reportUploadProgress(entry, uploadProgressLabelFor(entry)),
                { voiceNote: true, waveform: entry.waveform, durationMs: entry.durationMs }, token,
              );
            } finally { clearUploadProgress(entry.clientId); }
          } else {
            if (!entry.fileUri) throw new Error('Media file not found.');
            const dataBase64 = await queuedFileBase64(entry.fileUri);
            message = await sendRoomMessage(entry.roomId, {
              kind: entry.kind,
              text: entry.text || undefined,
              replyTo: entry.replyTo,
              mimeType: entry.mimeType,
              dataBase64,
              durationMs: entry.durationMs,
              waveform: entry.waveform,
              width: entry.width,
              height: entry.height,
              original: entry.original,
              filter: entry.filter as RoomMediaFilter | undefined,
              filterIntensity: entry.filterIntensity,
              clientMessageId: entry.clientId,
              fileName: entry.fileName,
            }, token);
          }
          // A late acknowledgement after account deletion cannot bring
          // back deleted queue metadata. A normal switch keeps unsends.
          if (!queueCurrent()) {
            void removeQueuedFile(entry.fileUri);
            void removeQueuedFile(entry.lensOverlayUri);
            takeDeferredQueueFileCleanup(entry.clientId).forEach(uri => void removeQueuedFile(uri));
            break;
          }
          if (isQueueEntryCancelled(entry)) {
            // Cancelled while this message was already uploading. The
            // upload cannot be recalled, so unsend it instead of
            // letting a cancelled message appear. The unsend
            // persists until the server confirms, so an offline
            // delete retries instead of leaving it behind. An
            // account switch during the upload must not skip this:
            // the pending unsend records under the old account and
            // retries when that account returns, while the new
            // account queue and screen stay untouched.
            void unsendMessagesPersisted(owner, [{ roomId: entry.roomId, messageId: message.id }]);
            void removeQueuedFile(entry.fileUri);
            void removeQueuedFile(entry.lensOverlayUri);
            takeDeferredQueueFileCleanup(entry.clientId).forEach(uri => void removeQueuedFile(uri));
            if (queueOwnerRef.current !== owner || !isCapturedAccountCurrent(captured)) break;
            persistQueue(queueRef.current.filter(item => item.clientId !== entry.clientId));
            setMessages(current => current.filter(item => item.id !== message.id && !(item.queued && item.clientMessageId === entry.clientId && item.userId === message.userId)));
            continue;
          }
          if (queueOwnerRef.current !== owner || !isCapturedAccountCurrent(captured)) break;
          uploadedAny = true;
          markQueueEntryDone(entry.clientId);
          clearQueueEntryRetry(entry.clientId);
          if (entry.albumId) {
            const landed = landedAlbumRef.current.get(entry.albumId) ?? { roomId: entry.roomId, ids: new Set<string>() };
            landed.ids.add(message.id);
            landedAlbumRef.current.set(entry.albumId, landed);
            setUploadFailedAlbumIds(current => { if (!current.has(entry.albumId!)) return current; const next = new Set(current); next.delete(entry.albumId!); return next; });
          }
          persistQueue(queueRef.current.filter(item => item.clientId !== entry.clientId));
          void removeQueuedFile(entry.fileUri);
          void removeQueuedFile(entry.lensOverlayUri);
          // The confirmed bubble keeps its tap order for the
          // session and the movable rows resort, so an album
          // tapped before a text stays above it even when the
          // text bubble painted first while the album copied.
          const confirmed = typeof entry.queueSeq === 'number'
            ? { ...message, queueSeq: entry.queueSeq }
            : message;
          setMessages(current => {
            const localIndex = current.findIndex(item => item.queued && item.clientMessageId === entry.clientId && item.userId === message.userId);
            if (localIndex < 0) return current;
            if (current.some(item => item.id === message.id)) {
              return resortQueuedBubbles(current
                .filter(item => item.clientMessageId !== entry.clientId || item.userId !== message.userId || !item.queued)
                .map(item => item.id === message.id
                  ? item.deleted ? item : { ...mergeRoomMessageReceiptState(item, protectRoomReplyQuote(item, confirmed, searchDeletedIds(entry.roomId))), queueSeq: confirmed.queueSeq }
                  : item));
            }
            const next = [...current];
            // The server may have already deleted this confirmed
            // message (or its quoted target) while the send resolved.
            if (searchDeletedIds(entry.roomId)?.has(message.id)) return current.filter((_item, index) => index !== localIndex);
            next[localIndex] = mergeRoomMessageReceiptState(next[localIndex], protectRoomReplyQuote(next[localIndex], confirmed, searchDeletedIds(entry.roomId)));
            return resortQueuedBubbles(next);
          });
        } catch (e) {
          if (!queueCurrent() || queueOwnerRef.current !== owner || !isCapturedAccountCurrent(captured)) break;
          if (isQueueEntryCancelled(entry)) {
            // Cancelled in flight and the upload then failed.
            // That is the cancel settling, not a send failure:
            // no park, no failed album state, no error, and the
            // files the cancel deferred delete now.
            clearQueueEntryRetry(entry.clientId);
            persistQueue(queueRef.current.filter(item => item.clientId !== entry.clientId));
            void removeQueuedFile(entry.fileUri);
            void removeQueuedFile(entry.lensOverlayUri);
            takeDeferredQueueFileCleanup(entry.clientId).forEach(uri => void removeQueuedFile(uri));
            setMessages(current => current.filter(item => !(item.queued && item.clientMessageId === entry.clientId && item.userId === meRef.current)));
            continue;
          }
          const text = e instanceof Error ? e.message : '';
          const status = (e as { status?: number } | null)?.status;
          // Shared with the headless flush: retryable failures
          // never drop the message, a real client error burns
          // one persisted attempt and drops after two tries.
          const failure = queueSendFailure(entry, status, text);
          const attempts = failure.attempts;
          if (failure.drop) {
            markQueueEntryDropped(entry.clientId);
            clearQueueEntryRetry(entry.clientId);
            persistQueue(queueRef.current.filter(item => item.clientId !== entry.clientId));
            void removeQueuedFile(entry.fileUri);
            void removeQueuedFile(entry.lensOverlayUri);
            setMessages(current => current.filter(item => !(item.queued && item.clientMessageId === entry.clientId && item.userId === meRef.current)));
            setError(text || 'Message did not send 🐣');
            continue;
          }
          if (attempts !== entry.attempts) {
            persistQueue(queueRef.current.map(item => item.clientId === entry.clientId ? { ...item, attempts } : item));
          }
          // This entry backs off alone. Other rooms keep sending.
          // After the failure cap it parks with the paused album
          // state or an honest saved message note. A manual retry
          // clears the park at once.
          const failures = (queueEntryRetry(entry.clientId)?.failures ?? 0) + 1;
          const delay = status === 429 ? 60000 : queueRetryDelayMs(failures);
          recordQueueEntryFailure(entry.clientId, failures, Date.now() + delay);
          if (entry.albumId) setUploadFailedAlbumIds(current => current.has(entry.albumId!) ? current : new Set(current).add(entry.albumId!));
          if (failures >= QUEUE_PARK_AFTER_FAILURES) {
            setError('One message could not send yet. It is saved here and will retry later.');
          }
          if (status === 429) {
            queueRetryAtRef.current = Date.now() + 60000;
            break;
          }
          continue;
        }
      }
    } finally {
      if (claimedEntry) releaseQueueEntryClaim(claimedEntry.clientId, claimedEntry.token);
      flushingRef.current = false;
      if (uploadedAny && queueCurrent() && isCapturedAccountCurrent(captured)) void refreshRooms().catch(() => undefined);
      const again = flushAgainRef.current;
      flushAgainRef.current = null;
      if (again && queueRef.current.length) void flushQueueRef.current(again.retryAlbumId ?? undefined);
    }
  }, [persistQueue, refreshRooms, captureAccount, isCapturedAccountCurrent, reportUploadProgress, startUploadProgress, clearUploadProgress, unsendMessagesPersisted, retryPendingUnsends, searchDeletedIds]);
  flushQueueRef.current = flushQueue;

  const enqueueMessage = useCallback(async (entry: QueuedRoomEntry, captured: CapturedAccount = captureAccount(), onQueued?: () => void) => {
    // Reserve this tap queue place before the async file copy,
    // so a later tap that copies faster cannot send first.
    const reservation = reserveQueueOrder(entry.roomId);
    entry = { ...entry, queueSeq: entry.queueSeq ?? reservation.seq };
    try {
    const owner = queueOwnerRef.current;
    if (!isCapturedAccountCurrent(captured)) return false;
    let next = entry;
    // A failed durable copy fails the enqueue before any queue
    // row or queued bubble exists, and clears the copy already
    // made for the other file. Queueing the volatile source
    // uri left a saved looking message that could never send
    // once the picker cache was cleaned.
    try {
      if (entry.fileUri) {
        next = { ...next, fileUri: await persistQueuedFile(entry.fileUri, entry.clientId, entry.fileName) };
      }
      if (entry.lensOverlayUri) {
        next = { ...next, lensOverlayUri: await persistQueuedFile(entry.lensOverlayUri, `${entry.clientId}-lens`, 'lens.png') };
      }
    } catch (error) {
      void removeQueuedFile(next.fileUri);
      void removeQueuedFile(next.lensOverlayUri);
      throw error;
    }
    if (!isCapturedAccountCurrent(captured) || (owner && queueOwnerRef.current !== owner)) {
      void removeQueuedFile(next.fileUri);
      void removeQueuedFile(next.lensOverlayUri);
      return false;
    }
    persistQueue([...queueRef.current.filter(item => item.clientId !== next.clientId), next]);
    if (activeRoomRef.current === next.roomId) {
      setMessages(current => current.some(item => item.clientMessageId === next.clientId
        && (item.queued || item.userId === meRef.current))
        ? current
        : resortQueuedBubbles([...current, queuedToMessage(next)]));
    }
    // Clear the sent composer/reply in the same render as the optimistic row,
    // before flush can confirm the message or an await splits the layout.
    onQueued?.();
    return true;
    } finally {
      reservation.release();
      // Flush after the release on every path. A failed
      // copy queued nothing, but a later text tapped while
      // this copy ran was order blocked behind the
      // reservation and sat unsent until the next interval
      // or foreground flush.
      void flushQueue();
    }
  }, [flushQueue, persistQueue, queuedToMessage, captureAccount, isCapturedAccountCurrent]);


  const commitVoiceDraft = async (preview: VoicePreviewDraft, captured: CapturedAccount, replyToId?: string) => {
    if (!captured.accountId || !isCapturedAccountCurrent(captured)) return false;
    const key = JSON.stringify([captured.accountId, preview.roomId]);
    let pending = pendingVoiceDraftRef.current.get(key);
    if (pending && (pending.preview !== preview || pending.state === 'copying' || pending.state === 'committing')) return false;
    const reservation = reserveQueueOrder(preview.roomId);
    if (!pending) {
      const ext = preview.uri.split(/[?#]/)[0]?.split('.').pop()?.toLowerCase();
      const mimeType = ext === 'wav' ? 'audio/wav' : ext === 'mp3' ? 'audio/mpeg'
        : ext === 'ogg' ? 'audio/ogg' : ext === 'webm' ? 'audio/webm' : 'audio/m4a';
      pending = { preview, copied: false, state: 'failed', entry: {
        clientId: newClientMessageId(), roomId: preview.roomId, kind: 'voice', text: '',
        replyTo: replyToId, mimeType, fileUri: preview.uri, fileName: `voice.${ext || 'm4a'}`,
        durationMs: preview.durationMs, waveform: preview.waveform, createdAt: Date.now(),
        attempts: 0, queueSeq: reservation.seq,
      } };
      pendingVoiceDraftRef.current.set(key, pending);
      const registered = pending;
      registered.unregister = registerStrictRoomQueueDraftCleanup(captured.accountId, registered.entry.clientId, async () => {
        registered.deleted = true;
        if (pendingVoiceDraftRef.current.get(key) === registered) pendingVoiceDraftRef.current.delete(key);
        if (generationAccountRef.current === captured.accountId && voicePreviewRef.current === preview) setVoicePreviewBoth(null);
        await deleteVoiceFile(preview.uri);
        if (registered.copied) {
          if (isQueueEntryClaimed(registered.entry.clientId)) deferQueueFileCleanup(registered.entry);
          else await removeQueuedFile(registered.entry.fileUri);
        }
      });
    }
    const draft = pending;
    const finish = () => {
      if (pendingVoiceDraftRef.current.get(key) === draft) pendingVoiceDraftRef.current.delete(key);
      draft.unregister?.();
      void deleteVoiceFile(preview.uri);
      if (isCapturedAccountCurrent(captured) && voicePreviewRef.current === preview) {
        setVoicePreviewBoth(null);
        setReplyTo(current => current?.id === draft.entry.replyTo ? null : current);
      }
    };
    try {
      if (isQueueEntryTerminal(draft.entry)) {
        if (!isQueueEntryCancelled(draft.entry) && !isQueueEntryDropped(draft.entry)) { finish(); return true; }
        throw new Error('This voice note was cancelled or could not send. Delete the preview to record another.');
      }
      if (isQueueEntryClaimed(draft.entry.clientId)) throw new Error('This voice note is already being checked or sent.');
      if (!draft.copied) {
        draft.state = 'copying';
        draft.entry = { ...draft.entry, fileUri: await persistQueuedFile(preview.uri, draft.entry.clientId, draft.entry.fileName) };
        draft.copied = true;
      }
      if (draft.deleted) {
        // Explicit account deletion may have run while the native
        // copy was outstanding and not yet known to the cleanup.
        if (draft.copied) void removeQueuedFile(draft.entry.fileUri);
        return false;
      }
      if (!isCapturedAccountCurrent(captured) || pendingVoiceDraftRef.current.get(key) !== draft) {
        draft.state = 'failed';
        return false;
      }
      draft.state = 'committing';
      const result = await commitRoomQueueEntries(captured.accountId, [draft.entry], () =>
        isCapturedAccountCurrent(captured) && pendingVoiceDraftRef.current.get(key) === draft);
      if (draft.deleted) return false;
      if (result === 'committed' || (isQueueEntryTerminal(draft.entry) && !isQueueEntryCancelled(draft.entry) && !isQueueEntryDropped(draft.entry))) {
        // A committed old-owner row still owns its durable copy even
        // when the user changed rooms/accounts during storage IO.
        if (isCapturedAccountCurrent(captured) && queueOwnerRef.current === captured.accountId && !isQueueEntryTerminal(draft.entry)) {
          persistQueue([...queueRef.current.filter(item => item.clientId !== draft.entry.clientId), draft.entry], { alreadyCommitted: true });
          if (activeRoomRef.current === preview.roomId) {
            setMessages(current => current.some(item => item.clientMessageId === draft.entry.clientId
              && (item.queued || item.userId === meRef.current)) ? current : resortQueuedBubbles([...current, queuedToMessage(draft.entry)]));
          }
        }
        finish();
        return true;
      }
      draft.state = result === 'uncertain' ? 'uncertain' : 'failed';
      if (!isCapturedAccountCurrent(captured)) return false;
      throw new Error(result === 'uncertain'
        ? 'Voice note saving is not confirmed. Tap send again to check or retry.'
        : 'Voice note could not be saved for sending. Free storage and retry.');
    } catch (error) {
      if (draft.deleted) return false;
      if (draft.state === 'copying' || draft.state === 'committing') draft.state = 'failed';
      throw error;
    } finally {
      reservation.release();
      if (isCapturedAccountCurrent(captured)) void flushQueue();
    }
  };

  const enqueueAlbum = useCallback(async (entries: QueuedRoomEntry[], captured: CapturedAccount = captureAccount()) => {
    // One reservation for the whole album block, whatever its
    // total, taken at the tap before copying starts. Later
    // taps in this room wait behind the block even when their
    // own copy finishes first.
    const reservation = reserveQueueOrder(entries[0]?.roomId ?? '');
    entries = entries.map(entry => ({ ...entry, queueSeq: entry.queueSeq ?? reservation.seq }));
    try {
    const owner = queueOwnerRef.current;
    if (!isCapturedAccountCurrent(captured)) return;
    // Copying 30 originals at once spikes memory and storage IO in a
    // heavy chat. Three at a time keeps order and stays smooth.
    const persisted = new Array<QueuedRoomEntry>(entries.length);
    let cursor = 0;
    let copyFailure: unknown = null;
    const workers = Array.from({ length: Math.min(3, entries.length) }, async () => {
      while (cursor < entries.length && !copyFailure) {
        const index = cursor++;
        const entry = entries[index]!;
        try {
          persisted[index] = entry.fileUri
            ? { ...entry, fileUri: await persistQueuedFile(entry.fileUri, entry.clientId, entry.fileName) }
            : entry;
        } catch (error) {
          copyFailure ??= error;
        }
      }
    });
    await Promise.all(workers);
    // One failed copy fails the whole album enqueue. Clear
    // every copy already made and queue nothing, instead of a
    // partial album or rows pointing at volatile picker uris.
    if (copyFailure) {
      persisted.forEach(entry => { if (entry) void removeQueuedFile(entry.fileUri); });
      throw copyFailure;
    }
    if (!isCapturedAccountCurrent(captured) || (owner && queueOwnerRef.current !== owner)) {
      persisted.forEach(entry => { void removeQueuedFile(entry.fileUri); });
      return;
    }
    const persistedClientIds = new Set(persisted.map(entry => entry.clientId));
    persistQueue([...queueRef.current.filter(item => !persistedClientIds.has(item.clientId)), ...persisted]);
    if (persisted[0] && activeRoomRef.current === persisted[0].roomId) {
      setMessages(current => {
        const knownClientIds = new Set(current
          .filter(item => item.queued || item.userId === meRef.current)
          .map(item => item.clientMessageId).filter(Boolean));
        const missing = persisted.filter(entry => !knownClientIds.has(entry.clientId));
        return missing.length ? resortQueuedBubbles([...current, ...missing.map(entry => queuedToMessage(entry))]) : current;
      });
    }
    } finally {
      reservation.release();
      // Flush after the release on every path. A failed
      // album copy queued nothing, but a later text tapped
      // while the album copied was order blocked behind
      // the album reservation and sat unsent until the
      // next interval or foreground flush.
      void flushQueue();
    }
  }, [flushQueue, persistQueue, queuedToMessage, captureAccount, isCapturedAccountCurrent]);

  useEffect(() => {
    const owner = n.user?.id ?? 'guest';
    if (queueOwnerRef.current && queueOwnerRef.current !== owner) {
      queueRef.current = [];
      setQueue([]);
      draftsByRoomRef.current.clear();
    }
    queueOwnerRef.current = owner;
    if (!signedIn) {
      queueLoadedOwnerRef.current = owner;
      return;
    }
    if (queueLoadedOwnerRef.current === owner) return;
    let alive = true;
    void loadRoomQueue(owner).then(entries => {
      if (!alive || queueOwnerRef.current !== owner) return;
      const saved = entries.filter(entry => !isQueueEntryTerminal(entry));
      const mergedQueue = mergeLoadedQueue(saved, queueRef.current);
      queueLoadedOwnerRef.current = owner;
      queueRef.current = mergedQueue;
      setQueue(mergedQueue);
      void saveRoomQueue(owner, mergedQueue);
      if (activeRoomRef.current) {
        setMessages(current => {
          const knownClientIds = new Set(current
            .filter(item => item.queued || item.userId === meRef.current)
            .map(item => item.clientMessageId).filter(Boolean));
          const missing = saved
            .filter(entry => entry.roomId === activeRoomRef.current && !knownClientIds.has(entry.clientId))
            .map(entry => queuedToMessage(entry));
          return missing.length ? resortQueuedBubbles([...current, ...missing]) : current;
        });
      }
      void flushQueue();
    });
    return () => { alive = false; };
  }, [signedIn, n.user?.id, flushQueue, queuedToMessage]);

  // The bar tracks the earliest queued album in this room and
  // advances to the next album only when the tracked one
  // drains or is cancelled. A second album sent while the
  // first uploads waits its turn instead of stealing the bar,
  // its progress and its cancel button. A drained album with
  // nothing behind it keeps the sent flash, then clears.
  useEffect(() => {
    const next = chooseAlbumUploadTrack(activeAlbumUpload, queue, activeRoomId);
    if (next !== activeAlbumUpload) {
      setActiveAlbumUpload(next);
      return undefined;
    }
    if (activeAlbumUpload && !queue.some(entry => entry.roomId === activeAlbumUpload.roomId && entry.albumId === activeAlbumUpload.albumId)) {
      const { albumId, roomId } = activeAlbumUpload;
      const timer = setTimeout(() => {
        setActiveAlbumUpload(current => current?.albumId === albumId && current.roomId === roomId ? null : current);
      }, 1200);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [activeAlbumUpload, activeRoomId, queue]);

  useEffect(() => {
    if (!queue.length) return;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void flushQueue();
    }, 20000);
    return () => clearInterval(timer);
  }, [queue.length, flushQueue]);

  useEffect(() => () => {
    if (queueClaimRetryTimerRef.current) {
      clearTimeout(queueClaimRetryTimerRef.current);
      queueClaimRetryTimerRef.current = null;
      queueClaimRetryAtRef.current = 0;
    }
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') { void flushQueue(); void retryPendingUnsends(); }
    });
    return () => sub.remove();
  }, [flushQueue, retryPendingUnsends]);

  useEffect(() => {
    const roomId = activeRoomId;
    const searchText = roomSearch.trim();
    if (!roomId || !searchText) { setSearchResults(null); return; }
    let alive = true;
    const captured = captureAccount();
    const token = openRoomTokenRef.current;
    const timer = setTimeout(() => {
      roomMessages(roomId, undefined, searchText)
        .then(result => {
          if (alive && isCapturedAccountCurrent(captured) && activeRoomRef.current === roomId && openRoomTokenRef.current === token) {
            setSearchResults({ roomId, query: searchText.toLowerCase(), messages: filterDeletedChatSearchRows(result.messages, searchAuthoritativeRows(roomId, messagesRef.current), roomId, searchDeletedIds(roomId), searchText.toLowerCase()), total: result.searchTotal, hasMore: result.hasMore, nextCursor: result.nextCursor });
          }
        })
        .catch(() => { if (alive && isCapturedAccountCurrent(captured) && activeRoomRef.current === roomId && openRoomTokenRef.current === token) setSearchResults(null); });
    }, 350);
    return () => { alive = false; clearTimeout(timer); };
  }, [activeRoomId, roomSearch, captureAccount, isCapturedAccountCurrent, searchDeletedIds, searchAuthoritativeRows]);


  // One runner for secret and silent commands.
  // Text sends and media captions share this path.
  // The command text itself never reaches the room.
  const runChatToggleCommand = async (
    roomId: string,
    text: string,
    captured: CapturedAccount,
  ): Promise<boolean> => {
    const command = chatToggleCommand(text);
    if (!command) return false;
    const field = command.kind === 'secret' ? 'secret' : 'silentSend';
    const previous = roomsRef.current.find(room => room.id === roomId)?.[field];
    // Earlier queued sends in this room belong under the old
    // setting. The toggle waits until they have all sent.
    // A send still copying holds its place through a reservation.
    const queuedRoomIds = [
      ...queueRef.current.map(entry => entry.roomId),
      ...videoUploadsRef.current.filter(record => record.state !== 'done' && record.accountId === captured.accountId).map(record => record.roomId),
      ...pendingQueueOrderReservationRoomIds(),
    ];
    if (chatToggleBlockedByQueue(command, previous, queuedRoomIds, roomId)) {
      throw new Error('Wait for queued messages in this chat to send first.');
    }
    applyRooms(
      roomsRef.current.map(room => room.id === roomId ? { ...room, [field]: command.value } : room),
      undefined,
      { captured, fieldRevision: 'pending' },
    );
    let result;
    try {
      result = command.kind === 'secret'
        ? await setChatSecret(roomId, command.value)
        : await setChatSilentSend(roomId, command.value);
    } catch (e) {
      if (isCapturedAccountCurrent(captured)) {
        applyRooms(
          roomsRef.current.map(room => room.id === roomId && room[field] === command.value
            ? { ...room, [field]: previous }
            : room),
          undefined,
          { captured, confirmRoomFields: { roomId, fields: [field] } },
        );
      }
      throw e;
    }
    if (!isCapturedAccountCurrent(captured)) return true;
    applyRooms(
      roomsRef.current.map(room => room.id === roomId
        ? mergeRoomSnapshotFields(room, result.room, [field])
        : room),
      undefined,
      { captured, confirmRoomFields: { roomId, fields: [field] } },
    );
    void hapticStrongSelection();
    showToast(command.kind === 'secret'
      ? command.value ? 'Secret chat on.' : 'Secret chat off.'
      : command.value ? 'Silent on. They will not get notifications.' : 'Silent off. Notifications are on again.');
    return true;
  };

  const renderedAccountGeneration = accountGenerationRef.current;
  const composerRoomCurrent = () => !!activeRoom && activeRoomRef.current === activeRoom.id
    && openRoomTokenRef.current === renderedOpeningToken && generationAccountRef.current === accountId
    && accountGenerationRef.current === renderedAccountGeneration && screenFocusedRef.current;

  const sendText = () => act(async () => {
    if (!activeRoom || !composerRoomCurrent() || !draftRef.current.trim()) return;
    const captured = captureAccount();
    const sentDraft = draftRef.current;
    const sentRoomId = activeRoom.id;
    const sentOpening = openRoomTokenRef.current;
    const composerStillCurrent = () => activeRoomRef.current === sentRoomId
      && openRoomTokenRef.current === sentOpening;
    const sentReplyToId = replyTo?.id;
    const sentEditingId = editing?.id;
    // Toggle commands are never messages.
    // Replying still runs the command and clears the reply.
    // Editing stays exact text and never runs a command.
    const secretCommand = editing ? null : secretChatCommand(draftRef.current);
    const silentCommand = editing ? null : silentChatCommand(draftRef.current);
    if (secretCommand !== null || silentCommand !== null) {
      await runChatToggleCommand(sentRoomId, sentDraft, captured);
      if (!isCapturedAccountCurrent(captured)) return;
      if (composerStillCurrent()) setReplyTo(current => current?.id === sentReplyToId ? null : current);
      if (activeRoomRef.current === sentRoomId && draftRef.current === sentDraft) setDraft('');
      if (draftsByRoomRef.current.get(sentRoomId) === sentDraft) draftsByRoomRef.current.delete(sentRoomId);
      if (composerStillCurrent()) setShowEmoji(false);
      return;
    }
    const finishSentDraft = () => {
      if (activeRoomRef.current === sentRoomId && draftRef.current === sentDraft) setDraft('');
      // Never erase a newer draft saved during a room switch.
      if (draftsByRoomRef.current.get(sentRoomId) === sentDraft) draftsByRoomRef.current.delete(sentRoomId);
      if (composerStillCurrent()) setShowEmoji(false);
    };
    if (sentEditingId) {
      const updated = await editRoomMessage(sentRoomId, sentEditingId, sentDraft.trim());
      if (!isCapturedAccountCurrent(captured)) return;
      if (activeRoomRef.current === sentRoomId) {
        // Merge, never blind replace: a delete, reaction or receipt
        // that landed while the edit was in flight stays.
        setMessages(current => current.map(item => item.id === updated.id
          ? mergeEditedRoomMessage(item, protectRoomReplyQuote(item, updated, searchDeletedIds(sentRoomId)))
          : item));
      }
      if (composerStillCurrent()) setEditing(current => current?.id === sentEditingId ? null : current);
      finishSentDraft();
    } else {
      await enqueueMessage({
        clientId: newClientMessageId(), roomId: sentRoomId, kind: 'text',
        text: sentDraft.trim(), replyTo: sentReplyToId, createdAt: Date.now(), attempts: 0,
      }, captured, () => {
        if (!isCapturedAccountCurrent(captured)) return;
        if (composerStillCurrent()) setReplyTo(current => current?.id === sentReplyToId ? null : current);
        finishSentDraft();
      });
    }
  });

  const startChatGame = (gameType: ChatGameType) => act(async () => {
    if (!activeRoom) return;
    const captured = captureAccount();
    const roomId = activeRoom.id;
    const replyToId = replyTo?.id;
    const message = await createRoomGame(roomId, gameType, newClientMessageId());
    if (!isCapturedAccountCurrent(captured)) return;
    if (activeRoomRef.current === roomId) {
      setMessages(current => insertMessageInOrder(current, message));
      setReplyTo(current => current?.id === replyToId ? null : current);
      setShowAttach(false);
    }
    // Own game invite updates the preview only. Passing the room
    // as active cleared its unread badge even when older unread
    // messages were still unseen above.
    applyRooms(applyMessageToRooms(roomsRef.current, message, me, null), undefined, { unread: 'local', captured });
  });

  const reopenChatGame = async (message: RoomMessage) => {
    if (!message.game || message.deleted || gameInFlightRef.current.has(message.id)) return;
    const captured = captureAccount();
    gameInFlightRef.current.add(message.id);
    try {
      await startChatGame(message.game.gameType);
    } finally {
      if (isCapturedAccountCurrent(captured)) gameInFlightRef.current.delete(message.id);
    }
  };

  const handleGameAction = useCallback(async (message: RoomMessage, action: ChatGameAction) => {
    if (!message.game || message.deleted || gameInFlightRef.current.has(message.id)) return;
    const captured = captureAccount();
    const roomId = message.roomId;
    const expectedVersion = message.game.version;
    const optimistic = optimisticChatGameAction(message.game, me, action);
    gameInFlightRef.current.add(message.id);
    setGameBusyIds(current => new Set(current).add(message.id));
    if (optimistic) {
      setMessages(current => current.map(item => item.id === message.id
        && !item.deleted && item.game?.version === expectedVersion
        ? { ...item, game: optimistic }
        : item));
    }
    setError('');
    try {
      const updated = await actOnRoomGame(roomId, message.id, action, expectedVersion);
      if (!isCapturedAccountCurrent(captured) || activeRoomRef.current !== roomId) return;
      // Version guard: a socket update with a newer version that
      // landed during this request wins over the HTTP snapshot.
      setMessages(current => current.map(item => item.id === updated.id
        && !item.deleted && !!item.game && !!updated.game && !updated.deleted
        && shouldApplyGameHttpUpdate(item.game?.version, updated.game?.version)
        ? mergeRoomMessageReceiptState(updated, { ...item, game: updated.game })
        : item));
    } catch (e) {
      if (!isCapturedAccountCurrent(captured) || activeRoomRef.current !== roomId) return;
      const fresh = (e as Error & { gameMessage?: RoomMessage }).gameMessage;
      setMessages(current => current.map(item => {
        if (item.id !== message.id || item.deleted || !item.game) return item;
        if (fresh?.game && !fresh.deleted && shouldApplyGameHttpUpdate(item.game?.version, fresh.game?.version)) {
          return mergeRoomMessageReceiptState(fresh, { ...item, game: fresh.game });
        }
        if (fresh) return item;
        // Roll back only while the exact optimistic game is still
        // on screen. A newer socket state must not be erased.
        return shouldRollbackGameAction(item.game, optimistic)
          ? { ...item, game: message.game }
          : item;
      }));
      setError(e instanceof Error ? e.message : 'That move did not work. Please try again.');
    } finally {
      if (isCapturedAccountCurrent(captured)) gameInFlightRef.current.delete(message.id);
      if (isCapturedAccountCurrent(captured)) {
        setGameBusyIds(current => {
          if (!current.has(message.id)) return current;
          const next = new Set(current);
          next.delete(message.id);
          return next;
        });
      }
    }
  }, [me, captureAccount, isCapturedAccountCurrent]);

  const sendStickerEmoji = (emoji: string) => act(async () => {
    if (!activeRoom) return;
    const captured = captureAccount();
    const roomId = activeRoom.id;
    const replyToId = replyTo?.id;
    await enqueueMessage({
      clientId: newClientMessageId(), roomId, kind: 'text',
      text: emoji, replyTo: replyToId, createdAt: Date.now(), attempts: 0,
    }, captured);
    if (!isCapturedAccountCurrent(captured)) return;
    setReplyTo(current => current?.id === replyToId ? null : current);
    setShowEmoji(false);
    setStickerMode(false);
  });

  // Do not rerender the music party on every keystroke, or let a delayed
  // party reply update a conversation the user left and reopened.
  const onPartyMusic = useCallback((next: RoomMusicState) => {
    if (generationAccountRef.current === accountId && accountGenerationRef.current === renderedAccountGeneration
      && openRoomTokenRef.current === renderedOpeningToken && activeRoomRef.current === next.roomId) applyMusic(next);
  }, [accountId, renderedAccountGeneration, renderedOpeningToken, applyMusic]);

  const sendSteps = () => act(async () => {
    if (!activeRoom) return;
    const captured = captureAccount();
    const roomId = activeRoom.id;
    const replyToId = replyTo?.id;
    const status = await getHealthStatus(captured.accountId).catch(() => null);
    if (!status?.enabled) throw new Error(`Connect ${HEALTH_PROVIDER_NAME} first to send your steps.`);
    const date = localDate();
    const summary = await readHealthSummary(date, captured.accountId);
    if (summary.steps === null) throw new Error('Steps could not be read. Please try again.');
    const steps = Math.round(summary.steps);
    const snapshot = {
      steps,
      goal: n.profile.dailyStepsGoal && n.profile.dailyStepsGoal > 0 ? n.profile.dailyStepsGoal : 8000,
      distanceKm: stepsDistanceKm(steps, n.profile.height),
      burnKcal: stepsKcal(steps, n.profile.weight),
      date,
      capturedAt: Date.now(),
      source: HEALTH_PROVIDER_NAME,
    };
    if (!isCapturedAccountCurrent(captured)) return;
    await enqueueMessage({
      clientId: newClientMessageId(), roomId, kind: 'steps',
      text: stepsSnapshotText(snapshot), steps: snapshot,
      replyTo: replyToId, createdAt: Date.now(), attempts: 0,
    }, captured);
    if (!isCapturedAccountCurrent(captured)) return;
    setReplyTo(current => current?.id === replyToId ? null : current);
    setShowAttach(false);
  });

  const pickGalleryAssets = async (limit: number, mediaTypes: Array<'images' | 'videos'> = ['images', 'videos']) => withSystemPicker(async () => {
    // Android's system photo picker grants access to the selected URIs;
    // denying broad media access must not block selecting an attachment.
    if (Platform.OS !== 'android') {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) throw new Error('Photo permission was not granted.');
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes,
      quality: 1,
      allowsMultipleSelection: true,
      selectionLimit: limit,
      orderedSelection: true,
      exif: true,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
    });
    return picked.canceled ? [] : picked.assets;
  });

  const toPickedPhoto = (asset: ImagePicker.ImagePickerAsset): PickedAlbumPhoto => {
    if ((asset.fileSize ?? 0) > ROOM_IMAGE_MAX_BYTES) throw new Error('One photo is larger than 25 MB. Remove it and try again.');
    const mimeType = roomImageMimeType(asset.mimeType, asset.uri);
    if (!mimeType) throw new Error('One photo format is not supported. Use the file button for TIFF, BMP or SVG photos.');
    return {
      uri: asset.uri,
      exif: asset.exif,
      mimeType,
      fileName: asset.fileName || `photo.${classifyRoomMediaFile(mimeType, asset.uri)?.extension || 'jpg'}`,
      size: asset.fileSize ?? undefined,
      width: asset.width,
      height: asset.height,
    };
  };

  const withAlbumDisplayUris = async (photos: PickedAlbumPhoto[]): Promise<PickedAlbumPhoto[]> => {
    const results = new Array<PickedAlbumPhoto>(photos.length);
    let cursor = 0;
    const workers = Array.from({ length: Math.min(3, photos.length) }, async () => {
      while (cursor < photos.length) {
        const index = cursor++;
        const photo = photos[index]!;
        if (!['image/jpeg', 'image/heic', 'image/heif'].includes(photo.mimeType)) {
          results[index] = photo;
          continue;
        }
        try {
          results[index] = {
            ...photo,
            displayUri: await orientedPhotoDisplayUri(photo.uri, {
              exif: photo.exif,
              maxSide: 1080,
              quality: 0.9,
              width: photo.width,
              height: photo.height,
            }),
          };
        } catch {
          results[index] = photo;
        }
      }
    });
    await Promise.all(workers);
    return results;
  };

  const sendGalleryMedia = async (mediaTypes: Array<'images' | 'videos'> = ['images', 'videos']) => {
    setShowAttach(false);
    if (!activeRoom) return;
    const captured = captureAccount();
    const roomId = activeRoom.id;
    const wasSecret = activeRoom.secret === true;
    const roomToken = openRoomTokenRef.current;
    const replyToId = replyTo?.id;
    const draftAtTap = draftRef.current;
    const caption = draftAtTap.trim();
    await act(async () => {
      const assets = (await pickGalleryAssets(ROOM_MEDIA_MAX_ITEMS, mediaTypes)).slice(0, ROOM_MEDIA_MAX_ITEMS);
      if (!assets.length || !isCapturedAccountCurrent(captured)) return;
      if (!secretPickerStillOpen(roomId, wasSecret)) return;
      // Photos only with two or more keeps the album tray, where
      // caption and order can still be checked before sending.
      if (assets.length > 1 && assets.every(asset => asset.type !== 'video')) {
        const photos = assets.slice(0, ROOM_ALBUM_MAX_PHOTOS).map(toPickedPhoto);
        const displayPhotos = await withAlbumDisplayUris(photos);
        if (!isCapturedAccountCurrent(captured)) return;
        if (!secretPickerStillOpen(roomId, wasSecret)) return;
        if (activeRoomRef.current !== roomId || openRoomTokenRef.current !== roomToken) return;
        setAlbumDraft({ id: ++albumDraftSequenceRef.current, roomToken, photos: displayPhotos, caption, sourceDraft: draftAtTap, accountId: captured.accountId, generation: captured.generation, roomId, replyToId });
        return;
      }
      // Mixed pick, many videos, or one item: validate every
      // item first so a bad file never leaves a half sent set,
      // then send in selection order. Photo runs form one
      // album each, videos go one by one between them, and
      // caption plus reply ride on the first item only.
      type ReadyVideo = { asset: ImagePicker.ImagePickerAsset; mimeType: string; fileName: string };
      const ready = new Map<ImagePicker.ImagePickerAsset, PickedAlbumPhoto | ReadyVideo>();
      for (const asset of assets) {
        if (asset.type === 'video') {
          if ((asset.fileSize ?? 0) > 500 * 1024 * 1024) throw new Error('One video is larger than 500 MB. Remove it and try again.');
          if ((asset.duration ?? 0) > 10 * 60 * 1000) throw new Error('One video is longer than 10 minutes. Remove it and try again.');
          const videoFormat = classifyRoomMediaFile(asset.mimeType, asset.fileName || asset.uri);
          if (!videoFormat || videoFormat.kind !== 'video') throw new Error('One video format is not supported. Use the file button to send it.');
          ready.set(asset, { asset, mimeType: videoFormat.mimeType, fileName: asset.fileName || `video.${videoFormat.extension}` });
        } else {
          ready.set(asset, toPickedPhoto(asset));
        }
      }
      const mediaCaption = await runChatToggleCommand(roomId, caption, captured) ? '' : caption;
      if (!isCapturedAccountCurrent(captured)) return;
      if (!secretPickerStillOpen(roomId, wasSecret)) return;
      const baseAt = Date.now();
      let position = 0;
      let videosStarted = 0;
      const mixedBatch = assets.length > 1 && assets.some(asset => asset.type === 'video') ? newClientMessageId() : null;
      const groups = mixedMediaGroups(assets);
      // Mixed batches use explicit independent upload identities. Older
      // app versions still show each item; no native or API change.
      const sendGroups = mixedBatch
        ? groups.flatMap(group => group.items.map(asset => ({kind: asset.type === 'video' ? 'video' as const : 'photo' as const, items: [asset] as [ImagePicker.ImagePickerAsset]})))
        : groups;
      for (const group of sendGroups) {
        if (!isCapturedAccountCurrent(captured)) return;
        const first = position === 0;
        if (group.kind === 'video') {
          const video = ready.get(group.items[0]) as ReadyVideo;
          await startVideoUpload({
            accountId: captured.accountId,
            roomId,
            clientMessageId: mixedBatch ? createMediaBatchClientId(mixedBatch, position, assets.length) : newClientMessageId(),
            fileUri: video.asset.uri,
            fileSize: video.asset.fileSize ?? undefined,
            mimeType: video.mimeType,
            fileName: video.fileName,
            caption: first ? mediaCaption : '',
            replyTo: first ? replyToId : undefined,
            durationMs: video.asset.duration ?? 0,
          });
          videosStarted += 1;
          position += 1;
        } else if (group.kind === 'photo') {
          const photo = ready.get(group.items[0]) as PickedAlbumPhoto;
          await enqueueMessage({
            clientId: mixedBatch ? createMediaBatchClientId(mixedBatch, position, assets.length) : newClientMessageId(), roomId, kind: 'image',
            text: first ? mediaCaption : '', replyTo: first ? replyToId : undefined,
            mimeType: photo.mimeType, fileUri: photo.uri,
            fileName: photo.fileName, size: photo.size, width: photo.width, height: photo.height,
            original: true, createdAt: baseAt + position, attempts: 0,
          }, captured);
          position += 1;
        } else {
          const albumId = `album-${newClientMessageId()}`;
          const entries: QueuedRoomEntry[] = group.items.map((asset, index) => {
            const photo = ready.get(asset) as PickedAlbumPhoto;
            return {
              clientId: newClientMessageId(), roomId, kind: 'image',
              text: first && index === 0 ? mediaCaption : '',
              replyTo: first && index === 0 ? replyToId : undefined,
              mimeType: photo.mimeType, fileUri: photo.uri,
              fileName: photo.fileName, size: photo.size, width: photo.width, height: photo.height,
              original: true, albumId, albumIndex: index, albumCount: group.items.length,
              createdAt: baseAt + position + index, attempts: 0,
            };
          });
          await enqueueAlbum(entries, captured);
          position += group.items.length;
        }
      }
      if (!isCapturedAccountCurrent(captured)) return;
      if (activeRoomRef.current === roomId && draftRef.current === draftAtTap) setDraft('');
      if (activeRoomRef.current === roomId) setReplyTo(current => current?.id === replyToId ? null : current);
      if (videosStarted > 0) {
        showToast(videosStarted === 1
          ? 'Video upload started. Keep the app open until it finishes.'
          : `${videosStarted} video uploads started. Keep the app open until they finish.`);
      }
    });
  };

  const addMoreAlbumPhotos = async () => {
    if (!albumDraft || albumDraftRef.current?.id !== albumDraft.id || albumSendingRef.current.has(albumDraft.id) || activeRoomRef.current !== albumDraft.roomId || openRoomTokenRef.current !== albumDraft.roomToken) return;
    const captured = { accountId: albumDraft.accountId, generation: albumDraft.generation };
    await act(async () => {
      const remaining = ROOM_ALBUM_MAX_PHOTOS - albumDraft.photos.length;
      if (remaining <= 0) return;
      // The album tray holds photos only, so its picker shows
      // photos only. Mixed photo and video picks go through
      // the Media button instead.
      const assets = await pickGalleryAssets(remaining, ['images']);
      if (!assets.length) return;
      const additions = await withAlbumDisplayUris(assets.map(toPickedPhoto).filter(photo => !albumDraft.photos.some(old => old.uri === photo.uri)));
      if (!isCapturedAccountCurrent(captured) || albumDraftRef.current?.id !== albumDraft.id || albumSendingRef.current.has(albumDraft.id)) return;
      const draftRoomSecret = roomsRef.current.find(room => room.id === albumDraft.roomId)?.secret === true;
      if (!secretPickerStillOpen(albumDraft.roomId, draftRoomSecret)) return;
      if (activeRoomRef.current !== albumDraft.roomId || openRoomTokenRef.current !== albumDraft.roomToken) return;
      setAlbumDraft(current => current && current.id === albumDraft.id && current.generation === captured.generation ? { ...current, photos: [...current.photos, ...additions].slice(0, ROOM_ALBUM_MAX_PHOTOS) } : current);
      void hapticButtonPress();
    });
  };

  const sendAlbumDraft = async () => {
    // A double tap before the sheet closes created two albums with
    // different ids, so server dedupe could not catch the duplicate.
    const draft = albumDraftRef.current;
    if (!draft || albumDraft?.id !== draft.id || activeRoomRef.current !== draft.roomId || openRoomTokenRef.current !== draft.roomToken || draft.photos.length < 1 || albumSendingRef.current.has(draft.id) || busyRef.current) return;
    const captured = { accountId: draft.accountId, generation: draft.generation };
    const draftCurrent = () => albumDraftRef.current?.id === draft.id
      && albumDraftRef.current.generation === draft.generation && albumDraftRef.current.roomToken === draft.roomToken;
    const openingCurrent = () => isCapturedAccountCurrent(captured)
      && activeRoomRef.current === draft.roomId && openRoomTokenRef.current === draft.roomToken;
    if (!isCapturedAccountCurrent(captured)) return;
    const roomId = draft.roomId;
    const replyToId = draft.replyToId;
    markAlbumSending(draft.id, true);
    // A command caption runs first and sends no caption.
    // Failure keeps the album sheet open for a retry.
    let mediaCaption = draft.caption.trim();
    try {
      if (await runChatToggleCommand(roomId, mediaCaption, captured)) mediaCaption = '';
    } catch (error) {
      markAlbumSending(draft.id, false);
      if (openingCurrent() && draftCurrent()) {
        setError(error instanceof Error ? error.message : 'That command could not run. Please try again.');
      }
      return;
    }
    if (!isCapturedAccountCurrent(captured)) {
      markAlbumSending(draft.id, false);
      return;
    }
    if (draft.photos.length === 1) {
      const photo = draft.photos[0];
      if (!photo) {
        markAlbumSending(draft.id, false);
        return;
      }
      const entry: QueuedRoomEntry = {
        clientId: newClientMessageId(),
        roomId,
        kind: 'image',
        text: mediaCaption,
        replyTo: replyToId,
        mimeType: photo.mimeType,
        fileUri: photo.uri,
        fileName: photo.fileName,
        size: photo.size,
        width: photo.width,
        height: photo.height,
        original: true,
        createdAt: Date.now(),
        attempts: 0,
      };
      const clearedForSend = openingCurrent() && draftCurrent();
      if (clearedForSend) {
        setAlbumDraft(null);
        if (draftRef.current === draft.sourceDraft) setDraft('');
        setReplyTo(current => current?.id === replyToId ? null : current);
        void hapticButtonPress();
      }
      try {
        await enqueueMessage(entry, captured);
      } catch (error) {
        if (isCapturedAccountCurrent(captured)) {
          if (openingCurrent() && clearedForSend && albumDraftSequenceRef.current === draft.id) setAlbumDraft(current => current ?? draft);
          if (openingCurrent() && draftCurrent()) setError(error instanceof Error ? error.message : 'Photo could not be saved for sending. Please try again.');
        }
      } finally {
        markAlbumSending(draft.id, false);
      }
      return;
    }
    const albumId = `album-${newClientMessageId()}`;
    const total = draft.photos.length;
    const baseAt = Date.now();
    const entries: QueuedRoomEntry[] = draft.photos.map((photo, index) => ({
      clientId: newClientMessageId(),
      roomId,
      kind: 'image',
      text: index === 0 ? mediaCaption : '',
      replyTo: index === 0 ? replyToId : undefined,
      mimeType: photo.mimeType,
      fileUri: photo.uri,
      fileName: photo.fileName,
      size: photo.size,
      width: photo.width,
      height: photo.height,
      original: true,
      albumId,
      albumIndex: index,
      albumCount: total,
      createdAt: baseAt + index,
      attempts: 0,
    }));
    const clearedForSend = openingCurrent() && draftCurrent();
    if (clearedForSend) {
      setAlbumDraft(null);
      if (draftRef.current === draft.sourceDraft) setDraft('');
      setReplyTo(current => current?.id === replyToId ? null : current);
      void hapticButtonPress();
    }
    try {
      // The upload bar derives its tracked album from the
      // queue, earliest first, so this album never steals the
      // bar from an album already uploading.
      await enqueueAlbum(entries, captured);
    } catch (error) {
      // A failed durable copy queued nothing and cleared its
      // copies. Restore the draft so the album can retry, and
      // clear any bar or failed state naming this album id.
      if (isCapturedAccountCurrent(captured)) {
        if (openingCurrent() && clearedForSend && albumDraftSequenceRef.current === draft.id) setAlbumDraft(current => current ?? draft);
        setActiveAlbumUpload(current => current?.albumId === albumId ? null : current);
        setUploadFailedAlbumIds(current => {
          if (!current.has(albumId)) return current;
          const next = new Set(current);
          next.delete(albumId);
          return next;
        });
        if (openingCurrent() && draftCurrent()) setError(error instanceof Error ? error.message : 'Album could not be saved for sending. Please try again.');
      }
    } finally {
      markAlbumSending(draft.id, false);
    }
  };

  // Cancel file cleanup: an entry already uploading keeps its
  // file until that upload settles, success or failure, in
  // whichever flusher owns it. Deleting it mid upload failed
  // the send on a missing file and parked a cancelled album.
  const removeQueuedEntryFiles = (entry: QueuedRoomEntry) => {
    if (isQueueEntryClaimed(entry.clientId)) {
      deferQueueFileCleanup(entry);
      return;
    }
    void removeQueuedFile(entry.fileUri);
    void removeQueuedFile(entry.lensOverlayUri);
  };

  const unsendLandedAlbum = useCallback((albumId: string) => {
    const landed = landedAlbumRef.current.get(albumId);
    const visible = messagesRef.current.filter(message => message.albumId === albumId && message.userId === meRef.current && !message.queued && !message.deleted);
    const roomId = landed?.roomId ?? visible[0]?.roomId ?? activeRoomRef.current;
    const ids = new Set<string>([...(landed?.ids ?? []), ...visible.map(message => message.id)]);
    landedAlbumRef.current.delete(albumId);
    if (!roomId || !ids.size) return;
    setMessages(current => current.filter(message => !ids.has(message.id)));
    // Photos that already landed are unsent one by one. A partial
    // album must not stay behind after a cancel, so the unsend
    // persists and retries until the server confirms each one.
    ids.forEach(id => handleDeletedMessage(roomId, id));
    void unsendMessagesPersisted(
      queueOwnerRef.current,
      [...ids].map(id => ({ roomId, messageId: id })),
    );
  }, [handleDeletedMessage, unsendMessagesPersisted]);

  // Cancel names the album id the bar rendered, never whatever
  // album happens to be tracked when the tap lands. A second
  // queued album keeps uploading and the bar advances to it.
  const cancelAlbumUpload = (albumId: string) => {
    if (!albumId) return;
    markQueueAlbumCancelled(albumId);
    const removed = queueRef.current.filter(entry => entry.albumId === albumId);
    persistQueue(queueRef.current.filter(entry => entry.albumId !== albumId));
    removed.forEach(entry => {
      removeQueuedEntryFiles(entry);
      evictPhotoBubble(entry.roomId, photoBubbleIdentity({
        id: `local-${entry.clientId}`, userId: meRef.current, clientMessageId: entry.clientId,
      }));
    });
    setMessages(current => current.filter(message => !(message.queued && message.albumId === albumId && message.userId === meRef.current)));
    unsendLandedAlbum(albumId);
    setUploadFailedAlbumIds(current => { if (!current.has(albumId)) return current; const next = new Set(current); next.delete(albumId); return next; });
    setActiveAlbumUpload(current => current?.albumId === albumId ? null : current);
    showToast('Album upload cancelled');
  };

  // Long press on a queued message offers Cancel sending. The entry
  // leaves the offline queue and its files are removed. If it is
  // already uploading, the cancelled stamp makes flush unsend the
  // landed message instead of showing it. One album photo cancels
  // the whole album, because a partial album grid would lie about
  // the photo count.
  const cancelQueuedSending = (target: RoomMessage) => {
    if (!target.queued) return;
    setActionFor(null);
    setReactionFor(null);
    if (replyTo?.id === target.id) setReplyTo(null);
    if (editing?.id === target.id) { setEditing(null); setDraft(''); }
    if (target.albumId && (target.albumCount ?? 0) > 1) {
      const albumId = target.albumId;
      markQueueAlbumCancelled(albumId);
      const removed = queueRef.current.filter(entry => entry.albumId === albumId);
      persistQueue(queueRef.current.filter(entry => entry.albumId !== albumId));
      removed.forEach(entry => {
        removeQueuedEntryFiles(entry);
        evictPhotoBubble(entry.roomId, photoBubbleIdentity({
          id: `local-${entry.clientId}`, userId: meRef.current, clientMessageId: entry.clientId,
        }));
      });
      setMessages(current => current.filter(message => !(message.queued && message.albumId === albumId && message.userId === meRef.current)));
      unsendLandedAlbum(albumId);
      setUploadFailedAlbumIds(current => { if (!current.has(albumId)) return current; const next = new Set(current); next.delete(albumId); return next; });
      setActiveAlbumUpload(current => current?.albumId === albumId ? null : current);
      showToast('Album sending cancelled');
      return;
    }
    const clientId = target.clientMessageId;
    if (!clientId) return;
    markQueueClientCancelled(clientId);
    const removed = queueRef.current.filter(entry => entry.clientId === clientId);
    persistQueue(queueRef.current.filter(entry => entry.clientId !== clientId));
    removed.forEach(entry => removeQueuedEntryFiles(entry));
    evictPhotoBubble(target.roomId, photoBubbleIdentity(target));
    setMessages(current => current.filter(message => !(message.queued && message.clientMessageId === clientId && message.userId === target.userId)));
    showToast('Sending cancelled');
  };

  // Album reactions aggregate on the bubble, so removing my reaction
  // must target the photo that actually holds it. Adding a reaction
  // targets the canonical lowest index message.
  const discardPendingVoiceDraft = (owner: string, roomId: string, expectedPreview?: VoicePreviewDraft) => {
    const key = JSON.stringify([owner, roomId]);
    const pending = pendingVoiceDraftRef.current.get(key);
    if (!pending || (expectedPreview && pending.preview !== expectedPreview)) return false;
    pending.deleted = true;
    pendingVoiceDraftRef.current.delete(key);
    pending.unregister?.();
    if (!isQueueEntryTerminal(pending.entry)) {
      void removeRoomQueueEntries(owner, [pending.entry.clientId], 'cancelled').then(() => {
        if (isQueueEntryClaimed(pending.entry.clientId)) deferQueueFileCleanup(pending.entry);
        else if (pending.copied) void removeQueuedFile(pending.entry.fileUri);
      });
      if (queueOwnerRef.current === owner && generationAccountRef.current === owner) {
        persistQueue(queueRef.current.filter(item => item.clientId !== pending.entry.clientId));
      }
    } else if (pending.copied && !isQueueEntryClaimed(pending.entry.clientId)) void removeQueuedFile(pending.entry.fileUri);
    if (generationAccountRef.current === owner && voicePreviewRef.current === pending.preview) setVoicePreviewBoth(null);
    void deleteVoiceFile(pending.preview.uri);
    return true;
  };

  const leaveRoomAndClean = async (roomId: string) => {
    const captured = captureAccount();
    const owner = captured.accountId;
    const held = queueOwnerRef.current === owner ? queueRef.current.filter(entry => entry.roomId === roomId) : [];
    await leaveRoom(roomId);
    const current = () => isCapturedAccountCurrent(captured);
    // Finish only the authorized old-owner queue cleanup after a
    // switch. Never read or mutate the newly signed-in queue.
    const removed = current() && queueOwnerRef.current === owner ? queueRef.current.filter(entry => entry.roomId === roomId) : held;
    removed.forEach(entry => {
      markQueueClientCancelled(entry.clientId);
      if (entry.albumId) markQueueAlbumCancelled(entry.albumId);
      clearQueueEntryRetry(entry.clientId);
      removeQueuedEntryFiles(entry);
    });
    if (owner && removed.length) void removeRoomQueueEntries(owner, removed.map(entry => entry.clientId), 'cancelled');
    if (owner) discardPendingVoiceDraft(owner, roomId);
    if (!current()) {
      if (owner) await removeCachedRoom(owner, roomId);
      return false;
    }
    cancelRoomMessageCache(roomId);
    applyRooms(roomsRef.current.filter(room => room.id !== roomId), undefined, { captured });
    void removeRoomDownloadsForRoom(roomId, captured.accountId);
    if (removed.length && queueOwnerRef.current === owner) persistQueue(queueRef.current.filter(entry => entry.roomId !== roomId));
    const stored = owner ? await loadVideoUploads(owner).catch(() => [] as VideoUploadRecord[]) : [];
    if (!current()) {
      if (owner) await removeCachedRoom(owner, roomId);
      return false;
    }
    const records = [...videoUploadsRef.current.filter(record => record.accountId === owner), ...stored]
      .filter((record, index, all) => record.roomId === roomId && record.state !== 'done'
        && all.findIndex(item => item.clientMessageId === record.clientMessageId) === index);
    await Promise.all(records.map(record => cancelVideoUpload(record).catch(() => undefined)));
    if (current()) {
      // The room cache also invokes process-local media clear hooks,
      // so even with an explicit owner it must not run on a new account.
      clearChatMediaRoomCache(roomId, captured.accountId);
      evictPhotoBubbleRoom(roomId);
      evictRoomThumbCache(roomId);
    }
    if (owner) await removeCachedRoom(owner, roomId);
    if (!current()) return false;
    void refreshRooms().catch(() => undefined);
    return true;
  };

  const resolveReactionAction = (target: RoomMessage, emoji: string, burst: boolean) => (
    resolveAlbumReaction(target.albumId && (target.albumCount ?? 0) > 1 ? messagesRef.current : [target], target, me, emoji, burst)
  );

  // One optimistic handler for swipe reactions and long press
  // reactions. The swipe path used to wait for the server, so the
  // chip lagged behind the long press path.
  const handleReaction = (input: RoomMessage | null, emoji: string, burst: boolean, close: () => void) => {
    const roomId = activeRoomRef.current;
    const target = input && input.roomId === roomId ? latestLiveMessage(input.id) : null;
    if (!target || !roomId || target.queued || target.deleted) return;
    const captured = captureAccount();
    if (burst) triggerReactionBurst(emoji);
    const { targetId, displayTargetId, mine } = resolveReactionAction(target, emoji, burst);
    const albumId = target.albumId && (target.albumCount ?? 0) > 1 ? target.albumId : null;
    // Removing a reaction on a non-head photo, then immediately reacting
    // again can target two different rows that share one server-side slot.
    const chainKey = albumId ? JSON.stringify([roomId, target.userId, albumId]) : JSON.stringify([roomId, targetId]);
    const seq = (reactionSeqRef.current.get(chainKey) ?? 0) + 1;
    reactionSeqRef.current.set(chainKey, seq);
    const optimisticMine = mine ? undefined : { userId: me, emoji };
    const optimisticAlbum = optimisticMine ? { ...optimisticMine, messageId: targetId } : null;
    // Each tile owns its own peer reactions. In particular, the display row
    // of a partial album must not copy chips from its unloaded canonical row
    // or from a different loaded tile, even temporarily.
    const priorChain = reactionChainRef.current.get(chainKey);
    // If several taps are pending, the preceding *optimistic* state is not a
    // rollback target. Keep only the last confirmed viewer slots for this chain.
    const confirmed = priorChain?.confirmed ?? new Map<string, ViewerReactionSnapshot>();
    for (const item of albumId ? messagesRef.current : [target]) {
      if (!item.deleted && item.roomId === roomId
        && (item.id === displayTargetId || (albumId && sameAlbum(item, target)))) {
        if (!confirmed.has(item.id)) {
          const index = item.reactions.findIndex(reaction => reaction.userId === me);
          confirmed.set(item.id, { mine: item.reactions[index], index, album: item.albumMyReaction });
        }
        if (!albumId) break;
      }
    }
    setMessages(current => mapChangedReactionRows(current, item => {
      if (!confirmed.has(item.id) || item.deleted || item.roomId !== roomId) return item;
      const reactions = withViewerReaction(item.reactions, me, item.id === targetId ? optimisticMine : undefined);
      if (albumId && !plainValuesEqual(item.albumMyReaction ?? null, optimisticAlbum)) {
        return { ...item, reactions, albumMyReaction: optimisticAlbum };
      }
      return reactions === item.reactions ? item : { ...item, reactions };
    }));
    close();
    const previousReaction = priorChain?.job ?? Promise.resolve();
    const reactionJob = previousReaction
      .catch(() => undefined)
      .then(() => reactToMessage(roomId, targetId, mine ? '' : emoji, burst, () => isCapturedAccountCurrent(captured)));
    reactionChainRef.current.set(chainKey, { job: reactionJob, confirmed });
    void reactionJob
      .then(updated => {
        if (!isCapturedAccountCurrent(captured)) return;
        // Record my acknowledged slots even for an earlier tap in the chain.
        // It does not repaint a later tap, but a later failure can restore it.
        if (!updated || updated.id !== targetId || updated.roomId !== roomId || updated.deleted) return;
        const acknowledged = updated.reactions.find(reaction => reaction.userId === me);
        const acknowledgedAlbum = 'albumMyReaction' in updated && (!updated.albumMyReaction || updated.albumMyReaction.userId === me)
          ? updated.albumMyReaction : acknowledged ? { ...acknowledged, messageId: targetId } : null;
        for (const [id, prior] of confirmed) {
          confirmed.set(id, { mine: id === targetId ? acknowledged : undefined, index: prior.index, album: albumId ? acknowledgedAlbum : prior.album });
        }
        if (activeRoomRef.current !== roomId || reactionSeqRef.current.get(chainKey) !== seq) return;
        setMessages(current => {
          if (current.some(item => item.id === updated.id && item.deleted) || searchDeletedIds(roomId)?.has(updated.id)) return current;
          return mapChangedReactionRows(current, item => {
            if (item.deleted || item.roomId !== roomId) return item;
            const sibling = Boolean(albumId && sameAlbum(item, target));
            if (item.id !== targetId && !sibling) return item;
            if (albumId && !sibling) return item;
            const reactions = withViewerReaction(item.reactions, me, item.id === targetId ? acknowledged : undefined);
            if (sibling && !plainValuesEqual(item.albumMyReaction, acknowledgedAlbum)) {
              return { ...item, reactions, albumMyReaction: acknowledgedAlbum };
            }
            return reactions === item.reactions ? item : { ...item, reactions };
          });
        });
      })
      .catch(e => {
        if (!isCapturedAccountCurrent(captured) || reactionSeqRef.current.get(chainKey) !== seq || activeRoomRef.current !== roomId) return;
        setMessages(current => mapChangedReactionRows(current, item => {
          const previous = confirmed.get(item.id);
          if (!previous || item.deleted || item.roomId !== roomId) return item;
          if (albumId && !sameAlbum(item, target)) return item;
          // Another device may have changed my reaction after this tap. Roll
          // back only the optimistic fields that are still ours, never peers
          // or a newer per-viewer state.
          if (albumId && !plainValuesEqual(item.albumMyReaction ?? null, optimisticAlbum)) return item;
          const expected = item.id === targetId ? optimisticMine : undefined;
          if (item.reactions.find(reaction => reaction.userId === me)?.emoji !== expected?.emoji) return item;
          const reactions = withViewerReaction(item.reactions, me, previous.mine, previous.index);
          if (albumId && !plainValuesEqual(item.albumMyReaction, previous.album)) {
            return { ...item, reactions, albumMyReaction: previous.album };
          }
          return reactions === item.reactions ? item : { ...item, reactions };
        }));
        setError(e instanceof Error ? e.message : 'Reaction could not be updated.');
      })
      .finally(() => {
        if (reactionChainRef.current.get(chainKey)?.job === reactionJob) {
          reactionChainRef.current.delete(chainKey);
          // Once the last queued request settles, nothing else can
          // observe this sequence. Release it instead of holding every
          // reacted-to message for the lifetime of the account.
          reactionSeqRef.current.delete(chainKey);
        }
      });
  };

  // Delete, undo and unsend must never be dropped because another
  // action holds the busy flag. Each message runs once at a time.
  const runDeleteGuarded = (key: string, fn: () => Promise<void>) => {
    const captured = captureAccount();
    const scopedKey = JSON.stringify([captured.accountId, captured.generation, key]);
    if (deletePendingRef.current.has(scopedKey)) return;
    deletePendingRef.current.add(scopedKey);
    void (async () => {
      try { await fn(); } catch (e) {
        if (isCapturedAccountCurrent(captured)) setError(e instanceof Error ? e.message : 'Something went wrong.');
      } finally {
        deletePendingRef.current.delete(scopedKey);
      }
    })();
  };

  const startRecording = () => act(async () => {
    const roomId = activeRoomRef.current;
    const session = voiceSessionRef.current;
    const captured = captureAccount();
    if (!roomId || !screenFocused || recordingRef.current || voicePreviewRef.current
      || voiceStartingRef.current !== null || voiceStoppingRef.current) return;
    voiceStartingRef.current = session;
    let lease: ReturnType<typeof chatVoiceMode.beginCapture> = null;
    const stillCurrent = () => isCapturedAccountCurrent(captured) && voiceSessionRef.current === session && activeRoomRef.current === roomId;
    try {
      // Remove stale iOS keyboard inset before the system prompt.
      Keyboard.dismiss();
      setKeyboardOpen(false);
      setKeyboardHeight(0);
      composerBottom.stopAnimation();
      composerBottom.setValue(Math.max(14, insets.bottom + 8));
      setShowAttach(false);
      setShowEmoji(false);
      await voiceCleanupRef.current;
      if (!stillCurrent()) return;
      lease = chatVoiceMode.beginCapture();
      if (!lease) throw new Error('Another recording is active.');
      voiceCaptureLeaseRef.current = lease.token;
      await lease.ready;
      if (!stillCurrent()) return;
      // A secret group must not disappear while system permission UI is in front.
      const permission = await withSystemPicker(() => AudioModule.requestRecordingPermissionsAsync()).catch(error => {
        if (stillCurrent()) throw error;
        return null;
      });
      if (!permission || !stillCurrent()) return;
      if (!permission.granted) throw new Error('Microphone permission was not granted.');
      if (!await waitForRoomRecordingForeground(() => AppState.currentState === 'active', stillCurrent)) return;

      let nativeFailed = false;
      let preparing = false;
      recordingNativeErrorRef.current = () => {
        if (!stillCurrent()) return;
        nativeFailed = true;
        if (recordingRef.current && !voiceStoppingRef.current) {
          cancelVoiceSession();
          setError('Recording was interrupted. Please try again.');
        }
      };
      try {
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        if (!stillCurrent()) throw new Error('Recording cancelled.');
        preparing = true;
        // Expo iOS reuses the recorder's existing URL when options are
        // omitted. Allocate a fresh take so old cleanup cannot delete it.
        await recorder.prepareToRecordAsync(Platform.OS === 'ios' ? ROOM_VOICE_RECORDING_OPTIONS : undefined);
        if (!stillCurrent() || nativeFailed || AppState.currentState !== 'active') throw new Error('Recording cancelled.');
        recorder.record();
        const started = await confirmRoomRecordingStart(
          () => readRoomRecordingStartStatus(recorder),
          () => stillCurrent() && !nativeFailed,
        );
        if (!started || !stillCurrent() || nativeFailed) throw new Error('Recording could not start. Please try again.');
      } catch {
        recordingNativeErrorRef.current = null;
        if (preparing) {
          const { uri } = await stopRoomRecording(recorder, restoreVoicePlayback);
          if (uri) await deleteVoiceFile(uri);
        } else {
          try { await restoreVoicePlayback(); } catch { /* native audio interrupted */ }
        }
        if (stillCurrent()) throw new Error('Recording could not start. Please try again.');
        return;
      }
      recordStartRef.current = Date.now();
      recordDataRef.current = { durationMs: 0, summary: createVoiceWaveformSummary() };
      setRecordPaused(false);
      setRecordingBoth(true);
    } finally {
      if (lease && !recordingRef.current) {
        chatVoiceMode.endCapture(lease.token);
        if (voiceCaptureLeaseRef.current === lease.token) voiceCaptureLeaseRef.current = null;
      }
      voiceStartingRef.current = null;
    }
  });

  const toggleRecordingPause = () => {
    // Pause or resume during a stop or cancel must not touch the
    // recorder. Resuming there could restart the microphone after
    // the stop settles, with no recording bar left to show it.
    if (voiceStoppingRef.current || !recordingRef.current) return;
    try {
      if (recordPausedRef.current) {
        recorder.record();
        setRecordPaused(false);
      } else {
        recorder.pause();
        setRecordPaused(true);
      }
      void hapticButtonPress();
    } catch {
      setError('Recording could not be paused 🐣');
    }
  };

  const stopRecordingToPreview = (sendAfter = false) => act(async () => {
    voiceStoppingRef.current = true;
    try {
      const roomId = activeRoomRef.current;
      const session = voiceSessionRef.current;
      const captured = captureAccount();
      const replyToId = replyTo?.id;
      const durationMs = sampleRoomRecording(() => recorder.getStatus(), recordDataRef.current.durationMs, 0, recordPausedRef.current).durationMillis;
      let nativeFailed = false;
      recordingNativeErrorRef.current = () => { nativeFailed = true; };
      const { uri, failed: stopFailed } = await stopRoomRecording(recorder, restoreVoicePlayback);
      recordingNativeErrorRef.current = null;
      if (voiceSessionRef.current === session) {
        setRecordingBoth(false);
        setRecordPaused(false);
      }
      // Cancel or a room switch cancelled this session while stopping. Discard the
      // file quietly instead of previewing or sending it in the new room.
      if (voiceSessionRef.current !== session || activeRoomRef.current !== roomId) {
        if (uri) deleteVoiceFile(uri);
        return;
      }
      if (!isCapturedAccountCurrent(captured)) { if (uri) deleteVoiceFile(uri); return; }
      if (nativeFailed || stopFailed || !uri) { if (uri) deleteVoiceFile(uri); throw new Error('Voice note could not be recorded. Please try again.'); }
      if (durationMs < 700) {
        deleteVoiceFile(uri);
        throw new Error('Voice note is too short 🐣');
      }
      const waveform = voiceWaveformSummaryBars(recordDataRef.current.summary, 32);
      if (!roomId) { deleteVoiceFile(uri); return; }
      // Keep the recorded note recoverable until a durable queue copy
      // exists. A failed direct send leaves the preview ready to retry.
      const preview = { uri, durationMs, waveform, roomId };
      setVoicePreviewBoth(preview);
      if (sendAfter) await commitVoiceDraft(preview, captured, replyToId);
    } finally {
      voiceStoppingRef.current = false;
    }
  });

  const cancelRecording = () => {
    // Cancel during a stop to preview or send wins at once. The
    // busy guard would drop a normal cancel there and the note
    // would still preview or send, so stamp the session here and
    // let the stop already in flight discard the file. No second
    // recorder stop runs beside the first one.
    if (voiceStoppingRef.current && recordingRef.current) {
      voiceSessionRef.current += 1;
      setRecordingBoth(false);
      setRecordPaused(false);
      recordDataRef.current = { durationMs: 0, summary: createVoiceWaveformSummary() };
      return undefined;
    }
    return act(async () => {
      voiceStoppingRef.current = true;
      try {
        voiceSessionRef.current += 1;
        const session = voiceSessionRef.current;
        const { uri } = await stopRoomRecording(recorder, restoreVoicePlayback);
        if (uri) deleteVoiceFile(uri);
        if (voiceSessionRef.current !== session) return;
        setRecordingBoth(false);
        setRecordPaused(false);
        recordDataRef.current = { durationMs: 0, summary: createVoiceWaveformSummary() };
      } finally {
        voiceStoppingRef.current = false;
      }
    });
  };

  const deleteVoicePreview = () => {
    if (busyRef.current || voiceStoppingRef.current) return;
    const preview = voicePreviewRef.current;
    if (!preview) return;
    const owner = generationAccountRef.current;
    const pending = pendingVoiceDraftRef.current.get(JSON.stringify([owner, preview.roomId]));
    if (pending?.preview === preview && (pending.state === 'committing' || pending.state === 'copying')) return;
    if (discardPendingVoiceDraft(owner, preview.roomId, preview)) return;
    setVoicePreviewBoth(null);
    void deleteVoiceFile(preview.uri);
  };

  const sendVoicePreview = () => {
    const preview = voicePreviewRef.current;
    if (!preview || busyRef.current || voiceStoppingRef.current || activeRoomRef.current !== preview.roomId) return;
    const captured = captureAccount();
    const replyToId = replyTo?.id;
    void act(async () => { await commitVoiceDraft(preview, captured, replyToId); });
  };

  const sendDocument = async () => {
    setShowAttach(false);
    if (!activeRoom) return;
    const captured = captureAccount();
    const roomId = activeRoom.id;
    const wasSecret = activeRoom.secret === true;
    const replyToId = replyTo?.id;
    const draftAtTap = draftRef.current;
    const caption = draftAtTap.trim();
    await act(async () => {
      const picker = await import('expo-document-picker').catch(() => null);
      if (!picker || typeof picker.getDocumentAsync !== 'function') {
        throw new Error('You need the latest app update to send files. This is a native feature, so it cannot arrive through an OTA update alone.');
      }
      let picked;
      try {
        picked = await withSystemPicker(() => picker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false }));
      } catch {
        throw new Error('You need the latest app update to send files. This is a native feature, so it cannot arrive through an OTA update alone.');
      }
      const asset = picked.canceled ? null : picked.assets[0];
      if (!asset?.uri || !isCapturedAccountCurrent(captured)) return;
      if (!secretPickerStillOpen(roomId, wasSecret)) return;
      const size = asset.size ?? 0;
      const format = classifyRoomMediaFile(asset.mimeType, asset.name);
      if (!format) {
        throw new Error('This file type is not supported. Send a supported photo, video, audio or document file.');
      }
      if (size > ROOM_MEDIA_LIMITS[format.kind]) {
        const limit = Math.round(ROOM_MEDIA_LIMITS[format.kind] / 1024 / 1024);
        throw new Error(`This ${format.kind} file is larger than ${limit} MB. Please send a smaller file.`);
      }
      const mediaCaption = await runChatToggleCommand(roomId, caption, captured) ? '' : caption;
      if (!isCapturedAccountCurrent(captured)) return;
      if (format.kind === 'video') {
        await startVideoUpload({
          accountId: captured.accountId,
          roomId,
          clientMessageId: newClientMessageId(),
          fileUri: asset.uri,
          fileSize: size || undefined,
          mimeType: format.mimeType,
          fileName: asset.name,
          caption: mediaCaption,
          replyTo: replyToId,
          durationMs: 0,
        });
        if (!isCapturedAccountCurrent(captured)) return;
        showToast('Video upload started. Keep the app open until it finishes.');
        if (activeRoomRef.current === roomId && draftRef.current === draftAtTap) setDraft('');
        if (activeRoomRef.current === roomId) setReplyTo(current => current?.id === replyToId ? null : current);
        return;
      }
      await enqueueMessage({
        clientId: newClientMessageId(), roomId,
        kind: format.kind === 'image' ? 'image' : format.kind === 'audio' ? 'voice' : 'document',
        text: mediaCaption, replyTo: replyToId,
        mimeType: format.mimeType,
        fileUri: asset.uri, fileName: asset.name, size: size || undefined,
        original: format.kind === 'image' ? true : undefined,
        audioFile: format.kind === 'audio' ? true : undefined,
        createdAt: Date.now(), attempts: 0,
      }, captured);
      if (!isCapturedAccountCurrent(captured)) return;
      if (activeRoomRef.current === roomId && draftRef.current === draftAtTap) setDraft('');
      if (activeRoomRef.current === roomId) setReplyTo(current => current?.id === replyToId ? null : current);
    });
  };

  const wallpaperSessionCurrent = (session: NonNullable<typeof wallpaperSessionRef.current>) => wallpaperSessionRef.current === session
    && wallpaperVisibleRef.current && isCapturedAccountCurrent(session.captured)
    && activeRoomRef.current === session.roomId && openRoomTokenRef.current === session.token
    && secretPickerStillOpen(session.roomId, session.wasSecret);
  const openWallpaperPicker = () => {
    if (!activeRoom || !roomWallpaperKey || activeRoomRef.current !== activeRoom.id) return;
    wallpaperSessionRef.current = { captured: captureAccount(), roomId: activeRoom.id, token: openRoomTokenRef.current, wasSecret: activeRoom.secret === true, key: roomWallpaperKey };
    wallpaperVisibleRef.current = true;
    wallpaperBusyRef.current = false;
    setWallpaperBusy(false);
    setWallpaperSelection(null);
    setWallpaperError('');
    setWallpaperDraftPreference(roomWallpaperPreference ?? { mode: showSharedWallpaper ? 'shared' : 'clean', dimness: 0, animation: true });
    setShowWallpaper(true);
  };
  const selectWallpaperDraft = (selection: WallpaperSelection | null) => {
    const session = wallpaperSessionRef.current;
    if (!session || !wallpaperPreferenceReady || !wallpaperSessionCurrent(session) || wallpaperBusyRef.current) return;
    setWallpaperSelection(selection);
    setWallpaperError('');
    void hapticButtonPress();
  };
  const finishWallpaperOperation = (session: NonNullable<typeof wallpaperSessionRef.current>) => {
    if (wallpaperSessionRef.current === session) {
      wallpaperBusyRef.current = false;
      setWallpaperBusy(false);
    }
  };
  const applyWallpaperDraft = async () => {
    const session = wallpaperSessionRef.current;
    const selection = wallpaperSelection;
    if (!session || !selection || !wallpaperPreferenceReady || wallpaperBusyRef.current || !wallpaperSessionCurrent(session)) return;
    wallpaperBusyRef.current = true;
    setWallpaperBusy(true);
    setWallpaperError('');
    const next: RoomWallpaperPreference = { ...wallpaperDraftPreference, mode: selection.kind === 'clean' ? 'clean' : 'shared' };
    try {
      if (selectionWritesShared(selection)) {
        // The only wallpaper mutation path. A picker cancellation or a
        // preset tap never reaches this confirmed operation.
        const result = selection.kind === 'preset'
          ? await setRoomWallpaperPreset(session.roomId, selection.id as RoomWallpaperPresetId)
          : selection.kind === 'photo'
            ? await setRoomWallpaperPhoto(session.roomId, 'image/jpeg', selection.base64)
            : null;
        if (!result || !isCapturedAccountCurrent(session.captured)) return;
        applyRooms(roomsRef.current.map(room => {
          if (room.id !== session.roomId) return room;
          // A peer can publish a newer wallpaper while our older HTTP
          // response is delayed behind its socket broadcast.
          if ((room.wallpaper?.updatedAt ?? 0) > (result.room.wallpaper?.updatedAt ?? 0)) return room;
          return mergeRoomSnapshotFields(room, result.room, ['wallpaper']);
        }), undefined, { captured: session.captured });
        if (activeRoomRef.current === session.roomId && openRoomTokenRef.current === session.token) {
          setMessages(current => insertMessageInOrder(current, result.message));
        }
      }
      if (!wallpaperSessionCurrent(session)) return;
      saveRoomWallpaperPreference(session.key, next);
      discardWallpaperDraft();
    } catch (e) {
      // A rejected server mutation never applies the preview or local
      // preferences. Keep the draft intact and report the failure here.
      if (wallpaperSessionCurrent(session)) setWallpaperError(e instanceof Error ? e.message : 'Wallpaper could not be changed. Please try again.');
    } finally { finishWallpaperOperation(session); }
  };
  const pickWallpaperPhoto = async () => {
    const session = wallpaperSessionRef.current;
    if (!session || !wallpaperPreferenceReady || wallpaperBusyRef.current || !wallpaperSessionCurrent(session)) return;
    wallpaperBusyRef.current = true;
    setWallpaperBusy(true);
    setWallpaperError('');
    try {
      const picked = await withSystemPicker(async () => {
        if (Platform.OS !== 'android') {
          const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!permission.granted) throw new Error('Photo permission was not granted.');
        }
        if (!wallpaperSessionCurrent(session)) return { canceled: true as const, assets: null };
        return ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, exif: true });
      });
      const asset = picked.canceled ? null : picked.assets[0];
      if (!asset?.uri || !wallpaperSessionCurrent(session)) return;
      const base64 = await preparePhotoBase64(asset.uri, asset.width, asset.height, 1600, asset.exif);
      if (!wallpaperSessionCurrent(session)) return;
      setWallpaperSelection({ kind: 'photo', base64 });
    } catch (e) {
      if (wallpaperSessionCurrent(session)) setWallpaperError(e instanceof Error ? e.message : 'Could not prepare this photo.');
    } finally { finishWallpaperOperation(session); }
  };

  // One merge path for every around window: jump, album widen and
  // reply target. A disjoint old window records its history gap so
  // the cache stays contiguous, and hasMore only moves when the
  // window actually extends past the oldest loaded server row.
  const applyAroundMessages = useCallback((
    roomId: string,
    result: { messages: RoomMessage[]; hasMore: boolean; hasMoreAfter: boolean },
    atFetchStart: RoomMessage[] = [],
  ): RoomMessage[] => {
    const current = messagesRef.current;
    const incoming = safeHistoryPage(roomId, result.messages);
    recordHistoryGaps(roomId, current, incoming, {
      hasMoreBefore: result.hasMore, hasMoreAfter: result.hasMoreAfter,
    });
    const serverCurrent = current.filter(item => !item.queued && !item.id.startsWith('local-'));
    const oldestCurrent = serverCurrent.length
      ? serverCurrent.reduce((oldest, item) => (compareMessageOrder(item, oldest) < 0 ? item : oldest))
      : null;
    const oldestAround = incoming.length
      ? incoming.reduce((oldest, item) => (compareMessageOrder(item, oldest) < 0 ? item : oldest))
      : null;
    if (!oldestCurrent || (oldestAround && compareMessageOrder(oldestAround, oldestCurrent) < 0)) {
      setHasMore(result.hasMore);
    }
    const merged = mergeMissingMessages(current, incoming, atFetchStart);
    setMessages(merged);
    return merged;
  }, [recordHistoryGaps, safeHistoryPage]);

  const jumpToMessage = useCallback((messageId: string, opening = false, compact?: { rows: RoomMessage[]; isCurrent: () => boolean; onScrollRequested: () => void }) => {
    const jumpToken = openRoomTokenRef.current;
    const jumpRequest = opening ? null : ++manualJumpRequestRef.current;
    if (jumpRequest !== null) manualJumpTargetRef.current = null;
    if (!opening && searchViewportRef.current?.restoring) searchViewportRef.current = null;
    const jumpCurrent = () => openRoomTokenRef.current === jumpToken
      && (!compact || compact.isCurrent())
      && (opening || (manualJumpRequestRef.current === jumpRequest && !chatDraggingRef.current && screenFocusedRef.current && AppState.currentState === 'active'));
    if (!opening) revealOpeningPosition(jumpToken);
    cancelComposerFollow();
    scrollToIndexRetryRef.current = 0;
    const scrollTo = () => {
      // The measured FlatList below owns the actual grouped index. The
      // caller already found the target; do not group the full history twice.
      if (opening) return true;
      setHighlightId(messageId);
      if (jumpTimerRef.current) { clearTimeout(jumpTimerRef.current); jumpTimerRef.current = null; }
      if (highlightTimerRef.current) { clearTimeout(highlightTimerRef.current); highlightTimerRef.current = null; }
      // Heavy chat renders only the last heavyDisplayLimit items, so the
      // full-list index is shifted. Wait for the expanded limit to render,
      // then index into the visible items the FlatList actually has.
      requestAnimationFrame(() => {
        if (!jumpCurrent()) return;
        jumpTimerRef.current = setTimeout(() => {
          if (!jumpCurrent()) return;
          jumpTimerRef.current = null;
          const visibleIndex = displayItemsRef.current.findIndex(item =>
            item.kind === 'message' ? item.message.id === messageId && !item.message.deleted
            : item.kind === 'album' || item.kind === 'stack' ? item.messages.some(entry => entry.id === messageId && !entry.deleted)
            : false);
          if (visibleIndex < 0) return;
          if (jumpRequest !== null) manualJumpTargetRef.current = { token: jumpToken, request: jumpRequest, messageId };
          try { listRef.current?.scrollToIndex({ index: visibleIndex, animated: !compact, viewPosition: 0.35 }); } catch { /* list not ready */ }
          compact?.onScrollRequested();
        }, 80);
      });
      highlightTimerRef.current = setTimeout(() => {
        highlightTimerRef.current = null;
        setHighlightId(current => current === messageId ? null : current);
      }, 2400);
      return true;
    };
    if (!opening && (showRoomSearchRef.current || roomSearch)) { setRoomSearch(''); setShowRoomSearch(false); }
    const jumpRows = compact?.rows ?? messages;
    const targetIndex = jumpRows.findIndex(item => item.id === messageId);
    if (targetIndex >= 0) {
      if (jumpRows[targetIndex]!.deleted && !opening) {
        setError('That message is no longer available.');
        return;
      }
      if (compact) {
        const anchor = sharedGalleryJumpAnchor(jumpRows, messageId, chatDisplayKeyForMessage);
        if (anchor) {
          // Do not expand the heavy window to include all the rows
          // between a historical photo and today's last message.
          heavyLatchAnchorRef.current = null;
          heavyAnchorIdentityRef.current = [anchor.id];
          setHeavyAnchorKey(chatDisplayKeyForMessage(anchor));
          setHeavyDisplayLimit(25);
          atBottomRef.current = false;
          trulyAtEndRef.current = false;
          setChatAtBottom(false);
        }
      } else {
        setHeavyAnchorKey(null);
        setHeavyDisplayLimit(current => Math.max(current, messages.length - targetIndex + 30));
      }
      scrollTo();
      return;
    }
    if (compact) return; // the gallery already fetched and validated this exact window
    const roomId = activeRoomRef.current;
    if (!roomId) return;
    const captured = captureAccount();
    const atFetchStart = messagesRef.current;
    const pinPage = capturePinPage(roomId);
    void roomMessagesAround(roomId, messageId).then(result => {
      if (!isCapturedAccountCurrent(captured) || activeRoomRef.current !== roomId || !jumpCurrent() || (opening && revealedOpeningRef.current === jumpToken)) return;
      const knownIds = new Set(messagesRef.current.map(item => item.id));
      const newlyLoaded = safeHistoryPage(roomId, result.messages).filter(item => !knownIds.has(item.id));
      if (anchorRef.current?.roomId === roomId && newlyLoaded.length) {
        anchorRef.current = { ...anchorAfterLoadingOlder(anchorRef.current, newlyLoaded, meRef.current), roomId };
        setUnreadAnchor(anchorRef.current);
      }
      if (result.pinnedMessageIds) applyPinPage(pinPage, result.pinnedMessageIds);
      const merged = applyAroundMessages(roomId, result, atFetchStart);
      const mergedIndex = merged.findIndex(item => item.id === messageId && !item.deleted);
      if (mergedIndex < 0 && !opening) { setError('That message is no longer available.'); return; }
      if (mergedIndex >= 0) {
        setHeavyAnchorKey(null);
        setHeavyDisplayLimit(current => Math.max(current, merged.length - mergedIndex + 30));
      }
      if (!opening) setTimeout(() => { if (jumpCurrent()) scrollTo(); }, 120);
    }).catch(() => { if (!opening && jumpCurrent()) setError('That message has not loaded yet.'); });
  }, [messages, roomSearch, captureAccount, isCapturedAccountCurrent, applyAroundMessages, cancelComposerFollow, revealOpeningPosition, safeHistoryPage, capturePinPage, applyPinPage]);

  jumpToMessageRef.current = jumpToMessage;

  const takeCameraContext = () => {
    if (busyRef.current) throw new Error('Please wait for the previous action to finish.');
    const context = cameraContextRef.current;
    cameraContextRef.current = null;
    setShowCamera(false);
    if (!context || !isCapturedAccountCurrent(context) || context.roomId !== activeRoomRef.current
      || context.token !== openRoomTokenRef.current || !screenFocusedRef.current) return null;
    return context;
  };

  const sendCameraText = (text: string) => {
    const context = takeCameraContext();
    if (!context || !text.trim()) return;
    void act(async () => {
      // Camera text follows the same command rule as chat text.
      if (await runChatToggleCommand(context.roomId, text, context)) {
        if (!isCapturedAccountCurrent(context)) return;
        if (activeRoomRef.current === context.roomId && draftRef.current === context.sourceDraft) setDraft('');
        if (activeRoomRef.current === context.roomId) setReplyTo(current => current?.id === context.replyToId ? null : current);
        return;
      }
      await enqueueMessage({ clientId: newClientMessageId(), roomId: context.roomId, kind: 'text', text: text.trim(), replyTo: context.replyToId, createdAt: Date.now(), attempts: 0 }, context);
      if (!isCapturedAccountCurrent(context)) return;
      if (activeRoomRef.current === context.roomId && draftRef.current === context.sourceDraft) setDraft('');
      if (activeRoomRef.current === context.roomId) setReplyTo(current => current?.id === context.replyToId ? null : current);
    });
  };

  const sendCameraPhoto = (result: { uri: string; mimeType: string; caption: string; width?: number; height?: number; fileSize?: number; fileName?: string }) => {
    const context = takeCameraContext();
    if (!context) return;
    void act(async () => {
      const mediaCaption = await runChatToggleCommand(context.roomId, result.caption, context) ? '' : result.caption;
      if (!isCapturedAccountCurrent(context)) return;
      const clientId = newClientMessageId();
      const ext = classifyRoomMediaFile(result.mimeType, result.uri)?.extension || 'jpg';
      await enqueueMessage({
        clientId, roomId: context.roomId, kind: 'image', text: mediaCaption,
        replyTo: context.replyToId, mimeType: result.mimeType, fileUri: result.uri, fileName: result.fileName || `camera.${ext}`, width: result.width, height: result.height, size: result.fileSize, original: true,
        createdAt: Date.now(), attempts: 0,
      }, context);
      if (!isCapturedAccountCurrent(context)) return;
      if (activeRoomRef.current === context.roomId && draftRef.current === context.sourceDraft) setDraft('');
      if (activeRoomRef.current === context.roomId) setReplyTo(current => current?.id === context.replyToId ? null : current);
    });
  };

  const sendCameraVideo = (result: { uri: string; mimeType: string; durationMs: number; caption: string; width?: number; height?: number; fileSize?: number; fileName?: string }) => {
    const context = takeCameraContext();
    if (!context) return;
    void act(async () => {
      const mediaCaption = await runChatToggleCommand(context.roomId, result.caption, context) ? '' : result.caption;
      if (!isCapturedAccountCurrent(context)) return;
      await startVideoUpload({
        accountId: context.accountId,
        roomId: context.roomId,
        clientMessageId: newClientMessageId(),
        fileUri: result.uri,
        fileSize: result.fileSize,
        mimeType: result.mimeType,
        fileName: result.fileName || `video.${classifyRoomMediaFile(result.mimeType, result.uri)?.extension || 'mp4'}`,
        caption: mediaCaption,
        replyTo: context.replyToId,
        durationMs: result.durationMs,
      });
      if (!isCapturedAccountCurrent(context)) return;
      if (activeRoomRef.current === context.roomId && draftRef.current === context.sourceDraft) setDraft('');
      if (activeRoomRef.current === context.roomId) setReplyTo(current => current?.id === context.replyToId ? null : current);
      showToast('Video upload started. Keep the app open until it finishes.');
    });
  };

  const copyInviteCode = async () => {
    if (!activeRoom) return;
    void hapticButtonPress();
    try {
      const copied = await copyRoomText(activeRoom.inviteCode).catch(() => false);
      if (!copied) await Share.share({ message: activeRoom.inviteCode });
      showToast('Code copied 🐣');
    } catch { /* user cancelled share */ }
  };

  const openFullVideo = (input: RoomMessage, autoSave = false) => {
    const message = resolveViewerMessage(input);
    if (!message || message.mediaStatus === 'processing' || message.mediaStatus === 'failed') return;
    void hapticButtonPress();
    setActionFor(null);
    setFullVideo({ message, autoSave });
  };

  const handoffSaveVideo = (input: RoomMessage) => {
    const captured = captureAccount();
    const roomId = activeRoomRef.current;
    const token = openRoomTokenRef.current;
    if (!roomId || videoSaveHandoffRef.current) return;
    const pending = () => {
      if (!isCapturedAccountCurrent(captured) || activeRoomRef.current !== roomId
        || openRoomTokenRef.current !== token || !screenFocusedRef.current) return;
      const latest = latestLiveMessage(input.id);
      if (latest) openFullVideo(latest, true);
      else showToast('This video is no longer available.');
    };
    videoSaveHandoffRef.current = pending;
    setActionFor(null);
    // Wait for the native action sheet to dismiss on iOS. Android
    // does not emit onDismiss, so hand off on the next frame.
    if (Platform.OS !== 'ios') requestAnimationFrame(() => {
      if (videoSaveHandoffRef.current === pending) finishVideoSaveHandoff();
    });
  };

  const resetFullImageZoom = () => {
    fullImageScaleValueRef.current = 1;
    fullImageTranslateValueRef.current = { x: 0, y: 0 };
    Animated.parallel([
      Animated.spring(fullImageScale, { toValue: 1, speed: 18, bounciness: 3, useNativeDriver: true }),
      Animated.spring(fullImageTranslateX, { toValue: 0, speed: 18, bounciness: 3, useNativeDriver: true }),
      Animated.spring(fullImageTranslateY, { toValue: 0, speed: 18, bounciness: 3, useNativeDriver: true }),
    ]).start();
  };

  const resetFullImageZoomInstant = () => {
    fullImageScaleValueRef.current = 1;
    fullImageTranslateValueRef.current = { x: 0, y: 0 };
    fullImageScale.stopAnimation();
    fullImageTranslateX.stopAnimation();
    fullImageTranslateY.stopAnimation();
    fullImageScale.setValue(1);
    fullImageTranslateX.setValue(0);
    fullImageTranslateY.setValue(0);
  };

  const setFullImageControls = (visible: boolean) => {
    fullImageControlsVisibleRef.current = visible;
    setFullImageControlsVisible(visible);
    Animated.timing(fullImageControlsOpacity, {
      toValue: visible ? 1 : 0,
      duration: 180,
      useNativeDriver: true,
    }).start();
  };

  const clearFullImageTap = () => {
    if (fullImageTapTimerRef.current) clearTimeout(fullImageTapTimerRef.current);
    fullImageTapTimerRef.current = null;
    fullImageLastTapRef.current = 0;
  };

  const resetFullImageSave = (message?: RoomMessage) => {
    fullImageSaveMessageRef.current?.controller.abort();
    fullImageSaveMessageRef.current = null;
    setFullImageSaveState('idle');
    setFullImageSaveError('');
    setFullImageSaveProgress({
      writtenBytes: 0,
      totalBytes: message?.originalBytes || message?.bytes || 0,
      fraction: 0,
    });
  };

  const closeFullImage = () => {
    clearSharedGallery();
    fullImageRequestRef.current += 1;
    fullImageGestures.clear();
    setFullImageDiagnostics(null);
    clearFullImageTap();
    resetFullImageZoomInstant();
    resetFullImageSave();
    setFullImageReply('');
    setFullImageReplySending(false);
    setFullImageReplySent(false);
    Keyboard.dismiss();
    setFullImageControls(true);
    setFullImage(null);
  };

  const loadFullImage = (
    message: RoomMessage,
    album?: RoomMessage[],
    attempt = 0,
    refresh = false,
    previewOverride?: string | null,
    gallery?: SharedGalleryStatus,
  ) => {
    if (!activeRoom) return;
    cancelGalleryJump();
    const roomId = activeRoom.id;
    const request = fullImageRequestRef.current + 1;
    fullImageRequestRef.current = request;
    clearFullImageTap();
    fullImageOpenedAtRef.current = Date.now();
    if (fullImage?.message.id !== message.id) { resetFullImageSave(message); setFullImageReply(''); setFullImageReplySent(false); }
    setFullImageReplySending(false);
    setFullImageReplyError('');
    setFullImageControls(true);
    resetFullImageZoomInstant();
    const labelMimeType = resolveRoomImageMimeType({
      mimeType: message.originalMimeType || message.mimeType,
      fileName: message.fileName,
      uri: message.localUri,
    });
    const usingPreview = !message.queued && roomImageUsesSafePreview(message);
    const localNeedsPreview = Boolean(message.localUri && roomImageNeedsSafePreview(message.originalMimeType || message.mimeType));
    // Three copies, same size and crop on screen. The 720px thumbnail
    // shows first, the 2048px preview replaces it, then the untouched
    // original crossfades over the preview with no blink or jump.
    const thumbUri = message.queued && message.localUri && !localNeedsPreview && !localPhotoNeedsOrientedDisplay(message)
      ? message.localUri
      : roomMediaThumbCachedUriSync(roomId, message);
    const previewUri = previewOverride !== undefined
      ? previewOverride
      : usingPreview || message.queued
        ? null
        : roomImagePreviewCachedUriSync(roomId, message);
    fullImageOriginalOpacity.setValue(0);
    setFullImage({
      message,
      album,
      gallery,
      thumbUri,
      previewUri,
      uri: null,
      originalLoaded: false,
      detectedMimeType: labelMimeType,
      status: 'loading',
      attempt,
      usingPreview,
    });
    const session = gallery ? sharedGalleryRef.current : null;
    const isCurrent = () => fullImageRequestRef.current === request &&
      (!session || (sharedGalleryRef.current === session && !session.controller.signal.aborted));
    const schedule = (role: 'thumb' | 'preview' | 'original', job: () => Promise<unknown>, alreadyCached = false) => {
      const guarded = async () => { if (isCurrent()) await job(); };
      if (session && !alreadyCached) session.mediaWork.submit(role, guarded);
      else void guarded();
    };
    if (message.queued && message.localUri && localNeedsPreview) {
      setFullImage(current => current?.message.id === message.id ? {
        ...current,
        status: 'unsupported',
        usingPreview: true,
      } : current);
      return;
    }
    if (message.queued && message.localUri) {
      roomImageLocalInfo(message.localUri, message)
        .then(async info => {
          const uri = localPhotoNeedsOrientedDisplay(message)
            ? await orientedPhotoDisplayUri(info.uri, { maxSide: 4096, quality: 0.94 }).catch(() => info.uri)
            : info.uri;
          if (!isCurrent()) return;
          setFullImage(current => current?.message.id === message.id ? {
            ...current,
            uri,
            detectedMimeType: info.mimeType,
            status: info.mimeType ? 'loading' : 'unsupported',
          } : current);
        })
        .catch(() => {
          if (!isCurrent()) return;
          setFullImage(current => current?.message.id === message.id ? {
            ...current,
            status: labelMimeType ? 'failed' : 'unsupported',
          } : current);
        });
      return;
    }
    if (!thumbUri) {
      schedule('thumb', () => roomImageThumbDataUri(roomId, message.id, message)
        .then(uri => {
          if (!isCurrent()) return;
          setFullImage(current => current?.message.id === message.id && !current.originalLoaded
            ? { ...current, thumbUri: uri }
            : current);
        })
        .catch(() => undefined));
    }
    if (!usingPreview && previewOverride === undefined && !previewUri) {
      schedule('preview', () => roomImagePreviewFileUri(roomId, message)
        .then(uri => {
          if (!isCurrent()) return;
          setFullImage(current => current?.message.id === message.id && !current.originalLoaded
            ? { ...current, previewUri: uri }
            : current);
        })
        .catch(() => undefined));
    }
    if (!gallery && album && album.length > 1 && isCurrent()) {
      const idx = album.findIndex(item => item.id === message.id);
      if (idx >= 0) {
        const neighbors = [album[idx - 1], album[idx + 1]].filter((item): item is RoomMessage => !!item && !item.queued);
        for (const neighbor of neighbors) {
          if (!roomMediaThumbCachedUriSync(roomId, neighbor)) {
            void roomImageThumbDataUri(roomId, neighbor.id, neighbor).catch(() => undefined);
          }
          if (!roomImagePreviewCachedUriSync(roomId, neighbor)) {
            void roomImagePreviewFileUri(roomId, neighbor).catch(() => undefined);
          }
        }
      }
    }
    schedule('original', () => roomImageFileInfo(roomId, message, refresh)
      .then(info => {
        if (!isCurrent()) return;
        setFullImage(current => current?.message.id === message.id ? {
          ...current,
          uri: info.uri,
          detectedMimeType: usingPreview ? labelMimeType : info.mimeType ?? current.detectedMimeType,
          status: info.mimeType || current.detectedMimeType ? 'loading' : 'unsupported',
        } : current);
      })
      .catch(() => {
        if (!isCurrent()) return;
        return roomImagePreviewFileUri(roomId, message)
        .then(uri => {
          if (!isCurrent()) return;
          setFullImage(current => current?.message.id === message.id ? {
            ...current,
            uri,
            detectedMimeType: labelMimeType,
            status: 'loading',
            usingPreview: true,
          } : current);
        })
        .catch(() => {
          if (!isCurrent()) return;
          setFullImage(current => current?.message.id === message.id ? {
            ...current,
            status: 'failed',
          } : current);
        });
      }), !!session && !refresh && !!(usingPreview ? roomImagePreviewCachedUriSync(roomId, message) : roomMediaCachedUriSync(roomId, message)));
  };

  const openFullImage = (input: RoomMessage, album?: RoomMessage[]) => {
    const message = resolveViewerMessage(input);
    if (!activeRoom || !message) return;
    clearSharedGallery();
    const captured = captureAccount();
    Keyboard.dismiss();
    void hapticButtonPress();
    const passedAlbum = album && album.length > 0 && album.every(item => sameAlbum(item, message)) ? album : undefined;
    const candidateAlbum = passedAlbum
      ? buildViewerAlbum(message, passedAlbum, messagesRef.current, true)
      : buildViewerAlbum(message, album, messagesRef.current);
    const sortedAlbum = candidateAlbum?.filter(viewerBatchAvailable(candidateAlbum.length));
    markMessagesViewed(passedAlbum && sortedAlbum ? sortedAlbum.filter(item => sameAlbum(item, message)).map(item => item.id) : [message.id]);
    loadFullImage(message, sortedAlbum);
    // Pagination can load only part of an album. The viewer count and
    // prev/next then cover a slice, not the album. Fetch around this
    // photo, which returns every album row, and widen the open album.
    if (passedAlbum && sortedAlbum && message.albumId && (message.albumCount ?? 0) > sortedAlbum.length && !message.queued) {
      const roomId = activeRoom.id;
      const atFetchStart = messagesRef.current;
      const token = openRoomTokenRef.current;
      const request = fullImageRequestRef.current;
      void roomMessagesAround(roomId, message.id).then(result => {
        if (!isCapturedAccountCurrent(captured) || activeRoomRef.current !== roomId
          || openRoomTokenRef.current !== token || fullImageRequestRef.current !== request) return;
        const merged = applyAroundMessages(roomId, result, atFetchStart);
        const fullAlbum = merged
          .filter(item => sameAlbum(item, message) && item.kind === 'image' && !item.deleted)
          .sort((a, b) => (a.albumIndex ?? 0) - (b.albumIndex ?? 0) || a.createdAt - b.createdAt);
        if (fullAlbum.length <= sortedAlbum.length) return;
        markMessagesViewed(fullAlbum.map(item => item.id));
        setFullImage(current => current && fullAlbum.some(item => item.id === current.message.id)
          ? { ...current, album: fullAlbum }
          : current);
      }).catch(() => undefined);
    }
  };

  const sharedGalleryStatus = (gallery: SharedGallerySession): SharedGalleryStatus => ({
    total: gallery.total, hasMore: gallery.hasMore, loading: gallery.loading, error: gallery.error,
  });

  const sharedGalleryCurrent = (gallery: SharedGallerySession) =>
    sharedGalleryRef.current === gallery && !gallery.controller.signal.aborted
    && isCapturedAccountCurrent(gallery.account) && activeRoomRef.current === gallery.roomId
    && openRoomTokenRef.current === gallery.token;

  const openSharedGallery = (input: RoomMessage, seed: SharedPhotoGallerySeed) => {
    const message = resolveViewerMessage(input);
    if (!message || !activeRoom || message.kind !== 'image') return;
    clearSharedGallery();
    const items = appendSharedGalleryPhotos([], seed.items, activeRoom.id, viewerBatchAvailable(seed.items.length));
    // If a grid refresh raced the tap, do not invent an index.
    if (!items.some(item => item.id === message.id)) {
      openFullImage(message);
      return;
    }
    const gallery: SharedGallerySession = {
      roomId: activeRoom.id, token: openRoomTokenRef.current, account: captureAccount(),
      items, cursor: seed.cursor, total: seed.photoTotal, hasMore: seed.hasMore && !!seed.cursor && (seed.photoTotal === undefined || items.length < seed.photoTotal),
      loading: false, error: false, controller: new AbortController(), warming: false, mediaWork: createSharedGalleryWork(),
    };
    sharedGalleryRef.current = gallery;
    Keyboard.dismiss();
    void hapticButtonPress();
    markMessagesViewed([message.id]);
    loadFullImage(message, gallery.items, 0, false, undefined, sharedGalleryStatus(gallery));
  };

  const loadSharedGalleryNext = async (gallery: SharedGallerySession, fromId: string, advance = true) => {
    if (!sharedGalleryCurrent(gallery) || !gallery.hasMore) return;
    // A tap at the boundary during a metadata prefetch joins that same
    // request rather than issuing another one; only a tap can advance.
    if (advance) gallery.advanceFromId = fromId;
    if (gallery.loading) return;
    gallery.loading = true;
    gallery.error = false;
    const syncViewer = () => {
      if (!sharedGalleryCurrent(gallery)) return;
      setFullImage(current => {
        if (!sharedGalleryCurrent(gallery) || !current?.gallery || current.message.roomId !== gallery.roomId) return current;
        const status = sharedGalleryStatus(gallery);
        if (current.album === gallery.items && current.gallery.total === status.total
          && current.gallery.hasMore === status.hasMore && current.gallery.loading === status.loading
          && current.gallery.error === status.error) return current;
        return { ...current, album: gallery.items, gallery: status };
      });
    };
    syncViewer();
    try {
      // The current server returns photos only. Up to four pages also
      // tolerate older servers which return mixed photos/videos.
      for (let page = 0; page < 4 && gallery.hasMore && sharedGalleryCurrent(gallery); page++) {
        const result = await roomLibrary(gallery.roomId, 'media', gallery.cursor,
          { photosOnly: true, signal: gallery.controller.signal });
        if (!sharedGalleryCurrent(gallery)) return;
        const cursor = nextSharedGalleryCursor(gallery.cursor, result.nextCursor, result.hasMore);
        gallery.items = appendSharedGalleryPhotos(gallery.items, result.items, gallery.roomId, viewerBatchAvailable(gallery.items.length + result.items.length));
        gallery.cursor = cursor;
        gallery.hasMore = result.hasMore;
        const wanted = gallery.advanceFromId;
        const index = wanted ? viewerIndex(gallery.items, wanted) : -1;
        const next = index >= 0 ? gallery.items[index + 1] : undefined;
        const present = fullImageRef.current;
        if (next && present?.gallery && present.message.id === wanted) {
          const resolved = resolveViewerMessage(next);
          if (resolved) {
            gallery.loading = false;
            fullImageLastNavRef.current = Date.now();
            markMessagesViewed([resolved.id]);
            loadFullImage(resolved, gallery.items, 0, false, undefined, sharedGalleryStatus(gallery));
            return;
          }
        }
        if (!wanted || present?.message.id !== wanted || next) break;
      }
    } catch {
      if (sharedGalleryCurrent(gallery)) gallery.error = true;
    } finally {
      gallery.loading = false;
      gallery.advanceFromId = undefined;
      syncViewer();
    }
  };

  const openReplyTarget = (target: { id: string; kind: string; deleted?: boolean }) => {
    if (target.deleted) return;
    if (target.kind !== 'image') { jumpToMessage(target.id); return; }
    const request = ++fullImageRequestRef.current;
    const token = openRoomTokenRef.current;
    const openFrom = (list: RoomMessage[]) => {
      const found = list.find(item => item.id === target.id);
      if (!found || found.deleted) return false;
      const album = found.albumId ? list.filter(item => sameAlbum(item, found) && item.kind === 'image' && !item.deleted) : undefined;
      openFullImage(found, album && album.length ? album : undefined);
      return true;
    };
    if (openFrom(messagesRef.current)) return;
    const roomId = activeRoomRef.current;
    if (!roomId) return;
    const captured = captureAccount();
    const atFetchStart = messagesRef.current;
    const requestCurrent = () => isCapturedAccountCurrent(captured) && activeRoomRef.current === roomId
      && openRoomTokenRef.current === token && fullImageRequestRef.current === request;
    void roomMessagesAround(roomId, target.id).then(result => {
      if (!requestCurrent()) return;
      const merged = applyAroundMessages(roomId, result, atFetchStart);
      if (!openFrom(merged)) setError('That photo could not be opened.');
    }).catch(() => { if (requestCurrent()) setError('That photo could not be opened.'); });
  };

  const goToFullImageChat = async () => {
    const viewer = fullImageRef.current;
    const gallery = sharedGalleryRef.current;
    if (!viewer?.gallery || !gallery || !sharedGalleryCurrent(gallery)
      || galleryJumpRef.current || fullImageRequestRef.current !== renderedFullImageRequest) return;
    setFullImageReplyError('');
    const target = resolveViewerMessage(viewer.message);
    if (!target || target.queued) { setGalleryJumpError('That photo is no longer available.'); return; }
    const request = fullImageRequestRef.current;
    const pending: GalleryJumpRequest = { controller: new AbortController(), messageId: target.id };
    galleryJumpRef.current = pending;
    setGalleryJumpError('');
    setGalleryJumpBusy(true);
    const current = () => galleryJumpRef.current === pending && !pending.controller.signal.aborted
      && sharedGalleryCurrent(gallery) && fullImageRequestRef.current === request
      && fullImageRef.current?.message.id === target.id && screenFocusedRef.current
      && AppState.currentState === 'active' && !!resolveViewerMessage(target);
    const fail = (message: string) => {
      if (galleryJumpRef.current !== pending) return;
      cancelGalleryJump();
      setGalleryJumpError(message);
    };
    // A single, cancellable metadata lookup, never page-by-page history.
    // Keep the existing photo visible until its actual chat row is measured.
    try {
      const cached = messagesRef.current;
      const present = cached.find(item => item.id === target.id && !item.deleted && !item.queued);
      const albumIncomplete = present?.albumId && (present.albumCount ?? 0) > cached.filter(item => sameAlbum(item, present) && !item.deleted).length;
      let rows = cached;
      if (!present || albumIncomplete) {
        const pinPage = capturePinPage(gallery.roomId);
        pending.timer = setTimeout(() => {
          if (current()) fail('Could not load the message. Tap Go to chat to retry.');
          else if (galleryJumpRef.current === pending) cancelGalleryJump();
        }, 15000);
        const result = await roomMessagesAround(gallery.roomId, target.id, { compact: true, signal: pending.controller.signal });
        if (!current()) { if (galleryJumpRef.current === pending) cancelGalleryJump(); return; }
        if (pending.timer) { clearTimeout(pending.timer); pending.timer = undefined; }
        const safe = safeHistoryPage(gallery.roomId, result.messages);
        if (!safe.some(item => item.id === target.id && !item.deleted)) {
          fail('That photo is no longer available.');
          return;
        }
        const knownIds = new Set(messagesRef.current.map(item => item.id));
        const newlyLoaded = safe.filter(item => !knownIds.has(item.id));
        if (anchorRef.current?.roomId === gallery.roomId && newlyLoaded.length) {
          anchorRef.current = { ...anchorAfterLoadingOlder(anchorRef.current, newlyLoaded, meRef.current), roomId: gallery.roomId };
          setUnreadAnchor(anchorRef.current);
        }
        applyPinPage(pinPage, result.pinnedMessageIds);
        rows = applyAroundMessages(gallery.roomId, result, cached);
      }
      if (!current()) { if (galleryJumpRef.current === pending) cancelGalleryJump(); return; }
      if (!rows.some(item => item.id === target.id && !item.deleted && !item.queued)) {
        fail('That photo is no longer available.');
        return;
      }
      // If the genuine list row was already visible, avoid moving the
      // chat at all. Highlight the existing bubble and dismiss the viewer.
      const alreadyVisible = rows === cached && lastViewableRef.current?.roomId === gallery.roomId
        && lastViewableRef.current.info.viewableItems.some(entry => displayItemMessageIds(entry.item).includes(target.id))
        && displayItemsRef.current.some(item => displayItemMessageIds(item).includes(target.id));
      const finish = () => {
        if (!current()) return;
        closeFullImage();
        setHighlightId(target.id);
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = setTimeout(() => {
          highlightTimerRef.current = null;
          setHighlightId(value => value === target.id ? null : value);
        }, 2400);
      };
      if (alreadyVisible) { finish(); return; }
      // No active finger can be dragging the underlying chat while the
      // full-screen gallery covers it. Retire an old momentum guard.
      if (chatScrollResumeRef.current) clearTimeout(chatScrollResumeRef.current);
      chatScrollResumeRef.current = null;
      chatDraggingRef.current = false;
      setChatScrolling(false);
      pending.ready = finish;
      // The native list's viewability callback confirms the actual target.
      // If it was already visible after the anchored commit but no callback
      // is emitted, the stored native observation is checked after scroll.
      jumpToMessage(target.id, false, { rows, isCurrent: current, onScrollRequested: () => {
        if (!current()) return;
        const seen = lastViewableRef.current?.roomId === gallery.roomId
          && lastViewableRef.current.info.viewableItems.some(entry => displayItemMessageIds(entry.item).includes(target.id))
          && displayItemsRef.current.some(item => displayItemMessageIds(item).includes(target.id));
        if (seen) finish();
      } });
      if (galleryJumpRef.current === pending) pending.timer = setTimeout(() => {
        if (current()) fail('Could not reach the message. Tap Go to chat to retry.');
        else if (galleryJumpRef.current === pending) cancelGalleryJump();
      }, 2500);
    } catch (error) {
      if (current()) fail((error as { status?: number })?.status === 404 ? 'That photo is no longer available.' : 'Could not load the message. Tap Go to chat to retry.');
      else if (galleryJumpRef.current === pending) cancelGalleryJump();
    }
  };

  const retryFullImage = () => {
    if (!fullImage) return;
    void hapticButtonPress();
    loadFullImage(fullImage.message, fullImage.album, fullImage.attempt + 1, true, fullImage.previewUri, fullImage.gallery);
  };

  const handleFullImageLoad = (messageId: string, uri: string, attempt: number, request: number) => {
    const isCurrent = () => fullImageRequestRef.current === request && fullImageRef.current?.message.id === messageId
      && fullImageRef.current.uri === uri && fullImageRef.current.attempt === attempt;
    if (!isCurrent()) return;
    // Keep previews painted underneath until the original is opaque.
    Animated.timing(fullImageOriginalOpacity, {
      toValue: 1,
      duration: reducedMotion ? 0 : 220,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (!finished || !isCurrent()) return;
      setFullImage(current => current?.message.id === messageId && current.uri === uri && current.attempt === attempt ? {
        ...current,
        originalLoaded: true,
        status: 'ready',
      } : current);
    });
  };

  const handleFullImageError = (messageId: string, uri: string, attempt: number, request: number) => {
    if (!fullImage || fullImage.message.id !== messageId || fullImage.uri !== uri || fullImage.attempt !== attempt || fullImageRequestRef.current !== request) return;
    // A supported photo gets one fresh original download before any error.
    // This repairs an old partial file or a wrong cache extension.
    if (!fullImage.message.queued && fullImage.attempt === 0) {
      loadFullImage(fullImage.message, fullImage.album, 1, true, fullImage.previewUri, fullImage.gallery);
      return;
    }
    if (!fullImage.message.queued && !fullImage.usingPreview && activeRoom) {
      const roomId = activeRoom.id;
      const message = fullImage.message;
      const previewUri = fullImage.previewUri;
      const reqId = fullImageRequestRef.current;
      void roomImagePreviewFileUri(roomId, message)
        .then(uri => {
          if (fullImageRequestRef.current !== reqId) return;
          setFullImage(current => current?.message.id === messageId ? {
            ...current,
            uri,
            previewUri,
            usingPreview: true,
            originalLoaded: false,
            status: 'loading',
            attempt: current.attempt + 1,
          } : current);
        })
        .catch(() => {
          if (fullImageRequestRef.current !== reqId) return;
          setFullImage(current => current?.message.id === messageId ? {
            ...current,
            originalLoaded: false,
            status: 'failed',
          } : current);
        });
      return;
    }
    setFullImage(current => current?.message.id === messageId ? {
      ...current,
      originalLoaded: false,
      status: isSupportedRoomImageMimeType(current.detectedMimeType) ? 'failed' : 'unsupported',
    } : current);
  };

  const navigateFullImage = (direction: 1 | -1) => {
    const current = fullImageRef.current;
    if (!current?.album?.length) return;
    const now = Date.now();
    if (!viewerNavAllowed(fullImageLastNavRef.current, now)) return;
    if (galleryJumpRef.current) cancelGalleryJump();
    const index = viewerIndex(current.album, current.message.id);
    if (index < 0) return;
    let next: RoomMessage | undefined;
    for (let cursor = index + direction; cursor >= 0 && cursor < current.album.length; cursor += direction) {
      const candidate = current.album[cursor];
      const resolved = candidate ? resolveViewerMessage(candidate) : null;
      if (resolved) { next = resolved; break; }
    }
    const gallery = sharedGalleryRef.current;
    if (current.gallery && gallery && sharedGalleryCurrent(gallery)) {
      if (!next) {
        if (direction === 1 && gallery.hasMore) void loadSharedGalleryNext(gallery, current.message.id);
        return;
      }
      gallery.advanceFromId = undefined;
      fullImageLastNavRef.current = now;
      markMessagesViewed([next.id]);
      loadFullImage(next, gallery.items, 0, false, undefined, sharedGalleryStatus(gallery));
      return;
    }
    if (!next) return;
    fullImageLastNavRef.current = now;
    openFullImage(next, current.album);
  };
  const handleFullImageTap = () => {
    const now = Date.now();
    if (!viewerControlsToggleAllowed(fullImageOpenedAtRef.current, now)) return;
    if (now - fullImageLastTapRef.current < 300) {
      clearFullImageTap();
      void hapticButtonPress();
      if (fullImageScaleValueRef.current > 1.01) {
        resetFullImageZoom();
      } else {
        fullImageScaleValueRef.current = 2.5;
        fullImageTranslateValueRef.current = { x: 0, y: 0 };
        Animated.parallel([
          Animated.spring(fullImageScale, { toValue: 2.5, speed: 18, bounciness: 3, useNativeDriver: true }),
          Animated.spring(fullImageTranslateX, { toValue: 0, speed: 18, bounciness: 3, useNativeDriver: true }),
          Animated.spring(fullImageTranslateY, { toValue: 0, speed: 18, bounciness: 3, useNativeDriver: true }),
        ]).start();
      }
      return;
    }
    const tapSession = fullImageRequestRef.current;
    fullImageLastTapRef.current = now;
    if (fullImageTapTimerRef.current) clearTimeout(fullImageTapTimerRef.current);
    fullImageTapTimerRef.current = setTimeout(() => {
      fullImageTapTimerRef.current = null;
      fullImageLastTapRef.current = 0;
      if (fullImageRequestRef.current !== tapSession || !fullImageRef.current) return;
      if (keyboardOpen) { Keyboard.dismiss(); setFullImageControls(true); }
      else setFullImageControls(!fullImageControlsVisibleRef.current);
    }, 280);
  };

  const sendFullImageReply = () => {
    const text = fullImageReplyRef.current.trim();
    if (!activeRoom || !fullImage || !text || !composerRoomCurrent() || fullImage.message.deleted || fullImage.message.queued) return;
    const captured = captureAccount();
    const roomId = activeRoom.id;
    const messageId = fullImage.message.id;
    const request = renderedFullImageRequest;
    const currentViewer = () => isCapturedAccountCurrent(captured) && activeRoomRef.current === roomId
      && fullImageRequestRef.current === request && fullImageRef.current?.message.id === messageId
      && !!resolveViewerMessage(fullImage.message);
    if (!currentViewer()) return;
    const held = fullImageReplySendRef.current;
    if (held?.request === request && held.roomId === roomId && held.messageId === messageId) return;
    const lock = { request, roomId, messageId };
    fullImageReplySendRef.current = lock;
    const revision = fullImageReplyRevisionRef.current;
    const clearSubmittedDraft = (sent: boolean) => {
      if (currentViewer() && fullImageReplyRevisionRef.current === revision) {
        setFullImageReply('');
        setFullImageReplySent(sent);
      }
    };
    setFullImageReplySending(true);
    setFullImageReplySent(false);
    setFullImageReplyError('');
    void (async () => {
      if (await runChatToggleCommand(roomId, text, captured)) {
        clearSubmittedDraft(false);
        return;
      }
      if (!currentViewer()) return;
      const queued = await enqueueMessage({
        clientId: newClientMessageId(), roomId, kind: 'text',
        text, replyTo: messageId, createdAt: Date.now(), attempts: 0,
      }, captured);
      if (!currentViewer()) return;
      if (!queued) throw new Error('Reply could not be queued. Please try again.');
      if (!resolveViewerMessage(fullImage.message)) return;
      clearSubmittedDraft(true);
      void hapticStrongSelection();
    })().catch(error => {
      if (currentViewer()) setFullImageReplyError(error instanceof Error ? error.message : 'Reply could not be sent. Please try again.');
    }).finally(() => {
      if (fullImageReplySendRef.current !== lock) return;
      fullImageReplySendRef.current = null;
      if (currentViewer()) setFullImageReplySending(false);
    });
  };

  const pasteRoomSheet = async (kind: 'create' | 'join') => {
    const sheet = kind === 'create' ? createSheetRef : joinSheetRef;
    if (!sheet.current.visible || busyRef.current || !screenFocusedRef.current || activeRoomRef.current) return;
    const captured = captureAccount();
    const navigation = roomNavigationIntentRef.current;
    const revision = ++sheet.current.revision;
    const text = await pasteClipboardText();
    if (!sheet.current.visible || sheet.current.revision !== revision || busyRef.current
        || !screenFocusedRef.current || activeRoomRef.current || navigation !== roomNavigationIntentRef.current
        || !isCapturedAccountCurrent(captured)) return;
    if (kind === 'create') {
      if (text.trim()) { setNewRoomName(text.trim().slice(0, 60)); void hapticButtonPress(); }
      else showToast('Clipboard is empty 🐣');
    } else {
      const clean = text.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 12);
      if (clean) { setJoinCode(clean); setJoinError(''); void hapticButtonPress(); }
      else setJoinError('Clipboard is empty. Copy the code and paste it here.');
    }
  };

  const saveFullImage = () => {
    if (!activeRoom || !fullImage || fullImageSaveState === 'saving' || fullImageSaveMessageRef.current?.pending) return;
    const captured = captureAccount();
    const roomId = activeRoom.id;
    const message = resolveViewerMessage(fullImage.message);
    if (!message || activeRoomRef.current !== roomId || fullImageRef.current?.message.id !== message.id) return;
    // A decoder retry changes fullImageRequestRef without changing the
    // displayed photo. The save owns its separate operation identity.
    const token = { pending: true, controller: new AbortController() };
    fullImageSaveMessageRef.current = token;
    const ownsSave = () => fullImageSaveMessageRef.current === token && isCapturedAccountCurrent(captured)
      && activeRoomRef.current === roomId && fullImageRef.current?.message.id === message.id
      && !!resolveViewerMessage(message);
    const currentViewer = () => ownsSave() && screenFocusedRef.current;
    void hapticStrongSelection();
    setFullImageControls(true);
    setFullImageSaveState('saving');
    setFullImageSaveError('');
    setFullImageSaveProgress({
      writtenBytes: 0,
      totalBytes: message.originalBytes || message.bytes || 0,
      fraction: 0,
    });
    void saveRoomPhotoWithProgress(roomId, message, next => {
      if (!currentViewer()) return;
      setFullImageSaveProgress(current => {
        const percentChanged = Math.round(current.fraction * 100) !== Math.round(next.fraction * 100);
        return percentChanged || next.fraction >= 1 ? next : current;
      });
    }, currentViewer, token.controller.signal).then(result => {
      token.pending = false;
      if (!ownsSave()) return;
      if (!screenFocusedRef.current) { setFullImageSaveState('idle'); return; }
      if (result === 'saved') {
        const totalBytes = message.originalBytes || message.bytes || 0;
        setFullImageSaveProgress({ writtenBytes: totalBytes, totalBytes, fraction: 1 });
        setFullImageSaveState('saved');
        void hapticStrongSelection();
        setTimeout(() => {
          if (currentViewer()) setFullImageSaveState('idle');
        }, 2600);
      } else if (result === 'permission') {
        setFullImageSaveState('permission');
      } else if (result === 'shared') {
        setFullImageSaveState('idle');
        showToast('You need the latest app update to save. Save it from the share sheet.');
      } else setFullImageSaveState('idle');
    }).catch(error => {
      token.pending = false;
      if (!ownsSave()) return;
      if (!screenFocusedRef.current) { setFullImageSaveState('idle'); return; }
      setFullImageSaveError(error instanceof Error ? error.message : 'Photo could not be saved. Please try again.');
      setFullImageSaveState('error');
    });
  };

  const navigateFullImageRef = useRef(navigateFullImage);
  navigateFullImageRef.current = navigateFullImage;
  const fullImageGestureBridgeRef = useRef<PhotoGestureBridge>(null!);
  fullImageGestureBridgeRef.current = {
    session: () => fullImageRef.current ? fullImageRequestRef.current : null,
    viewport: () => fullImageViewportRef.current ?? fullImageWindowRef.current,
    transform: () => ({ scale: fullImageScaleValueRef.current, ...fullImageTranslateValueRef.current }),
    begin: () => {
      clearFullImageTap();
      fullImageScale.stopAnimation();
      fullImageTranslateX.stopAnimation();
      fullImageTranslateY.stopAnimation();
    },
    write: next => {
      fullImageScaleValueRef.current = next.scale;
      fullImageTranslateValueRef.current = { x: next.x, y: next.y };
      fullImageScale.setValue(next.scale);
      fullImageTranslateX.setValue(next.x);
      fullImageTranslateY.setValue(next.y);
    },
    reset: resetFullImageZoom,
    tap: handleFullImageTap,
    navigate: direction => navigateFullImageRef.current(direction),
    close: closeFullImage,
    diagnostics: setFullImageDiagnostics,
  };
  const fullImageGestures = useMemo(() => createPhotoViewerGestures(() => fullImageGestureBridgeRef.current), []);
  const fullImageOpen = !!fullImage;
  useEffect(() => {
    if (!fullImageOpen) {
      clearSharedGallery();
      fullImageGestures.clear();
      setFullImageDiagnostics(null);
    }
  }, [clearSharedGallery, fullImageOpen, fullImageGestures]);
  useEffect(() => () => { clearSharedGallery(); fullImageGestures.clear(); }, [clearSharedGallery, fullImageGestures]);
  useEffect(() => () => clearSharedGallery(), [accountId, activeRoomId, clearSharedGallery]);
  // Warm only low-resolution immediate neighbors, sequentially after the
  // selected photo paints. A rapid swipe cannot enqueue another warm batch.
  useEffect(() => {
    if (!fullImage?.gallery || !fullImage.originalLoaded) return;
    const gallery = sharedGalleryRef.current;
    if (!gallery || !sharedGalleryCurrent(gallery)) return;
    const request = fullImageRequestRef.current;
    const index = viewerIndex(gallery.items, fullImage.message.id);
    if (index < 0) return;
    if (gallery.items.length - index <= 3 && gallery.hasMore && !gallery.error) {
      void loadSharedGalleryNext(gallery, fullImage.message.id, false);
    }
    if (gallery.warming) return;
    gallery.warming = true;
    void (async () => {
      try {
        for (const neighbor of [gallery.items[index + 1], gallery.items[index - 1]]) {
          if (!sharedGalleryCurrent(gallery) || fullImageRequestRef.current !== request) break;
          if (!neighbor || !resolveViewerMessage(neighbor) || roomMediaThumbCachedUriSync(gallery.roomId, neighbor)) continue;
          await roomImageThumbDataUri(gallery.roomId, neighbor.id, neighbor).catch(() => undefined);
        }
      } finally { gallery.warming = false; }
    })();
    // Only the selected identity and first completed paint trigger warming.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullImage?.message.id, fullImage?.originalLoaded]);


  const runImageAction = (input: RoomMessage, action: 'save' | 'share' | 'copy') => {
    if (!activeRoom) return;
    const captured = captureAccount();
    const roomId = activeRoom.id;
    const token = openRoomTokenRef.current;
    if (activeRoomRef.current !== roomId || !screenFocusedRef.current || showAiChatRef.current || AppState.currentState === 'background') return;
    const message = latestLiveMessage(input.id);
    if (!message || message.deleted) { handleDeletedMessage(roomId, input.id, input); return; }
    setActionFor(null);
    const openingCurrent = () => isCapturedAccountCurrent(captured)
      && activeRoomRef.current === roomId && openRoomTokenRef.current === token && screenFocusedRef.current
      && !showAiChatRef.current && AppState.currentState !== 'background';
    const stillLive = () => openingCurrent() && latestLiveMessage(message.id) !== null;
    void act(async () => {
      if (!stillLive()) return;
      try {
        // Copy uses the display-safe rendition. Save/share must work
        // even when its preview or an acknowledged upload's local URI
        // no longer exists: fetch the verified original directly.
        const info = message.queued && message.localUri
          ? await roomImageLocalInfo(message.localUri, message)
          : action === 'copy'
            ? await roomImageFileInfo(roomId, message)
            : await roomImageLocalInfo(await downloadRoomOriginal(roomId, message), message);
        if (!stillLive()) { if (openingCurrent()) void removeRoomDownloadsForMessage(roomId, message.id); return; }
        const mimeType = resolveRoomImageMimeType({
          mimeType: message.originalMimeType || message.mimeType,
          fileName: message.fileName,
          uri: message.localUri,
        }) || info.mimeType || 'image/jpeg';
        if (action === 'copy') {
          const base64 = message.queued && message.localUri
            ? await roomImageLocalBase64(info.uri)
            : await roomImageBase64(roomId, message.id, message);
          if (!stillLive()) return;
          const copied = await copyRoomImage(base64, stillLive).catch(() => false);
          if (!stillLive()) return;
          if (!copied) {
            await shareRoomImage(info.uri, mimeType, stillLive);
            if (!stillLive()) return;
            showToast('You need the latest app update to copy. The share sheet is open 🐣');
            return;
          }
          showToast('Photo copied 🐣');
          return;
        }
        const fileUri = info.uri;
        if (!stillLive()) { if (openingCurrent()) void removeRoomDownloadsForMessage(roomId, message.id); return; }
        if (action === 'share') {
          await shareRoomImage(fileUri, mimeType, stillLive);
          return;
        }
        const result = await saveRoomImageToGallery(fileUri, mimeType, stillLive);
        if (!stillLive() || result === 'cancelled') return;
        showToast(result === 'saved'
          ? 'Saved original'
          : 'You need the latest app update to save. Save it from the share sheet.');
      } catch (error) { if (stillLive()) throw error; }
    });
  };

  const visibleRooms = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = rooms.filter(room => {
      // Normal Social and its search hide secret rooms. Revealed
      // Social shows secret rooms only, whatever their size.
      if (!roomVisibleInSocial(room, secretRevealed)) return false;
      if (!secretRevealed && roomFilter === 'unread' && room.unread <= 0) return false;
      if (!secretRevealed && roomFilter === 'groups' && Math.max(room.memberCount, room.members.length) <= 2) return false;
      if (!query) return true;
      const title = roomDisplayTitle(room, me).toLowerCase();
      if (title.includes(query) || room.name.toLowerCase().includes(query)) return true;
      // Avoid building previews or traversing every member when the room
      // name already matched. Preserve the joined-name substring semantics.
      if (previewText(room.lastMessage, me, room.memberCount, room.members).toLowerCase().includes(query)) return true;
      if ((room.lastMessage?.senderName ?? '').toLowerCase().includes(query)
        || (room.lastMessage?.fileName ?? '').toLowerCase().includes(query)) return true;
      return room.members.map(member => memberDisplayName(member).toLowerCase()).join(' ').includes(query);
    });
    // Filter already owns its array, so sorting it cannot mutate room state.
    // Many quiet chats share a timestamp; resolve each title only once
    // rather than walking the same roster on every tied comparison.
    const titles = new Map();
    return filtered.sort((a, b) => {
      const pinnedOrder = Number(!!b.pinned) - Number(!!a.pinned);
      if (pinnedOrder) return pinnedOrder;
      const aAt = a.lastMessage?.createdAt ?? a.createdAt;
      const bAt = b.lastMessage?.createdAt ?? b.createdAt;
      if (bAt !== aAt) return bAt - aAt;
      let aTitle = titles.get(a);
      if (aTitle === undefined) {
        aTitle = roomDisplayTitle(a, me);
        titles.set(a, aTitle);
      }
      let bTitle = titles.get(b);
      if (bTitle === undefined) {
        bTitle = roomDisplayTitle(b, me);
        titles.set(b, bTitle);
      }
      return aTitle.localeCompare(bTitle) || a.id.localeCompare(b.id);
    });
  }, [me, roomFilter, rooms, search, secretRevealed]);
  const unreadRoomCount = useMemo(() => socialUnreadRoomCount(rooms), [rooms]);
  const visibleMessages = useMemo(() => {
    const query = roomSearch.trim().toLowerCase();
    if (!query) return messages;
    if (searchResults && searchResults.roomId === activeRoomId && searchResults.query === query) {
      return filterDeletedChatSearchRows(searchResults.messages, searchAuthoritativeRows(activeRoomId, messages), activeRoomId, searchDeletedIds(activeRoomId), query);
    }
    return filterDeletedChatSearchRows(messages, searchAuthoritativeRows(activeRoomId, messages), activeRoomId, searchDeletedIds(activeRoomId), query).filter(message => message.text.toLowerCase().includes(query) || message.senderName.toLowerCase().includes(query) || (message.fileName ?? '').toLowerCase().includes(query));
  }, [messages, roomSearch, searchResults, activeRoomId, searchDeletedIds, searchAuthoritativeRows]);
  const memberNamesRef = useRef<string[]>([]);
  const memberNames = useMemo(() => {
    // Only unique owned names highlight. A shared display name
    // pings nobody on the server, so highlighting it promised a
    // mention that never happened.
    const names = activeRoom ? uniqueMentionNames(activeRoom.members) : [];
    const previous = memberNamesRef.current;
    if (names.length === previous.length && names.every((name, index) => name === previous[index])) return previous;
    memberNamesRef.current = names;
    return names;
  }, [activeRoom?.members]);
  // Fold the unique names once for every suggestion scan.
  // Each keystroke then checks a set for each member.
  const foldedUniqueMentionNames = useMemo(
    () => new Set(memberNames.map(name => foldMentionText(name))),
    [memberNames],
  );
  // Game cards read current roster names.
  // A shared nickname sits outside the unique mention names.
  // Its change must still refresh game rows only.
  const gameRosterNameKey = useMemo(() => {
    const members = activeRoom?.members;
    if (!members?.length) return '';
    let key = '';
    for (let i = 0; i < members.length; i += 1) {
      const member = members[i]!;
      const name = memberDisplayName(member);
      key += `${member.userId.length}:${member.userId}:${name.length}:${name}|`;
    }
    return key;
  }, [activeRoom?.members]);
  const namesByUserId = useMemo(
    () => Object.fromEntries((activeRoom?.members ?? []).map(member => [member.userId, memberDisplayName(member)])),
    [activeRoom?.members],
  );
  const mentionMembers = activeRoom?.members;
  const mentionSuggestions = useMemo(() => mentionQuery === null || !mentionMembers
    ? []
    : topMentionSuggestions(mentionMembers, me, mentionQuery, foldedUniqueMentionNames),
    [mentionMembers, foldedUniqueMentionNames, me, mentionQuery]);
  const openFullImageRef = useRef(openFullImage);
  openFullImageRef.current = openFullImage;
  const openFullVideoRef = useRef(openFullVideo);
  openFullVideoRef.current = openFullVideo;
  const displayItems = useMemo(() => {
    // Real local calendar/offset changes invalidate separators even when
    // diary cutoff keeps nutrition's todayDate unchanged.
    void chatCalendarKey;
    const items: ChatDisplayItem[] = [];
    const albumItems = new Map<string, Extract<ChatDisplayItem, { kind: 'album' }>>();
    let dividerPlaced = false;
    // Before the grouped row holding the first unread message:
    // an album that started with read photos, or a system
    // stack, must not render its unread part above the divider.
    const dividerGroup = unreadAnchor && unreadAnchor.roomId === activeRoomId && !roomSearch.trim()
      ? unreadDividerGroup(visibleMessages, me, unreadAnchor)
      : null;
    for (const message of visibleMessages) {
      if (!dividerPlaced && unreadAnchor && unreadAnchor.roomId === activeRoomId && !roomSearch.trim()
        && (messageStartsUnreadDividerGroup(message, dividerGroup)
          || (message.userId !== me && !message.deleted && isAtOrAfterUnreadAnchor(message, unreadAnchor)))) {
        items.push({ kind: 'unread', key: `unread-${unreadAnchor.firstUnreadId}`, count: unreadAnchor.count });
        dividerPlaced = true;
      }
      const mediaBatch = mediaBatchIdentity(message);
      if (mediaBatch || (message.kind === 'image' && message.albumId && (message.albumCount ?? 0) > 1 && !message.deleted)) {
        // Group by album id, not only consecutive rows. A reply landing
        // between two uploads of a 30 photo album split it into partial
        // grids with wrong counts and a partial viewer album.
        // Album identity is sender scoped. Two senders with the
        // same album id get two bubbles, never one mixed grid.
        const identity = mediaBatch ?? albumIdentity(message) ?? message.albumId!;
        const existing = albumItems.get(identity);
        if (existing) {
          existing.messages.push(message);
          // Canonical album message is the lowest album index, not
          // the last photo grouped. Swipe, reactions, pin and time
          // all target that one message.
          existing.message = mediaBatch
            ? (compareMediaBatchOrder(message, existing.message) < 0 ? message : existing.message)
            : preferAlbumCanonicalMessage(existing.message, message);
        } else {
          const item = { kind: 'album', key: chatDisplayKeyForMessage(message), message, messages: [message] } as Extract<ChatDisplayItem, { kind: 'album' }>;
          albumItems.set(identity, item);
          items.push(item);
        }
      } else if (message.kind === 'system') {
        const last = items[items.length - 1];
        if (last?.kind === 'stack') last.messages.push(message);
        else items.push({ kind: 'stack', key: chatDisplayKeyForMessage(message), messages: [message] } as ChatDisplayItem);
      } else items.push({ kind: 'message', message } as ChatDisplayItem);
    }
    let lastDay = '';
    let dayStart = Number.POSITIVE_INFINITY;
    let dayEnd = Number.NEGATIVE_INFINITY;
    let cachedDay = '';
    let lastTimestampAt: number | null = null;
    const latestOutgoingId = latestOutgoingReceiptId(messages, me);
    return items.map((item, index) => {
      if (item.kind === 'unread') return item;
      const message = item.kind === 'stack' ? item.messages[item.messages.length - 1]! : item.message;
      if (message.createdAt < dayStart || message.createdAt >= dayEnd) {
        const date = new Date(message.createdAt);
        dayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
        dayEnd = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
        cachedDay = dayLabel(message.createdAt);
      }
      const day = cachedDay;
      const showDay = day !== lastDay;
      lastDay = day;
      // Bubble runs keep sender-based corners/tails and receipts. The
      // chronological time separator is shared by both directions, albums
      // and deleted messages; an unread divider or system stack emits no
      // clock label and must not reset it.
      const showTime = item.kind !== 'stack' && !sameChatTimestampMinute(lastTimestampAt, message.createdAt);
      if (item.kind !== 'stack') lastTimestampAt = message.createdAt;
      const prevItem = items[index - 1];
      const nextItem = items[index + 1];
      const prevMessage = prevItem?.kind === 'message' ? prevItem.message : null;
      const nextMessage = nextItem?.kind === 'message' ? nextItem.message : null;
      return {
        ...item,
        day,
        showDay,
        showTime,
        firstOfRun: !prevMessage || !sameMinuteChatRun(prevMessage, message),
        lastOfRun: !nextMessage || !sameMinuteChatRun(message, nextMessage),
        receiptTick: item.kind === 'stack' ? null : chatRowReceipt(message, item.kind === 'album' ? item.messages : null, me, latestOutgoingId),
      } as ChatDisplayItem;
    });
  }, [visibleMessages, messages, unreadAnchor, activeRoomId, roomSearch, me, chatCalendarKey]);
  const roomLargeAlbum = Boolean(activeRoom?.largeAlbum);
  const roomImageCount = activeRoom?.imageCount ?? 0;
  const heavyChat = useMemo(() => {
    // Once latched, edits, receipts, new text, and deleted media cannot
    // turn this room light. Do not rescan its history on every update.
    if (activeRoomId && heavyLatchRef.current.roomId === activeRoomId && heavyLatchRef.current.heavy) return true;
    let computed = roomLargeAlbum || roomImageCount >= 50;
    if (!computed) {
      let images = 0;
      for (const message of messages) {
        if (message.kind === 'image' && !message.deleted) {
          images += 1;
          if (images >= 10) { computed = true; break; }
        }
      }
    }
    // Heavy performance mode latches on once for this room.
    // Album geometry below is separately frozen at reveal.
    const latch = latchedHeavyChat(heavyLatchRef.current, activeRoomId, computed);
    heavyLatchRef.current = latch;
    return latch.heavy;
  }, [activeRoomId, messages, roomImageCount, roomLargeAlbum]);
  heavyChatRef.current = heavyChat;
  // A hydrated history or the tenth received image may latch heavy after
  // the list has already been revealed. Keep the visible opening's album
  // dimensions stable; use heavy grid geometry on the next opening.
  const albumGridMode = albumGridModeForOpening(albumGridModeRef.current, activeRoomId, renderedOpeningToken, openingHidden, heavyChat);
  albumGridModeRef.current = albumGridMode;
  const albumGridSafeMode = albumGridMode.safeMode;
  // Heavy latching on while scrolled up in a light chat used
  // to slice the window to the newest rows in that render and
  // jump away from the row being read. Take the anchor from
  // the first viewable row in the same render, only while
  // heavy and not searching, then promote it to state below.
  if (heavyChat && !previousHeavyChatRef.current && activeRoomId
    && !heavyAnchorKey && !atBottomRef.current) {
    const stored = lastViewableRef.current;
    const anchor = stored && stored.roomId === activeRoomId
      ? firstViewableHeavyAnchor(
        stored.info.viewableItems.map(entry => entry.item),
        heavyChat,
        !!roomSearch.trim(),
        chatDisplayItemKey,
        displayItemMessageIds,
        displayItems,
      )
      : null;
    heavyLatchAnchorRef.current = anchor
      ? { roomId: activeRoomId, key: anchor.key, ids: anchor.ids }
      : null;
  }
  if (!heavyChat || (heavyLatchAnchorRef.current
    && heavyLatchAnchorRef.current.roomId !== activeRoomId)) {
    heavyLatchAnchorRef.current = null;
  }
  previousHeavyChatRef.current = heavyChat;
  const latchAnchorKey = !heavyAnchorKey && heavyLatchAnchorRef.current?.roomId === activeRoomId
    ? heavyLatchAnchorRef.current.key
    : null;
  // The anchored row can disappear or change identity while
  // scrolled up, or a load older album page can merge into a
  // row with a different key. Reanchor to the row carrying
  // the same message, or the nearest surviving row, in the
  // same render, so the window never jumps to the newest rows
  // for one frame and then back.
  const effectiveHeavyAnchorKey = useMemo(() => {
    const anchorKey = heavyAnchorKey ?? latchAnchorKey;
    if (!anchorKey || roomSearch.trim()) return anchorKey;
    if (displayItems.some(item => chatDisplayItemKey(item) === anchorKey)) return anchorKey;
    const anchoredIds = new Set(
      heavyAnchorKey ? heavyAnchorIdentityRef.current : heavyLatchAnchorRef.current?.ids ?? [],
    );
    if (anchoredIds.size) {
      const sameRow = displayItems.find(item => displayItemMessageIds(item).some(id => anchoredIds.has(id)));
      if (sameRow) return chatDisplayItemKey(sameRow);
    }
    const previous = previousDisplayItemsRef.current;
    if (previous.roomId !== activeRoomId) return null;
    return heavyReanchorKey(previous.items, displayItems, anchorKey, chatDisplayItemKey, displayItemMessageIds);
  }, [activeRoomId, displayItems, heavyAnchorKey, latchAnchorKey, roomSearch]);
  useEffect(() => {
    // Search rows never replace the pre search snapshot. The
    // anchor is validated against that snapshot when search
    // closes, even if its row was deleted or merged while the
    // search list covered the chat. Validating against search
    // rows left a stale anchor that jumped the window back to
    // the newest rows, and a non heavy search list made the
    // anchor look gone altogether.
    if (roomSearch.trim()) return;
    // Promotes the latch anchor to state in the same key, so
    // the derived anchor and the state anchor never disagree.
    if (effectiveHeavyAnchorKey !== heavyAnchorKey) {
      setHeavyAnchorKey(effectiveHeavyAnchorKey);
      const anchoredRow = effectiveHeavyAnchorKey
        ? displayItems.find(item => chatDisplayItemKey(item) === effectiveHeavyAnchorKey)
        : null;
      heavyAnchorIdentityRef.current = anchoredRow ? displayItemMessageIds(anchoredRow) : [];
      heavyLatchAnchorRef.current = null;
    }
    previousDisplayItemsRef.current = { roomId: activeRoomId, items: displayItems };
  }, [activeRoomId, displayItems, effectiveHeavyAnchorKey, heavyAnchorKey, roomSearch]);
  const heavyWindow = useMemo(() => {
    if (!heavyChat) return { visible: displayItems, hidden: 0, anchorIndex: -1, capped: false, hiddenBelow: 0 };
    const searching = !!roomSearch.trim();
    const historyAnchor = roomSearch.trim() ? null : effectiveHeavyAnchorKey;
    const previous = latestHeavyHeadRef.current;
    const retainLatest = !searching && !historyAnchor && !openingHidden;
    const priorHead = retainLatest && previous?.roomId === activeRoomId
      && previous.token === renderedOpeningToken ? previous.key : null;
    const window = heavyWindowSlice(displayItems, heavyDisplayLimit, historyAnchor, chatDisplayItemKey, priorHead);
    // Only the latest window writes its real head. Search/history
    // cannot overwrite it and cached/opening geometry stays separate.
    if (!searching && !historyAnchor) {
      latestHeavyHeadRef.current = {
        roomId: activeRoomId,
        token: renderedOpeningToken,
        key: window.visible.length ? chatDisplayItemKey(window.visible[0]!) : null,
      };
    }
    return window;
  }, [activeRoomId, displayItems, effectiveHeavyAnchorKey, heavyChat, heavyDisplayLimit, openingHidden, renderedOpeningToken, roomSearch]);
  const visibleDisplayItems = heavyWindow.visible;
  const hiddenHeavyItems = heavyWindow.hidden;
  // Rows past the anchored cap wait below the rendered list.
  // They are not always new arrivals, so the new below count
  // can be zero while the capped end traps the scroll with
  // no way down. The pill shows for hidden rows too and its
  // tap advances past the cap to the newest window.
  const hiddenBelowItems = heavyWindow.hiddenBelow;
  // Capped anchored window: rows past the cap wait below the
  // rendered list. Scrolling to the capped end is not the
  // chat bottom, so it must not clear the anchor or the new
  // below count and jump to the newest window.
  heavyCappedRef.current = heavyWindow.capped;
  const pinnedIdSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);
  displayItemsRef.current = visibleDisplayItems;
  if (displayOrderRef.current?.rows !== visibleDisplayItems) displayOrderRef.current = null;
  const sharedWallpaper = activeRoom?.wallpaper ?? null;
  const wallpaperPhotoUri = showSharedWallpaper && sharedWallpaper?.kind === 'photo'
    && wallpaperPhoto?.roomId === activeRoom?.id
    && wallpaperPhoto?.updatedAt === (sharedWallpaper.updatedAt ?? 0)
    ? wallpaperPhoto?.uri ?? null
    : null;
  const showWallpaperPhoto = !!wallpaperPhotoUri;
  // The room is authoritative. A cleared remote wallpaper must not
  // resurrect a legacy device's cached preset ID after the reset.
  const activeThemeId = !showSharedWallpaper ? null : sharedWallpaper?.kind === 'preset' ? sharedWallpaper.id : null;
  const activeTheme = !showWallpaperPhoto ? findChatTheme(activeThemeId) : null;
  const presetWallpaper = showSharedWallpaper && sharedWallpaper?.kind === 'preset' ? WALLPAPERS.find(entry => entry.id === sharedWallpaper.id) : undefined;
  const presetWallpaperDark = activeTheme ? !activeTheme.isLight : (!!presetWallpaper && presetWallpaper.id !== 'parchment');
  const wallpaperContrast = showWallpaperPhoto || presetWallpaperDark;
  const timestampColors = useMemo(() => chatTimestampColors(activeTheme, showWallpaperPhoto, dm.muted), [activeTheme, showWallpaperPhoto, dm.muted]);
  const floatingGlass = useMemo(
    () => floatingChatGlass(activeTheme || presetWallpaper ? presetWallpaperDark : colorScheme !== 'light', wallpaperContrast, !!(activeTheme || presetWallpaper)),
    [activeTheme, colorScheme, presetWallpaper, presetWallpaperDark, wallpaperContrast],
  );

  const renderChatRow = useCallback((item: ChatDisplayItem) => {
    const room = activeRoom;
    if (!room) return null;
    if (roomSearch.trim() && item.kind !== 'unread') {
      const results = item.kind === 'message' ? [item.message] : item.messages;
      return (
        <View style={{ gap: 6, marginVertical: 3 }}>
          {results.map(message => (
            <FeedbackPressable key={message.id} accessibilityLabel="Jump to message" onPress={() => jumpToMessage(message.id)}
              style={{ backgroundColor: dm.surfaceStrong, borderColor: dm.line, borderWidth: StyleSheet.hairlineWidth, borderRadius: 15, padding: 12 }}>
              <Text style={{ color: dm.muted, fontSize: 12, marginBottom: 4 }}>{message.senderName} · {chatClockLabel(message.createdAt)}</Text>
              <Text numberOfLines={3} style={{ color: dm.text, fontSize: chatFontSize }}>{message.text || message.fileName || (message.kind === 'image' ? 'Photo' : message.kind === 'video' ? 'Video' : message.kind === 'voice' ? 'Voice message' : 'Message')}</Text>
              <Text style={{ color: dm.accent, fontSize: 12, marginTop: 6 }}>Jump to message ›</Text>
            </FeedbackPressable>
          ))}
        </View>
      );
    }
  if (item.kind === 'unread') {
    return (
      <View accessibilityLabel={`${item.count} new messages`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 14, paddingHorizontal: 2 }}>
        <View style={{ flex: 1, height: 1.5, borderRadius: 1, backgroundColor: UNREAD_ACCENT }} />
        <Text style={{ color: UNREAD_ACCENT, fontSize: 13, lineHeight: 17, fontWeight: '800' }}>New messages</Text>
        <View style={{ minWidth: 21, height: 21, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, backgroundColor: UNREAD_ACCENT }}>
          <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '900' }}>{item.count > 99 ? '99+' : item.count}</Text>
        </View>
        <View style={{ flex: 1, height: 1.5, borderRadius: 1, backgroundColor: UNREAD_ACCENT }} />
      </View>
    );
  }
  if (item.kind === 'stack') {
    const group = item.messages;
    const latest = group[group.length - 1] as RoomMessage;
    const first = group[0] as RoomMessage;
    const spansDays = localDate(new Date(first.createdAt)) !== localDate(new Date(latest.createdAt));
    const dateRange = spansDays ? `${chatCalendarDateLabel(first.createdAt)} – ${chatCalendarDateLabel(latest.createdAt)}` : null;
    const day = item.day;
    const showDay = item.showDay;
    const expanded = expandedStacks.has(item.key);
    const sameText = group.every(entry => entry.text === (group[0] as RoomMessage).text);
    const label = group.length === 1 ? latest.text
      : sameText ? `${(group[0] as RoomMessage).text} · ${group.length} times`
      : `${group.length} updates · tap to view`;
    return (
      <View>
        {showDay && (
          <View style={[styles.dayChip, timestampColors.pill && styles.wallpaperDatePill, { backgroundColor: timestampColors.backgroundColor }]}>
            <Text style={[styles.dayLabel, { color: timestampColors.color }]}>{day}</Text>
          </View>
        )}
        <FeedbackPressable accessibilityLabel={dateRange ? `System updates, ${dateRange}` : 'System updates'} onPress={() => setExpandedStacks(current => {
          const next = new Set(current);
          if (next.has(item.key)) next.delete(item.key); else next.add(item.key);
          return next;
        })} style={[styles.systemChip, { backgroundColor: wallpaperContrast ? WALLPAPER_CONTRAST.pillBackground : dm.system, borderWidth: 2, borderColor: group.some(entry => entry.id === highlightId) ? dm.accent : dm.line }]}>
          <Text style={{ color: wallpaperContrast ? WALLPAPER_CONTRAST.pillText : dm.systemText, fontSize: 11.5, lineHeight: 16, fontWeight: '800', textAlign: 'center' }}>{label}{dateRange ? ` · ${dateRange}` : ''}</Text>
        </FeedbackPressable>
        {expanded && group.map(entry => (
          <View key={entry.id} style={[styles.systemChip, { backgroundColor: wallpaperContrast ? WALLPAPER_CONTRAST.pillBackground : dm.system, borderColor: dm.line, marginVertical: 3 }]}>
            <Text style={{ color: wallpaperContrast ? WALLPAPER_CONTRAST.pillText : dm.systemText, fontSize: 11.5, lineHeight: 16, textAlign: 'center' }}>{entry.text} · {spansDays ? `${chatCalendarDateLabel(entry.createdAt)} · ` : ''}{chatClockLabel(entry.createdAt)}</Text>
          </View>
        ))}
      </View>
    );
  }
  const message = item.message;
  const own = message.userId === me;
  const firstOfRun = item.firstOfRun;
  const lastOfRun = item.lastOfRun;
  const showGroupName = !own && room.memberCount > 2 && firstOfRun && message.kind !== 'voice';
  const hasReply = !!message.replyTo && !message.deleted;
  const albumMessages = item.kind === 'album' ? item.messages : null;
  const mixedAlbum = !!albumMessages && Boolean(mediaBatchIdentity(message));
  const displayCaption = albumMessages ? (mixedAlbum ? albumMessages.find(entry => !!entry.text)?.text ?? '' : albumCaptionFor(albumMessages)) : '';
  const bareMedia = !hasReply && (message.kind === 'image' || message.kind === 'video' || message.kind === 'steps' || message.kind === 'game');
  // Album reactions aggregate across every photo onto the canonical
  // lowest index message, which is also the swipe and chip target.
  // Partial album: my reaction may sit on an unloaded photo.
  // The album state on the loaded rows adds it to the chip.
  const displayReactions = albumMessages && !mixedAlbum ? albumDisplayReactions(albumMessages, me) : (message.reactions ?? []);
  const reactionTarget = albumMessages && !mixedAlbum
    ? { ...message, reactions: displayReactions as RoomMessage['reactions'] }
    : message;
  const hasReactions = displayReactions.length > 0;
  // Highlight flags scan the whole album: the unread or jump
  // target can be any photo, not only the album head row.
  const unreadHighlighted = unreadHighlight.has(message.id)
    || (albumMessages?.some(entry => unreadHighlight.has(entry.id)) ?? false);
  const jumpHighlighted = highlightId === message.id
    || (albumMessages?.some(entry => entry.id === highlightId) ?? false);
  const mentionHighlighted = (message.mentions?.includes(me) ?? false)
    || (albumMessages?.some(entry => entry.mentions?.includes(me)) ?? false);
  const day = item.day;
  const showDay = item.showDay;
  const bareEmoji = message.kind === 'text' && !hasReply && !message.deleted && !message.forwarded && isEmojiOnly(message.text);
  const textBubble = message.kind === 'text' && !message.deleted && !bareEmoji;
  const premium = premiumBubbleColors(activeTheme, own);
  // Native media/control cards keep their own adaptive colors. Theme the
  // text bubbles and captions only, so voice/document buttons never
  // inherit an incompatible background in light system appearance.
  const premiumText = textBubble ? premium : null;
  const bubbleFill = premium
    ? (premiumText?.background ?? (own ? dm.own : dm.other))
    : own ? (activeTheme ? activeTheme.txGrad[0] : dm.own) : (activeTheme ? activeTheme.rxBg : dm.other);
  const bubbleTail = showGroupedTextTail(message.kind, lastOfRun, !!message.deleted, bareEmoji, bubbleFill);
  const pinned = pinnedIdSet.has(message.id) || (!!message.albumCanonicalId && pinnedIdSet.has(message.albumCanonicalId));
  const metaOnScrim = showWallpaperPhoto || !!activeTheme?.premiumArt;
  const metaColor = metaOnScrim ? timestampColors.color : wallpaperContrast ? WALLPAPER_CONTRAST.pillText : presetWallpaper ? '#5B4A2F' : dm.muted;
  const tick = item.receiptTick;
  const receipt = tick === 'queued' ? 'Queued' : tick === 'sent' ? 'Sent' : tick === 'read' ? 'Read' : 'Delivered';
  const showMessageMeta = pinned || (!!message.editedAt && !message.deleted) || (own && tick !== null);
  const messageMeta = showMessageMeta ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: own ? 'flex-end' : 'flex-start', marginTop: hasReactions ? REACTION_CHIP_RESERVED_SPACE : 3, minHeight: showWallpaperPhoto ? 22 : 15, paddingHorizontal: metaOnScrim ? 9 : 3, paddingVertical: showWallpaperPhoto ? 3 : 0, borderRadius: 999, backgroundColor: metaOnScrim ? timestampColors.backgroundColor : 'transparent' }}>
      {pinned && <Pin size={11} color={metaColor} accessibilityLabel="Pinned message" />}
      {!!message.editedAt && !message.deleted && <Text style={{ color: metaColor, fontSize: 11 }}>Edited</Text>}
      {own && tick !== null && <Text accessibilityLabel={tick === 'queued' ? 'Queued. It will send when you are back online' : receipt} style={{ color: metaColor, fontSize: 11, lineHeight: 14, fontWeight: '400' }}>{receipt}</Text>}
    </View>
  ) : null;

  return (
    <SlideInMessage fresh={!heavyChat && freshIds.has(message.id)} slideKey={`${room.id}:${message.id}`}>
    <View>
      {(showDay || item.showTime) && (
        <View style={[styles.dayChip, timestampColors.pill && styles.wallpaperDatePill, { backgroundColor: timestampColors.backgroundColor }]}>
          <Text style={[styles.dayLabel, { color: timestampColors.color }]}>{showDay ? `${day}${message.kind === 'system' ? '' : ` ${chatClockLabel(message.createdAt)}`}` : chatClockLabel(message.createdAt)}</Text>
        </View>
      )}
      {message.kind === 'system' ? (
        <View style={[styles.systemChip, { backgroundColor: wallpaperContrast ? WALLPAPER_CONTRAST.pillBackground : colors.card, borderColor: dm.line }]}>
          <Text style={{ color: metaOnScrim ? WALLPAPER_CONTRAST.pillText : colors.muted, fontSize: 11.5, lineHeight: 16, fontWeight: '800', textAlign: 'center' }}>{message.text}</Text>
        </View>
      ) : (
      <>
      {showGroupName && (
        <Text numberOfLines={1} style={{ marginLeft: 34, marginTop: 4, marginBottom: 3, color: premium ? '#FFFFFF' : dm.muted, backgroundColor: premium ? WALLPAPER_CONTRAST.pillBackground : 'transparent', alignSelf: premium ? 'flex-start' : undefined, fontSize: 12, lineHeight: 16, fontWeight: '800' }}>
          {message.senderName}
        </Text>
      )}
      {/* Covered chat guards every swipe through a ref: a second
          finger long press opening the menu cancels a swipe
          already in flight on another row instead of firing
          behind the menu, without rerendering every row when
          the cover opens or closes. */}
      <MessageSwipe disabled={message.deleted || !!message.queued} guardRef={chatCoveredRef} iconColor={dm.text} iconBackground={dm.surfaceStrong} onLockChange={handleSwipeLockChange} onReply={() => { if (!message.deleted && !message.queued && !chatCoveredRef.current) {
        // Album swipe replies to the stable canonical photo,
        // even when the head is not loaded on a partial page.
        const replyTarget = albumMessages && !mixedAlbum && message.albumCanonicalId && message.albumCanonicalId !== message.id
          ? { ...message, id: message.albumCanonicalId, text: message.albumCaption ?? message.text }
          : message;
        setReplyTo(replyTarget); setEditing(null); composerRef.current?.focus();
      } }} onReact={() => { if (!message.deleted && !message.queued && !chatCoveredRef.current) setReactionFor(reactionTarget); }}>
      <View style={[styles.bubbleRow, own ? styles.bubbleRowOwn : styles.bubbleRowOther, { marginTop: firstOfRun ? 3 : 1, marginBottom: hasReactions ? 8 : lastOfRun ? 4 : 1 }]}>
        {!own && room.memberCount !== 2 && (
          <View style={{ width: 28, height: lastOfRun ? 28 : 0, flexShrink: 0, marginBottom: lastOfRun && showMessageMeta ? (hasReactions ? REACTION_CHIP_RESERVED_SPACE : 3) + (showWallpaperPhoto ? 22 : 15) : 0 }}>
            {lastOfRun && <FeedbackPressable feedback={false} android_ripple={BUBBLE_NESTED_RIPPLE} accessibilityLabel={`View ${message.senderName} profile photo`} hitSlop={8} onPress={() => setPfpView({ name: message.senderName, userId: message.userId, avatarRef: message.senderAvatar })}><ProfileAvatar name={message.senderName} userId={message.userId} avatarRef={message.senderAvatar} size={28} /></FeedbackPressable>}
          </View>
        )}
        <View style={{ maxWidth: '84%', minWidth: 0, alignItems: own ? 'flex-end' : 'flex-start' }}>
        <FeedbackPressable
          feedback={false}
          accessibilityLabel={message.deleted ? 'Deleted message' : 'Message options'}
          onLongPress={message.deleted || (message.kind === 'game' && message.game?.status === 'active') ? undefined : () => { if (message.kind === 'video') void hapticStrongSelection(); else void hapticTabSelect(); setActionFor(message); }}
          delayLongPress={350}
          style={[
            styles.bubble,
            { maxWidth: '100%' },
            textBubble ? groupedTextBubbleCorners(own, firstOfRun, lastOfRun) : own
              ? { borderTopRightRadius: firstOfRun ? 19 : 6, borderBottomRightRadius: lastOfRun ? 6 : 19 }
              : { borderTopLeftRadius: firstOfRun ? 19 : 6, borderBottomLeftRadius: lastOfRun ? 6 : 19 },
            bareMedia ? { paddingHorizontal: 0, paddingVertical: 0, backgroundColor: 'transparent' } : hasReply ? { paddingHorizontal: 7, paddingVertical: 7 } : message.kind === 'voice' && !message.deleted ? { paddingHorizontal: 12, paddingVertical: 8, borderTopLeftRadius: 23, borderTopRightRadius: 23, borderBottomLeftRadius: 23, borderBottomRightRadius: 23 } : bareEmoji ? { paddingHorizontal: 2, paddingVertical: 2, backgroundColor: 'transparent' } : null,
            { backgroundColor: bareMedia || bareEmoji ? 'transparent' : bubbleFill },
            // Border space is always reserved and the highlight
            // color applies last. The own and other styles used
            // to override the highlight border away, and a border
            // appearing only while highlighted shifted the row.
            {
              borderWidth: 2,
              borderColor: unreadHighlighted ? UNREAD_ACCENT
                : jumpHighlighted || mentionHighlighted ? dm.accent
                : !own && activeTheme && !bareMedia && !bareEmoji ? activeTheme.rxBorder
                : 'transparent',
            },
          ]}>
          {bubbleTail && (
            <View
              pointerEvents="none"
              accessible={false}
              importantForAccessibility="no-hide-descendants"
              style={[
                styles.bubbleTail,
                own ? styles.bubbleTailOwn : styles.bubbleTailOther,
                { borderRightColor: bubbleFill },
              ]}
            />
          )}
          {!!message.forwarded && !message.deleted && (
            <Text style={{ color: premiumText?.secondary ?? (own ? dm.ownMeta : dm.otherMeta), fontSize: 11, fontStyle: 'italic', fontWeight: '700', marginBottom: 3 }}>↪ Forwarded</Text>
          )}
          {hasReply && message.replyTo && (
            <FeedbackPressable
              feedback={false}
              android_ripple={BUBBLE_NESTED_RIPPLE}
              accessibilityLabel="Go to original message"
              onPress={() => message.replyTo && openReplyTarget(message.replyTo)}
              onLongPress={message.deleted || (message.kind === 'game' && message.game?.status === 'active') ? undefined : () => { if (message.kind === 'video') void hapticStrongSelection(); else void hapticTabSelect(); setActionFor(message); }}
              delayLongPress={350}
              style={{ borderLeftWidth: 4, borderLeftColor: premiumText?.quoteAccent ?? (activeTheme ? '#A855F7' : own ? dm.ownMeta : dm.muted), backgroundColor: premiumText?.quoteBackground ?? (own ? 'rgba(255,255,255,0.14)' : dm.surface), borderRadius: 13, paddingHorizontal: 10, paddingVertical: 7, marginBottom: 7, minWidth: 180 }}
            >
              <Text numberOfLines={1} style={{ color: premiumText?.quoteAccent ?? (activeTheme ? (own ? '#E9D5FF' : '#A855F7') : own ? dm.ownMeta : dm.text), fontSize: 12.5, lineHeight: 17, fontWeight: '800' }}>
                {message.replyTo.userId === me ? 'You' : message.replyTo.senderName}
              </Text>
              <Text numberOfLines={1} ellipsizeMode="tail" style={{ color: premiumText?.quoteText ?? (own ? dm.ownMeta : dm.muted), fontSize: 12.5, lineHeight: 17, marginTop: 1 }}>
                {replyCardSummary({ kind: message.replyTo.kind, text: message.replyTo.text, senderName: message.replyTo.senderName, deleted: message.replyTo.deleted, durationMs: message.replyTo.durationMs, bytes: message.replyTo.bytes, fileName: message.replyTo.fileName }).text}
              </Text>
            </FeedbackPressable>
          )}
          {message.deleted ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 1 }}>
              <Ban size={15} color={own ? dm.ownMeta : dm.otherMeta} strokeWidth={2.4} />
              <Text style={{ color: own ? dm.ownMeta : dm.otherMeta, fontStyle: 'italic', fontSize: 13.5, lineHeight: 19, includeFontPadding: true }}>This message was deleted</Text>
            </View>
          ) : albumMessages ? (
            <View>
              <AlbumBubble safeMode={albumGridSafeMode} roomId={room.id} messages={albumMessages} onOpen={openFullImageRef.current} onOpenVideo={openFullVideoRef.current} onLongPress={entry => { if (!entry.deleted) { void hapticTabSelect(); setActionFor(entry); } }} />
              {!!displayCaption && <View style={{ marginTop: 6, maxWidth: 264, alignSelf: own ? 'flex-end' : 'flex-start', backgroundColor: premium?.background ?? (own ? dm.own : dm.other), borderRadius: 20, paddingHorizontal: 13, paddingVertical: 8 }}><RichMessageText text={displayCaption} own={own} memberNames={memberNames} fontSize={chatFontSize} theme={activeTheme} /></View>}
            </View>
          ) : message.kind === 'image' ? (
            <ImageBubbleWithCaption safeMode={heavyChat} roomId={room.id} message={message} own={own} memberNames={memberNames} chatFontSize={chatFontSize} theme={activeTheme} onOpen={openFullImageRef.current} onLongPress={item => { if (!item.deleted) { void hapticTabSelect(); setActionFor(item); } }} />
          ) : message.kind === 'video' ? (
            <View>
              <VideoBubble roomId={room.id} message={message} colors={colors} onOpen={openFullVideoRef.current} onLongPress={item => { if (!item.deleted) { void hapticStrongSelection(); setActionFor(item); } }} />
              {!!message.text && <View style={{ marginTop: 6, maxWidth: 236, alignSelf: own ? 'flex-end' : 'flex-start', backgroundColor: premium?.background ?? (own ? dm.own : dm.other), borderRadius: 20, paddingHorizontal: 13, paddingVertical: 8 }}><RichMessageText text={message.text} own={own} memberNames={memberNames} fontSize={chatFontSize} theme={activeTheme} /></View>}
            </View>
          ) : message.kind === 'voice' ? (
            <VoiceBubble roomId={room.id} message={message} own={own} isLiveMessage={isLiveMessage} isPlaybackCurrent={() => screenFocusedRef.current && !showAiChatRef.current} />
          ) : message.kind === 'steps' && message.steps ? (
            <StepsChatCard snapshot={message.steps} messageId={message.id} senderName={message.senderName} maxWidthRatio={hasReply ? 0.74 : 0.82} />
          ) : message.kind === 'game' && message.game ? (
            <ChatGameCard
              game={message.game}
              me={me}
              busy={gameBusyIds.has(message.id)}
              namesByUserId={namesByUserId}
              onReopen={() => void reopenChatGame(message)}
              onAction={action => void handleGameAction(message, action)}
            />
          ) : message.kind === 'document' ? (
            <View>
              <DocumentBubble roomId={room.id} message={message} own={own} colors={colors} isLiveMessage={isLiveMessage} onLongPress={() => { if (!message.deleted) { void hapticTabSelect(); setActionFor(message); } }} />
              {!!message.text && <View style={{ marginTop: 6, maxWidth: 238, alignSelf: own ? 'flex-end' : 'flex-start', backgroundColor: premium?.background ?? (own ? dm.own : dm.other), borderRadius: 20, paddingHorizontal: 13, paddingVertical: 8 }}><RichMessageText text={message.text} own={own} memberNames={memberNames} fontSize={chatFontSize} theme={activeTheme} /></View>}
            </View>
          ) : (
            <View style={hasReply ? { paddingHorizontal: 6, paddingBottom: 3 } : undefined}>
              <RichMessageText text={message.text} own={own} memberNames={memberNames} big={!hasReply && isEmojiOnly(message.text)} fontSize={chatFontSize} theme={activeTheme} />
              <LinkPreviewCard roomId={room.id} message={message} own={own} onLongPress={message.deleted ? undefined : () => { void hapticTabSelect(); setActionFor(message); }} />
            </View>
          )}
          {displayReactions.length > 0 && (() => {
            const anchor = reactionChipAnchor(own);
            const summary = reactionChipSummary(displayReactions);
            return (
              <PopValue
                trigger={summary.label}
                fromScale={0.55}
                style={{ position: 'absolute', bottom: anchor.bottom, zIndex: 3, elevation: 4, transformOrigin: anchor.transformOrigin, ...(anchor.side === 'right' ? { right: anchor.inset } : { left: anchor.inset }) }}
              >
                <FeedbackPressable
                  feedback={false}
                  android_ripple={BUBBLE_NESTED_RIPPLE}
                  accessibilityLabel="Message reactions"
                  accessibilityRole="button"
                  hitSlop={10}
                  onPress={() => { if (!message.deleted && !message.queued) setReactionFor(reactionTarget); }}
                  style={[styles.reactionChip, { backgroundColor: dm.surface, borderColor: dm.line }]}
                >
                  <Text style={{ fontSize: 13, lineHeight: 16, color: dm.text }}>{summary.label}</Text>
                </FeedbackPressable>
              </PopValue>
            );
          })()}
          </FeedbackPressable>
        {messageMeta}
        {!showMessageMeta && hasReactions && <View style={{ height: REACTION_CHIP_RESERVED_SPACE }} />}
        </View>
      </View>
      </MessageSwipe>
      </>
      )}
    </View>
    </SlideInMessage>
  );
  }, [activeRoom, activeTheme, colors, dm, showWallpaperPhoto, wallpaperContrast, timestampColors, presetWallpaper, expandedStacks, freshIds, unreadHighlight, highlightId, pinnedIdSet, memberNames, namesByUserId, chatFontSize, me, jumpToMessage, n.profile.profilePhotoDataUri, gameBusyIds, handleGameAction, heavyChat, albumGridSafeMode, isLiveMessage, roomSearch]);
  const renderChatRowRef = useRef(renderChatRow);
  renderChatRowRef.current = renderChatRow;
  const hasRoomSearch = Boolean(roomSearch.trim());
  const hasOwnProfilePhoto = Boolean(n.profile.profilePhotoDataUri);
  const hasPresetWallpaper = Boolean(presetWallpaper);
  const chatRowContextKey = useMemo(
    () => [
      chatCalendarKey,
      activeRoomId ?? '',
      hasRoomSearch ? 'search' : 'chat',
      me,
      activeTheme?.id ?? '',
      colors.bg,
      dm.own,
      dm.other,
      chatFontSize,
      heavyChat ? 1 : 0,
      albumGridSafeMode ? 1 : 0,
      showWallpaperPhoto ? 1 : 0,
      wallpaperContrast,
      hasPresetWallpaper ? 1 : 0,
      activeRoom?.memberCount ?? 0,
      n.profile.profilePhotoUpdatedAt ?? '',
      hasOwnProfilePhoto ? 1 : 0,
      memberNames.join('|'),
    ].join('|'),
    [
      chatCalendarKey,
      activeRoomId,
      hasRoomSearch,
      me,
      activeTheme?.id,
      colors.bg,
      dm.own,
      dm.other,
      chatFontSize,
      heavyChat,
      albumGridSafeMode,
      showWallpaperPhoto,
      wallpaperContrast,
      hasPresetWallpaper,
      activeRoom?.memberCount,
      n.profile.profilePhotoUpdatedAt,
      hasOwnProfilePhoto,
      memberNames,
    ],
  );
  const renderChatItem = useCallback(
    ({ item }: { item: ChatDisplayItem }) => (
      <MemoChatRow
        item={item}
        contextKey={chatRowContextKey}
        fresh={item.kind === 'message'
          ? freshIds.has(item.message.id)
          : item.kind === 'album'
            ? item.messages.some(entry => freshIds.has(entry.id))
            : false}
        highlighted={item.kind === 'message'
          ? unreadHighlight.has(item.message.id)
          : item.kind === 'album'
            ? item.messages.some(entry => unreadHighlight.has(entry.id))
            : false}
        expanded={item.kind === 'stack' && expandedStacks.has(item.key)}
        jumpHighlighted={item.kind === 'message'
          ? highlightId === item.message.id
          : item.kind === 'album' || item.kind === 'stack'
            ? item.messages.some(entry => entry.id === highlightId)
            : false}
        pinned={item.kind === 'message'
          ? pinnedIdSet.has(item.message.id)
          : item.kind === 'album'
            ? item.messages.some(entry => pinnedIdSet.has(entry.id))
              || (!!item.message.albumCanonicalId && pinnedIdSet.has(item.message.albumCanonicalId))
            : false}
        gameBusy={(item.kind === 'message' || item.kind === 'album') && item.message.kind === 'game' && gameBusyIds.has(item.message.id)}
        gameNamesKey={(item.kind === 'message' || item.kind === 'album') && item.message.kind === 'game' ? gameRosterNameKey : ''}
        renderRowRef={renderChatRowRef}
      />
    ),
    [chatRowContextKey, expandedStacks, freshIds, gameBusyIds, gameRosterNameKey, highlightId, pinnedIdSet, unreadHighlight],
  );
  const socialRowRenderRef = useRef<SocialRowRender>(() => null);
  const renderSocialItem = useCallback(
    ({ item: room, index }: { item: ChatRoom; index: number }) => (
      <MemoSocialRow
        room={room}
        index={index}
        actionsOpen={expandedRoomActionsId === room.id}
        typers={typersByRoom[room.id]}
        recorders={voiceRecorders[room.id]}
        me={me}
        colors={colors}
        dm={dm}
        busy={expandedRoomActionsId === room.id && busy}
        notificationBusy={expandedRoomActionsId === room.id && notificationBusy}
        calendarKey={chatCalendarKey}
        renderRowRef={socialRowRenderRef}
      />
    ),
    [busy, colors, dm, expandedRoomActionsId, me, notificationBusy, typersByRoom, voiceRecorders, chatCalendarKey],
  );
  const socialListFooter = useMemo(() => {
    if (secretRevealed) return null;
    const isOled = colorScheme !== 'light';
    const glassCardBg = dm.surfaceStrong;
    return (
      <View style={{ marginHorizontal: 16, marginTop: 16, marginBottom: 12 }}>
        <View
          style={{ borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: colors.line, backgroundColor: glassCardBg }}
        >
          <View style={{ padding: 14, gap: 10 }}>
            <FeedbackPressable
              accessibilityLabel={coachUnreadCount > 0 ? `Open AI Coach, ${coachUnreadCount} unread` : 'Open AI Coach focus today'}
              onPress={() => openAiCoach()}
              style={{ gap: 10 }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 58, height: 58, borderRadius: 29, padding: 2, borderWidth: 2, borderColor: colors.line, backgroundColor: isOled ? 'rgba(0,0,0,0.45)' : colors.cardInner, alignItems: 'center', justifyContent: 'center' }}>
                  <FocusGatedCoachBot volume={coachVolume} reducedMotion={reducedMotion} size={50} />
                  <View style={{ position: 'absolute', right: -1, bottom: 1, width: 14, height: 14, borderRadius: 7, backgroundColor: '#22C55E', borderWidth: 2, borderColor: colors.bg }} />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                    <Text style={{ color: colors.text, fontSize: 18, lineHeight: 22, fontWeight: '900' }}>AI Coach</Text>
                    <View style={{ backgroundColor: colors.cardInner, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2.5 }}>
                      <Text style={{ color: colors.muted, fontSize: 9, fontWeight: '700', letterSpacing: 0.8 }}>COACH</Text>
                    </View>
                  </View>
                  <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12, fontWeight: '700' }}>Coach focus today</Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 6 }}>
                  <Text style={{ color: colors.muted, fontSize: 11 }}>{aiPreview ? timeLabel(aiPreview.time) : 'Now'}</Text>
                  {coachUnreadCount > 0 && (
                    <View accessibilityLabel={`${coachUnreadCount} unread messages`} style={[styles.unreadBadge, { backgroundColor: UNREAD_ACCENT }]}>
                      <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '900' }}>{coachUnreadCount > 99 ? '99+' : coachUnreadCount}</Text>
                    </View>
                  )}
                </View>
              </View>
              <Text numberOfLines={2} style={{ color: colors.text, fontSize: 13, lineHeight: 18 }}>
                <ChatCoachSummaryProvider><ChatCoachInsight muted={colors.muted} /></ChatCoachSummaryProvider>
              </Text>
            </FeedbackPressable>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
              {[
                { label: 'Protein', color: '#EC4899', prompt: 'Help me hit my remaining protein target today with quick meal ideas.' },
                { label: 'Water', color: '#38BDF8', prompt: 'Check my water intake today and suggest how to finish my hydration goal.' },
                { label: 'Walk', color: '#22C55E', prompt: 'Give me a simple step and walk plan for the rest of today.' },
              ].map(chip => (
                <FeedbackPressable
                  key={chip.label}
                  accessibilityRole="button"
                  accessibilityLabel={`Ask AI Coach about ${chip.label}`}
                  onPress={event => {
                    event.stopPropagation();
                    void hapticButtonPress();
                    openAiCoach(chip.prompt);
                  }}
                  style={{ borderColor: colors.line, backgroundColor: colors.cardInner, borderWidth: StyleSheet.hairlineWidth, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 }}
                >
                  <Text style={{ color: colors.text, fontSize: 11, fontWeight: '700' }}>{chip.label}</Text>
                </FeedbackPressable>
              ))}
            </View>
          </View>
        </View>
      </View>
    );
  }, [aiPreview, coachUnreadCount, coachVolume, colorScheme, colors, dm.surfaceStrong, openAiCoach, reducedMotion, secretRevealed]);
  const messageScrollRef = useRef(messageScroll);
  messageScrollRef.current = messageScroll;
  const handleChatScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (openRoomTokenRef.current !== renderedOpeningToken || showRoomSearch || showRoomSearchRef.current
      || searchViewportRef.current?.restoring) return;
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    listOffsetYRef.current = contentOffset.y;
    // A scroll echo may carry an older virtual content estimate.
    // During composer following, authoritative onLayout and
    // onContentSizeChange own the geometry; native scroll only reports
    // observed offset/read visibility and cannot drive another scroll.
    const composerFollowing = composerFollowRoomRef.current === activeRoomId;
    const mediaOwner = mediaAppendFollowRef.current;
    const mediaFollowing = !!mediaOwner && mediaOwner.roomId === activeRoomId
      && mediaOwner.token === renderedOpeningToken && mediaOwner.intent === manualJumpRequestRef.current;
    if ((!composerFollowing && !mediaFollowing) || revealedOpeningRef.current !== renderedOpeningToken) {
      listContentHeightRef.current = contentSize.height;
      listLayoutHeightRef.current = layoutMeasurement.height;
    }
    if (revealedOpeningRef.current !== renderedOpeningToken) {
      requestOpeningPosition(renderedOpeningToken);
      return;
    }
    messageScrollRef.current(event);
    if (!positionedKeyRef.current || galleryJumpRef.current?.ready) return;
    // Intermediate native echoes during an append are not a reader
    // leaving the end. Do not cut/re-anchor the heavy history window.
    if (mediaFollowing) {
      trulyAtEndRef.current = !heavyCappedRef.current && listLayoutHeightRef.current > 0
        && chatDistanceFromEnd(listContentHeightRef.current, listLayoutHeightRef.current, contentOffset.y) < CHAT_TRULY_AT_END_DISTANCE_PX;
      return;
    }
    const wasAtBottom = atBottomRef.current;
    atBottomRef.current = !heavyCappedRef.current
      && chatDistanceFromEnd(
        listContentHeightRef.current, listLayoutHeightRef.current, contentOffset.y,
      ) < CHAT_AT_BOTTOM_DISTANCE_PX;
    trulyAtEndRef.current = !heavyCappedRef.current
      && chatDistanceFromEnd(
        listContentHeightRef.current, listLayoutHeightRef.current, contentOffset.y,
      ) < CHAT_TRULY_AT_END_DISTANCE_PX;
    // Heavy window anchor: leaving the bottom pins the
    // window start to the first viewable row with the
    // shared display key, so arrivals while scrolled up
    // grow below instead of dropping that row and jumping.
    // Only while heavy and not searching: an anchor taken
    // in a light chat or from search rows went stale and
    // sliced the window when heavy latched on or search
    // closed. Back at the real bottom the plain newest
    // window takes over again. The capped end is not the
    // real bottom: the anchor and new below count stay
    // until navigation and actual viewability resolve them.
    if (wasAtBottom && !atBottomRef.current && composerFollowRoomRef.current !== activeRoomId) {
      // Anchor at the first rendered row. The rendered
      // rows are the newest window so this slice keeps
      // every rendered row and the newest rows until
      // the anchor clears at the real bottom. The
      // first viewable row dropped rows above the
      // viewport and the list wobbled on Android.
      const anchor = heavyBottomExitAnchor(
        displayItemsRef.current,
        heavyChat,
        hasRoomSearch,
        chatDisplayItemKey,
        displayItemMessageIds,
      );
      if (anchor) {
        heavyAnchorIdentityRef.current = anchor.ids;
        setHeavyAnchorKey(anchor.key);
      }
    } else if (!wasAtBottom && atBottomRef.current) {
      heavyLatchAnchorRef.current = null;
      setHeavyAnchorKey(null);
      setHeavyDisplayLimit(25);
    }
    setChatAtBottom(current => (current === atBottomRef.current ? current : atBottomRef.current));
    // Geometry is not evidence of visibility (particularly under a
    // full-screen cover). applyViewedChange consumes only seen IDs.
  }, [activeRoomId, hasRoomSearch, heavyChat, renderedOpeningToken, requestOpeningPosition, showRoomSearch]);

  const actRef = useRef(act);
  actRef.current = act;
  const hasRoomSearchText = !!search.trim();
  const roomListEmpty = useMemo(() => (
    !loading ? (
      <EnterMotion><View style={[styles.emptyCard, { backgroundColor: dm.surfaceStrong, borderColor: colors.line, overflow: 'hidden' }]}>
        <View style={[styles.emptyIcon, { backgroundColor: dm.surfaceStrong, borderColor: dm.line }]}>
          <Users size={34} color={dm.accent} />
        </View>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 17 }}>
          {secretRevealed && !hasRoomSearchText ? 'No secret chats' : roomFilter === 'all' && !hasRoomSearchText ? 'No chats yet' : 'No matching chats'}
        </Text>
        <Text style={{ color: colors.muted, textAlign: 'center', lineHeight: 21 }}>
          {secretRevealed && !hasRoomSearchText
            ? 'Open a chat and send /secret to hide it here.'
            : roomFilter === 'all' && !hasRoomSearchText
              ? 'Tap New chat to start a conversation and share its invite code, or tap Enter code to join a chat.'
              : 'Try clearing the search or switching back to All.'}
        </Text>
      </View></EnterMotion>
    ) : null
  ), [colors.line, colors.muted, colors.text, dm.accent, dm.line, dm.surfaceStrong, hasRoomSearchText, loading, roomFilter, secretRevealed]);

  // A→B→A and close→reopen are new searches even when their text and
  // page cursor are identical. Late pages must not widen the history window.
  const searchPageSession = useMemo(() => ({ room: activeRoomId, query: roomSearch, visible: showRoomSearch, token: renderedOpeningToken }),
    [activeRoomId, roomSearch, showRoomSearch, renderedOpeningToken]);
  const searchPageSessionRef = useRef(searchPageSession);
  useLayoutEffect(() => { searchPageSessionRef.current = searchPageSession; }, [searchPageSession]);

  // A jump can leave missing pages between two already loaded
  // segments even when there are no rows older than the first one.
  // Offer a separate gap fetch before ordinary oldest-page history.
  const visibleHistoryGap = activeRoom && !roomSearch.trim() && historyGapsRef.current?.roomId === activeRoom.id
    ? historyGapsRef.current.gaps[0] : undefined;
  const historyGapCursor = visibleHistoryGap && activeRoom && (messages.find(item => item.id === visibleHistoryGap.beforeId)
    ?? messages.find(item => !item.queued && !item.id.startsWith('local-') && visibleHistoryGap.beforeAt !== undefined
      && compareMessageOrder(item, { id: visibleHistoryGap.beforeId, roomId: activeRoom.id, userId: '', createdAt: visibleHistoryGap.beforeAt, seq: visibleHistoryGap.beforeSeq }) >= 0));
  const chatListHeader = useMemo(() => {
    if (!activeRoom) return null;
    if (hiddenHeavyItems > 0) {
      return (
        <FeedbackPressable accessibilityLabel="Show earlier messages" onPress={() => {
          // Search rows never move or clear the pre search
          // anchor. Growing the limit is enough there.
          if (roomSearch.trim()) {
            setHeavyDisplayLimit(current => current + 25);
          } else if (effectiveHeavyAnchorKey) {
            const anchorIndex = displayItems.findIndex(item => chatDisplayItemKey(item) === effectiveHeavyAnchorKey);
            if (anchorIndex < 0) {
              // The anchor row left the list, for example it
              // was deleted or hidden. Reveal the first row
              // would jump the whole history in. Fall back to
              // the newest window grown by 25 instead.
              setHeavyAnchorKey(null);
              setHeavyDisplayLimit(current => current + 25);
            } else {
              const earlier = displayItems[Math.max(0, anchorIndex - 25)];
              if (earlier) {
                heavyAnchorIdentityRef.current = displayItemMessageIds(earlier);
                setHeavyAnchorKey(chatDisplayItemKey(earlier));
              }
              else setHeavyDisplayLimit(current => current + 25);
            }
          } else {
            setHeavyDisplayLimit(current => current + 25);
          }
        }} style={[styles.loadOlder, { backgroundColor: floatingGlass.pill, borderColor: floatingGlass.border, borderWidth: StyleSheet.hairlineWidth }]}>
          <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>Show earlier messages</Text>
        </FeedbackPressable>
      );
    }
    const trimmedRoomSearch = roomSearch.trim();
    if (trimmedRoomSearch && searchResults && searchResults.roomId === activeRoom.id && searchResults.query === trimmedRoomSearch.toLowerCase() && searchResults.hasMore && searchResults.nextCursor) {
      return (
        <FeedbackPressable accessibilityLabel="Load older search results" accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={() => void actRef.current(async () => {
          const captured = captureAccount();
          const roomId = activeRoom.id;
          const query = roomSearch.trim();
          const token = openRoomTokenRef.current;
          const cursor = searchResults.nextCursor;
          const pageCurrent = () => isCapturedAccountCurrent(captured) && activeRoomRef.current === roomId
            && openRoomTokenRef.current === token && searchPageSessionRef.current === searchPageSession;
          if (!cursor || !pageCurrent()) return;
          let result;
          try { result = await roomMessages(roomId, cursor, query); }
          catch (error) { if (pageCurrent()) throw error; return; }
          if (!pageCurrent()) return;
          // The history and search endpoints both seek strictly older
          // timestamp/sequence pairs. Reject a stuck cursor before changing
          // the page or growing the window; the existing error UI offers retry.
          const nextCursor = advanceRoomLibraryCursor(cursor, result.nextCursor ?? null, result.hasMore);
          setSearchResults(current => {
            if (!current || current.roomId !== roomId || current.query !== query.toLowerCase() || current.nextCursor !== cursor) return current;
            const known = new Set(current.messages.map(item => item.id));
            const older = result.messages.filter(item => {
              if (item.roomId !== roomId || known.has(item.id)) return false;
              known.add(item.id);
              return true;
            });
            return { ...current, messages: filterDeletedChatSearchRows([...older, ...current.messages], searchAuthoritativeRows(roomId, messagesRef.current), roomId, searchDeletedIds(roomId), query.toLowerCase()), total: result.searchTotal ?? current.total, hasMore: result.hasMore, nextCursor };
          });
          setHeavyDisplayLimit(current => current + 50);
        })} style={[styles.loadOlder, { backgroundColor: floatingGlass.pill, borderColor: floatingGlass.border, borderWidth: StyleSheet.hairlineWidth, opacity: busy ? 0.45 : 1 }]}>
          <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>{busy ? 'Loading' : 'View older results'}</Text>
        </FeedbackPressable>
      );
    }
    if ((hasMore || historyGapCursor) && !trimmedRoomSearch) {
      return (
        <FeedbackPressable accessibilityLabel={historyGapCursor ? "Load missing messages" : "Load older messages"} accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={() => void actRef.current(async () => {
          const captured = captureAccount();
          const gap = historyGapCursor ? visibleHistoryGap : undefined;
          const first = historyGapCursor || messages.find(item => !item.queued);
          const roomId = activeRoom.id;
          const token = openRoomTokenRef.current;
          const pinPage = capturePinPage(roomId);
          if (!first || first.queued) return;
          const atFetchStart = messagesRef.current;
          const pageCurrent = () => isCapturedAccountCurrent(captured) && activeRoomRef.current === roomId && openRoomTokenRef.current === token;
          let result;
          try { result = await roomMessages(roomId, first.seq ? `${first.createdAt}:${first.seq}` : first.createdAt); }
          catch (error) { if (pageCurrent()) throw error; return; }
          if (!pageCurrent()) return;
          const incoming = safeHistoryPage(roomId, result.messages);
          if (gap && !incoming.length) {
            setError('The missing messages are unavailable. Please try again.');
            return;
          }
          const knownIds = new Set(messagesRef.current.map(old => old.id));
          const older = incoming.filter(item => !knownIds.has(item.id));
          // This page ends right before the cursor row, so it
          // joins that segment. It can move or clear a gap
          // above it, and a partial fill stays a gap.
          recordHistoryGaps(roomId, messagesRef.current, incoming, {
            hasMoreBefore: result.hasMore, hasMoreAfter: false,
            connectsAfterId: first.id,
          });
          // Merge, never blind prepend: a fetched older copy
          // replaces a stale cached copy, so a deleted photo
          // the cache still shows alive becomes its deleted
          // placeholder instead of returning.
          setMessages(current => pageCurrent() ? withReceiptState(
            current,
            mergeMissingMessages(current, incoming, atFetchStart),
          ) : current);
          if (anchorRef.current?.roomId === roomId && older.length) {
            anchorRef.current = { ...anchorAfterLoadingOlder(anchorRef.current, older, meRef.current), roomId };
            setUnreadAnchor(anchorRef.current);
          }
          if (result.pinnedMessageIds) applyPinPage(pinPage, result.pinnedMessageIds);
          if (!gap) setHasMore(result.hasMore);
          // Heavy chat slices to the last heavyDisplayLimit items, so
          // a fetched older page stayed hidden behind Show earlier.
          // Anchor the window at the first fetched row instead.
          setHeavyDisplayLimit(current => pageCurrent() ? current + 50 : current);
          const firstOlder = older[0] ?? incoming[0];
          // Only a latched heavy chat takes the anchor. In a
          // light chat the full list already shows the page,
          // and a stale anchor sliced the window the moment
          // heavy latched on later.
          if (!gap && firstOlder && heavyChatRef.current) {
            // An album page can merge into an album row that
            // was already loaded, or complete a partial album
            // so the row key flips. The anchor names the
            // first fetched photo and the reanchor above
            // follows its message id to the merged row.
            // Shared display key: a system stack and a deleted
            // album photo name different rows than a hand
            // built album or message key, and a missed anchor
            // jumped the window back to the newest rows.
            heavyAnchorIdentityRef.current = [firstOlder.id];
            setHeavyAnchorKey(chatDisplayKeyForMessage(firstOlder));
          }
        })} style={[styles.loadOlder, { backgroundColor: floatingGlass.pill, borderColor: floatingGlass.border, borderWidth: StyleSheet.hairlineWidth, opacity: busy ? 0.45 : 1 }]}>
          <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>{busy ? 'Loading' : historyGapCursor ? 'Load missing messages' : 'View older messages'}</Text>
        </FeedbackPressable>
      );
    }
    return null;
  }, [activeRoom, applyPinPage, busy, captureAccount, capturePinPage, colors.text, displayItems, effectiveHeavyAnchorKey, floatingGlass.border, floatingGlass.pill, hasMore, hiddenHeavyItems, historyGapCursor, isCapturedAccountCurrent, messages, recordHistoryGaps, roomSearch, safeHistoryPage, searchAuthoritativeRows, searchDeletedIds, searchPageSession, searchResults, visibleHistoryGap]);

  const activeRoomMembers = activeRoom?.members;
  const chatListFooter = useMemo(() => (
    activeRoomMembers ? (
      <ChatPresenceLane
        recorders={activeRecorders}
        typers={activeTypers}
        members={activeRoomMembers}
        colors={colors}
        holdRemoval={chatScrolling}
        reducedMotion={reducedMotion}
        captureExpansionFollow={capturePresenceExpansionFollow}
      />
    ) : null
  ), [activeRecorders, activeRoomMembers, activeTypers, capturePresenceExpansionFollow, chatScrolling, colors, reducedMotion]);

  if (!signedIn) {
    const openSignIn = () => {
      void hapticButtonPress();
      router.push('/auth');
    };
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 18, paddingBottom: 118, gap: 12, width: '100%', maxWidth: 610, alignSelf: 'center' }}>
          <View style={{ gap: 4, paddingHorizontal: 4, paddingBottom: 4 }}>
            <Text maxFontSizeMultiplier={1.15} style={[styles.bigTitle, { color: colors.text, lineHeight: 37 }]}>Chats</Text>
            <Text maxFontSizeMultiplier={1.2} style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}>
              Your AI Coach and conversations, all in one place.
            </Text>
          </View>
          <FeedbackPressable
            accessibilityRole="button"
            accessibilityLabel="Sign in to open AI Coach"
            onPress={openSignIn}
            style={{ borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, backgroundColor: dm.surfaceStrong }}
          >
          <View style={{ borderRadius: 23, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 13 }}>
              <View style={{ width: 64, height: 64, borderRadius: 32, padding: 2, borderWidth: 2, borderColor: colors.line, backgroundColor: colors.cardInner }}>
                <FocusGatedCoachBot volume={coachVolume} reducedMotion={reducedMotion} size={56} />
                <View style={{ position: 'absolute', right: -1, bottom: 2, width: 15, height: 15, borderRadius: 8, backgroundColor: '#22C55E', borderWidth: 2, borderColor: colors.bg }} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text maxFontSizeMultiplier={1.15} style={{ color: colors.text, fontSize: 19, lineHeight: 23, fontWeight: '900' }}>AI Coach</Text>
          <View style={{ backgroundColor: colors.cardInner, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 }}>
                    <Text style={{ color: colors.muted, fontSize: 9, fontWeight: '700', letterSpacing: 0.8 }}>COACH</Text>
                  </View>
                </View>
                <Text maxFontSizeMultiplier={1.2} style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>Your personal nutrition coach</Text>
                <View style={{ alignSelf: 'flex-start', backgroundColor: colors.cardInner, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
                  <ChatCoachSummaryProvider><ChatCoachFocusLabel /></ChatCoachSummaryProvider>
                </View>
              </View>
              <Text style={{ color: colors.muted, fontSize: 11, alignSelf: 'flex-start' }}>Now</Text>
            </View>
          </FeedbackPressable>
          <View style={{ backgroundColor: dm.surfaceStrong, borderColor: colors.line, borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, padding: 24, alignItems: 'center', gap: 12 }}>
            <View style={[styles.roomAvatar, { width: 76, height: 76, borderRadius: 38, backgroundColor: dm.surfaceStrong, borderColor: dm.line }]}>
              <PixelAvatar spriteId={spriteId} size={62} animated={screenFocused} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
              <Users size={24} color={dm.accent} />
              <Text maxFontSizeMultiplier={1.15} style={{ color: colors.text, fontSize: 22, lineHeight: 28, fontWeight: '900' }}>Chats</Text>
            </View>
            <Text maxFontSizeMultiplier={1.2} style={{ color: colors.muted, textAlign: 'center', fontSize: 14, lineHeight: 21 }}>
              Start a chat with friends and send photos, voice notes and videos. Sign in with email to get started.
            </Text>
            <FeedbackPressable
              accessibilityRole="button"
              accessibilityLabel="Sign in with email"
              onPress={openSignIn}
              style={[styles.primaryButton, { alignSelf: 'stretch', backgroundColor: colors.text, paddingHorizontal: 22 }]}
            >
              <Text maxFontSizeMultiplier={1.15} style={{ color: colors.bg, fontSize: 16, lineHeight: 21, fontWeight: '900' }}>Sign in</Text>
            </FeedbackPressable>
            <Text maxFontSizeMultiplier={1.2} style={{ color: colors.muted, textAlign: 'center', fontSize: 12, lineHeight: 17 }}>
              You will get an email code. No password to remember.
            </Text>
          </View>
        </ScrollView>
      </View>
    );
  }

  if (showAiChat) return <ChatTransition leaving={leavingChat} onExited={() => {
    // Back on the secret list inside the grace cancels the timer.
    // If the grace expired inside Coach, the list is already normal.
    if (secretRevealedRef.current) clearSecretHideTimer();
    setShowAiChat(false); setLeavingChat(false); setAiInitialPrompt(undefined);
  }}><AiChatScreen onBack={leaveChat} initialPrompt={aiInitialPrompt} /></ChatTransition>;

  if (!activeRoom) {
    const isOled = colorScheme !== 'light';
    const glassCardBg = dm.surfaceStrong;
    const glassBorder = colors.line;
    // Latest row closure for MemoSocialRow. Memo compares room,
    // actions, typing/recording slice and theme and ignores index
    // after mount, so unrelated rerenders of this screen and list
    // reorders do not rerender every visible glass row.
    socialRowRenderRef.current = (room, _index) => {
            const actionsOpen = expandedRoomActionsId === room.id;
            return (
                <View style={{ marginHorizontal: 20, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: glassBorder, backgroundColor: colors.bg }}>
                  <FeedbackPressable
                    accessibilityLabel={`Open chat ${roomDisplayTitle(room, me)}. Long press for chat notifications and quick actions`}
                    onPress={() => {
                      if (actionsOpen) { setExpandedRoomActionsId(null); return; }
                      void openRoom(room);
                    }}
                    onLongPress={() => {
                      void hapticStrongSelection();
                      setExpandedRoomActionsId(current => (current === room.id ? null : room.id));
                    }}
                    style={[styles.roomRow, { marginHorizontal: 0, marginVertical: 0, paddingHorizontal: 0, backgroundColor: 'transparent', borderWidth: 0 }]}
                  >
                    {room.unread > 0 && <View pointerEvents="none" accessible={false} style={{ position: 'absolute', left: -12, top: '50%', marginTop: -4, width: 8, height: 8, borderRadius: 4, backgroundColor: dm.accent }} />}
                    <View style={[styles.roomAvatar, { backgroundColor: dm.surfaceStrong, borderColor: glassBorder }]}>
                      <RoomPeerAvatar room={room} me={me} size={44} />
                      {room.members.some(member => member.online && member.userId !== me) && <View accessibilityLabel="Active now" style={[styles.onlineDot, { backgroundColor: dm.online, borderColor: colors.bg }]} />}
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text numberOfLines={1} style={{ flexShrink: 1, minWidth: 0, color: colors.text, fontSize: 17, fontWeight: room.unread > 0 ? '700' : '600' }}>{roomDisplayTitle(room, me)}</Text>
                        {!!room.pinned && <Pin accessibilityLabel="Pinned chat" size={13} color={colors.muted} />}
                        {!!room.secret && (
                          <View accessibilityLabel="Secret chat" style={{ flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 999, borderWidth: 1, borderColor: glassBorder, backgroundColor: colors.cardInner, paddingHorizontal: 7, paddingVertical: 2 }}>
                            <Lock size={10} color={colors.muted} strokeWidth={2.6} />
                            <Text style={{ color: colors.muted, fontSize: 10, lineHeight: 13, fontWeight: '900' }}>Secret</Text>
                          </View>
                        )}
                        {!!room.muted && <BellOff accessibilityLabel="Notifications off" size={15} color={colors.muted} strokeWidth={2.5} />}
                        <View style={{ flex: 1 }} />
                        <Text style={{ color: room.unread ? colors.text : colors.muted, fontSize: 12, fontWeight: room.unread ? '800' : '500' }}>
                          {room.lastMessage ? timeLabel(room.lastMessage.createdAt) : ''}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 }}>
                        {(() => {
                          const roomRecorders = Object.values(voiceRecorders[room.id] ?? {});
                          return roomRecorders.length ? (
                            <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <RecordingMicPulse size={12} />
                              <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: '#E5484D', fontSize: 13, fontWeight: '800' }}>{voiceRecordingLabel(roomRecorders)}</Text>
                            </View>
                          ) : (() => {
                            const roomTypers = Object.values(typersByRoom[room.id] ?? {});
                            return roomTypers.length ? (
                              <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: dm.accent, fontSize: 13, fontWeight: '800' }}>{typingLabel(roomTypers)}</Text>
                            ) : (
                              <Text numberOfLines={1} style={{ flex: 1, color: room.unread > 0 ? colors.text : colors.muted, fontSize: 14, fontWeight: room.unread > 0 ? '600' : '400' }}>{previewText(room.lastMessage, me, room.memberCount, room.members)}</Text>
                            );
                          })();
                        })()}
                        <FeedbackPressable accessibilityRole="button" accessibilityLabel={`Chat notifications for ${roomDisplayTitle(room, me)}`} accessibilityState={{ selected: !room.muted }} hitSlop={8}
                          onPress={event => { event.stopPropagation(); void hapticButtonPress(); setNotificationRoomId(room.id); }}
                          style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent', borderWidth: 0 }}>
                          {room.muted ? <BellOff size={15} color={colors.muted} strokeWidth={2.5} /> : <Bell size={15} color={colors.muted} strokeWidth={2.5} />}
                        </FeedbackPressable>
                        {(room.mentionUnread ?? 0) > 0 && (
                          <View style={[styles.unreadBadge, { backgroundColor: dm.accent }]}>
                            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '900' }}>@</Text>
                          </View>
                        )}
                        {room.unread > 0 && (
                          <View accessibilityLabel={`${room.unread} unread messages`} style={[styles.unreadBadge, { backgroundColor: dm.accent }]}>
                            <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '900' }}>{room.unread > 99 ? '99+' : room.unread}</Text>
                          </View>
                        )}
                      </View>
                    </View>
                  </FeedbackPressable>
                  {actionsOpen && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8, paddingHorizontal: 14, paddingBottom: 11, paddingTop: 6, borderTopWidth: 1, borderTopColor: glassBorder }}>
                      <FeedbackPressable
                        accessibilityLabel={room.pinned ? 'Unpin chat' : 'Pin chat'}
                        accessibilityState={{ disabled: busy, busy }}
                        disabled={busy}
                        onPress={() => void toggleRoomPin(room, closeExpandedRoomActions(room.id))}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: isOled ? 'rgba(255,255,255,0.08)' : colors.cardInner, borderWidth: 1, borderColor: glassBorder, opacity: busy ? 0.45 : 1 }}
                      >
                        <Pin size={12} color={colors.muted} />
                        <Text style={{ color: colors.muted, fontSize: 11, fontWeight: '800' }}>{room.pinned ? 'Unpin' : 'Pin'}</Text>
                      </FeedbackPressable>
                      <FeedbackPressable
                        accessibilityLabel={room.muted ? 'Unmute chat' : 'Mute chat'}
                        accessibilityState={{ disabled: notificationBusy, busy: notificationBusy }}
                        disabled={notificationBusy}
                        onPress={() => { void updateRoomNotifications(room, !room.muted, room.mentionNotifications !== false); setExpandedRoomActionsId(null); }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: isOled ? 'rgba(255,255,255,0.08)' : colors.cardInner, borderWidth: 1, borderColor: glassBorder, opacity: notificationBusy ? 0.45 : 1 }}
                      >
                        {room.muted ? <Bell size={12} color={colors.text} /> : <BellOff size={12} color={colors.text} />}
                        <Text style={{ color: colors.text, fontSize: 11, fontWeight: '800' }}>{room.muted ? 'Unmute' : 'Mute'}</Text>
                      </FeedbackPressable>
                      <FeedbackPressable
                        accessibilityLabel="Leave chat"
                        accessibilityState={{ disabled: busy, busy }}
                        disabled={busy}
                        onPress={() => { const close = closeExpandedRoomActions(room.id); Alert.alert(roomDisplayTitle(room, me), 'Leave this chat?', [
                          { text: 'Cancel', style: 'cancel' },
                          { text: 'Leave chat', style: 'destructive', onPress: () => void act(async () => { if (await leaveRoomAndClean(room.id)) close(); }) },
                        ]); }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(239,68,68,0.16)', borderWidth: 1, borderColor: 'rgba(239,68,68,0.40)', opacity: busy ? 0.45 : 1 }}
                      >
                        <Trash2 size={12} color="#F87171" />
                        <Text style={{ color: '#F87171', fontSize: 11, fontWeight: '800' }}>Leave</Text>
                      </FeedbackPressable>
                    </View>
                  )}
                </View>
            );
    };
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={[styles.listHeader, { flexWrap: 'wrap' }]}>
          <View style={{ flexGrow: 1, flexBasis: windowWidth < 348 ? '100%' : 90 }}>
            <Text maxFontSizeMultiplier={1.15} style={[styles.bigTitle, { color: colors.text }]}>Chats</Text>
          </View>
          <FeedbackPressable accessibilityLabel="Enter invite code" onPress={() => setShowJoin(true)} style={[styles.headerButton, { backgroundColor: glassCardBg, borderColor: glassBorder, overflow: 'hidden' }]}>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }} maxFontSizeMultiplier={1.15}>Enter code</Text>
          </FeedbackPressable>
          <FeedbackPressable accessibilityLabel="New chat" onPress={() => setShowCreate(true)} style={[styles.headerButton, { paddingHorizontal: 0, paddingVertical: 0, borderWidth: 0, overflow: 'hidden' }]}>
            <View style={{ backgroundColor: colors.text, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center' }}>
              <Plus size={17} color={colors.bg} />
              <Text style={{ color: colors.bg, fontWeight: '700', fontSize: 13 }} maxFontSizeMultiplier={1.15}>New chat</Text>
            </View>
          </FeedbackPressable>
        </View>
        <RoomListSearch value={search} onChange={setSearch} resetKey={accountId} colors={colors} glassCardBg={glassCardBg} glassBorder={glassBorder} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginHorizontal: 20, marginBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: glassBorder }}>
          {([
            { id: 'all', label: 'All' },
            { id: 'unread', label: unreadRoomCount > 0 ? `Unread · ${unreadRoomCount}` : 'Unread' },
            { id: 'groups', label: 'Shared chats' },
          ] as const).map(tab => {
            const active = roomFilter === tab.id;
            return (
              <FeedbackPressable
                key={tab.id}
                accessibilityRole="tab"
                accessibilityLabel={tab.id === 'unread' ? `Unread chats ${unreadRoomCount}` : tab.label}
                accessibilityState={{ selected: active }}
                onPress={() => {
                  void hapticTabSelect();
                  if (tab.id === 'groups') {
                    const nextTap = nextSecretRevealTap(secretTapRef.current, Date.now());
                    secretTapRef.current = nextTap;
                    if (nextTap.revealed) {
                      // Unlock on tap three. Every further Groups tap
                      // keeps secret chats showing, never empty, and
                      // never wipes a search typed in the secret
                      // list. Only the tap that first shows the
                      // secret list clears the normal list search.
                      clearSecretHideTimer();
                      setRoomFilter('all');
                      if (!secretRevealed) setSearch('');
                      setSecretRevealed(true);
                    } else {
                      setRoomFilter('groups');
                      setSecretRevealed(false);
                    }
                  } else {
                    // Normal list now. The first leave starts the
                    // ten minute grace, so one Groups tap inside it
                    // shows secret chats again. Later All or Unread
                    // taps never renew that grace. Expiry here
                    // resets only the secret tap state.
                    setSecretRevealed(false);
                    scheduleSecretHide();
                    setRoomFilter(tab.id);
                  }
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingHorizontal: 12,
                  minHeight: 44,
                  justifyContent: 'center',
                  borderBottomWidth: active ? 2 : 0,
                  borderBottomColor: colors.text,
                  backgroundColor: 'transparent',
                }}
              >
                <Text maxFontSizeMultiplier={1.15} style={{ color: active ? colors.text : colors.muted, fontSize: 13, fontWeight: active ? '700' : '500' }}>{tab.label}</Text>
              </FeedbackPressable>
            );
          })}
        </View>
        {!!error && <Text accessibilityRole="alert" style={[styles.error, { color: colors.danger }]}>{error}</Text>}
        {loading && !rooms.length ? <SkeletonBubbles /> : null}
        <FlatList
          onScroll={roomListScroll}
          scrollEventThrottle={64}
          bounces={Platform.OS !== 'android'}
          initialNumToRender={Platform.OS === 'android' ? 6 : 8}
          maxToRenderPerBatch={Platform.OS === 'android' ? 4 : 6}
          windowSize={Platform.OS === 'android' ? 3 : 3}
          updateCellsBatchingPeriod={Platform.OS === 'android' ? 32 : 16}
          removeClippedSubviews={false}
          data={visibleRooms}
          keyExtractor={roomKeyExtractor}
          contentContainerStyle={{ paddingBottom: 116 }}
          ListEmptyComponent={roomListEmpty}
          ListFooterComponent={socialListFooter}
          renderItem={renderSocialItem}

        />
        {!!toastText && (
          <View pointerEvents="none" style={{ position: 'absolute', left: 42, right: 42, bottom: 104, zIndex: 20, borderRadius: 20, paddingHorizontal: 18, paddingVertical: 13, backgroundColor: 'rgba(20,22,32,0.94)', alignItems: 'center' }}>
            <Text numberOfLines={2} style={{ color: '#FFFFFF', fontSize: 13, lineHeight: 18, fontWeight: '900', textAlign: 'center' }}>{toastText}</Text>
          </View>
        )}
        {(() => {
          const room = notificationRoomId ? rooms.find(item => item.id === notificationRoomId) ?? null : null;
          const mentionsOn = room?.mentionNotifications !== false;
          const toggle = (on: boolean) => (
            <View style={{ width: 58, height: 32, borderRadius: 16, padding: 4, backgroundColor: on ? '#23CD69' : '#969DAA', alignItems: on ? 'flex-end' : 'flex-start', justifyContent: 'center' }}>
              <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF' }} />
            </View>
          );
          return (
            <SheetModal visible={!!room} onClose={() => setNotificationRoomId(null)}>
              {!!room && (
                <View style={[styles.sheet, { backgroundColor: colorScheme !== 'light' ? '#12141E' : '#FFFFFF', borderColor: colors.line, gap: 14 , paddingBottom: Math.max(28, insets.bottom + 16) }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                    <View style={[styles.roomAvatar, { width: 52, height: 52, borderRadius: 26, backgroundColor: dm.surfaceStrong, borderColor: dm.line }]}>
                      <RoomPeerAvatar room={room} me={me} size={44} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={{ color: colors.text, fontSize: 21, lineHeight: 26, fontWeight: '900' }}>{roomDisplayTitle(room, me)}</Text>
                      <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 19 }}>Chat notifications</Text>
                    </View>
                  </View>
                  <FeedbackPressable accessibilityRole="switch" accessibilityLabel={`Notifications for ${roomDisplayTitle(room, me)}`} accessibilityState={{ checked: !room.muted, disabled: notificationBusy }} disabled={notificationBusy}
                    onPress={() => void updateRoomNotifications(room, !room.muted, mentionsOn)}
                    style={{ minHeight: 62, borderRadius: 22, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.cardInner, borderColor: colors.line, borderWidth: 1, opacity: notificationBusy ? 0.65 : 1 }}>
                    {room.muted ? <BellOff size={22} color="#FF5C5C" strokeWidth={2.5} /> : <Bell size={22} color="#7C5CFF" strokeWidth={2.5} />}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ color: colors.text, fontSize: 17, lineHeight: 22, fontWeight: '900' }}>Notifications</Text>
                      <Text style={{ color: room.muted ? '#FF5C5C' : '#23CD69', fontSize: 13, lineHeight: 18, fontWeight: '900' }}>{room.muted ? 'Off' : 'On'}</Text>
                    </View>
                    {toggle(!room.muted)}
                  </FeedbackPressable>
                  <FeedbackPressable accessibilityRole="switch" accessibilityLabel="Mentions still notify" accessibilityState={{ checked: mentionsOn, disabled: notificationBusy }} disabled={notificationBusy}
                    onPress={() => void updateRoomNotifications(room, !!room.muted, !mentionsOn)}
                    style={{ minHeight: 62, borderRadius: 22, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.cardInner, borderColor: colors.line, borderWidth: 1, opacity: notificationBusy ? 0.65 : 1 }}>
                    <Text style={{ color: '#7C5CFF', fontSize: 22, lineHeight: 26, fontWeight: '900', width: 22, textAlign: 'center' }}>@</Text>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ color: colors.text, fontSize: 16, lineHeight: 21, fontWeight: '900' }}>Mentions still notify</Text>
                      <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17 }}>Only when someone tags you</Text>
                    </View>
                    {toggle(mentionsOn)}
                  </FeedbackPressable>
                  <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18, fontWeight: '800', textAlign: 'center' }}>Unread and double tick stay same</Text>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <FeedbackPressable accessibilityLabel={room.pinned ? 'Unpin chat' : 'Pin chat'} accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={() => void toggleRoomPin(room, closeNotificationRoom(room.id))}
                      style={{ flex: 1, minHeight: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cardInner, borderColor: colors.line, borderWidth: 1, opacity: busy ? 0.45 : 1 }}>
                      <Text style={{ color: colors.text, fontSize: 14, fontWeight: '900' }}>{room.pinned ? 'Unpin chat' : 'Pin chat'}</Text>
                    </FeedbackPressable>
                    <FeedbackPressable accessibilityLabel="Leave chat" accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={() => { const close = closeNotificationRoom(room.id); Alert.alert(roomDisplayTitle(room, me), 'Leave this chat?', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Leave chat', style: 'destructive', onPress: () => void act(async () => { if (await leaveRoomAndClean(room.id)) close(); }) },
                    ]); }}
                      style={{ flex: 1, minHeight: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,92,92,0.12)', borderColor: 'rgba(255,92,92,0.35)', borderWidth: 1, opacity: busy ? 0.45 : 1 }}>
                      <Text style={{ color: '#FF5C5C', fontSize: 14, fontWeight: '900' }}>Leave chat</Text>
                    </FeedbackPressable>
                  </View>
                </View>
              )}
            </SheetModal>
          );
        })()}
        <SheetModal visible={showCreate} onClose={() => {
          if (busyRef.current) return;
          if (!newRoomName.trim()) { setShowCreate(false); return; }
          Alert.alert('Chat name entered', 'Closing will discard the chat name you entered. Close anyway?', [
            { text: 'Keep it', style: 'cancel' },
            { text: 'Yes, close', style: 'destructive', onPress: () => { setNewRoomName(''); setShowCreate(false); } },
          ]);
        }}>
            <View style={[styles.sheet, { overflow: 'hidden', backgroundColor: floatingGlass.pill, borderColor: floatingGlass.border, borderWidth: StyleSheet.hairlineWidth , paddingBottom: Math.max(28, insets.bottom + 16) }]}>
              <Text style={[styles.sheetTitle, { color: colors.text }]}>Start a new chat</Text>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <TextInput accessibilityLabel="Chat name" editable={!busy} value={newRoomName} onChangeText={setNewRoomName} placeholder="Chat name, for example Weekend plans"
                  placeholderTextColor={colors.muted} maxLength={60} style={[styles.input, { flex: 1, color: colors.text, backgroundColor: colors.cardInner, borderColor: colors.line }]} />
                <FeedbackPressable accessibilityLabel="Paste chat name" disabled={busy} onPress={() => void pasteRoomSheet('create')}
                  style={{ padding: 12, borderRadius: 14, backgroundColor: colors.cardInner, borderColor: colors.line, borderWidth: 1 }}><Copy size={18} color={colors.text} /></FeedbackPressable>
              </View>
              <FeedbackPressable disabled={busy || !newRoomName.trim()} onPress={() => void act(async () => {
                const captured = captureAccount();
                const navigationAtStart = roomNavigationIntentRef.current;
                const room = await createRoom(newRoomName.trim(), n.profile.displayName, ownAvatarRef);
                if (!isCapturedAccountCurrent(captured)) return;
                setNewRoomName(''); setShowCreate(false);
                applyRooms([...roomsRef.current.filter(item => item.id !== room.id), room], undefined, { captured });
                // A confirmed create is independent of the optional
                // list refresh. Open the returned room immediately.
                if (screenFocusedRef.current && roomNavigationIntentRef.current === navigationAtStart) {
                  const opening = openRoom(room);
                  void refreshRooms().catch(() => undefined);
                  await opening;
                } else void refreshRooms().catch(() => undefined);
              })} style={[styles.primaryButton, { backgroundColor: dm.accent, opacity: busy || !newRoomName.trim() ? 0.5 : 1 }]}>
                <Text style={{ color: colors.onAccent, fontWeight: '800' }}>Create chat</Text>
              </FeedbackPressable>
              <CloseSheetButton onPress={() => {
                if (busyRef.current) return;
                if (!newRoomName.trim()) { setShowCreate(false); return; }
                Alert.alert('Chat name entered', 'Closing will discard the chat name you entered. Close anyway?', [
                  { text: 'Keep it', style: 'cancel' },
                  { text: 'Yes, close', style: 'destructive', onPress: () => { setNewRoomName(''); setShowCreate(false); } },
                ]);
              }} colors={colors} />
            </View>
        </SheetModal>
        <SheetModal visible={showJoin} onClose={() => {
          if (busyRef.current) return;
          if (!joinCode.trim()) { setShowJoin(false); return; }
          Alert.alert('Invite code entered', 'Closing will discard the invite code you entered. Close anyway?', [
            { text: 'Keep it', style: 'cancel' },
            { text: 'Yes, close', style: 'destructive', onPress: () => { setJoinCode(''); setShowJoin(false); } },
          ]);
        }}>
            <View style={[styles.sheet, { overflow: 'hidden', backgroundColor: floatingGlass.pill, borderColor: floatingGlass.border, borderWidth: StyleSheet.hairlineWidth , paddingBottom: Math.max(28, insets.bottom + 16) }]}>
              <Text style={[styles.sheetTitle, { color: colors.text }]}>Join with an invite code</Text>
              <Animated.View style={{ transform: [{ translateX: joinShake }] }}>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <TextInput accessibilityLabel="Invite code" editable={!busy} value={joinCode} onChangeText={value => { setJoinCode(value.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 12)); setJoinError(''); }} placeholder="ABC123"
                  autoCapitalize="characters" placeholderTextColor={colors.muted} maxLength={12} style={[styles.input, { flex: 1, color: colors.text, backgroundColor: colors.cardInner, borderColor: joinError ? colors.danger : colors.line, letterSpacing: 3, fontWeight: '800' }]} />
                <FeedbackPressable accessibilityLabel="Paste invite code" disabled={busy} onPress={() => void pasteRoomSheet('join')}
                  style={{ padding: 12, borderRadius: 14, backgroundColor: colors.cardInner, borderColor: colors.line, borderWidth: 1 }}><Copy size={18} color={colors.text} /></FeedbackPressable>
              </View>
              </Animated.View>
              {!!joinError && <Text accessibilityRole="alert" style={{ color: colors.danger, fontSize: 13, fontWeight: '700' }}>{joinError}</Text>}
              <FeedbackPressable disabled={busy || joinCode.length < 6} onPress={() => void act(async () => {
                const captured = captureAccount();
                const navigationAtStart = roomNavigationIntentRef.current;
                setJoinError('');
                let joined: Awaited<ReturnType<typeof joinRoom>>;
                try {
                  joined = await joinRoom(joinCode, n.profile.displayName, ownAvatarRef);
                } catch (e) {
                  if (!isCapturedAccountCurrent(captured)) return;
                  setJoinError(e instanceof Error ? e.message : 'Could not join. Check the code.');
                  void hapticTabSelect();
                  Animated.sequence([10, -10, 7, -7, 0].map(toValue => Animated.timing(joinShake, { toValue, duration: 55, useNativeDriver: true }))).start();
                  return;
                }
                if (!isCapturedAccountCurrent(captured)) return;
                setJoinCode(''); setShowJoin(false);
                applyRooms([...roomsRef.current.filter(item => item.id !== joined.room.id), joined.room], undefined, { captured });
                if (screenFocusedRef.current && roomNavigationIntentRef.current === navigationAtStart) {
                  const opening = openRoom(joined.room);
                  void refreshRooms().catch(() => undefined);
                  await opening;
                  if (joined.alreadyMember && isCapturedAccountCurrent(captured) && activeRoomRef.current === joined.room.id && screenFocusedRef.current) showToast('You are already in this chat 🐣');
                } else void refreshRooms().catch(() => undefined);
              })} style={[styles.primaryButton, { backgroundColor: dm.accent, opacity: busy || joinCode.length < 6 ? 0.5 : 1 }]}>
                <Text style={{ color: colors.onAccent, fontWeight: '800' }}>Join</Text>
              </FeedbackPressable>
              <CloseSheetButton onPress={() => {
                if (busyRef.current) return;
                if (!joinCode.trim()) { setShowJoin(false); return; }
                Alert.alert('Invite code entered', 'Closing will discard the invite code you entered. Close anyway?', [
                  { text: 'Keep it', style: 'cancel' },
                  { text: 'Yes, close', style: 'destructive', onPress: () => { setJoinCode(''); setShowJoin(false); } },
                ]);
              }} colors={colors} />
            </View>
        </SheetModal>
      </View>
    );
  }

  const headerBlurTint = wallpaperContrast || (!presetWallpaper && colorScheme !== 'light') ? 'dark' : 'light';
  const customChatChrome = !!(activeTheme || presetWallpaper || showWallpaperPhoto);
  // Keep the actual artwork visible behind the header once the chat is
  // revealed. Heavy rooms may pause motion, but must not hide wallpaper.
  const wallpaperLayerReady = chatListReady && !openingHidden;
  const wallpaperBaseColor = showWallpaperPhoto ? '#181818' : activeTheme?.bgColors[0] ?? presetWallpaper?.bg ?? dm.bg;
  // The Android room starts at the edge-to-edge window origin. Anchor
  // artwork to the physical display height, not the IME-resized inner
  // body: cover images, gradients and SVG art must keep the same crop.
  // useWindowDimensions above still causes a render on real display
  // size changes, so read screen metrics on render rather than caching.
  const wallpaperCanvasStyle = Platform.OS === 'android'
    ? { position: 'absolute' as const, top: 0, left: 0, right: 0, height: Dimensions.get('screen').height }
    : StyleSheet.absoluteFill;
  const headerBackground = wallpaperLayerReady && (showWallpaperPhoto || activeTheme) ? 'transparent' : wallpaperBaseColor;
  const headerPeer = chatRoomPeer(activeRoom, me);
  const viewHeaderPeer = () => { if (headerPeer) setPfpView({ name: memberDisplayName(headerPeer), userId: headerPeer.userId, avatarRef: headerPeer.avatarId }); };
  const headerCircleStyle = {
    overflow: 'hidden' as const, width: floatingHeader.actionSize, height: floatingHeader.actionSize,
    borderRadius: floatingHeader.actionSize / 2, backgroundColor: floatingGlass.circle, borderColor: floatingGlass.border,
    shadowOpacity: 0, elevation: 0,
  };
  // Restrict the actual viewport below chrome: the pinned/search bars
  // cannot cover messages or intercept taps in the scrolling list.
  const roomQueuedPhotoCount = queuedPhotosByRoom.get(activeRoom.id) ?? 0;
  const roomUploadBarVisible = (activeAlbumUpload?.roomId === activeRoom.id) || uploadProgress?.roomId === activeRoom.id || roomQueuedPhotoCount > 0;
  const showUnreadAbovePill = !showRoomSearch && unreadRemaining > 0 && chatAtBottom && !unreadDividerVisible && !!unreadAnchor && newBelowCount === 0 && hiddenBelowItems === 0;
  const showBelowPill = !showRoomSearch && (newBelowCount > 0 || hiddenBelowItems > 0);
  const chatListBottomPadding = roomChatListBottomPadding(keyboardOpen, roomUploadBarVisible, showUnreadAbovePill || showBelowPill);
  const attachmentLayout = attachmentPopoverLayout(windowWidth, windowHeight, insets.top, composerBottomTarget, attachmentAnchorHeight);
  const accessoryTopHeight = accessoryTopMeasure?.token === renderedOpeningToken ? accessoryTopMeasure.height : 0;
  const accessoryBottomHeight = accessoryBottomMeasure?.token === renderedOpeningToken ? accessoryBottomMeasure.height : 0;
  const currentComposerHeight = composerMeasure?.token === renderedOpeningToken ? composerMeasure.height : 0;
  const normalChatTopClearance = floatingHeaderClearance + (showRoomSearch ? 60 : 0) + (pinnedIds.length ? PINNED_BAR_CLEARANCE : 0) + (error ? 52 : 0);
  const keyboardLayout = availableChatKeyboardLayout({
    platform: Platform.OS, bodyHeight: Math.abs(chatBodySize.width - windowWidth) < 2 ? chatBodySize.height : 0,
    keyboardOpen: keyboardOpen && !recording && !voicePreview, composerBottom: composerBottomTarget,
    width: windowWidth, safeTop: insets.top, fontScale, measuredComposerHeight: currentComposerHeight,
    pinned: pinnedIds.length > 0, searching: showRoomSearch, error: !!error,
    replying: !!(replyTo || editing), mentionCount: showRoomSearch ? 0 : mentionSuggestions.length,
    otherAccessoryHeight: accessoryTopHeight + accessoryBottomHeight,
  });
  const compactChatChrome = keyboardLayout.compact;
  const actualHeaderClearance = compactChatChrome ? keyboardLayout.headerClearance : floatingHeaderClearance;
  const actualSearchClearance = compactChatChrome ? keyboardLayout.searchClearance : showRoomSearch ? 60 : 0;
  const actualPinClearance = compactChatChrome ? keyboardLayout.pinClearance : pinnedIds.length ? PINNED_BAR_CLEARANCE : 0;
  const chatTopClearance = compactChatChrome
    ? actualHeaderClearance + actualSearchClearance + actualPinClearance + keyboardLayout.errorClearance
    : normalChatTopClearance;
  const mentionPanelHeight = keyboardLayout.mentionMaxHeight;
  const auxiliaryBudget = Math.max(0, keyboardLayout.upperBudget - chatTopClearance
    - keyboardLayout.replyHeight - keyboardLayout.replyMarginBottom
    - (mentionPanelHeight > 0 && mentionSuggestions.length && !showRoomSearch ? mentionPanelHeight + 6 : 0));
  // Yoga cannot measure an intrinsic child when its outer cap is zero.
  // A bounded 1pt measurement opportunity costs no space for an empty
  // accessory and lets a newly appearing card report its natural height.
  const topAccessoryBudget = Math.min(Math.max(1, accessoryTopHeight), auxiliaryBudget);
  const bottomAccessoryBudget = Math.min(Math.max(1, accessoryBottomHeight), Math.max(0, auxiliaryBudget - Math.min(accessoryTopHeight, topAccessoryBudget)));
  const updateAccessoryHeight = (setter: (update: (current: OpeningMeasurement | null) => OpeningMeasurement | null) => void, height: number, cap?: number) => {
    if (!composerRoomCurrent() || !Number.isFinite(height) || height < 0 || cap === 0) return;
    setter(current => current?.token === renderedOpeningToken && Math.abs(current.height - height) < 1
      ? current : { token: renderedOpeningToken, height });
  };
  const compactDismissNeeded = keyboardLayout.upperConstrained || keyboardLayout.mentionOverlay
    || keyboardLayout.listBudget < 18 || accessoryTopHeight + accessoryBottomHeight > auxiliaryBudget;
  const composerKeyboardEscape = compactChatChrome && keyboardLayout.upperBudget < actualHeaderClearance - 4;
  const compactPinnedIndex = pinnedIds.length ? ((pinCycle % pinnedIds.length) + pinnedIds.length) % pinnedIds.length : 0;
  const compactPinnedId = pinnedIds[compactPinnedIndex];
  const jumpCompactPin = () => {
    if (!compactPinnedId || busyRef.current) return;
    jumpToMessage(compactPinnedId);
    if (pinnedIds.length > 1) setPinCycle(current => current + 1);
  };
  const unpinChatMessage = (pinnedId: string) => void act(async () => {
    if (pinPendingRef.current > 0) return;
    const captured = captureAccount();
    const roomId = activeRoom.id;
    const seq = pinSeqRef.current + 1;
    pinSeqRef.current = seq;
    const pinRevision = ++pinSnapshotRevisionRef.current;
    const openToken = openRoomTokenRef.current;
    const previousPinned = pinnedIds;
    const previousPinCycle = pinCycle;
    const optimisticPinned = previousPinned.filter(id => id !== pinnedId);
    setPinnedIds(optimisticPinned);
    setPinCycle(0);
    pinPendingRef.current += 1;
    try {
      const result = await pinRoomMessage(roomId, pinnedId, false);
      if (!isCapturedAccountCurrent(captured) || pinSeqRef.current !== seq || activeRoomRef.current !== roomId || openRoomTokenRef.current !== openToken) return;
      if (pinSnapshotRevisionRef.current === pinRevision) {
        setPinnedIds(result.pinnedMessageIds);
        setPinCycle(0);
      }
      showToast('Pin removed 📌');
      void refreshRooms().catch(() => undefined);
    } catch (e) {
      if (!isCapturedAccountCurrent(captured) || pinSeqRef.current !== seq || activeRoomRef.current !== roomId || openRoomTokenRef.current !== openToken) return;
      if (pinSnapshotRevisionRef.current === pinRevision) {
        setPinnedIds(current => stringArraysEqual(current, optimisticPinned) ? previousPinned : current);
        setPinCycle(previousPinCycle);
      }
      throw e;
    } finally {
      settlePinOperation(captured);
    }
  });
  const compactStatus = compactChatChrome ? headerPresenceStatus({
    members: activeRoom.members, memberCount: activeRoom.memberCount, me,
    recordingLabel: activeRecorders.length ? 'recording audio...' : undefined,
    typingLabel: activeTypers.length ? typingLabel(activeTypers) : undefined,
  }) : null;
  const renderMentionRows = () => mentionSuggestions.map(({ member, name }) => (
    <FeedbackPressable
      key={member.userId}
      accessibilityLabel={`Mention ${name}`}
      onPress={() => {
        if (!composerRoomCurrent()) return;
        const replaced = replaceMentionQueryAtCursor(
          draftRef.current,
          name,
          draftCursorRef.current ?? undefined,
        );
        setDraft(replaced.text, replaced.cursor);
      }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 9 }}
    >
      <ProfileAvatar name={name} userId={member.userId} avatarRef={member.avatarId} localPhotoUri={member.userId === me ? n.profile.profilePhotoDataUri : undefined} size={30} />
      <Text numberOfLines={1} ellipsizeMode="tail" style={{ flex: 1, flexShrink: 1, minWidth: 0, color: colors.text, fontWeight: '800' }}>@{name}</Text>
      <Text numberOfLines={1} style={{ flexShrink: 0, color: member.online ? colors.green : colors.muted, fontSize: 11 }}>{memberPresenceLabel(member)}</Text>
    </FeedbackPressable>
  ));
  return (
    <ChatTransition leaving={leavingChat} onExited={() => {
      // Leaving an unlocked secret chat lands on the secret list.
      // The grace does not start while the secret list is showing.
      // It starts when leaving that list into a normal room, AI
      // Coach, the normal list or another tab. Leaving a normal
      // chat during the grace lands on the normal list and never
      // renews it. A chat made secret without an unlock stays
      // hidden in the normal list until the triple tap.
      if (secretTapRef.current.revealed) {
        if (secretActiveRoomRef.current) {
          setRoomFilter('all');
          setSecretRevealed(true);
          clearSecretHideTimer();
        } else {
          setSecretRevealed(false);
          scheduleSecretHide();
        }
      }
      openRoomTokenRef.current += 1;
      flushPendingRead();
      resetSwipeScrollLock();
      if (typingTimer.current) { clearTimeout(typingTimer.current); typingTimer.current = null; }
      if (activeRoomRef.current) {
        draftsByRoomRef.current.set(activeRoomRef.current, draftRef.current);
        if (typingActiveRef.current) {
          typingActiveRef.current = false;
          socketRef.current?.sendTyping(typingRoomRef.current ?? activeRoomRef.current, false);
          typingRoomRef.current = null;
          lastTypingSentAtRef.current = 0;
        }
      }
      cancelVoiceSession();
      setDraft('');
      setError('');
      prevFollowMessagesRef.current = { roomId: null, messages: [] };
      positionedKeyRef.current = '';
      setMessages([]);
      setReactionBurst(null);
      setActiveRoomId(null);
      setLeavingChat(false);
      setNewBelowCount(0);
      newBelowIdsRef.current = new Set();
      noAnchorUnreadRoomRef.current = null;
      setUnreadRemaining(0);
      setUnreadDividerVisible(false);
      setUnreadAnchor(null);
      anchorRef.current = null;
      void refreshRooms().catch(() => undefined);
    }}>
    {/* Some Android edge-to-edge devices overlay the IME even under
        adjustResize. Apply only residual keyboard overlap as padding:
        unlike height avoidance, padding never feeds the previous bottom
        inset back into the frame-height calculation on a send/layout pass.
        iOS still uses the existing composer inset. */}
    <RoomKeyboardFrame style={{ flex: 1, backgroundColor: wallpaperBaseColor }} behavior={Platform.OS === 'android' ? 'padding' : undefined}>
      <View style={{ flex: 1, minHeight: 0 }} onLayout={event => {
        if (openRoomTokenRef.current !== renderedOpeningToken) return;
        const { width, height } = event.nativeEvent.layout;
        if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
          setChatBodySize(current => Math.abs(current.width - width) < 1 && Math.abs(current.height - height) < 1 ? current : { width, height });
        }
      }}>
      {wallpaperLayerReady && (showWallpaperPhoto || activeTheme) && (
        <View pointerEvents="none" style={[wallpaperCanvasStyle, { overflow: 'hidden' }]}>
          {!showWallpaperPhoto && activeTheme && <AnimatedChatWallpaper theme={activeTheme} paused={heavyChat || chatScrolling || showWallpaper || roomWallpaperPreference?.animation === false} dimness={roomWallpaperPreference?.dimness ?? 0} staticOnly={heavyChat || roomWallpaperPreference?.animation === false} />}
          {showWallpaperPhoto && <><FastImage uri={wallpaperPhotoUri ?? ''} style={StyleSheet.absoluteFill} resizeMode="cover" />{!!roomWallpaperPreference?.dimness && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000000', opacity: roomWallpaperPreference.dimness * 0.65 }]} />}</>}
        </View>
      )}
      {/* Keep the composer outside this bounded upper region so native
          keyboard resizing cannot push it below the IME. The same wrapper
          stays mounted on both sides of the compact threshold. */}
      <View style={{ flex: 1, minHeight: 0, ...(compactChatChrome ? { overflow: 'hidden' as const } : {}) }}>
      {compactChatChrome && !keyboardLayout.compactCenteredHeader ? (
        <View style={[styles.roomHeader, { paddingTop: insets.top + 4, paddingBottom: 4, paddingHorizontal: 8,
          height: actualHeaderClearance - 4, backgroundColor: headerBackground, borderBottomWidth: 0, elevation: 0, gap: 4 }]}>
          <FeedbackPressable accessibilityLabel="Back to Social list" onPress={leaveChat} hitSlop={0} style={[styles.headerCircle, headerCircleStyle, { width: 44, height: 44, borderRadius: 22 }]}>
            <ChevronLeft size={23} color={floatingGlass.text} strokeWidth={2.2} />
          </FeedbackPressable>
          <FeedbackPressable accessibilityLabel="View profile photo" onPress={viewHeaderPeer} disabled={!headerPeer} hitSlop={2}
            style={{ width: 28, height: 44, flexShrink: 0, justifyContent: 'center' }}>
            <RoomPeerAvatar room={activeRoom} me={me} size={28} />
          </FeedbackPressable>
          <FeedbackPressable accessibilityLabel="Open chat profile" accessibilityHint={activeRoom.secret ? 'Secret chat' : undefined} onPress={() => { profileHandoffRef.current = null; setShowMembers(true); }}
            style={{ flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', minWidth: 0, gap: 3 }}>
              <Text numberOfLines={1} ellipsizeMode="tail" maxFontSizeMultiplier={1.15} style={{ color: floatingGlass.text, fontSize: 14, fontWeight: '700', flexShrink: 1 }}>{roomDisplayTitle(activeRoom, me)}</Text>
              {!!activeRoom.secret && <Lock accessibilityLabel="Secret chat on" size={12} color={floatingGlass.text} />}
            </View>
            {!!compactStatus && <Text accessibilityLabel={compactStatus.label} numberOfLines={1}
              maxFontSizeMultiplier={1.1} style={{ color: compactStatus.kind === 'recording' ? '#FF6B6B' : floatingGlass.muted, fontSize: 11, fontWeight: '500' }}>
              {compactStatus.kind === 'lastSeen' ? compactLastSeenLabel(compactStatus.label)
                : compactStatus.kind === 'typing' && Math.max(activeRoom.memberCount, activeRoom.members.length) === 2 ? 'Typing…' : compactStatus.label}
            </Text>}
          </FeedbackPressable>
          {!!compactPinnedId && keyboardLayout.pinCollapsed && <FeedbackPressable accessibilityLabel={`Pinned message ${compactPinnedIndex + 1} of ${pinnedIds.length}. Tap to jump. Long press to unpin`}
            accessibilityState={{ disabled: busy }} disabled={busy} onPress={jumpCompactPin} onLongPress={() => unpinChatMessage(compactPinnedId)} hitSlop={0}
            style={[styles.headerCircle, headerCircleStyle, { width: 44, height: 44, borderRadius: 22 }]}>
            <Pin size={18} color={dm.accent} strokeWidth={2.2} />
          </FeedbackPressable>}
          {compactDismissNeeded && <FeedbackPressable accessibilityLabel={keyboardLayout.mentionOverlay ? 'Show mentions by hiding keyboard' : 'Hide keyboard to show chat controls'}
            onPress={Keyboard.dismiss} hitSlop={0} style={[styles.headerCircle, headerCircleStyle, { width: 44, height: 44, borderRadius: 22 }]}>
            {keyboardLayout.mentionOverlay ? <Text style={{ color: floatingGlass.text, fontWeight: '800', fontSize: 18 }}>@</Text> : <ChevronDown size={22} color={floatingGlass.text} />}
          </FeedbackPressable>}
          <FeedbackPressable accessibilityLabel="Chat menu" hitSlop={0} onPress={() => { profileHandoffRef.current = null; setShowMembers(true); }}
            style={[styles.headerCircle, headerCircleStyle, { width: 44, height: 44, borderRadius: 22 }]}>
            <MoreHorizontal size={22} color={floatingGlass.text} />
          </FeedbackPressable>
        </View>
      ) : (
      <View style={[styles.roomHeader, { paddingTop: insets.top + 4, paddingBottom: 2, paddingHorizontal: floatingHeader.paddingHorizontal, height: actualHeaderClearance - 4, backgroundColor: headerBackground, borderBottomWidth: 0, elevation: 0 }]}>
        <View style={{ width: floatingHeader.sideWidth, alignItems: 'flex-start', alignSelf: 'flex-start', marginTop: floatingHeader.actionTop }}>
        <FeedbackPressable accessibilityLabel="Back to Social list" onPress={leaveChat} hitSlop={0} style={[styles.headerCircle, headerCircleStyle]}>
          <ChevronLeft size={floatingHeader.backIconSize} color={floatingGlass.text} strokeWidth={2.2} />
        </FeedbackPressable>
        </View>
        <View accessibilityLabel="Compact centered chat header" style={{ flex: 1, minWidth: 0, height: floatingHeader.pillHeight, alignItems: 'center', justifyContent: 'flex-start', gap: floatingHeader.pillGap }}>
        <FeedbackPressable hitSlop={0} accessibilityLabel="View profile photo" disabled={!headerPeer} onPress={viewHeaderPeer} style={{ width: floatingHeader.avatarSize, height: floatingHeader.avatarSize, alignItems: 'center', justifyContent: 'center', flexShrink: 0, zIndex: 2 }}>
          <View style={[styles.floatingGlass, { width: floatingHeader.avatarSize, height: floatingHeader.avatarSize, borderRadius: floatingHeader.avatarSize / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: floatingGlass.circle, borderColor: floatingGlass.border, shadowOpacity: 0, elevation: 0 }]}>
            <RoomPeerAvatar room={activeRoom} me={me} size={floatingHeader.avatarSize} />
          </View>
          {activeRecorders.length ? (
            <View style={{ position: 'absolute', right: -5, bottom: -3 }}>
              <RecordingMicPulse size={10} />
            </View>
          ) : activeRoom.members.some(member => member.online && member.userId !== me) ? (
            <View accessibilityLabel="Active now" style={{ position: 'absolute', right: 0, bottom: 0, width: 9, height: 9, borderRadius: 5, borderWidth: 1, backgroundColor: dm.online, borderColor: colors.bg }} />
          ) : null}
        </FeedbackPressable>
        <FeedbackPressable accessibilityLabel="Open chat profile" accessibilityHint={activeRoom.secret ? 'Secret chat' : undefined} hitSlop={{ top: 0, bottom: 16, left: 4, right: 4 }} onPress={() => { profileHandoffRef.current = null; setShowMembers(true); }} style={[styles.floatingNamePill, { overflow: 'hidden', flex: 0, flexShrink: 0, minWidth: 0, alignSelf: 'center', maxWidth: '100%', alignItems: 'center', height: floatingHeader.namePillHeight, paddingVertical: 0, paddingHorizontal: 8, borderWidth: StyleSheet.hairlineWidth, backgroundColor: floatingGlass.pill, borderColor: floatingGlass.border }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, minWidth: 0, flexShrink: 1 }}>
            <Text numberOfLines={1} ellipsizeMode="tail" maxFontSizeMultiplier={1.15} style={{ flexShrink: 1, minWidth: 0, textAlign: 'center', color: floatingGlass.text, fontSize: floatingHeader.nameFontSize, lineHeight: 16, fontWeight: '700', includeFontPadding: false }}>{roomDisplayTitle(activeRoom, me)}</Text>
            {!!activeRoom.secret && <Lock accessibilityLabel="Secret chat on" size={12} color={floatingGlass.text} />}
            <ChevronRight size={12} color={floatingGlass.muted} strokeWidth={2.4} />
          </View>
        </FeedbackPressable>
          {(() => {
            const status = headerPresenceStatus({
              members: activeRoom.members,
              memberCount: activeRoom.memberCount,
              me,
              recordingLabel: activeRecorders.length ? 'recording audio...' : undefined,
              typingLabel: activeTypers.length ? typingLabel(activeTypers) : undefined,
            });
            return (
              <View pointerEvents="none" style={{ position: 'absolute', bottom: Platform.OS === 'ios' ? 0 : 1, width: '100%', maxWidth: 300, height: Platform.OS === 'ios' ? 16 : 15, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', minWidth: 0, flexShrink: 1 }}>
                {/* Fabric's iOS text fitting can shrink a single constrained line
                    down to 4pt despite minimumFontScale. Keep the shared nominal
                    font size and truncate unusually long labels instead. */}
                <Text accessibilityLabel={status.label} numberOfLines={1} ellipsizeMode="tail" maxFontSizeMultiplier={1.1} adjustsFontSizeToFit={Platform.OS !== 'ios'} minimumFontScale={0.85} style={{ flexShrink: 1, minWidth: 0, ...(Platform.OS === 'ios' ? { width: '100%' as const } : {}), textAlign: 'center', color: status.kind === 'recording' ? '#FF6B6B' : floatingGlass.muted, fontSize: floatingHeader.statusFontSize, lineHeight: 14, letterSpacing: 0, fontWeight: status.kind === 'recording' ? '800' : '500', includeFontPadding: false }}>
                  {status.kind === 'lastSeen' ? compactLastSeenLabel(status.label)
                    : status.kind === 'typing' && Math.max(activeRoom.memberCount, activeRoom.members.length) === 2 ? 'Typing…' : status.label}
                </Text>
              </View>
            );
          })()}
        </View>
        <View style={{ width: floatingHeader.sideWidth, flexDirection: 'row', justifyContent: 'flex-end', alignSelf: 'flex-start', marginTop: floatingHeader.actionTop, gap: floatingHeader.actionGap }}>
        <FeedbackPressable accessibilityLabel="Chat menu" hitSlop={0} onPress={() => { profileHandoffRef.current = null; setShowMembers(true); }} style={[styles.headerCircle, headerCircleStyle]}>
          <MoreHorizontal size={23} color={floatingGlass.text} strokeWidth={2.2} />
        </FeedbackPressable>
        </View>
      </View>
      )}
      {showRoomSearch ? (
        <RoomMessageSearch value={roomSearch} onChange={setRoomSearch} onClose={() => { setRoomSearch(''); setShowRoomSearch(false); }} resetKey={`${accountId}:${activeRoom.id}`} countLabel={roomSearch.trim() ? chatSearchCountLabel(visibleMessages.length, roomSearch, activeRoom.id, searchResults) : '0 of 0'} positionStyle={{ top: actualHeaderClearance - 4, left: floatingHeader.paddingHorizontal, right: floatingHeader.paddingHorizontal }} height={compactChatChrome ? Math.max(44, actualSearchClearance - 4) : undefined} backgroundColor={floatingGlass.pill} borderColor={dm.accent} textColor={floatingGlass.text} mutedColor={floatingGlass.muted} />
      ) : null}
      {pinnedIds.length > 0 && !(compactChatChrome && keyboardLayout.pinCollapsed) && (() => {
        const pinIndex = ((pinCycle % pinnedIds.length) + pinnedIds.length) % pinnedIds.length;
        const pinnedId = pinnedIds[pinIndex]!;
        const pinnedMessage = messages.find(item => item.id === pinnedId)
          ?? activeRoom.pinnedMessages?.find(item => item.id === pinnedId);
        const preview = pinnedMessage
          ? pinnedMessage.kind === 'image' ? '📷 Photo'
            : pinnedMessage.kind === 'voice' ? '🎤 Voice note'
              : pinnedMessage.kind === 'video' ? '🎬 Video'
                : pinnedMessage.kind === 'document' ? `📄 ${pinnedMessage.fileName || 'Document'}`
                  : pinnedMessage.kind === 'steps' ? `👣 ${pinnedMessage.text || 'Steps today'}`
                  : pinnedMessage.text
          : 'Pinned message';
        return (
          <FeedbackPressable
            accessibilityLabel={`Pinned message ${pinIndex + 1} of ${pinnedIds.length}. Tap to jump. Long press to unpin`}
            hitSlop={3}
            accessibilityState={{ disabled: busy, busy }}
            disabled={busy}
            onPress={() => {
              jumpToMessage(pinnedId);
              if (pinnedIds.length > 1) setPinCycle(current => current + 1);
            }}
            onLongPress={() => unpinChatMessage(pinnedId)}
            style={[styles.pinnedBanner, styles.floatingGlass, { top: actualHeaderClearance + actualSearchClearance, ...(compactChatChrome ? { minHeight: 36, height: 36, paddingVertical: 4 } : {}), backgroundColor: Platform.OS === 'android' ? dm.surfaceStrong : floatingGlass.pill, borderColor: Platform.OS === 'android' ? dm.line : floatingGlass.border, opacity: busy ? 0.55 : 1 }, !customChatChrome && { borderRadius: 14, shadowOpacity: 0, elevation: 0, borderWidth: StyleSheet.hairlineWidth }]}
          >
            <Pin size={17} color={dm.accent} strokeWidth={2.1} />
            <Text numberOfLines={1} ellipsizeMode="tail" maxFontSizeMultiplier={1.1} style={{ flex: 1, minWidth: 0, color: Platform.OS === 'android' ? dm.text : floatingGlass.text, fontSize: 13, lineHeight: 17, fontWeight: '600', includeFontPadding: false }}>
              <Text style={{ color: dm.accent, fontWeight: '900' }}>Pinned </Text>
              {preview}
            </Text>
            {pinnedIds.length > 1 && (
              <Text style={{ color: Platform.OS === 'android' ? dm.muted : floatingGlass.muted, fontSize: 11, fontWeight: '800' }}>{pinIndex + 1}/{pinnedIds.length}</Text>
            )}
          </FeedbackPressable>
        );
      })()}
      {!!error && <Text accessibilityRole="alert" numberOfLines={compactChatChrome ? 1 : 2} style={[styles.error, { color: colors.danger, position: 'absolute', top: actualHeaderClearance + actualSearchClearance + actualPinClearance, left: 18, right: 18, zIndex: 35, elevation: 8, backgroundColor: dm.surfaceStrong, borderWidth: StyleSheet.hairlineWidth, borderColor: dm.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10, textAlign: 'center', overflow: 'hidden' }, compactChatChrome && { marginVertical: 0, height: keyboardLayout.errorClearance - 4, paddingVertical: 6 }]}>{error}</Text>}
      <View style={{ flex: 1, marginTop: chatTopClearance, ...(compactChatChrome ? { minHeight: 0 } : {}) }}>
      {!chatListReady ? <View style={{ flex: 1 }} /> : (
      <FlatList
        key={`${activeRoomId ?? 'room'}:${renderedOpeningToken}`}
        style={{ opacity: openingHidden ? 0 : 1 }}
        pointerEvents={openingHidden ? 'none' : 'auto'}
        accessibilityElementsHidden={openingHidden}
        importantForAccessibility={openingHidden ? 'no-hide-descendants' : 'auto'}
        onScroll={handleChatScroll}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={() => {
          if (openRoomTokenRef.current !== renderedOpeningToken || showRoomSearch || showRoomSearchRef.current) return;
          if (searchViewportRef.current?.restoring) searchViewportRef.current = null;
          revealOpeningPosition(renderedOpeningToken);
          manualJumpRequestRef.current += 1;
          cancelComposerFollow();
          cancelMediaAppendFollow();
          chatDraggingRef.current = true;
          if (chatScrollResumeRef.current) clearTimeout(chatScrollResumeRef.current);
          setChatScrolling(true);
        }}
        onScrollEndDrag={() => {
          if (openRoomTokenRef.current !== renderedOpeningToken || showRoomSearch || showRoomSearchRef.current) return;
          // A fling continues as momentum after the finger lifts, so do
          // not resume the wallpaper yet. onMomentumScrollBegin cancels
          // this delayed resume; a slow drag with no momentum resumes
          // after the beat instead of staying paused.
          if (chatScrollResumeRef.current) clearTimeout(chatScrollResumeRef.current);
          chatScrollResumeRef.current = setTimeout(() => {
            if (openRoomTokenRef.current !== renderedOpeningToken || showRoomSearch || showRoomSearchRef.current) return;
            chatScrollResumeRef.current = null;
            chatDraggingRef.current = false;
            setChatScrolling(false);
          }, 120);
        }}
        onMomentumScrollBegin={() => {
          if (openRoomTokenRef.current !== renderedOpeningToken || showRoomSearch || showRoomSearchRef.current) return;
          // A native programmatic text glide is not a user history drag.
          // onScrollBeginDrag cancels this flag before a real finger fling.
          if (Platform.OS === 'android' && androidProgrammaticFollowRef.current) return;
          chatDraggingRef.current = true;
          if (chatScrollResumeRef.current) clearTimeout(chatScrollResumeRef.current);
          setChatScrolling(true);
        }}
        onMomentumScrollEnd={() => {
          if (openRoomTokenRef.current !== renderedOpeningToken || showRoomSearch || showRoomSearchRef.current) return;
          androidProgrammaticFollowRef.current = false;
          if (chatScrollResumeRef.current) clearTimeout(chatScrollResumeRef.current);
          chatScrollResumeRef.current = null;
          chatDraggingRef.current = false;
          setChatScrolling(false);
          const settlePresence = pendingPresenceFollowRef.current;
          pendingPresenceFollowRef.current = null;
          settlePresence?.();
        }}
        viewabilityConfigCallbackPairs={viewabilityConfigCallbackPairs}
        scrollEventThrottle={keyboardOpen || (openingHidden && Platform.OS === 'android') ? 16 : 64}
        bounces={Platform.OS !== 'android'}
        initialNumToRender={Platform.OS === 'android' ? 10 : 12}
        maxToRenderPerBatch={Platform.OS === 'android' ? 8 : 8}
        updateCellsBatchingPeriod={Platform.OS === 'android' ? 16 : 16}
        windowSize={Platform.OS === 'android' ? 5 : 7}
        // Do not let native history anchoring fight a measured bottom scroll.
        // The anchor is restored on blur, keyboard dismissal, drag or room exit.
        maintainVisibleContentPosition={composerFollowRoom === activeRoomId || mediaAppendFollowRoom === activeRoomId || openingHidden || galleryJumpBusy
          ? undefined : { minIndexForVisible: 0 }}
        onContentSizeChange={(_width, height) => {
          if (openRoomTokenRef.current !== renderedOpeningToken || showRoomSearch || showRoomSearchRef.current) return;
          const previousHeight = listContentHeightRef.current;
          const distanceBefore = chatDistanceFromEnd(
            listContentHeightRef.current,
            listLayoutHeightRef.current,
            listOffsetYRef.current,
          );
          listContentHeightRef.current = height;
          if (searchViewportRef.current?.restoring) return;
          if (revealedOpeningRef.current !== renderedOpeningToken) { requestOpeningPosition(renderedOpeningToken); return; }
          // Native already clamps an offset beyond a shrinking end.
          // Avoid a second correction from an old scroll echo.
          if (height < previousHeight && listOffsetYRef.current > Math.max(0, height - listLayoutHeightRef.current) + 2) return;
          scrollChatToEndIfNeeded(false, distanceBefore);
        }}
        onLayout={event => {
          if (openRoomTokenRef.current !== renderedOpeningToken || showRoomSearch || showRoomSearchRef.current) return;
          const distanceBefore = chatDistanceFromEnd(
            listContentHeightRef.current,
            listLayoutHeightRef.current,
            listOffsetYRef.current,
          );
          listLayoutHeightRef.current = event.nativeEvent.layout.height;
          if (searchViewportRef.current?.restoring) return;
          if (revealedOpeningRef.current !== renderedOpeningToken) { requestOpeningPosition(renderedOpeningToken); return; }
          scrollChatToEndIfNeeded(false, distanceBefore);
        }}
        removeClippedSubviews={false}
        ref={listRef}
        data={visibleDisplayItems}
        keyExtractor={chatDisplayItemKey}
        // The parent clears the fixed header and visible pin/search/error bars;
        // Composer is already in flow; only visible overlays need extra
        // end padding. Never reserve 76pt for a hidden upload/jump pill.
        contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: chatListBottomPadding }}
        onScrollToIndexFailed={info => {
          if (openRoomTokenRef.current !== renderedOpeningToken) return;
          if (revealedOpeningRef.current !== renderedOpeningToken) {
            listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
            requestOpeningPosition(renderedOpeningToken);
            return;
          }
          if (chatDraggingRef.current || scrollToIndexRetryRef.current >= 2 || !screenFocusedRef.current || AppState.currentState !== 'active') return;
          const token = openRoomTokenRef.current;
          const jumpRequest = manualJumpRequestRef.current;
          const target = manualJumpTargetRef.current;
          if (!target || target.token !== token || target.request !== jumpRequest) return;
          const resolveIndex = () => displayItemsRef.current.findIndex(item =>
            item.kind === 'message' ? item.message.id === target.messageId
            : item.kind === 'album' || item.kind === 'stack' ? item.messages.some(entry => entry.id === target.messageId)
            : false);
          const currentIndex = resolveIndex();
          if (currentIndex < 0) return;
          listRef.current?.scrollToOffset({ offset: info.averageItemLength * currentIndex, animated: false });
          scrollToIndexRetryRef.current += 1;
          requestAnimationFrame(() => {
            if (activeRoomRef.current !== activeRoom.id || openRoomTokenRef.current !== token || jumpRequest !== manualJumpRequestRef.current || chatDraggingRef.current || !screenFocusedRef.current || AppState.currentState !== 'active') return;
            const retryIndex = resolveIndex();
            if (retryIndex < 0) return;
            try {
              listRef.current?.scrollToIndex({
                index: retryIndex,
                animated: false,
                viewPosition: 0,
                viewOffset: 8,
              });
            } catch { /* list not ready */ }
          });
        }}
        ListHeaderComponent={chatListHeader}
        ListFooterComponent={chatListFooter}
        renderItem={renderChatItem}
      />
      )}
      {openingHidden && <View style={StyleSheet.absoluteFill} pointerEvents="auto">{openingSkeletonToken === renderedOpeningToken && <SkeletonBubbles topPadding={14} />}</View>}
      {roomUploadBarVisible && (() => {
        const albumUpload = activeAlbumUpload?.roomId === activeRoom.id ? activeAlbumUpload : null;
        const remaining = albumUpload ? queue.filter(entry => entry.albumId === albumUpload.albumId).length : 0;
        const done = albumUpload ? Math.max(0, albumUpload.total - remaining) : 0;
        // Only progress tagged with this album drives its bar.
        // A single upload or another album fraction never does.
        const taggedProgress = uploadProgress?.roomId === activeRoom.id
          && (!albumUpload || uploadProgress.albumId === albumUpload.albumId)
          ? uploadProgress
          : null;
        const activeFraction = taggedProgress?.fraction ?? 0;
        const barFraction = albumUpload
          ? (albumUpload.total ? Math.min(1, (done + (remaining ? activeFraction : 0)) / albumUpload.total) : 1)
          : Math.min(1, Math.max(0, activeFraction));
        const isPaused = !!albumUpload && remaining > 0 && uploadFailedAlbumIds.has(albumUpload.albumId);
        const queuedWaiting = !albumUpload && !taggedProgress && roomQueuedPhotoCount > 0;
        const labelText = albumUpload
          ? (remaining
            ? (isPaused
              ? `Upload paused · ${remaining} left`
              : `Uploading ${Math.min(albumUpload.total, done + 1)} of ${albumUpload.total} · ${Math.round(activeFraction * 100)}%`)
            : 'Album sent')
          : queuedWaiting ? `${roomQueuedPhotoCount} photo${roomQueuedPhotoCount === 1 ? '' : 's'} queued`
            : `${taggedProgress?.label ?? 'Uploading'} · ${Math.round(activeFraction * 100)}%`;
        const pillDark = activeTheme || presetWallpaper ? presetWallpaperDark : colorScheme !== 'light';
        const pillBg = isPaused ? (pillDark ? 'rgba(54, 34, 18, 0.86)' : 'rgba(255, 244, 230, 0.94)') : floatingGlass.pill;
        const pillBorder = isPaused ? 'rgba(251, 191, 36, 0.45)' : floatingGlass.border;
        const fillColor = isPaused ? '#F59E0B' : dm.accent;
        return (
          <View
            pointerEvents="box-none"
            style={{ position: 'absolute', left: 14, right: 14, bottom: 10, zIndex: 25 }}
          >
            <View
              style={{
                overflow: 'hidden',
                borderRadius: 18,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: pillBorder,
                backgroundColor: pillBg,
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 6 },
                shadowOpacity: 0.28,
                shadowRadius: 14,
                elevation: 8,
              }}
            >
              {!heavyChat && !!(activeTheme || presetWallpaper || showWallpaperPhoto) && <GuardedBlurView intensity={48} tint={headerBlurTint} fallbackColor={pillBg} />}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11 }}>
                {isPaused || queuedWaiting ? (
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: isPaused ? '#F59E0B' : floatingGlass.muted }} />
                ) : (
                  <ActivityIndicator size="small" color={dm.accent} style={{ transform: [{ scale: 0.82 }] }} />
                )}
                <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: floatingGlass.text, fontSize: 13, fontWeight: '700' }}>
                  {labelText}
                </Text>
                {!!albumUpload && !!remaining && isPaused && (
                  <FeedbackPressable
                    accessibilityLabel="Retry failed album photos"
                    onPress={() => { void hapticButtonPress(); void flushQueue(albumUpload.albumId); }}
                    style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: pillDark ? 'rgba(245, 158, 11, 0.22)' : 'rgba(245, 158, 11, 0.16)' }}
                  >
                    <RotateCw size={15} color="#F59E0B" />
                  </FeedbackPressable>
                )}
                {!!albumUpload && !!remaining && (
                  <FeedbackPressable
                    accessibilityLabel="Cancel album upload"
                    onPress={() => cancelAlbumUpload(albumUpload.albumId)}
                    style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: pillDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(15, 23, 42, 0.08)' }}
                  >
                    <X size={16} color={floatingGlass.text} />
                  </FeedbackPressable>
                )}
              </View>
              <View style={{ height: 3, backgroundColor: pillDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.08)' }}>
                <View style={{ height: 3, width: `${Math.round(barFraction * 100)}%`, backgroundColor: fillColor, borderRadius: 2 }} />
              </View>
            </View>
          </View>
        );
      })()}
      {/* Absolute overlay pills. In flow they pushed the composer
          and list whenever they appeared or cleared. */}
      {showUnreadAbovePill && !!unreadAnchor && (
        <FeedbackPressable
          accessibilityRole="button"
          accessibilityLabel={`${unreadRemaining} unread messages above. Tap to jump to new messages`}
          onPress={() => { if (chatCoveredRef.current || openRoomTokenRef.current !== renderedOpeningToken) return; void hapticButtonPress(); jumpToMessage(unreadAnchor.firstUnreadId); }}
          style={{ position: 'absolute', alignSelf: 'center', bottom: roomUploadBarVisible ? 82 : 8, zIndex: 30, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: UNREAD_ACCENT, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8, elevation: 5 }}
        >
          <Text style={{ color: '#FFFFFF', fontSize: 13, lineHeight: 17, fontWeight: '900' }}>↑ {unreadRemaining} unread</Text>
        </FeedbackPressable>
      )}
      {showBelowPill && (
        <FeedbackPressable
          accessibilityRole="button"
          accessibilityLabel={newBelowCount > 0
            ? `${newBelowCount} new messages. Tap to scroll to latest`
            : `${hiddenBelowItems} messages below. Tap to scroll to latest`}
          onPress={() => {
            if (chatCoveredRef.current || showRoomSearchRef.current || chatDraggingRef.current
              || activeRoomRef.current !== activeRoom.id || openRoomTokenRef.current !== renderedOpeningToken
              || AppState.currentState !== 'active') return;
            void hapticButtonPress();
            // Scrolling has not happened yet: only measured offsets establish the end.
            trulyAtEndRef.current = false;
            // Keep the badge until viewability confirms those messages.
            // An interrupted jump must not consume arrivals.
            // Clear the heavy anchor too. A capped anchored
            // window does not render the newest rows, so
            // scrolling to its end never reached them.
            latestHeavyHeadRef.current = null;
            setHeavyAnchorKey(null);
            setHeavyDisplayLimit(25);
            const token = openRoomTokenRef.current;
            const intent = ++manualJumpRequestRef.current;
            cancelComposerFollow();
            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                if (activeRoomRef.current === activeRoom.id && openRoomTokenRef.current === token && manualJumpRequestRef.current === intent && !chatDraggingRef.current && !chatCoveredRef.current && AppState.currentState === 'active') listRef.current?.scrollToOffset({ offset: Math.max(0, listContentHeightRef.current - listLayoutHeightRef.current), animated: true });
              });
            });
          }}
          style={{ position: 'absolute', alignSelf: 'center', bottom: roomUploadBarVisible ? 82 : 8, zIndex: 30, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: UNREAD_ACCENT, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8, elevation: 5 }}
        >
          <Text style={{ color: '#FFFFFF', fontSize: 12, lineHeight: 16, fontWeight: '800' }}>{newBelowCount > 0 ? `↓ ${newBelowCount} new ${newBelowCount === 1 ? 'message' : 'messages'}` : `↓ ${hiddenBelowItems} below`}</Text>
        </FeedbackPressable>
      )}
      </View>
      {(replyTo || editing) && (
        <ReplyComposerCard
          roomId={activeRoom.id}
          message={(editing ?? replyTo) as RoomMessage}
          editing={!!editing}
          compactHeight={compactChatChrome ? keyboardLayout.replyHeight : undefined}
          onCancel={() => { if (editing) setDraft(''); setReplyTo(null); setEditing(null); }}
        />
      )}
      <MessageActionOverlay
        message={reactionFor && !reactionFor.deleted ? reactionFor : null}
        own={reactionFor?.userId === me}
        pinned={!!reactionFor && pinnedIds.includes(reactionFor.id)}
        reactionsOnly
        onClose={() => setReactionFor(null)}
        onReact={(emoji, options) => handleReaction(reactionFor, emoji, Boolean(options?.burst), () => setReactionFor(null))}
        onReply={() => undefined}
        onPin={() => undefined}
        onDeleteForMe={() => undefined}
        onUnsend={() => undefined}
      />
      <View style={compactChatChrome ? { maxHeight: topAccessoryBudget, overflow: 'hidden' } : undefined}
        accessibilityElementsHidden={compactChatChrome && topAccessoryBudget === 0}
        importantForAccessibility={compactChatChrome && topAccessoryBudget === 0 ? 'no-hide-descendants' : 'auto'}>
      <View ref={accessoryTopRef} collapsable={false} style={{ flexShrink: 0 }} onLayout={event => updateAccessoryHeight(setAccessoryTopMeasure, event.nativeEvent.layout.height, compactChatChrome ? topAccessoryBudget : undefined)}>
      {chatListReady && (
      <RoomMusicParty
        key={JSON.stringify([accountId, activeRoom.id])}
        visible={screenFocused}
        roomId={activeRoom.id}
        me={me}
        memberCount={activeRoom.memberCount}
        music={music}
        onMusic={onPartyMusic}
        expanded={musicExpanded}
        onExpandedChange={setMusicExpanded}
      />
      )}
      {showEmoji && (
        <View style={[styles.emojiRow, { backgroundColor: colors.card, borderColor: colors.line }]}>
          {EMOJIS.map((emoji, index) => (
            <EnterMotion key={emoji} delay={index * 22}><MotionPressable accessibilityLabel={stickerMode ? `Send sticker ${emoji}` : `Add emoji ${emoji}`} onPress={() => { if (!composerRoomCurrent()) return; if (stickerMode) { void hapticButtonPress(); void sendStickerEmoji(emoji); } else setDraft(current => current + emoji); }} style={styles.emojiButton}>
              <Text style={{ fontSize: 22 }}>{emoji}</Text>
            </MotionPressable></EnterMotion>
          ))}
          <FeedbackPressable accessibilityLabel="Close" onPress={() => { setShowEmoji(false); setStickerMode(false); }} style={[styles.emojiButton, { borderWidth: 0, borderColor: 'transparent', borderRadius: 999, backgroundColor: colors.cardInner, width: 92 }]}>
            <Text style={{ color: colors.text, fontWeight: '900', fontSize: 13 }}>Close</Text>
          </FeedbackPressable>
        </View>
      )}
      </View>
      </View>
      {mentionSuggestions.length > 0 && (!compactChatChrome || !showRoomSearch && mentionPanelHeight > 0) && (
        <View style={{ marginHorizontal: 10, marginBottom: 6, maxHeight: compactChatChrome ? mentionPanelHeight : 248, borderWidth: 0, borderColor: 'transparent', borderRadius: 16, backgroundColor: colors.card, overflow: 'hidden' }}>
          <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, maxHeight: compactChatChrome ? mentionPanelHeight : 248 }}>
            {renderMentionRows()}
          </ScrollView>
        </View>
      )}
      <View style={compactChatChrome ? { maxHeight: bottomAccessoryBudget, overflow: 'hidden' } : undefined}
        accessibilityElementsHidden={compactChatChrome && bottomAccessoryBudget === 0}
        importantForAccessibility={compactChatChrome && bottomAccessoryBudget === 0 ? 'no-hide-descendants' : 'auto'}>
      <View ref={accessoryBottomRef} collapsable={false} style={{ flexShrink: 0 }} onLayout={event => updateAccessoryHeight(setAccessoryBottomMeasure, event.nativeEvent.layout.height, compactChatChrome ? bottomAccessoryBudget : undefined)}>
      <VideoUploadCards accountId={accountId} roomId={activeRoom.id} heavyChat={heavyChat} customWallpaper={!!(activeTheme || presetWallpaper || showWallpaperPhoto)} glass={floatingGlass}
        accent={dm.accent} danger={colors.danger} blurTint={headerBlurTint} scheme={colorScheme} bottomInset={insets.bottom} onExpandedChange={setVideoQueueExpanded} />
      {!!activeRoom.silentSend && (
        <View accessibilityLabel="Silent mode on" style={{ alignSelf: 'center', marginBottom: 7, minHeight: 30, borderRadius: 15, borderWidth: 1, borderColor: floatingGlass.border, backgroundColor: floatingGlass.composer, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <BellOff size={14} color={dm.accent} strokeWidth={2.5} />
          <Text style={{ color: floatingGlass.text, fontSize: 12, lineHeight: 16, fontWeight: '800' }}>Silent on · /unsilent to turn off</Text>
        </View>
      )}
      </View>
      </View>
      </View>
      {voicePreview ? (
        <Animated.View style={{ marginBottom: composerBottom }}>
          <VoicePreviewBar
            uri={voicePreview.uri}
            durationMs={voicePreview.durationMs}
            waveform={voicePreview.waveform}
            colors={colors}
            busy={busy}
            isPlaybackCurrent={() => composerRoomCurrent() && voicePreviewRef.current?.uri === voicePreview.uri && !showAiChatRef.current}
            onDelete={() => { if (composerRoomCurrent()) deleteVoicePreview(); }}
            onSend={() => { if (composerRoomCurrent()) sendVoicePreview(); }}
          />
        </Animated.View>
      ) : recording ? (
        <RecordingComposer
          recorder={recorder}
          paused={recordPaused}
          busy={busy}
          composerBottom={composerBottom}
          dm={dm}
          dataRef={recordDataRef}
          onStopPreview={() => { if (!composerRoomCurrent()) return; void hapticButtonPress(); void stopRecordingToPreview(); }}
          onCancel={() => { if (!composerRoomCurrent()) return; void hapticButtonPress(); void cancelRecording(); }}
          onTogglePause={() => { if (!composerRoomCurrent()) return; void hapticButtonPress(); toggleRecordingPause(); }}
          onSend={() => { if (!composerRoomCurrent()) return; void hapticButtonPress(); void stopRecordingToPreview(true); }}
          onAutoStop={() => { if (composerRoomCurrent()) void stopRecordingToPreview(); }}
        />
      ) : (
        <RoomComposer
          key={`${activeRoom.id}:${renderedOpeningToken}`}
          ref={composerRef}
          initialValue={draftRef.current}
          busy={busy}
          composerBottom={composerBottom}
          dm={dm}
          floatingGlass={floatingGlass}
          blurTint={headerBlurTint}
          safeMode={heavyChat || !(activeTheme || presetWallpaper || showWallpaperPhoto)}
          keyboardOpen={keyboardOpen}
          inputMaxHeight={keyboardLayout.composerMaxHeight}
          keyboardDismissOnly={composerKeyboardEscape}
          keyboardDismissLabel={keyboardLayout.mentionOverlay ? 'Show mentions by hiding keyboard' : 'Hide keyboard to show chat controls'}
          onFocus={() => {
            if (!composerRoomCurrent()) return;
            if (!heavyCappedRef.current && !showRoomSearchRef.current && !replyTo && !editing
              && (atBottomRef.current || chatDistanceFromEnd(listContentHeightRef.current, listLayoutHeightRef.current, listOffsetYRef.current) < CHAT_AT_BOTTOM_DISTANCE_PX + 76)) {
              armComposerFollow(activeRoom.id);
              followComposerViewport();
            }
          }}
          onBlur={() => { if (composerRoomCurrent()) cancelComposerFollow(); }}
          onChangeText={value => {
            if (!composerRoomCurrent()) return;
            // New user input may resize a multiline composer; callbacks
            // caused by programmatic scrolling never replenish the budget.
            if (Platform.OS === 'android' && composerFollowRoomRef.current === activeRoom.id && draftRef.current !== value) androidComposerFollower.arm();
            draftRef.current = value;
            updateMentionQuery(value, draftCursorRef.current);

            const roomId = activeRoom.id;
            if (typingTimer.current) clearTimeout(typingTimer.current);
            if (typingActiveRef.current && typingRoomRef.current && typingRoomRef.current !== roomId) {
              socketRef.current?.sendTyping(typingRoomRef.current, false);
              typingActiveRef.current = false;
              typingRoomRef.current = null;
              lastTypingSentAtRef.current = 0;
            }
            if (!value.trim()) {
              if (typingActiveRef.current) socketRef.current?.sendTyping(roomId, false);
              typingActiveRef.current = false;
              typingRoomRef.current = null;
              return;
            }
            const now = Date.now();
            if (!typingActiveRef.current || typingRoomRef.current !== roomId || now - lastTypingSentAtRef.current >= 2000) {
              socketRef.current?.sendTyping(roomId, true);
              typingActiveRef.current = true;
              typingRoomRef.current = roomId;
              lastTypingSentAtRef.current = now;
            }
            typingTimer.current = setTimeout(() => {
              if (!composerRoomCurrent()) return;
              socketRef.current?.sendTyping(roomId, false);
              if (typingRoomRef.current === roomId) {
                typingActiveRef.current = false;
                typingRoomRef.current = null;
              }
            }, 2500);
          }}
          onSelectionChange={cursor => {
            if (!composerRoomCurrent()) return;
            draftCursorRef.current = cursor;
            updateMentionQuery(draftRef.current, cursor);
          }}
          attachOpen={showAttach}
          onAttachmentAnchorLayout={height => {
            if (!composerRoomCurrent() || !Number.isFinite(height) || height <= 0) return;
            onAttachmentAnchorLayout(height);
            updateAccessoryHeight(setComposerMeasure, height);
          }}
          onSend={() => { if (!composerRoomCurrent()) return; if (!editing && !heavyCappedRef.current && !showRoomSearchRef.current) armComposerFollow(activeRoom.id); void hapticButtonPress(); void sendText(); }}
          onRecord={() => { if (composerRoomCurrent()) void startRecording(); }}
          onAttach={() => { if (!composerRoomCurrent()) return; void hapticStrongSelection(); if (!showAttach) { Keyboard.dismiss(); setAttachPanel('main'); } setShowAttach(current => !current); }}
        />
      )}
      {attachMounted && !recording && !voicePreview && (
        <View pointerEvents={showAttach ? 'box-none' : 'none'} accessibilityViewIsModal={showAttach}
          accessibilityElementsHidden={!showAttach} importantForAccessibility={showAttach ? 'yes' : 'no-hide-descendants'}
          style={{ ...StyleSheet.absoluteFillObject, zIndex: 65, elevation: 65 }}>
          <FeedbackPressable feedback={false} accessibilityRole="button" accessibilityLabel="Close attachments"
            onPress={() => setShowAttach(false)} style={StyleSheet.absoluteFill}>
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: attachAnim, bottom: composerBottomTarget + attachmentAnchorHeight, backgroundColor: colorScheme === 'light' ? 'rgba(0,0,0,0.13)' : 'rgba(0,0,0,0.35)' }]} />
          </FeedbackPressable>
          <Animated.View accessibilityLabel="Add to chat" style={{
            position: 'absolute', ...attachmentLayout,
            borderRadius: 30, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth,
            borderColor: colorScheme === 'light' ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.24)',
            backgroundColor: colorScheme === 'light' ? 'rgba(250,250,252,0.96)' : 'rgba(30,30,33,0.96)',
            opacity: attachAnim,
            transform: [
              { translateY: attachAnim.interpolate({ inputRange: [0, 1], outputRange: [reducedMotion ? 0 : 12, 0] }) },
              { scale: attachAnim.interpolate({ inputRange: [0, 1], outputRange: [reducedMotion ? 1 : 0.97, 1] }) },
            ],
          }}>
            {!heavyChat && <GuardedBlurView intensity={36} tint={colorScheme === 'light' ? 'light' : 'dark'} fallbackColor={colorScheme === 'light' ? 'rgba(250,250,252,0.96)' : 'rgba(30,30,33,0.96)'} androidParentSurface />}
            <LinearGradient pointerEvents="none"
              colors={colorScheme === 'light' ? ['rgba(255,255,255,0.24)', 'rgba(255,255,255,0)'] : ['rgba(255,255,255,0.06)', 'rgba(255,255,255,0)']}
              style={StyleSheet.absoluteFill} />
            <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 14, gap: 5 }}>
              {attachPanel === 'main' && (
                <View style={{ gap: 5 }}>
                {([
                  { label: 'Camera', color: '#626268', Icon: Camera, onPress: () => { if (busyRef.current) return; setShowAttach(false); const context = { ...captureAccount(), roomId: activeRoom.id, token: openRoomTokenRef.current, replyToId: replyTo?.id, sourceDraft: draftRef.current }; cameraContextRef.current = context; setCameraSession(value => value + 1); setTimeout(() => { if (cameraContextRef.current === context && isCapturedAccountCurrent(context) && activeRoomRef.current === context.roomId && openRoomTokenRef.current === context.token && screenFocusedRef.current && !chatCoveredRef.current && AppState.currentState === 'active' && !busyRef.current) setShowCamera(true); }, 350); } },
                  { label: 'Media', color: '#8B5CF6', Icon: ImageIcon, onPress: () => void sendGalleryMedia(['images', 'videos']) },
                  { label: 'Documents', color: '#2589F5', Icon: FileText, onPress: () => void sendDocument() },
                  { label: 'Steps', color: '#F97316', Icon: Footprints, onPress: () => void sendSteps() },
                  { label: 'Games', color: '#43A047', Icon: Gamepad2, onPress: () => setAttachPanel('games') },
                ] as const).map(({ label, color, Icon, onPress }) => (
                    <FeedbackPressable key={label} accessibilityRole="button" accessibilityLabel={label}
                      accessibilityState={{ disabled: busy, busy }} disabled={busy}
                      onPress={() => { if (composerRoomCurrent() && !busyRef.current) { void hapticStrongSelection(); onPress(); } }}
                      style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 4, paddingHorizontal: 6, borderRadius: 16, opacity: busy ? 0.45 : 1 }}>
                      <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: color, flexShrink: 0 }}>
                        <Icon size={22} color="#FFFFFF" strokeWidth={2.1} />
                      </View>
                      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
                        style={{ color: colorScheme === 'light' ? '#151518' : '#FAFAFA', flex: 1, minWidth: 0, fontSize: 17, lineHeight: 23, fontWeight: '600' }}>{label}</Text>
                    </FeedbackPressable>
                  ))}
                </View>
              )}
              {attachPanel === 'games' && (
                <View style={{ gap: 5 }}>
                  <FeedbackPressable accessibilityRole="button" accessibilityLabel="Back to all attachments" onPress={() => setAttachPanel('main')}
                    style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 6 }}>
                    <ChevronLeft size={22} color={dm.accent} />
                    <Text style={{ color: colorScheme === 'light' ? '#151518' : '#FAFAFA', fontWeight: '700', fontSize: 16 }}>Games</Text>
                  </FeedbackPressable>
                  {CHAT_GAME_TYPES.map(gameType => (
                    <FeedbackPressable key={gameType} accessibilityRole="button" accessibilityLabel={`Start ${CHAT_GAME_LABELS[gameType]}`}
                      accessibilityState={{ disabled: busy, busy }} disabled={busy}
                      onPress={() => { if (!busyRef.current) { void hapticStrongSelection(); void startChatGame(gameType); } }}
                      style={{ minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4, paddingHorizontal: 6, opacity: busy ? 0.45 : 1, borderRadius: 16 }}>
                      <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colorScheme === 'light' ? '#E7E7EC' : '#414145', flexShrink: 0 }}>
                        <Text style={{ fontSize: 22, lineHeight: 29 }}>{gameType === 'tic-tac-toe' ? '❌' : gameType === 'connect-four' ? '🔴' : gameType === 'rock-paper-scissors' ? '✊' : gameType === 'dice' ? '🎲' : gameType === 'number-guess' ? '🔢' : '🃏'}</Text>
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={2} style={{ color: colorScheme === 'light' ? '#151518' : '#FAFAFA', fontSize: 15, lineHeight: 20, fontWeight: '700' }}>{CHAT_GAME_LABELS[gameType]}</Text>
                        <Text numberOfLines={2} style={{ color: colorScheme === 'light' ? '#616167' : '#B6B6BC', fontSize: 12, lineHeight: 15 }}>{CHAT_GAME_HINTS[gameType]}</Text>
                      </View>
                    </FeedbackPressable>
                  ))}
                  <Text style={{ color: colorScheme === 'light' ? '#616167' : '#B6B6BC', fontSize: 12, lineHeight: 16, paddingHorizontal: 6 }}>Invite opens in chat. First player to accept joins the game</Text>
                </View>
              )}
            </ScrollView>
          </Animated.View>
        </View>
      )}
      {!!toastText && (
        <View style={{ position: 'absolute', alignSelf: 'center', bottom: Platform.OS === 'ios' && keyboardOpen ? keyboardHeight + 84 : 130, zIndex: 45, elevation: 12, flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: dm.system, borderColor: 'transparent', borderWidth: 0, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9, maxWidth: '92%' }}>
          <Text numberOfLines={2} style={{ color: dm.systemText, fontWeight: '800', fontSize: 13, textAlign: 'center', flexShrink: 1 }}>{toastText}</Text>
          {!!toastAction && (
            <FeedbackPressable accessibilityLabel={toastAction.label} onPress={() => { const action = toastAction; setToastText(''); setToastAction(null); action.onPress(); }} hitSlop={8}>
              <Text style={{ color: dm.accent, fontWeight: '900', fontSize: 13 }}>{toastAction.label}</Text>
            </FeedbackPressable>
          )}
        </View>
      )}
      <SheetModal visible={!!albumDraft} onClose={() => setAlbumDraft(null)}>
        {!!albumDraft && (
          <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.line , paddingBottom: Math.max(28, insets.bottom + 16) }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.sheetTitle, { color: colors.text }]}>Send album</Text>
                <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: 2 }}>{albumDraft.photos.length} / {ROOM_ALBUM_MAX_PHOTOS} selected · Max 30 · Original quality</Text>
              </View>
              <FeedbackPressable accessibilityLabel="Close album" onPress={() => setAlbumDraft(null)} style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colors.cardInner, alignItems: 'center', justifyContent: 'center' }}>
                <X size={20} color={colors.text} />
              </FeedbackPressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 2 }}>
              {albumDraft.photos.map((photo, index) => (
                <View key={`${photo.uri}-${index}`} style={{ width: 86, height: 104, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.cardInner }}>
                  <FastImage uri={photo.displayUri ?? photo.uri} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                  <View style={{ position: 'absolute', left: 6, top: 6, minWidth: 24, height: 24, borderRadius: 12, backgroundColor: dm.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}>
                    <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '900' }}>{index + 1}</Text>
                  </View>
                  <FeedbackPressable
                    accessibilityLabel={`Remove photo ${index + 1}`} hitSlop={9} disabled={albumDraftSending}
                    onPress={() => { if (albumSendingRef.current.has(albumDraft.id) || albumDraftRef.current?.id !== albumDraft.id) return; void hapticButtonPress(); setAlbumDraft(current => current?.id === albumDraft.id ? { ...current, photos: current.photos.filter((_item, itemIndex) => itemIndex !== index) } : current); }}
                    style={{ position: 'absolute', right: 5, top: 5, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.72)', alignItems: 'center', justifyContent: 'center' }}
                  >
                    <X size={15} color="#FFFFFF" strokeWidth={2.6} />
                  </FeedbackPressable>
                </View>
              ))}
              {albumDraft.photos.length < ROOM_ALBUM_MAX_PHOTOS && (
                <FeedbackPressable accessibilityLabel="Add more photos" disabled={albumDraftSending} onPress={() => void addMoreAlbumPhotos()} style={{ width: 86, height: 104, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: dm.accent, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                  <Plus size={26} color={dm.accent} />
                  <Text style={{ color: dm.accent, fontSize: 12, fontWeight: '900' }}>Add more</Text>
                </FeedbackPressable>
              )}
            </ScrollView>
            <TextInput
              accessibilityLabel="Album caption"
              value={albumDraft.caption}
              editable={!albumDraftSending}
              onChangeText={caption => { if (albumSendingRef.current.has(albumDraft.id)) return; setAlbumDraft(current => current?.id === albumDraft.id ? { ...current, caption } : current); }}
              placeholder="Add a caption"
              placeholderTextColor={colors.muted}
              maxLength={2000}
              style={[styles.input, { color: colors.text, borderColor: colors.line, backgroundColor: colors.cardInner }]}
            />
            <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 16 }}>Chat preview is sharp and loads fast. Tap any photo for the original.</Text>
            <FeedbackPressable
              accessibilityLabel={albumDraft.photos.length === 1 ? 'Send photo' : `Send ${albumDraft.photos.length} photos`}
              disabled={albumDraft.photos.length < 1 || busy || albumDraftSending}
              onPress={() => void sendAlbumDraft()}
              style={[styles.primaryButton, { backgroundColor: dm.accent, opacity: albumDraft.photos.length < 1 || busy || albumDraftSending ? 0.5 : 1 }]}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '900' }}>{albumDraftSending ? 'Sending…' : albumDraft.photos.length === 1 ? 'Send photo' : `Send ${albumDraft.photos.length} photos`}</Text>
            </FeedbackPressable>
          </View>
        )}
      </SheetModal>
      <ReactionBurstOverlay burstEvent={reactionBurst} onBurstDone={clearReactionBurst} />
      <MessageActionOverlay
        message={actionFor && !actionFor.deleted ? actionFor : null}
        own={actionFor?.userId === me}
        pinned={!!actionFor && pinnedIds.includes(actionFor.id)}
        onClose={() => setActionFor(null)}
        onDismiss={finishVideoSaveHandoff}
        onReact={(emoji, options) => handleReaction(actionFor, emoji, Boolean(options?.burst), () => setActionFor(null))}
        onCancelSending={() => { if (actionFor) cancelQueuedSending(actionFor); }}
        onReply={() => {
          const latest = actionFor ? latestLiveMessage(actionFor.id) : null;
          if (latest && !latest.queued) {
            const captured = captureAccount();
            const roomId = activeRoomRef.current;
            const token = openRoomTokenRef.current;
            setReplyTo(latest);
            setEditing(null);
            if (replyFocusTimerRef.current) clearTimeout(replyFocusTimerRef.current);
            const timer = setTimeout(() => {
              if (replyFocusTimerRef.current !== timer) return;
              replyFocusTimerRef.current = null;
              if (isCapturedAccountCurrent(captured) && activeRoomRef.current === roomId
                && openRoomTokenRef.current === token && replyTargetRef.current?.id === latest.id
                && screenFocusedRef.current && !chatCoveredRef.current && AppState.currentState === 'active') composerRef.current?.focus();
            }, 60);
            replyFocusTimerRef.current = timer;
          }
          setActionFor(null);
        }}
        onSaveVideo={() => { const latest = actionFor ? latestLiveMessage(actionFor.id) : null; if (latest) handoffSaveVideo(latest); else showToast('This video is no longer available.'); }}
        onSavePhoto={() => { const latest = actionFor ? latestLiveMessage(actionFor.id) : null; if (latest) runImageAction(latest, 'save'); }}
        onSharePhoto={() => { const latest = actionFor ? latestLiveMessage(actionFor.id) : null; if (latest) runImageAction(latest, 'share'); }}
        onCopyPhoto={() => { const latest = actionFor ? latestLiveMessage(actionFor.id) : null; if (latest) runImageAction(latest, 'copy'); }}
        onOpenLink={url => { setActionFor(null); void Linking.openURL(url).catch(() => showToast('Link could not be opened.')); }}
        onCopyLink={url => { setActionFor(null); void copyClipboardText(url).then(ok => showToast(ok ? 'Link copied' : 'Link could not be copied.')); }}
        onShareLink={url => { setActionFor(null); void Share.share({ message: url, url }).catch(() => undefined); }}
        onPin={() => {
          if (pinPendingRef.current > 0) { showToast('Wait for the current pin to finish.'); return; }
          const target = actionFor;
          if (!target || target.deleted || !latestLiveMessage(target.id)) return;
          const captured = captureAccount();
          const roomId = activeRoom.id;
          const seq = pinSeqRef.current + 1;
          pinSeqRef.current = seq;
          const pinRevision = ++pinSnapshotRevisionRef.current;
          const openToken = openRoomTokenRef.current;
          const previousPinned = pinnedIds;
          const previousPinCycle = pinCycle;
          const pinning = !previousPinned.includes(target.id);
          const optimisticPinned = pinning
            ? [...previousPinned.filter(id => id !== target.id), target.id]
            : previousPinned.filter(id => id !== target.id);
          setPinnedIds(optimisticPinned);
          setPinCycle(Math.max(0, optimisticPinned.length - 1));
          setActionFor(null);
          pinPendingRef.current += 1;
          void pinRoomMessage(roomId, target.id, pinning)
            .then(result => {
              if (!isCapturedAccountCurrent(captured) || pinSeqRef.current !== seq || activeRoomRef.current !== roomId || openRoomTokenRef.current !== openToken) return;
              if (pinSnapshotRevisionRef.current === pinRevision) {
                setPinnedIds(result.pinnedMessageIds);
                setPinCycle(Math.max(0, result.pinnedMessageIds.length - 1));
              }
              showToast(pinning ? 'Message pinned' : 'Pin removed');
              void refreshRooms().catch(() => undefined);
            })
            .catch(e => {
              if (!isCapturedAccountCurrent(captured) || pinSeqRef.current !== seq || activeRoomRef.current !== roomId || openRoomTokenRef.current !== openToken) return;
              if (pinSnapshotRevisionRef.current === pinRevision) {
                setPinnedIds(current => stringArraysEqual(current, optimisticPinned) ? previousPinned : current);
                setPinCycle(previousPinCycle);
              }
              setError(e instanceof Error ? e.message : 'Pin could not be updated.');
            })
            .finally(() => { settlePinOperation(captured); });
        }}
        onDeleteForMe={() => {
          const target = actionFor;
          if (!target || target.userId === me || target.deleted || !latestLiveMessage(target.id)) return;
          const captured = captureAccount();
          const roomId = activeRoom.id;
          setActionFor(null);
          runDeleteGuarded(`delete:${roomId}:${target.id}`, async () => {
            const visibility = roomRemovalTracker.beginVisibility(roomId, target.id, 'hidden');
            let album;
            try { album = await deleteRoomMessageForMe(roomId, target.id); }
            catch (error) { visibility.finish(); throw error; }
            const currentVisibility = visibility.finish();
            if (!isCapturedAccountCurrent(captured)) return;
            if (!currentVisibility) {
              void refreshRooms().catch(() => undefined);
              return;
            }
            removeCachedRoomMedia(roomId, target);
            handleDeletedMessage(roomId, target.id, target);
            const removed = removedUnreadInfo(roomId, target, target.id, 'hidden');
            applyRooms(
              applyHiddenToRooms(roomsRef.current, roomId, target.id, { me: meRef.current, message: target, ...removed }),
              undefined,
              { unread: 'local', captured },
            );
            // The user may have switched rooms while this ran. Only
            // touch the open chat if it is still this room.
            if (activeRoomRef.current === roomId) {
              setMessages(current => refreshAlbumCountsAfterRemoval(
                current,
                [target.id],
                album ? [album] : [target],
              ).filter(item => item.id !== target.id));
              pinSnapshotRevisionRef.current += 1;
              setPinnedIds(current => (current.includes(target.id)
                ? current.filter(id => id !== target.id)
                : current));
            }
            showToast('Deleted for you', {
              label: 'Undo delete for me',
              onPress: () => runDeleteGuarded(`undo:${roomId}:${target.id}`, async () => {
                if (!isCapturedAccountCurrent(captured)) return;
                const visibility = roomRemovalTracker.beginVisibility(roomId, target.id, 'visible');
                let restored;
                try { restored = await undoDeleteRoomMessageForMe(roomId, target.id); }
                catch (error) { visibility.finish(); throw error; }
                const currentVisibility = visibility.finish();
                if (!isCapturedAccountCurrent(captured)) return;
                if (!currentVisibility || !roomRemovalTracker.restore(roomId, target.id)) {
                  void refreshRooms().catch(() => undefined);
                  return;
                }
                searchDeletedIds(roomId)?.delete(target.id);
                if (captured.accountId) {
                  void clearRoomTombstones(captured.accountId, roomId, [target.id]);
                }
                // Undo can be tapped after switching rooms. Restore
                // on the server always, but never insert the message
                // into a different room's open chat.
                if (restored && activeRoomRef.current === roomId) {
                  setMessages(current => restoreRoomReplyQuotes(refreshAlbumCountsAfterRestore(insertMessageInOrder(current, restored), restored), restored));
                  if (pinPendingRef.current === 0) {
                    const pinPage = capturePinPage(roomId);
                    void roomMessages(roomId, undefined, undefined, 1).then(result => {
                      applyPinPage(pinPage, result.pinnedMessageIds ?? []);
                    }).catch(() => undefined);
                  }
                }
                void refreshRooms().catch(() => undefined);
              }),
            });
            void refreshRooms().catch(() => undefined);
          });
        }}
        onUnsend={() => {
          const target = actionFor;
          if (!target || target.userId !== me || target.deleted || !latestLiveMessage(target.id)) return;
          const captured = captureAccount();
          const roomId = activeRoom.id;
          setActionFor(null);
          runDeleteGuarded(`unsend:${roomId}:${target.id}`, async () => {
            const updated = await deleteRoomMessage(roomId, target.id);
            if (!isCapturedAccountCurrent(captured)) return;
            roomRemovalTracker.remove(roomId, target.id, 'deleted');
            removeCachedRoomMedia(roomId, target);
            handleDeletedMessage(roomId, target.id, target);
            if (activeRoomRef.current === roomId) {
              setMessages(current => refreshAlbumCountsAfterRemoval(current, [target.id], [updated])
                .map(item => item.id === updated.id ? updated : item));
            }
            showToast('Message unsent');
            void refreshRooms().catch(() => undefined);
          });
        }}
      />
      <Modal visible={!!pfpView} transparent animationType="fade" onRequestClose={() => setPfpView(null)}>
        <FeedbackPressable accessibilityLabel="Close profile photo" onPress={() => setPfpView(null)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.88)', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          {pfpView ? (
            <ProfileAvatar name={pfpView.name} userId={pfpView.userId} avatarRef={pfpView.avatarRef} localPhotoUri={pfpView.userId === me ? n.profile.profilePhotoDataUri : undefined} size={Math.min(windowWidth - 48, 340)} />
          ) : null}
          <Text style={{ color: '#FFFFFF', fontSize: 20, lineHeight: 26, fontWeight: '900', marginTop: 18 }}>{pfpView?.name}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 13, lineHeight: 18, marginTop: 4 }}>Tap anywhere to close</Text>
        </FeedbackPressable>
      </Modal>
      <RoomProfile
        visible={showMembers}
        room={activeRoom}
        title={roomDisplayTitle(activeRoom, me)}
        me={me}
        avatar={<RoomPeerAvatar room={activeRoom} me={me} size={104} />}
        onClose={() => { profileHandoffRef.current = null; setShowMembers(false); }}
        onDismiss={finishProfileHandoff}
        onSearch={() => handoffRoomProfile(() => setShowRoomSearch(true))}
        onMusic={() => handoffRoomProfile(() => setMusicExpanded(true))}
        onCustomize={() => handoffRoomProfile(openWallpaperPicker)}
        onViewAvatar={headerPeer ? () => handoffRoomProfile(viewHeaderPeer) : undefined}
        onCopyInvite={() => void copyInviteCode()}
        onOpenImage={(message, seed) => handoffRoomProfile(() => openSharedGallery(message, seed))}
        onNicknameSaved={(room, members) => {
          if (generationAccountRef.current !== accountId) return;
          const captured = captureAccount();
          const names = new Map(members.map(member => [member.userId, memberDisplayName(member)]));
          applyRooms(roomsRef.current.map(item => item.id === room.id ? mergeRoomSnapshotFields(item, { ...room, members }, ['members', 'memberCount']) : item), undefined, { captured });
          if (activeRoomRef.current === room.id) {
            // Nickname changes are metadata updates. Never replace a
            // message snapshot merely to refresh sender display names:
            // edits, deletes and reactions may land concurrently.
            setMessages(current => {
              let next: RoomMessage[] | null = null;
              current.forEach((item, index) => {
                const senderName = names.get(item.userId) ?? item.senderName;
                const replyName = item.replyTo?.userId ? names.get(item.replyTo.userId) : undefined;
                if (senderName === item.senderName && (!replyName || replyName === item.replyTo?.senderName)) return;
                next ??= [...current];
                next[index] = { ...item, senderName, replyTo: item.replyTo && replyName ? { ...item.replyTo, senderName: replyName } : item.replyTo };
              });
              return next ?? current;
            });
          }
        }}
        onToast={showToast}
        libraryRevision={libraryRevision}
        isMessageAvailable={messageId => !searchDeletedIds(activeRoom.id)?.has(messageId)
          && !librarySnapshotDeleted(messagesRef.current, messageId)}
      />
      {showWallpaper && <ChatWallpaperPicker
        visible={showWallpaper}
        ready={wallpaperPreferenceReady}
        dm={dm}
        selection={wallpaperSelection}
        currentThemeId={sharedWallpaper?.kind === 'preset' ? sharedWallpaper.id : undefined}
        currentPhoto={wallpaperPhotoUri}
        currentIsPhoto={sharedWallpaper?.kind === 'photo'}
        previewTitle={roomDisplayTitle(activeRoom, me)}
        previewAvatar={wallpaperSelection ? <RoomPeerAvatar room={activeRoom} me={me} size={76} /> : null}
        preference={wallpaperDraftPreference}
        busy={wallpaperBusy}
        error={wallpaperError}
        fontSize={chatFontSize}
        onFontSize={saveChatFontSize}
        onSelect={selectWallpaperDraft}
        onPhoto={() => void pickWallpaperPhoto()}
        onPreference={next => setWallpaperDraftPreference(current => current.mode === next.mode && current.dimness === next.dimness && current.animation === next.animation ? current : next)}
        onConfirm={() => void applyWallpaperDraft()}
        onClose={() => { if (!wallpaperBusyRef.current) discardWallpaperDraft(); }}
      />}
      {showCamera && <ChatCamera
        key={cameraSession}
        visible={showCamera}
        initialCaption={draftRef.current.trim()}
        roomName={activeRoom?.name ?? 'room'}
        onClose={() => { cameraContextRef.current = null; setShowCamera(false); }}
        onPhoto={sendCameraPhoto}
        onVideo={sendCameraVideo}
        onText={sendCameraText}
        colors={{ accent: colors.coral, onAccent: colors.onAccent, surface: colors.card, text: colors.text }}
      />}
      <RoomVideoModal
        roomId={activeRoom.id}
        message={fullVideo?.message ?? null}
        autoSave={!!fullVideo?.autoSave}
        onClose={() => setFullVideo(null)}
        onSaved={() => showToast('Saved to Gallery')}
      />
      <Modal visible={!!fullImage} animationType="fade" presentationStyle="fullScreen" onRequestClose={closeFullImage}>
        <KeyboardAvoidingView behavior={chatKeyboardBehavior(Platform.OS)} style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={[styles.fullImageWrap, { backgroundColor: fullImage?.gallery ? '#000000' : colors.bg }]}>
          <View key={renderedFullImageRequest} collapsable={false} accessible accessibilityRole="button"
            accessibilityLabel="Full screen photo"
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderTerminationRequest={() => false}
            onTouchStart={event => fullImageGestures.start(renderedFullImageRequest, event)}
            onTouchMove={event => fullImageGestures.move(renderedFullImageRequest, event)}
            onTouchEnd={event => fullImageGestures.end(renderedFullImageRequest, event)}
            onTouchCancel={() => fullImageGestures.cancel(renderedFullImageRequest)}
            onResponderTerminate={() => fullImageGestures.cancel(renderedFullImageRequest)}
            accessibilityHint="Tap to hide or show controls. Double tap to zoom. Pinch to zoom. Swipe for the next photo"
            onAccessibilityTap={handleFullImageTap}
            onLayout={event => {
              const { width, height } = event.nativeEvent.layout;
              if (fullImageRequestRef.current !== renderedFullImageRequest || width <= 0 || height <= 0) return;
              const previous = fullImageViewportRef.current ?? fullImageWindowRef.current;
              fullImageViewportRef.current = { width, height };
              if (previous.width !== width || previous.height !== height) fullImageGestures.resize(renderedFullImageRequest);
            }}
            style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, overflow: 'hidden', backgroundColor: colors.bg }}
          >
            {!!fullImage && (
              <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, transform: [{ translateX: fullImageTranslateX }, { translateY: fullImageTranslateY }, { scale: fullImageScale }] }}>
                {!!fullImage.thumbUri && fullImage.thumbUri !== fullImage.uri && !fullImage.originalLoaded && (
                  <Image
                    key={`thumb-${fullImage.message.id}`}
                    source={{ uri: fullImage.thumbUri }}
                    style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
                    resizeMode="contain"
                    fadeDuration={0}
                    onError={() => setFullImage(current => current?.message.id === fullImage.message.id ? { ...current, thumbUri: null } : current)}
                  />
                )}
                {!!fullImage.previewUri && fullImage.previewUri !== fullImage.uri && !fullImage.originalLoaded && (
                  <Image
                    key={`preview-${fullImage.message.id}`}
                    source={{ uri: fullImage.previewUri }}
                    style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
                    resizeMode="contain"
                    fadeDuration={0}
                    onError={() => setFullImage(current => current?.message.id === fullImage.message.id ? { ...current, previewUri: null } : current)}
                  />
                )}
                {!!fullImage.uri && (fullImage.status === 'loading' || fullImage.status === 'ready') && (
                  <Animated.Image
                    key={`${fullImage.message.id}-${fullImage.attempt}-${fullImage.uri}`}
                    source={{ uri: fullImage.uri }}
                    style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, opacity: fullImageOriginalOpacity }}
                    resizeMode="contain"
                    fadeDuration={0}
                    onLoad={() => handleFullImageLoad(fullImage.message.id, fullImage.uri!, fullImage.attempt, renderedFullImageRequest)}
                    onError={() => handleFullImageError(fullImage.message.id, fullImage.uri!, fullImage.attempt, renderedFullImageRequest)}
                  />
                )}
              </Animated.View>
            )}
            {!!fullImage && fullImage.status === 'loading' && !fullImage.thumbUri && !fullImage.previewUri && !fullImage.originalLoaded && (
              <View pointerEvents="none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 24 }}>
                <ActivityIndicator color={colors.text} />
                <Text style={{ color: colors.text, fontWeight: '700', textAlign: 'center', includeFontPadding: true }}>Loading photo</Text>
              </View>
            )}
            {!!fullImage && fullImage.status === 'unsupported' && (
              <View pointerEvents="none" style={{ position: 'absolute', left: 24, right: 24, top: '42%', borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', backgroundColor: 'rgba(18,18,24,0.48)', paddingHorizontal: 20, paddingVertical: 18 }}>
                <Text style={{ color: '#FFFFFF', fontWeight: '800', textAlign: 'center', lineHeight: 21, includeFontPadding: true }}>This photo preview could not load. Use the download button to get the original file.</Text>
              </View>
            )}
          </View>

          {!!fullImage && !!fullImageDiagnostics && (
            <View pointerEvents="none" style={{ position: 'absolute', alignSelf: 'center', top: insets.top + 62, backgroundColor: 'rgba(0,0,0,0.82)', borderRadius: 8, padding: 8 }}>
              <Text style={{ color: '#FFFFFF', fontSize: 12, fontVariant: ['tabular-nums'] }}>
                {`Touch ${fullImageDiagnostics.touches}/${fullImageDiagnostics.peakTouches} · Start ${fullImageDiagnostics.starts} · Move ${fullImageDiagnostics.moves} · Pinch ${fullImageDiagnostics.pinches}\nWrite ${fullImageDiagnostics.writes} · Cancel ${fullImageDiagnostics.cancels} · Zoom ${fullImageDiagnostics.scale.toFixed(2)}\nPan ${Math.round(fullImageDiagnostics.x)}, ${Math.round(fullImageDiagnostics.y)}`}
              </Text>
            </View>
          )}

          {!!fullImage && fullImage.status === 'failed' && (
            <View style={{ position: 'absolute', left: 24, right: 24, bottom: insets.bottom + 76, alignItems: 'center', gap: 10, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', backgroundColor: 'rgba(18,18,24,0.58)', paddingHorizontal: 18, paddingVertical: 14 }}>
              <Text style={{ color: '#FFFFFF', fontWeight: '800', textAlign: 'center', includeFontPadding: true }}>Photo preview could not load.</Text>
              <FeedbackPressable accessibilityLabel="Retry photo" onPress={retryFullImage} style={{ minHeight: 42, borderRadius: 999, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 }}>
                <Text style={{ color: '#FFFFFF', fontWeight: '900', includeFontPadding: true }}>Retry</Text>
              </FeedbackPressable>
            </View>
          )}

          {!!fullImage && (
            <Animated.View
              pointerEvents={fullImageControlsVisible ? 'box-none' : 'none'}
              accessibilityElementsHidden={!fullImageControlsVisible}
              importantForAccessibility={fullImageControlsVisible ? 'auto' : 'no-hide-descendants'}
              style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, opacity: fullImageControlsOpacity }}
            >
              <FeedbackPressable
                accessibilityLabel="Close full screen photo"
                onPress={closeFullImage}
                style={{ position: 'absolute', left: 16, top: insets.top + 12, width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', backgroundColor: 'rgba(18,18,26,0.56)', alignItems: 'center', justifyContent: 'center', shadowColor: '#000000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.22, shadowRadius: 8, elevation: Platform.OS === 'android' ? 0 : 5 }}
              >
                <X size={22} color="#FFFFFF" strokeWidth={2.4} />
              </FeedbackPressable>
              <FeedbackPressable
                accessibilityLabel="Photo count"
                accessibilityHint="Long press to toggle touch diagnostics"
                onLongPress={() => { const enabled = fullImageDiagnostics === null; fullImageGestures.setDiagnostics(enabled); if (!enabled) setFullImageDiagnostics(null); }}
                style={{ position: 'absolute', alignSelf: 'center', top: insets.top + 15, minWidth: 92, height: 38, borderRadius: 19, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', backgroundColor: 'rgba(18,18,26,0.56)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, shadowColor: '#000000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.22, shadowRadius: 8, elevation: Platform.OS === 'android' ? 0 : 5 }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 16, lineHeight: 20, fontWeight: '900', fontVariant: ['tabular-nums'], textShadowColor: 'rgba(0,0,0,0.45)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3, includeFontPadding: true }}>
                  {fullImage.gallery ? sharedGalleryCount(fullImageIndex, fullImage.album?.length ?? 1, fullImage.gallery.hasMore, fullImage.gallery.total) : fullImage.album?.length ? `${Math.max(1, fullImageIndex + 1)} of ${fullImage.album.length}` : '1 of 1'}
                </Text>
              </FeedbackPressable>
              <FeedbackPressable
                accessibilityLabel="Save photo to Gallery"
                disabled={fullImageSaveState === 'saving'}
                onPress={saveFullImage}
                style={{ position: 'absolute', right: 16, top: insets.top + 12, width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', backgroundColor: 'rgba(18,18,26,0.56)', alignItems: 'center', justifyContent: 'center', opacity: fullImageSaveState === 'saving' ? 0.65 : 1, shadowColor: '#000000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.22, shadowRadius: 8, elevation: Platform.OS === 'android' ? 0 : 5 }}
              >
                <Download size={22} color="#FFFFFF" strokeWidth={2.4} />
              </FeedbackPressable>
              {fullImageCanPrev && (
                <FeedbackPressable
                  accessibilityLabel="Previous photo" hitSlop={12}
                  onPress={() => { void hapticButtonPress(); navigateFullImage(-1); }}
                  style={{ position: 'absolute', left: 14, top: '50%', marginTop: -24, width: 48, height: 48, borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', backgroundColor: 'rgba(18,18,26,0.56)', alignItems: 'center', justifyContent: 'center', shadowColor: '#000000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.22, shadowRadius: 8, elevation: Platform.OS === 'android' ? 0 : 5 }}
                >
                  {!fullImage.gallery && <GuardedBlurView intensity={55} tint="dark" fallbackColor="rgba(18,18,24,0.42)" />}
                  <ChevronLeft size={27} color="#FFFFFF" strokeWidth={2.6} />
                </FeedbackPressable>
              )}
              {(fullImageCanNext || fullImage.gallery?.hasMore) && (
                <FeedbackPressable
                  accessibilityLabel={fullImage.gallery?.error ? "Retry loading more photos" : "Next photo"} hitSlop={12}
                  onPress={() => { void hapticButtonPress(); navigateFullImage(1); }}
                  style={{ position: 'absolute', right: 14, top: '50%', marginTop: -24, width: 48, height: 48, borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', backgroundColor: 'rgba(18,18,26,0.56)', alignItems: 'center', justifyContent: 'center', shadowColor: '#000000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.22, shadowRadius: 8, elevation: Platform.OS === 'android' ? 0 : 5 }}
                >
                  {!fullImage.gallery && <GuardedBlurView intensity={55} tint="dark" fallbackColor="rgba(18,18,24,0.42)" />}
                  {fullImage.gallery?.loading && !fullImageCanNext ? <ActivityIndicator color="#FFFFFF" /> : <ChevronRight size={27} color="#FFFFFF" strokeWidth={2.6} />}
                </FeedbackPressable>
              )}
              {fullImage.gallery?.error && (
                <View pointerEvents="none" style={{ position: 'absolute', alignSelf: 'center', top: insets.top + 62, backgroundColor: 'rgba(18,18,26,0.72)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 }}>
                  <Text style={{ color: '#FFFFFF', fontSize: 12 }}>Could not load more photos. Tap next to retry.</Text>
                </View>
              )}
              {!!(fullImageReplyError || (fullImage.gallery && galleryJumpError)) && (
                <View pointerEvents="none" style={{ position: 'absolute', left: 18, right: 18, bottom: keyboardOpen ? 74 : Math.max(76, insets.bottom + 70), alignItems: 'center' }}>
                  <Text accessibilityRole="alert" style={{ color: '#FFFFFF', textAlign: 'center', backgroundColor: 'rgba(18,18,24,0.88)', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8 }}>{fullImageReplyError || galleryJumpError}</Text>
                </View>
              )}
              <Animated.View style={{ position: 'absolute', left: 12, right: 12, bottom: keyboardOpen ? 12 : Math.max(14, insets.bottom + 8), flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
                <View style={{ flex: 1, minWidth: 0, minHeight: 54, borderRadius: 27, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', backgroundColor: 'rgba(18,18,24,0.62)', flexDirection: 'row', alignItems: 'flex-end', paddingLeft: fullImage.gallery ? 12 : 16, paddingRight: 5, paddingVertical: 5, shadowColor: '#000000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.22, shadowRadius: 8, elevation: 5 }}>
                <TextInput
                  value={fullImageReply}
                  onChangeText={value => { if (composerRoomCurrent() && fullImageRequestRef.current === renderedFullImageRequest) { setFullImageReply(value); setFullImageReplySent(false); setFullImageReplyError(''); } }}
                  onFocus={() => setFullImageControls(true)}
                  placeholder={fullImageReplySent ? (fullImage.gallery ? 'Reply sent' : 'Reply sent. Write another reply') : fullImage.gallery ? 'Reply to photo' : 'Reply to this photo'}
                  placeholderTextColor="rgba(255,255,255,0.72)"
                  multiline
                  maxLength={2000}
                  returnKeyType="send"
                  blurOnSubmit
                  onSubmitEditing={sendFullImageReply}
                  accessibilityLabel="Reply to this photo"
                  style={{ flex: 1, minWidth: 0, maxHeight: 104, color: '#FFFFFF', fontSize: 16, lineHeight: 21, paddingTop: 9, paddingBottom: 9, paddingRight: 8, includeFontPadding: true }}
                />
                <FeedbackPressable
                  accessibilityLabel="Send photo reply"
                  disabled={!fullImageReply.trim() || fullImageReplySending || !!fullImage.message.queued}
                  onPress={sendFullImageReply}
                  style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: fullImageReply.trim() ? dm.accent : 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center', opacity: fullImageReplySending ? 0.65 : 1 }}
                >
                  {fullImageReplySending ? <ActivityIndicator color="#FFFFFF" /> : fullImageReplySent && !fullImageReply.trim() ? <Check size={21} color="#FFFFFF" strokeWidth={3} /> : <Send size={20} color="#FFFFFF" strokeWidth={2.5} />}
                </FeedbackPressable>
                </View>
                {!!fullImage.gallery && (
                  <FeedbackPressable accessibilityLabel="Go to chat" accessibilityRole="button" accessibilityState={{ busy: galleryJumpBusy, disabled: galleryJumpBusy }} disabled={galleryJumpBusy} onPress={() => void goToFullImageChat()}
                    style={{ minHeight: 54, borderRadius: 27, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', backgroundColor: 'rgba(18,18,24,0.62)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 13, opacity: galleryJumpBusy ? 0.72 : 1 }}>
                    {galleryJumpBusy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <MessageSquare size={20} color="#FFFFFF" strokeWidth={2} />}
                    <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '600' }}>Go to chat</Text>
                  </FeedbackPressable>
                )}
              </Animated.View>
            </Animated.View>
          )}

          {!!fullImage && fullImageSaveState === 'saving' && (
            <View style={{ position: 'absolute', left: 52, right: 52, bottom: insets.bottom + 84, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', backgroundColor: 'rgba(18,18,24,0.48)', paddingHorizontal: 16, paddingVertical: 14, gap: 10 }}>
              <Text style={{ color: '#FFFFFF', fontSize: 15, lineHeight: 20, fontWeight: '900', textAlign: 'center', fontVariant: ['tabular-nums'], includeFontPadding: true }}>
                Saving · {Math.round(fullImageSaveProgress.fraction * 100)}%
              </Text>
              <View style={{ height: 8, borderRadius: 999, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.28)' }}>
                <View style={{ width: `${Math.round(fullImageSaveProgress.fraction * 100)}%`, height: '100%', borderRadius: 999, backgroundColor: '#FFFFFF' }} />
              </View>
            </View>
          )}

          {!!fullImage && fullImageSaveState === 'saved' && (
            <View pointerEvents="none" style={{ position: 'absolute', left: 52, right: 52, bottom: insets.bottom + 84, minHeight: 50, borderRadius: 25, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', backgroundColor: 'rgba(18,18,24,0.48)', paddingHorizontal: 18, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 }}>
              <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: '#2ECC71', alignItems: 'center', justifyContent: 'center' }}>
                <Check size={16} color="#FFFFFF" strokeWidth={3} />
              </View>
              <Text style={{ color: '#FFFFFF', fontSize: 15, lineHeight: 20, fontWeight: '900', includeFontPadding: true }}>Saved to Gallery</Text>
            </View>
          )}

          {!!fullImage && fullImageSaveState === 'permission' && (
            <View style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 84, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', backgroundColor: 'rgba(18,18,24,0.72)', padding: 18, alignItems: 'center', gap: 12 }}>
              <Text style={{ color: '#FFFFFF', fontSize: 19, lineHeight: 24, fontWeight: '900', textAlign: 'center', includeFontPadding: true }}>Gallery permission is off</Text>
              <View style={{ alignSelf: 'stretch', flexDirection: 'row', gap: 10 }}>
                <FeedbackPressable
                  accessibilityLabel="Dismiss gallery permission message"
                  onPress={() => { void hapticStrongSelection(); setFullImageSaveState('idle'); }}
                  style={{ flex: 1, minHeight: 48, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 16, lineHeight: 21, fontWeight: '800', includeFontPadding: true }}>Not now</Text>
                </FeedbackPressable>
                <FeedbackPressable
                  accessibilityLabel="Open Settings"
                  onPress={() => { void hapticStrongSelection(); void Linking.openSettings(); }}
                  style={{ flex: 1, minHeight: 48, borderRadius: 16, backgroundColor: '#FFA637', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 }}
                >
                  <Text style={{ color: '#2D1E05', fontSize: 16, lineHeight: 21, fontWeight: '900', includeFontPadding: true }}>Open Settings</Text>
                </FeedbackPressable>
              </View>
            </View>
          )}

          {!!fullImage && fullImageSaveState === 'error' && (
            <View style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 84, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', backgroundColor: 'rgba(18,18,24,0.72)', padding: 18, gap: 12 }}>
              <Text style={{ color: '#FFFFFF', fontSize: 16, lineHeight: 22, fontWeight: '800', textAlign: 'center', includeFontPadding: true }}>{fullImageSaveError}</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <FeedbackPressable
                  accessibilityLabel="Dismiss photo save error"
                  onPress={() => { void hapticStrongSelection(); setFullImageSaveState('idle'); }}
                  style={{ flex: 1, minHeight: 48, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 16, lineHeight: 21, fontWeight: '800', includeFontPadding: true }}>Not now</Text>
                </FeedbackPressable>
                <FeedbackPressable
                  accessibilityLabel="Try saving photo again"
                  onPress={saveFullImage}
                  style={{ flex: 1, minHeight: 48, borderRadius: 16, backgroundColor: '#FFA637', alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text style={{ color: '#2D1E05', fontSize: 16, lineHeight: 21, fontWeight: '900', includeFontPadding: true }}>Try again</Text>
                </FeedbackPressable>
              </View>
            </View>
          )}
        </View>
        </KeyboardAvoidingView>
      </Modal>
      </View>
    </RoomKeyboardFrame>
    </ChatTransition>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 28 },
  emptyCard: { marginHorizontal: 22, marginTop: 54, alignItems: 'center', gap: 12, padding: 28, borderRadius: 28, borderWidth: 1.5, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.2, shadowRadius: 16, elevation: 6 },
  emptyIcon: { width: 76, height: 76, borderRadius: 38, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  bigTitle: { fontSize: 32, fontWeight: '700', letterSpacing: -0.9 },
  listHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8 },
  headerButton: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center', borderRadius: 17, borderWidth: StyleSheet.hairlineWidth, borderColor: 'transparent' },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 14, marginBottom: 10, paddingHorizontal: 15, paddingVertical: 10, borderRadius: 14, borderWidth: 0 },
  error: { marginHorizontal: 18, marginVertical: 6, fontSize: 13 },
  roomRow: { flexDirection: 'row', alignItems: 'center', gap: 13, marginHorizontal: 8, marginVertical: 2, paddingHorizontal: 12, paddingVertical: 13, borderRadius: 0, borderWidth: 0 },
  roomAvatar: { width: 56, height: 56, borderRadius: 28, borderWidth: 0, alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
  onlineDot: { position: 'absolute', right: 1, bottom: 2, width: 13, height: 13, borderRadius: 7, borderWidth: 2 },
  unreadBadge: { minWidth: 21, height: 21, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  modalWrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 0, borderBottomWidth: 0, maxHeight: '92%', paddingHorizontal: 18, paddingTop: 24, gap: 14, paddingBottom: 28 },
  sheetTitle: { fontSize: 21, fontWeight: '900', letterSpacing: -0.3 },
  input: { borderWidth: 1.5, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, fontSize: 16 },
  primaryButton: { borderRadius: 999, paddingVertical: 15, alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.22, shadowRadius: 9, elevation: 5 },
  ghostButton: { alignItems: 'center', paddingVertical: 8 },
  roomHeader: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 40, elevation: 12, flexDirection: 'row', alignItems: 'center', paddingBottom: 8, borderBottomWidth: 0, backgroundColor: 'transparent' },
  floatingGlass: { borderWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.22, shadowRadius: 10, elevation: Platform.OS === 'android' ? 0 : 7 },
  floatingNamePill: { flex: 1, minWidth: 0, maxWidth: 340, borderRadius: 999, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 6 },
  iconButton: { width: 34, height: 40, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  composerIcon: { width: 44, height: 44 },
  headerCircle: { flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.22, shadowRadius: 10, elevation: Platform.OS === 'android' ? 0 : 7 },
  dayChip: { alignSelf: 'center', paddingHorizontal: 5, marginVertical: 9 },
  dayLabel: { fontSize: 12, lineHeight: 16, fontWeight: '500', textAlign: 'center' },
  wallpaperDatePill: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  loadOlder: { alignSelf: 'center', borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, marginBottom: 10 },
  bubbleRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginVertical: 4 },
  bubbleRowOwn: { justifyContent: 'flex-end' },
  bubbleRowOther: { justifyContent: 'flex-start' },
  bubbleTail: { position: 'absolute', bottom: 0, width: 0, height: 0, borderTopWidth: 9, borderTopColor: 'transparent', borderRightWidth: 9, borderRightColor: 'transparent' },
  bubbleTailOwn: { right: -5, transform: [{ scaleX: -1 }] },
  bubbleTailOther: { left: -5 },
  bubble: { maxWidth: '100%', minWidth: 0, flexShrink: 1, borderRadius: 19, paddingHorizontal: 12, paddingVertical: 7 },
  quote: { flexDirection: 'row', gap: 8, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 6 },
  reactionChip: { minHeight: 24, minWidth: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 3, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8 },
  imageBox: { width: 236, maxWidth: '100%', aspectRatio: 1, borderRadius: 22, backgroundColor: '#111111' },
  voicePlay: { width: 34, height: 34, borderRadius: 17, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  speedChip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 3, minWidth: 36, alignItems: 'center', flexShrink: 0 },
  replyBar: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 10, marginBottom: 6, borderWidth: 0, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  replyCard: { flexDirection: 'row', alignItems: 'center', gap: 10, height: REPLY_CARD_HEIGHT, marginHorizontal: 12, marginBottom: 8, borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 10, overflow: 'hidden', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.18, shadowRadius: 12, elevation: 5 },
  replyAccentBar: { width: 4, alignSelf: 'stretch', borderRadius: 4 },
  replyThumb: { width: 46, height: 46, borderRadius: 12, overflow: 'hidden', flexShrink: 0 },
  replyClose: { width: 28, height: 28, borderRadius: 14, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  emojiRow: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: 10, marginBottom: 6, borderWidth: 0, borderRadius: 22, padding: 8 },
  emojiButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, marginHorizontal: 12, marginBottom: 118, borderRadius: 999, paddingHorizontal: 3, paddingVertical: 2 },
  roundButton: { width: 42, height: 42, borderRadius: 21, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  attachRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 13, minWidth: 0, overflow: 'hidden' },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  headerIcon: { width: 40, height: 40, borderRadius: 20, flexShrink: 0, borderWidth: 0, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  pinnedBanner: { position: 'absolute', left: 12, right: 12, zIndex: 35, elevation: 8, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 38, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14 },
  systemChip: { alignSelf: 'center', borderWidth: 1, borderColor: 'transparent', borderRadius: 999, paddingHorizontal: 13, paddingVertical: 6, marginVertical: 6, maxWidth: '88%' },
  fullImageWrap: { flex: 1, overflow: 'hidden' },
});
