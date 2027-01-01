import { useStableAnimatedValue } from './useStableAnimatedValue';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, Platform, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import Reanimated, {
  cancelAnimation,
  Easing as ReanimatedEasing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import AlertCircle from 'lucide-react-native/icons/alert-circle';
import Check from 'lucide-react-native/icons/check';
import Sparkles from 'lucide-react-native/icons/sparkles';
import X from 'lucide-react-native/icons/x';
import { router } from 'expo-router';
import {
  AI_STATUS_INTERVAL_MS,
  aiStatusAt,
  backgroundAiJobs,
  findDuplicateAiJob,
  foregroundAiJob,
  type AiJobIdentity,
  type AiJobMacroPreview,
  type AiJobSnapshot,
} from '../shared/aiProcessing';
import { useAppTheme } from '../src/theme/ThemeContext';
import PhaseOneAnimation from './PhaseOneAnimation';
import { FeedbackPressable } from './Motion';
import { useMotionAppState } from './motionEnvironment';
import { hapticButtonPress, hapticDelete, hapticGoalCelebration, hapticTabSelect } from '../src/utils/haptics';

export interface AiJobOptions<T> {
  key: string;
  title: string;
  detail?: string;
  statuses?: string[];
  readyLabel?: string;
  showAfterMs?: number;
  resultRoute?: string;
  stayOnScreen?: boolean;
  ownerKey?: string;
  macroPreview?: (result: T) => AiJobMacroPreview;
  task: (signal: AbortSignal, reportIdentity: (identity: AiJobIdentity) => void) => Promise<T>;
  onResult: (result: T) => void | Promise<void>;
  onError?: (error: Error) => void;
  onCancel?: () => void;
  // A caller may transfer ownership of a disposable local file when
  // a job is accepted. If it is cancelled before task() starts,
  // task()'s own finally never runs. Clean that resource without
  // invoking UI callbacks from a stale account.
  onSkippedTask?: () => void | Promise<void>;
}

interface AiProcessingContextValue {
  startAiJob: <T>(options: AiJobOptions<T>) => boolean;
  isAiJobActive: (key: string) => boolean;
  setAiCoachChatOpen: (open: boolean) => void;
  dropAiJobsExceptOwner: (ownerKey: string) => void;
}

interface InternalJob extends AiJobSnapshot {
  ownerKey?: string;
  controller: AbortController;
  result?: unknown;
  onResult: (result: never) => void | Promise<void>;
  onError?: (error: Error) => void;
  onCancel?: () => void;
  cancelled: boolean;
  consumed: boolean;
  errorReported: boolean;
  resultRoute?: string;
  macroPreviewFor?: (result: never) => AiJobMacroPreview;
  showTimer?: ReturnType<typeof setTimeout>;
}

const AiProcessingContext = createContext<AiProcessingContextValue>({
  startAiJob: () => false,
  isAiJobActive: () => false,
  setAiCoachChatOpen: () => undefined,
  dropAiJobsExceptOwner: () => undefined,
});

export function useAiProcessing(): AiProcessingContextValue {
  return useContext(AiProcessingContext);
}

const AnimatedPath = Reanimated.createAnimatedComponent(Path);

// The 72 directions and their harmonics do not change as the blob moves.
function makeBlobBasis() {
  return Array.from({ length: 72 }, (_, index) => {
    const a = (index / 72) * Math.PI * 2;
    return {
      x: Math.cos(a), y: Math.sin(a),
      s3: Math.sin(3 * a), c3: Math.cos(3 * a),
      s5: Math.sin(5 * a), c5: Math.cos(5 * a),
      s2: Math.sin(2 * a), c2: Math.cos(2 * a),
    };
  });
}

function blobPath(phase: number, scale: number, basis: ReturnType<typeof makeBlobBasis>): string {
  'worklet';
  const points: { x: number; y: number }[] = [];
  const count = basis.length;
  const s = Math.sin(phase), c = Math.cos(phase);
  const s5 = Math.sin(phase * 1.35), c5 = Math.cos(phase * 1.35);
  const s2 = Math.sin(phase * 0.72), c2 = Math.cos(phase * 0.72);
  for (let index = 0; index < count; index += 1) {
    const v = basis[index]!;
    const radius = scale * (
      82
      + (v.s3 * c + v.c3 * s) * 10
      + (v.s5 * c5 - v.c5 * s5) * 5.5
      + (v.c2 * c2 - v.s2 * s2) * 7
    );
    points.push({ x: 120 + v.x * radius, y: 120 + v.y * radius * 0.94 });
  }
  const first = points[0]!;
  const last = points[count - 1]!;
  let path = `M ${((first.x + last.x) / 2).toFixed(2)} ${((first.y + last.y) / 2).toFixed(2)}`;
  for (let index = 0; index < count; index += 1) {
    const point = points[index]!;
    const next = points[(index + 1) % count]!;
    path += ` Q ${point.x.toFixed(2)} ${point.y.toFixed(2)} ${((point.x + next.x) / 2).toFixed(2)} ${((point.y + next.y) / 2).toFixed(2)}`;
  }
  return `${path} Z`;
}

function AiBlob({ size, status }: { size: number; status: AiJobSnapshot['status'] }) {
  const danger = status === 'error';
  const { colors, isDark } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const appActive = useMotionAppState() === 'active';
  const phase = useSharedValue(0.8);
  const basis = useMemo(makeBlobBasis, []);

  useEffect(() => {
    if (reducedMotion || !appActive || status !== 'processing') {
      cancelAnimation(phase);
      if (reducedMotion) phase.value = 0.8;
      return;
    }
    phase.value = withRepeat(
      withTiming(Math.PI * 2 + 0.8, { duration: 5200, easing: ReanimatedEasing.linear }),
      -1,
      false,
    );
    return () => cancelAnimation(phase);
  }, [appActive, phase, reducedMotion, status]);

  const outer = useAnimatedProps(() => ({ d: blobPath(phase.value, 1.08, basis) }));
  const middle = useAnimatedProps(() => ({ d: blobPath(phase.value + 0.55, 1.02, basis) }));
  const main = useAnimatedProps(() => ({ d: blobPath(phase.value + 1.05, 0.97, basis) }));
  const inner = useAnimatedProps(() => ({ d: blobPath(phase.value + 1.65, 0.9, basis) }));

  return (
    <View
      accessibilityLabel={danger ? 'AI processing stopped' : status === 'ready' ? 'AI result ready' : 'AI is processing'}
      accessibilityRole={status === 'processing' ? 'progressbar' : 'image'}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      <Svg width={size} height={size} viewBox="0 0 240 240">
        <Defs>
          <LinearGradient id="oakawolAiBlob" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={danger ? colors.danger : '#F97316'} />
            <Stop offset="0.48" stopColor={danger ? colors.coral : '#FACC15'} />
            <Stop offset="1" stopColor={danger ? colors.yellow : '#FB923C'} />
          </LinearGradient>
        </Defs>
        <AnimatedPath animatedProps={outer} fill="none" stroke={danger ? colors.danger : '#F97316'} strokeWidth={11} opacity={0.16} />
        <AnimatedPath animatedProps={middle} fill="none" stroke={danger ? colors.coral : '#FACC15'} strokeWidth={7} opacity={0.24} />
        <AnimatedPath animatedProps={main} fill={isDark ? '#171006' : '#2A1A08'} fillOpacity={0.96} stroke="url(#oakawolAiBlob)" strokeWidth={3.4} />
        <AnimatedPath animatedProps={inner} fill="none" stroke={danger ? colors.danger : '#FDE68A'} strokeWidth={1.4} opacity={0.55} />
      </Svg>
      {danger && (
        <View pointerEvents="none" style={{ position: 'absolute' }}>
          <AlertCircle color={colors.danger} size={34} strokeWidth={2.2} />
        </View>
      )}
    </View>
  );
}

/**
 * The status clock lives in this small text component only. The sheet and
 * the morphing blob no longer rerender every status tick.
 */
function AiStatusText({ job, compact }: { job: AiJobSnapshot; compact: boolean }) {
  const { colors } = useAppTheme();
  const appActive = useMotionAppState() === 'active';
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (job.status !== 'processing' || !appActive || job.statuses.length < 2) return undefined;
    let timer: ReturnType<typeof setTimeout>;
    let live = true;
    const sync = () => {
      if (!live) return;
      const time = Date.now();
      setNow(time);
      // Align to the job, not the time the sheet happened to open/resume.
      const elapsed = time - job.createdAt;
      const delay = elapsed < 0 ? AI_STATUS_INTERVAL_MS : AI_STATUS_INTERVAL_MS - elapsed % AI_STATUS_INTERVAL_MS;
      timer = setTimeout(sync, delay);
    };
    sync();
    return () => { live = false; clearTimeout(timer); };
  }, [appActive, job.createdAt, job.status, job.statuses.length]);
  const status = job.status === 'error'
    ? 'AI could not finish this one.'
    : job.status === 'ready'
      ? job.macroPreview ? 'Macros are ready. Check them, then continue.' : job.readyLabel
      : aiStatusAt(job.statuses, now - job.createdAt);
  return (
    <Text
      maxFontSizeMultiplier={1.25}
      style={{ color: colors.text, fontSize: compact ? 16 : 18, lineHeight: compact ? 22 : 25, fontWeight: '800', textAlign: 'center', includeFontPadding: true }}
    >
      {status}
    </Text>
  );
}

function AiSheet({
  job,
  onBackground,
  onCancel,
  onClose,
  onContinue,
}: {
  job: AiJobSnapshot;
  onBackground: () => void;
  onCancel: () => void;
  onClose: () => void;
  onContinue: () => void;
}) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const entrance = useStableAnimatedValue(0);
  const compact = width < 360;
  const blobSize = Math.min(compact ? 196 : 228, Math.max(168, height * 0.3));
  // A ready result may have no macro preview (e.g. a barcode result).
  // Error sheets must always close, even if their result originally had macros.
  const canContinue = job.status === 'ready';

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (job.status !== 'processing') onClose();
      else if (job.stayOnScreen) onCancel();
      else onBackground();
      return true;
    });
    return () => sub.remove();
  }, [job.status, job.stayOnScreen, onBackground, onCancel, onClose]);

  useEffect(() => {
    entrance.setValue(0);
    Animated.timing(entrance, {
      toValue: 1,
      duration: reducedMotion ? 120 : 360,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [entrance, job.id, reducedMotion]);

  const translateY = entrance.interpolate({ inputRange: [0, 1], outputRange: [reducedMotion ? 0 : 42, 0] });

  return (
    <View
      accessibilityViewIsModal
      style={{
        position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 940, elevation: 940,
        backgroundColor: colors.bg,
        justifyContent: 'flex-end', alignItems: 'center',
        paddingHorizontal: compact ? 8 : 14,
        paddingTop: insets.top + 12,
        paddingBottom: Math.max(10, insets.bottom + 8),
      }}
    >
      <Animated.View
        style={{
          width: '100%', maxWidth: 540, maxHeight: '100%',
          opacity: entrance,
          transform: [{ translateY }],
          backgroundColor: colors.card,
          borderColor: colors.line,
          borderWidth: 1.5,
          borderRadius: 34,
          paddingHorizontal: compact ? 18 : 26,
          paddingTop: 18,
          paddingBottom: compact ? 18 : 24,
          gap: compact ? 10 : 14,
          alignItems: 'center',
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 18 },
          shadowOpacity: 0,
          shadowRadius: 0,
          elevation: 0,
        }}
      >
        <View style={{ width: '100%', minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text maxFontSizeMultiplier={1.2} style={{ color: colors.text, fontSize: width < 400 ? 19 : 22, lineHeight: width < 400 ? 25 : 29, fontWeight: '900', includeFontPadding: true }}>
              {job.title}
            </Text>
            {!!job.detail && (
              <Text numberOfLines={2} maxFontSizeMultiplier={1.25} style={{ color: colors.muted, fontSize: 12.5, lineHeight: 18, fontWeight: '600', includeFontPadding: true }}>
                {job.detail}
              </Text>
            )}
          </View>
          <FeedbackPressable
            accessibilityRole="button"
            accessibilityLabel={job.status === 'processing' ? 'Cancel AI processing' : 'Close AI result'}
            onPress={job.status === 'processing' ? onCancel : onClose}
            style={({ pressed }) => ({
              width: 42, height: 42, borderRadius: 999, flexShrink: 0,
              alignItems: 'center', justifyContent: 'center',
              backgroundColor: colors.cardInner, borderColor: colors.line, borderWidth: 1,
              opacity: pressed ? 0.72 : 1,
            })}
          >
            <X color={colors.text} size={21} strokeWidth={2.5} />
          </FeedbackPressable>
        </View>

        <AiBlob size={job.identity || job.macroPreview ? Math.min(blobSize, 124) : blobSize} status={job.status} />

        {!!(job.macroPreview || (job.identity && job.status !== 'error')) && (
          <View accessibilityLiveRegion="polite" style={{ width: '100%', gap: 8, borderColor: colors.coral, borderWidth: 1.5, borderRadius: 22, padding: 16, backgroundColor: colors.cardInner }}>
            <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, fontSize: 20, lineHeight: 26, fontWeight: '900', includeFontPadding: true }}>
              {job.macroPreview?.foodName ?? job.identity?.foodName}
            </Text>
            {!!(job.macroPreview?.description ?? job.identity?.description) && (
              <Text maxFontSizeMultiplier={1.3} style={{ color: colors.muted, fontSize: 14, lineHeight: 20, fontWeight: '600', includeFontPadding: true }}>
                {job.macroPreview?.description ?? job.identity?.description}
              </Text>
            )}
            {!!job.macroPreview?.serving && (
              <Text maxFontSizeMultiplier={1.25} style={{ color: colors.muted, fontSize: 13, lineHeight: 18, fontWeight: '700', includeFontPadding: true }}>{job.macroPreview.serving}</Text>
            )}
            {job.macroPreview ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {([
                  [`${Math.round(job.macroPreview.calories)}`, 'Calories'],
                  [`${job.macroPreview.protein} g`, 'Protein'],
                  [`${job.macroPreview.carbs} g`, 'Carbs'],
                  [`${job.macroPreview.fat} g`, 'Fat'],
                  ...(job.macroPreview.fiber !== undefined ? [[`${job.macroPreview.fiber} g`, 'Fiber']] : []),
                  ...(job.macroPreview.sugar !== undefined ? [[`${job.macroPreview.sugar} g`, 'Sugar']] : []),
                ] as [string, string][]).map(([value, label]) => (
                  <View key={label} style={{ flexGrow: 1, flexBasis: '30%', minWidth: 82, alignItems: 'center', gap: 2, borderRadius: 16, paddingVertical: 10, backgroundColor: colors.card }}>
                    <Text maxFontSizeMultiplier={1.2} style={{ color: colors.text, fontSize: 17, lineHeight: 22, fontWeight: '900', includeFontPadding: true }}>{value}</Text>
                    <Text maxFontSizeMultiplier={1.2} style={{ color: colors.muted, fontSize: 11, lineHeight: 15, fontWeight: '700', includeFontPadding: true }}>{label}</Text>
                  </View>
                ))}
              </View>
            ) : job.status === 'processing' ? (
              <Text maxFontSizeMultiplier={1.25} style={{ color: colors.coral, fontSize: 13, lineHeight: 18, fontWeight: '800', includeFontPadding: true }}>Loading the exact macros in the background.</Text>
            ) : null}
          </View>
        )}

        <View accessibilityLiveRegion="polite" style={{ width: '100%', alignItems: 'center', gap: 6, paddingHorizontal: 4 }}>
          <AiStatusText job={job} compact={compact} />
          {job.status === 'error' && !!job.error && (
            <Text maxFontSizeMultiplier={1.3} style={{ color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center', includeFontPadding: true }}>
              {job.error}
            </Text>
          )}
          {job.status === 'processing' && !job.stayOnScreen && (
            <Text maxFontSizeMultiplier={1.3} style={{ color: colors.muted, fontSize: 12.5, lineHeight: 18, textAlign: 'center', includeFontPadding: true }}>
              Send it to the background and a pill will appear when the result is ready.
            </Text>
          )}
        </View>

        {job.status === 'processing' ? (
          <View style={{ width: '100%', gap: 8 }}>
            {!job.stayOnScreen && <FeedbackPressable
              accessibilityRole="button"
              accessibilityLabel="Process in Background"
              onPress={onBackground}
              style={({ pressed }) => ({
                minHeight: 56, borderRadius: 999, alignItems: 'center', justifyContent: 'center',
                paddingHorizontal: 20, backgroundColor: colors.coral,
                opacity: pressed ? 0.82 : 1,
              })}
            >
              <Text maxFontSizeMultiplier={1.2} style={{ color: colors.onAccent, fontSize: 16, lineHeight: 22, fontWeight: '900', textAlign: 'center', includeFontPadding: true }}>
                Process in Background
              </Text>
            </FeedbackPressable>}
            <FeedbackPressable
              accessibilityRole="button"
              accessibilityLabel="Cancel processing"
              onPress={onCancel}
              style={({ pressed }) => ({
                minHeight: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center',
                paddingHorizontal: 18, opacity: pressed ? 0.65 : 1,
              })}
            >
              <Text maxFontSizeMultiplier={1.2} style={{ color: colors.muted, fontSize: 14, lineHeight: 20, fontWeight: '800', includeFontPadding: true }}>
                Cancel
              </Text>
            </FeedbackPressable>
          </View>
        ) : (
          <FeedbackPressable
            accessibilityRole="button"
            accessibilityLabel={canContinue ? 'Continue to confirm' : 'Close'}
            onPress={canContinue ? onContinue : onClose}
            style={({ pressed }) => ({
              width: '100%', minHeight: 54, borderRadius: 999, alignItems: 'center', justifyContent: 'center',
              paddingHorizontal: 20, backgroundColor: colors.coral, opacity: pressed ? 0.82 : 1,
            })}
          >
            <Text maxFontSizeMultiplier={1.2} style={{ color: colors.onAccent, fontSize: 16, lineHeight: 22, fontWeight: '900', includeFontPadding: true }}>
              {canContinue ? 'Continue to confirm' : 'Close'}
            </Text>
          </FeedbackPressable>
        )}
      </Animated.View>
    </View>
  );
}

function AiPill({ job, onPress }: { job: AiJobSnapshot; onPress: () => void }) {
  const { colors, isDark } = useAppTheme();
  const ready = job.status === 'ready';
  const error = job.status === 'error';
  const label = ready ? job.readyLabel : error ? 'AI could not finish. Tap to see.' : `${job.title}. AI is working. Tap to open.`;
  return (
    <FeedbackPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 52, maxWidth: 430, alignSelf: 'center',
        flexDirection: 'row', alignItems: 'center', gap: 10,
        paddingLeft: 9, paddingRight: 16, paddingVertical: 8,
        borderRadius: 999,
        backgroundColor: colors.card,
        borderColor: ready ? colors.green : error ? colors.danger : colors.line,
        borderWidth: 1.5,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0,
        shadowRadius: 0,
        elevation: 0,
        opacity: pressed ? 0.82 : 1,
      })}
    >
      <View style={{
        width: 36, height: 36, borderRadius: 999, flexShrink: 0,
        alignItems: 'center', justifyContent: 'center',
        backgroundColor: ready ? colors.green : error ? colors.danger : colors.cardInner,
        borderColor: colors.line, borderWidth: 1,
      }}>
        {ready
          ? <PhaseOneAnimation kind="mealCheck" size={32} active loop={false} fallback={<Check color={colors.onAccent} size={19} strokeWidth={3} />} />
          : error
            ? <AlertCircle color="#FFFFFF" size={19} strokeWidth={2.5} />
            : <Sparkles color={colors.coral} size={18} strokeWidth={2.4} />}
      </View>
      <View style={{ flexShrink: 1, minWidth: 0 }}>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: colors.text, fontSize: 13.5, lineHeight: 18, fontWeight: '900', includeFontPadding: true }}>
          {ready ? job.readyLabel : error ? 'AI could not finish' : job.title}
        </Text>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: colors.muted, fontSize: 11.5, lineHeight: 16, fontWeight: '700', includeFontPadding: true }}>
          {ready ? 'Tap to open the result' : error ? 'Tap to see why' : 'Running in the background'}
        </Text>
      </View>
    </FeedbackPressable>
  );
}

export function AiProcessingProvider({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const jobsRef = useRef(new Map<string, InternalJob>());
  const [jobs, setJobs] = useState<AiJobSnapshot[]>([]);
  const [aiCoachChatOpenCount, setAiCoachChatOpenCount] = useState(0);
  const aiCoachChatOpenRef = useRef(false);
  aiCoachChatOpenRef.current = aiCoachChatOpenCount > 0;
  const aiJobOwnerRef = useRef<string | null>(null);
  const aiJobOwnerGenerationRef = useRef(0);

  const setAiCoachChatOpen = useCallback((open: boolean) => {
    setAiCoachChatOpenCount(current => Math.max(0, current + (open ? 1 : -1)));
  }, []);

  const sync = useCallback(() => {
    setJobs([...jobsRef.current.values()].map(job => ({
      id: job.id,
      key: job.key,
      title: job.title,
      detail: job.detail,
      statuses: job.statuses,
      readyLabel: job.readyLabel,
      status: job.status,
      foreground: job.foreground,
      error: job.error,
      identity: job.identity,
      macroPreview: job.macroPreview,
      stayOnScreen: job.stayOnScreen,
      ownerKey: job.ownerKey,
      createdAt: job.createdAt,
    })));
  }, []);

  const removeJob = useCallback((id: string) => {
    const job = jobsRef.current.get(id);
    if (job?.showTimer) clearTimeout(job.showTimer);
    jobsRef.current.delete(id);
    sync();
  }, [sync]);

  const dropAiJobsExceptOwner = useCallback((ownerKey: string) => {
    if (aiJobOwnerRef.current !== ownerKey) aiJobOwnerGenerationRef.current += 1;
    aiJobOwnerRef.current = ownerKey;
    let changed = false;
    jobsRef.current.forEach(job => {
      if (job.ownerKey === undefined || job.ownerKey === ownerKey) return;
      changed = true;
      if (job.showTimer) clearTimeout(job.showTimer);
      job.cancelled = true;
      job.controller.abort();
      jobsRef.current.delete(job.id);
    });
    if (changed) sync();
  }, [sync]);

  const deliverResult = useCallback((job: InternalJob, fromPill = false) => {
    if (job.ownerKey !== undefined && aiJobOwnerRef.current !== null && job.ownerKey !== aiJobOwnerRef.current) {
      removeJob(job.id);
      return;
    }
    if (job.cancelled || job.consumed) return;
    job.consumed = true;
    const result = job.result;
    removeJob(job.id);
    if (fromPill && job.resultRoute) {
      try { router.navigate(job.resultRoute as never); } catch { /* Result still opens in place. */ }
    }
    const ownerGeneration = aiJobOwnerGenerationRef.current;
    // Invoking inside the async callback captures synchronous throws too.
    // A result failure after account switch or provider teardown is stale.
    void (async () => job.onResult(result as never))().catch(error => {
      if (ownerGeneration !== aiJobOwnerGenerationRef.current) return;
      const message = error instanceof Error ? error.message : 'The result could not be opened. Please try again.';
      const failed: InternalJob = {
        ...job,
        id: `${job.id}-open-error`,
        status: 'error',
        // A delayed failed result must not replace a newer foreground job.
        foreground: ![...jobsRef.current.values()].some(item => item.foreground),
        error: message,
        identity: undefined,
        macroPreview: undefined,
        result: undefined,
        controller: new AbortController(),
        cancelled: false,
        consumed: false,
        errorReported: true,
      };
      jobsRef.current.set(failed.id, failed);
      sync();
    });
  }, [removeJob, sync]);

  const openJob = useCallback((id: string) => {
    const job = jobsRef.current.get(id);
    if (!job) return;
    void hapticTabSelect();
    if (job.status === 'ready') {
      deliverResult(job, true);
      return;
    }
    if (job.showTimer) clearTimeout(job.showTimer);
    jobsRef.current.forEach(item => { item.foreground = item.id === id; });
    sync();
  }, [deliverResult, sync]);

  const startAiJob = useCallback(<T,>(options: AiJobOptions<T>): boolean => {
    if (options.ownerKey !== undefined && aiJobOwnerRef.current !== null && options.ownerKey !== aiJobOwnerRef.current) return false;
    const duplicateSnapshot = findDuplicateAiJob([...jobsRef.current.values()], options.key, options.ownerKey);
    if (duplicateSnapshot && duplicateSnapshot.status !== 'error') {
      openJob(duplicateSnapshot.id);
      return false;
    } else if (duplicateSnapshot) removeJob(duplicateSnapshot.id);

    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
    const job: InternalJob = {
      id,
      key: options.key,
      title: options.title,
      detail: options.detail,
      statuses: options.statuses?.length ? options.statuses : ['Hang tight. Loading the macros.'],
      readyLabel: options.readyLabel ?? 'Your AI result is ready',
      status: 'processing',
      foreground: !options.showAfterMs,
      createdAt: Date.now(),
      controller: new AbortController(),
      onResult: options.onResult as InternalJob['onResult'],
      onError: options.onError,
      onCancel: options.onCancel,
      cancelled: false,
      consumed: false,
      errorReported: false,
      resultRoute: options.resultRoute,
      stayOnScreen: options.stayOnScreen,
      ownerKey: options.ownerKey,
      macroPreviewFor: options.macroPreview as InternalJob['macroPreviewFor'],
    };

    if (job.foreground) {
      jobsRef.current.forEach(item => { item.foreground = false; });
    }
    jobsRef.current.set(id, job);
    sync();

    if (options.showAfterMs) {
      job.showTimer = setTimeout(() => {
        const current = jobsRef.current.get(id);
        if (!current || current.cancelled || current.status !== 'processing') return;
        // This automatic reveal must never displace a sheet the user is
        // already using. The delayed job remains reachable from its pill.
        for (const item of jobsRef.current.values()) if (item.foreground) return;
        current.foreground = true;
        sync();
        void hapticTabSelect();
      }, options.showAfterMs);
    }

    void Promise.resolve()
      .then<T | void>(() => {
        // Unmount/account cleanup can run before this queued microtask.
        // Do not even start file reads or native work for an abandoned job.
        if (job.controller.signal.aborted) {
          try { return Promise.resolve(options.onSkippedTask?.()).catch(() => undefined); }
          catch { return; /* best effort */ }
        }
        return options.task(job.controller.signal, identity => {
          const current = jobsRef.current.get(id);
          if (!current || current.cancelled || current.consumed || current.status !== 'processing') return;
          current.identity = identity;
          sync();
        });
      })
      .then(result => {
        const current = jobsRef.current.get(id);
        if (!current || current.cancelled || current.consumed) return;
        current.result = result;
        current.status = 'ready';
        if (current.stayOnScreen && current.macroPreviewFor) {
          try { current.macroPreview = current.macroPreviewFor(result as never); } catch { /* Result still opens normally. */ }
        }
        if (current.showTimer) clearTimeout(current.showTimer);
        void hapticGoalCelebration();
        const deliverInsideChat = aiCoachChatOpenRef.current && current.key.startsWith('ai-chat');
        if (deliverInsideChat || (current.foreground && !aiCoachChatOpenRef.current && !(current.stayOnScreen && current.macroPreview))) deliverResult(current);
        else sync();
      })
      .catch(error => {
        const current = jobsRef.current.get(id);
        if (!current || current.cancelled || current.consumed) return;
        const failure = error instanceof Error ? error : new Error('AI processing could not be completed. Please try again.');
        current.status = 'error';
        current.error = failure.message;
        if (current.showTimer) clearTimeout(current.showTimer);
        // A delayed sheet that never appeared should not suddenly block the
        // screen on error. Its pill carries the failure instead.
        if (options.showAfterMs && !current.foreground) current.foreground = false;
        sync();
        if (!current.errorReported) {
          current.errorReported = true;
          try { current.onError?.(failure); } catch { /* Sheet still shows the error. */ }
        }
      });
    return true;
  }, [deliverResult, openJob, removeJob, sync]);

  const isAiJobActive = useCallback((key: string) => (
    [...jobsRef.current.values()].some(job => job.key === key && job.status === 'processing')
  ), []);

  const backgroundJob = useCallback((id: string) => {
    const job = jobsRef.current.get(id);
    if (!job) return;
    void hapticButtonPress();
    job.foreground = false;
    sync();
  }, [sync]);

  const cancelJob = useCallback((id: string) => {
    const job = jobsRef.current.get(id);
    if (!job) return;
    void hapticDelete();
    job.cancelled = true;
    job.controller.abort();
    removeJob(id);
    try { job.onCancel?.(); } catch { /* Cancellation is already complete. */ }
  }, [removeJob]);

  const closeJob = useCallback((id: string) => {
    const job = jobsRef.current.get(id);
    if (!job) return;
    // Dismissing an undelivered successful result is cancellation, not
    // consumption. The caller may need to restore its hidden draft (e.g.
    // replacing a packet photo). An error already notified onError.
    if (job.status === 'ready') cancelJob(id);
    else removeJob(id);
  }, [cancelJob, removeJob]);

  useEffect(() => () => {
    aiJobOwnerGenerationRef.current += 1;
    jobsRef.current.forEach(job => {
      if (job.showTimer) clearTimeout(job.showTimer);
      job.cancelled = true;
      job.controller.abort();
    });
    jobsRef.current.clear();
  }, []);

  const value = useMemo(
    () => ({ startAiJob, isAiJobActive, setAiCoachChatOpen, dropAiJobsExceptOwner }),
    [dropAiJobsExceptOwner, isAiJobActive, setAiCoachChatOpen, startAiJob],
  );
  const aiCoachChatOpen = aiCoachChatOpenCount > 0;
  const foreground = foregroundAiJob(jobs, aiCoachChatOpen);
  const background = backgroundAiJobs(jobs, aiCoachChatOpen);

  return (
    <AiProcessingContext.Provider value={value}>
      {children}
      {!!background.length && (
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute', left: 14, right: 14,
            bottom: Math.max(176, insets.bottom + 164),
            zIndex: 930, elevation: 930,
            gap: 8, alignItems: 'center',
          }}
        >
          {background.slice(-3).map(job => (
            <AiPill key={job.id} job={job} onPress={() => openJob(job.id)} />
          ))}
        </View>
      )}
      {!!foreground && (
        <AiSheet
          job={foreground}
          onBackground={() => backgroundJob(foreground.id)}
          onCancel={() => cancelJob(foreground.id)}
          onClose={() => closeJob(foreground.id)}
          onContinue={() => openJob(foreground.id)}
        />
      )}
    </AiProcessingContext.Provider>
  );
}
