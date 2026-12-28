import { useStableAnimatedValue } from '../client/useStableAnimatedValue';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, KeyboardAvoidingView, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Check from 'lucide-react-native/icons/check';
import Flame from 'lucide-react-native/icons/flame';
import Heart from 'lucide-react-native/icons/heart';
import HeartPulse from 'lucide-react-native/icons/heart-pulse';
import Settings2 from 'lucide-react-native/icons/settings-2';
import Sprout from 'lucide-react-native/icons/sprout';
import TrendingUp from 'lucide-react-native/icons/trending-up';
import Unplug from 'lucide-react-native/icons/unplug';
import type { ActivityLevel, CalculationBasis, GenderOption, Profile } from '../shared/types';
import { bmrConstant, calorieFloor } from '../shared/gender';
import GenderOptions from '../client/GenderOptions';
import { calculateDailyTargets, calculateMinBurnToday, calculateTdee, fiberGoalG, normalizeActivity, stepsKcal, waterGoalMl } from '../shared/nutrition';
import { formatWaterMl, formatWeightKg } from '../shared/appSettingsLogic';
import { onboardingDraftKey, useNutritionPick } from '../src/store';
import { onboardingMode } from '../shared/journeyMode';
import { hapticGoalCelebration, hapticStrongSelection, hapticTabSelect } from '../src/utils/haptics';
import { useAppTheme } from '../src/theme/ThemeContext';
import { PaceSlider } from '../src/components/PaceSlider';
import { RoamingCompanion } from '../src/components/RoamingCompanion';
import { WheelPicker } from '../src/components/WheelPicker';
import { StepsSlider } from '../src/components/StepsSlider';
import { TdeeBreakdown } from '../src/components/TdeeBreakdown';
import PixelAvatar, { type PixelAvatarPose } from '../client/PixelAvatar';
import ThemeLogo from '../client/ThemeLogo';
import { COMPANION_SPRITE_ID } from '../shared/profilePhoto';
import type { CompanionFocus } from '../shared/companion';
import { effectivePacePlan, paceMax, paceMin, paceNeedsAcknowledgement } from '../shared/pace';
import { getHealthStatus, HEALTH_PROVIDER_NAME, openHealthConnectSettings, requestHealthAccess, setHealthEnabled } from '../src/services/healthKit';
import { Button, C, Card, Field, Page, s } from '../client/ui';
import { EnterMotion, FeedbackBanner, MotionPressable, FeedbackPressable } from '../client/Motion';
import { useForegroundMotionAllowed } from '../client/motionEnvironment';
import PhaseOneAnimation from '../client/PhaseOneAnimation';

const TITLES = ['What brings you here?', 'Set your cozy pace.', 'Tell me about you.', 'Steps & daily rhythm.', 'Your cozy starting plan!'];
const SUBTITLES = [
  'Start with your focus. You can change it as life changes.',
  'Choose a target and a pace that feels kind.',
  'Share the basics for your plan.',
  'Choose your daily rhythm and step goal.',
  'A flexible plan for your next chapter.',
];
const ACTIVITIES: readonly { value: ActivityLevel; title: string; description: string; steps: number; pose: PixelAvatarPose }[] = [
  { value: 1.2, title: 'Mostly sitting', description: 'Desk job or study at home. Little planned exercise.', steps: 4000, pose: 'sitting' },
  { value: 1.375, title: 'Lightly active', description: 'College days or light walks 1 to 3 days a week.', steps: 6000, pose: 'standing' },
  { value: 1.45, title: 'Moderately active', description: 'Field work or gym 3 to 5 days a week.', steps: 8000, pose: 'walking' },
  { value: 1.625, title: 'Very active', description: 'Hard gym or sport 6 to 7 days a week.', steps: 10000, pose: 'running' },
];
const KG_TO_LB = 2.20462;
const clampInt = (value: number, min: number, max: number, fallback: number) => Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
const preserveNumber = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
const preserveRate = (goal: Profile['goal'], value: unknown) => {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1) return value;
  return goal === 'gain' ? 0.3 : 0.5;
};

function Stamp({ active }: { active: boolean }) {
  const scale = useStableAnimatedValue(active ? 1 : 0);
  const allowMotion = useForegroundMotionAllowed();
  const wasActive = useRef(active);
  useEffect(() => {
    const entering = active && !wasActive.current;
    wasActive.current = active;
    if (!entering || !allowMotion) {
      scale.setValue(active ? 1 : 0);
      return;
    }
    const spring = Animated.spring(scale, { toValue: 1, damping: 8, stiffness: 300, mass: 0.7, useNativeDriver: true });
    spring.start();
    return () => spring.stop();
  }, [active, allowMotion, scale]);
  if (!active) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute', right: 10, top: 10, width: 34, height: 34, borderRadius: 17,
        backgroundColor: C.coral, borderWidth: 2.5, borderColor: C.onAccent,
        alignItems: 'center', justifyContent: 'center',
        shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.35, shadowRadius: 5, elevation: 6,
        transform: [{ rotate: '-10deg' }, { scale }],
      }}
    >
      <Check color={C.onAccent} size={19} strokeWidth={3.6} />
    </Animated.View>
  );
}

function UnitToggle({ options, value, onChange, colors }: {
  options: readonly string[];
  value: string;
  onChange: (value: string) => void;
  colors: { text: string; muted: string; cardInner: string; line: string; coral: string; onAccent: string };
}) {
  return (
    <View style={{ flexDirection: 'row', alignSelf: 'flex-end', borderRadius: 999, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.cardInner, padding: 3, gap: 3 }}>
      {options.map(option => {
        const active = option === value;
        return (
          <MotionPressable
            key={option}
            accessibilityRole="radio"
            accessibilityLabel={`Unit ${option}`}
            accessibilityState={{ checked: active }}
            onPress={() => { void hapticStrongSelection(); onChange(option); }}
            style={{ paddingHorizontal: 13, paddingVertical: 6, borderRadius: 999, backgroundColor: active ? colors.coral : 'transparent' }}
          >
            <Text style={{ color: active ? colors.onAccent : colors.muted, fontSize: 12, lineHeight: 17, fontWeight: '900', includeFontPadding: true }}>{option}</Text>
          </MotionPressable>
        );
      })}
    </View>
  );
}

export default function OnboardingScreen() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const n = useNutritionPick(['appSettings', 'completeOnboarding', 'profile', 'ready', 'syncHealth', 'updateAppSettings', 'user']);
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { colors } = useAppTheme();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [goal, setGoal] = useState<Profile['goal']>('lose');
  const [targetKg, setTargetKg] = useState(64);
  const [targetUnit, setTargetUnit] = useState(n.appSettings.unitSystem === 'imperial' ? 'lb' : 'kg');
  const [rate, setRate] = useState(0.5);
  const [paceAcknowledged, setPaceAcknowledged] = useState(false);
  const [companionFocus, setCompanionFocus] = useState<CompanionFocus>('none');
  const [name, setName] = useState('');
  const [age, setAge] = useState(24);
  const [heightCm, setHeightCm] = useState(170);
  const [heightUnit, setHeightUnit] = useState(n.appSettings.unitSystem === 'imperial' ? 'ft/in' : 'cm');
  const [weightKg, setWeightKg] = useState(70);
  const [weightUnit, setWeightUnit] = useState(n.appSettings.unitSystem === 'imperial' ? 'lb' : 'kg');
  const [sex, setSex] = useState<GenderOption>('male');
  const [calculationBasis, setCalculationBasis] = useState<CalculationBasis | undefined>(undefined);
  const avatarId = COMPANION_SPRITE_ID;
  const [activity, setActivity] = useState<ActivityLevel>(1.45);
  const [dailySteps, setDailySteps] = useState(8000);
  const [activityHint, setActivityHint] = useState('');
  const [healthMessage, setHealthMessage] = useState('');
  const [healthBusy, setHealthBusy] = useState(false);
  const [healthConnected, setHealthConnected] = useState(false);
  const owner = n.user?.id ?? 'guest';
  // A -> B -> A is a fresh visit: an old native sheet or write must not
  // unlock, navigate, or change the current person's setup controls.
  const visit = useMemo(() => ({ owner, finishing: false, updatingHealth: false, healthIntent: 0 }), [owner]);
  const currentVisit = useRef(visit);
  currentVisit.current = visit;
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const healthSyncedForRef = useRef<string | null>(null);
  // New journey mode belongs to the owner who opened it. An account
  // switch during setup falls back to review, so the next person can
  // never reset a journey they did not ask to restart.
  const requestedMode = onboardingMode(params.mode);
  const [modeOwner, setModeOwner] = useState<string | null>(null);
  useEffect(() => {
    if (n.ready && modeOwner === null) setModeOwner(owner);
  }, [modeOwner, n.ready, owner]);
  const mode = requestedMode === 'new' && modeOwner === owner ? 'new' : 'review';
  const initialized = useRef<string | null>(null);
  const draftLoadedFor = useRef<string | null>(null);
  const inFlightDraftLoadFor = useRef<string | null>(null);
  const draftLoadTokenRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const draftKey = onboardingDraftKey(owner);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingDraft = useRef<{
    key: string;
    data: {
      step: number; goal: Profile['goal']; targetKg: number; targetUnit: string; rate: number;
      paceAcknowledged: boolean; name: string; age: number; heightCm: number; heightUnit: string;
      weightKg: number; weightUnit: string; sex: GenderOption; calculationBasis: CalculationBasis | undefined;
      activity: ActivityLevel; dailySteps: number;
    };
  } | null>(null);
  const draftStep = useRef<number | null>(null);
  const flushDraft = useCallback(() => {
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = null;
    const pending = pendingDraft.current;
    pendingDraft.current = null;
    if (pending) void AsyncStorage.setItem(pending.key, JSON.stringify(pending.data)).catch(() => undefined);
  }, []);
  const cancelDraft = useCallback(() => {
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = null;
    pendingDraft.current = null;
  }, []);
  useEffect(() => () => flushDraft(), [flushDraft]);
  const lastScrollActivityAt = useRef(Date.now());

  useEffect(() => {
    if (!n.ready || initialized.current === owner) return;
    initialized.current = owner;
    draftLoadTokenRef.current += 1;
    inFlightDraftLoadFor.current = null;
    draftLoadedFor.current = null;
    // Reset every field first: switching account mid-onboarding must never
    // carry the previous person's name, body details or pace across.
    const imperial = n.appSettings.unitSystem === 'imperial';
    setStep(0);
    setError('');
    setBusy(false);
    setGoal('lose');
    setTargetKg(64);
    setTargetUnit(imperial ? 'lb' : 'kg');
    setRate(0.5);
    setPaceAcknowledged(false);
    setCompanionFocus('none');
    setName('');
    setAge(24);
    setHeightCm(170);
    setHeightUnit(imperial ? 'ft/in' : 'cm');
    setWeightKg(70);
    setWeightUnit(imperial ? 'lb' : 'kg');
    setSex('male');
    setCalculationBasis(undefined);
    setActivity(1.45);
    setDailySteps(8000);
    setActivityHint('');
    setHealthMessage('');
    setHealthBusy(false);
    setHealthConnected(false);
    if (n.profile.onboardingCompleted) {
      inFlightDraftLoadFor.current = null;
      const p = n.profile;
      const savedGoal = ['lose', 'maintain', 'gain'].includes(p.goal) ? p.goal : 'lose';
      setGoal(savedGoal);
      setTargetKg(preserveNumber(p.targetWeight, 30, 400, 64));
      setRate(preserveRate(savedGoal, p.weeklyRateKg));
      setName(typeof p.displayName === 'string' ? p.displayName : '');
      setAge(preserveNumber(p.age, 18, 100, 24));
      setHeightCm(preserveNumber(p.height, 100, 250, 170));
      setWeightKg(preserveNumber(p.weight, 30, 400, 70));
      setSex(['male', 'female', 'transgender', 'attackHelicopter'].includes(p.sex) ? p.sex : 'male');
      setCalculationBasis(['male', 'female', 'average'].includes(p.calculationBasis ?? '') ? p.calculationBasis : undefined);
      const savedActivity = normalizeActivity(p.activity);
      setActivity([1.2, 1.375, 1.45, 1.625, 1.8].includes(savedActivity) ? savedActivity : 1.45);
      setDailySteps(preserveNumber(p.dailyStepsGoal ?? 8000, 0, 30000, 8000));
      void AsyncStorage.removeItem(draftKey).catch(() => undefined);
      return;
    }
    // Restore this account's unfinished draft so killing the app mid-setup
    // does not lose the answers. Drafts are scoped per account.
    if (inFlightDraftLoadFor.current === owner) return;
    inFlightDraftLoadFor.current = owner;
    const draftLoadToken = ++draftLoadTokenRef.current;
    void AsyncStorage.getItem(draftKey).then(raw => {
      if (!mountedRef.current || draftLoadToken !== draftLoadTokenRef.current || initialized.current !== owner || ownerRef.current !== owner) return;
      inFlightDraftLoadFor.current = null;
      draftLoadedFor.current = owner;
      if (!raw) return;
      try {
        const d = JSON.parse(raw) as Record<string, unknown>;
        const savedGoal = ['lose', 'maintain', 'gain'].includes(d.goal as string) ? d.goal as Profile['goal'] : 'lose';
        setGoal(savedGoal);
        setTargetKg(preserveNumber(d.targetKg, 30, 400, 64));
        setTargetUnit(d.targetUnit === 'lb' ? 'lb' : 'kg');
        setRate(preserveRate(savedGoal, d.rate));
        setPaceAcknowledged(d.paceAcknowledged === true);
        setName(typeof d.name === 'string' ? d.name.slice(0, 100) : '');
        setAge(preserveNumber(d.age, 18, 100, 24));
        setHeightCm(preserveNumber(d.heightCm, 100, 250, 170));
        setHeightUnit(d.heightUnit === 'ft/in' ? 'ft/in' : 'cm');
        setWeightKg(preserveNumber(d.weightKg, 30, 400, 70));
        setWeightUnit(d.weightUnit === 'lb' ? 'lb' : 'kg');
        setSex(['male', 'female', 'transgender', 'attackHelicopter'].includes(d.sex as string) ? d.sex as GenderOption : 'male');
        setCalculationBasis(['male', 'female', 'average'].includes(d.calculationBasis as string) ? d.calculationBasis as CalculationBasis : undefined);
        setActivity([1.2, 1.375, 1.45, 1.625, 1.8].includes(d.activity as number) ? d.activity as ActivityLevel : 1.45);
        setDailySteps(preserveNumber(d.dailySteps, 0, 30000, 8000));
        setStep(clampInt(d.step as number, 0, 4, 0));
      } catch { /* damaged draft: keep the fresh defaults */ }
    }).catch(() => {
      if (!mountedRef.current || draftLoadToken !== draftLoadTokenRef.current || initialized.current !== owner || ownerRef.current !== owner) return;
      inFlightDraftLoadFor.current = null;
      draftLoadedFor.current = owner;
    });
  // appSettings only seeds the unit defaults for a fresh form.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n.profile, n.ready, owner]);

  useEffect(() => {
    if (pendingDraft.current && pendingDraft.current.key !== draftKey) flushDraft();
    if (!n.ready || draftLoadedFor.current !== owner) return;
    if (n.profile.onboardingCompleted) { cancelDraft(); return; }
    pendingDraft.current = {
      key: draftKey,
      data: {
        step, goal, targetKg, targetUnit, rate, paceAcknowledged, name, age,
        heightCm, heightUnit, weightKg, weightUnit, sex, calculationBasis,
        activity, dailySteps,
      },
    };
    if (draftStep.current !== null && draftStep.current !== step) {
      draftStep.current = step;
      flushDraft();
      return;
    }
    draftStep.current = step;
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(flushDraft, 400);
  }, [activity, age, calculationBasis, cancelDraft, dailySteps, draftKey, flushDraft, goal, heightCm, heightUnit, n.profile.onboardingCompleted, n.ready, name, owner, paceAcknowledged, rate, sex, step, targetKg, targetUnit, weightKg, weightUnit]);

  useEffect(() => {
    if (step !== 3) return;
    let live = true;
    const initialIntent = visit.healthIntent;
    const canApply = () => live && !visit.updatingHealth && visit.healthIntent === initialIntent;
    void getHealthStatus(n.user?.id)
      .then(status => { if (canApply()) { setHealthConnected(status.enabled); setHealthMessage(status.enabled ? `${HEALTH_PROVIDER_NAME} is connected. Your real steps can fill your day.` : status.message); } })
      .catch(() => { if (canApply()) setHealthMessage(`${HEALTH_PROVIDER_NAME} status could not be read here.`); });
    return () => { live = false; };
  }, [n.user?.id, step, visit]);

  const sanitizedBodyFatPct = n.profile.bodyFatPct !== undefined && Number.isFinite(n.profile.bodyFatPct) && n.profile.bodyFatPct >= 5 && n.profile.bodyFatPct <= 60 ? n.profile.bodyFatPct : undefined;
  const sanitizedTrainingExperience = ['beginner', 'intermediate', 'advanced'].includes(n.profile.trainingExperience ?? '') ? n.profile.trainingExperience : undefined;
  const resolvedTargetWeight = goal === 'maintain' ? weightKg : targetKg;
  const resolvedCalculationBasis = sex === 'transgender' ? calculationBasis ?? 'average' : undefined;
  const resolvedWeeklyRateKg = goal === 'maintain' ? 0 : rate;

  const profile: Profile = {
    displayName: name.trim(),
    age,
    height: heightCm,
    weight: weightKg,
    targetWeight: resolvedTargetWeight,
    sex,
    calculationBasis: resolvedCalculationBasis,
    activity,
    goal,
    weeklyRateKg: resolvedWeeklyRateKg,
    dailyStepsGoal: dailySteps,
    bodyFatPct: sanitizedBodyFatPct,
    trainingExperience: sanitizedTrainingExperience,
    dynamicCalories: n.profile.dynamicCalories,
    avatarId,
    onboardingCompleted: true,
  };

  const maintenanceKcal = useMemo(() => {
    try { return n.profile.onboardingCompleted ? calculateTdee(n.profile) : undefined; } catch { return undefined; }
  }, [n.profile]);

  const calcProfile = useMemo<Profile>(() => ({
    displayName: '',
    age,
    height: heightCm,
    weight: weightKg,
    targetWeight: resolvedTargetWeight,
    sex,
    calculationBasis: resolvedCalculationBasis,
    activity,
    goal,
    weeklyRateKg: resolvedWeeklyRateKg,
    dailyStepsGoal: dailySteps,
    bodyFatPct: sanitizedBodyFatPct,
    trainingExperience: sanitizedTrainingExperience,
    avatarId,
    onboardingCompleted: true,
  }), [activity, age, avatarId, dailySteps, goal, heightCm, resolvedCalculationBasis, resolvedTargetWeight, resolvedWeeklyRateKg, sanitizedBodyFatPct, sanitizedTrainingExperience, sex, weightKg]);

  const { targets, minBurn } = useMemo(() => {
    let nextTargets: ReturnType<typeof calculateDailyTargets> | null = null;
    let nextMinBurn: ReturnType<typeof calculateMinBurnToday> | null = null;
    try {
      nextTargets = calculateDailyTargets(calcProfile);
      nextMinBurn = calculateMinBurnToday(calcProfile, { steps: 0 });
    } catch {
      nextTargets = null;
      nextMinBurn = null;
    }
    return { targets: nextTargets, minBurn: nextMinBurn };
  }, [calcProfile]);

  const step4PaceSummary = useMemo(() => {
    if (step !== 4) return null;
    let step4MaintenanceKcal: number | undefined;
    try { step4MaintenanceKcal = calculateTdee(calcProfile); } catch { step4MaintenanceKcal = undefined; }
    const pace = effectivePacePlan({
      goal,
      selectedRateKg: rate,
      weightKg,
      experience: sanitizedTrainingExperience,
      maintenanceKcal: step4MaintenanceKcal,
      calorieFloorKcal: calorieFloor(calcProfile),
    });
    if (goal === 'gain') return `${pace.bulkTier} · About +${pace.surplusKcal.toLocaleString()} kcal surplus · Effective pace ${pace.effectiveRateKg.toFixed(2)} kg a week. Hold for 2 to 3 weeks, then adjust by 50 to 100 kcal from your trend.`;
    if (goal === 'lose') return `About ${pace.deficitKcal.toLocaleString()} kcal deficit · Effective pace ${pace.effectiveRateKg.toFixed(2)} kg a week${pace.capped ? ' after safety caps' : ''}. These are estimates.`;
    return 'These are estimates. Your targets can evolve with your logged intake and weight trend.';
  }, [calcProfile, goal, rate, sanitizedTrainingExperience, step, weightKg]);

  const choose = (action: () => void) => {
    void hapticStrongSelection();
    action();
    setError('');
  };

  const bmiValue = weightKg / Math.pow(heightCm / 100, 2);
  const bmiHint = bmiValue < 18.5
    ? 'Your BMI is below the usual healthy range. A gentle plan can help.'
    : bmiValue <= 24.9
      ? 'Your BMI sits in the usual healthy range. Nice and steady.'
      : bmiValue <= 29.9
        ? 'Your BMI is a little above the usual healthy range. Small steps count.'
        : 'Your BMI is above the usual healthy range. We will plan kindly and steadily.';

  const validate = (forStep = step) => {
    if (forStep === 1 && goal !== 'maintain' && paceNeedsAcknowledgement(goal, rate) && !paceAcknowledged) {
      return 'Please tick the fast pace check. Or slide back to a gentler pace.';
    }
    if (forStep === 2) {
      if (!name.trim()) return 'Enter your name.';
      if (name.trim().length > 100) return 'Keep your name to 100 characters or less.';
      if (![age, heightCm, weightKg, targetKg].every(Number.isFinite) || age < 18 || age > 100 || heightCm < 100 || heightCm > 250 || weightKg < 30 || weightKg > 400 || targetKg < 30 || targetKg > 400) {
        return 'Check your age, height and weight. Age 18 to 100, height 100 to 250 cm, weight 30 to 400 kg.';
      }
      if (goal === 'lose' && targetKg >= weightKg) return 'For weight loss your target should be below your current weight. Go back to adjust it.';
      if (goal === 'gain' && targetKg <= weightKg) return 'For weight gain your target should be above your current weight. Go back to adjust it.';
    }
    return '';
  };

  const next = () => {
    const message = validate();
    if (message) {
      setError(message);
      return;
    }
    void hapticTabSelect();
    setCompanionFocus('none');
    setError('');
    setStep(value => value === step ? Math.min(4, step + 1) : value);
  };

  // One health sync starts for this owner in this setup visit.
  // A failed start clears the mark so finish can try once more.
  const startHealthSyncOnce = (syncOwner: string) => {
    if (healthSyncedForRef.current === syncOwner) return;
    healthSyncedForRef.current = syncOwner;
    void n.syncHealth().catch(() => {
      if (healthSyncedForRef.current === syncOwner) healthSyncedForRef.current = null;
    });
  };

  const finish = async () => {
    if (visit.finishing || busy || !n.ready) return;
    const message = validate(1) || validate(2);
    if (message) { setError(message); return; }
    if (!targets) { setError('Your plan could not be calculated. Go back and check your details.'); return; }
    const finishOwner = owner;
    const finishAccountId = n.user?.id;
    const finishDraftKey = draftKey;
    visit.finishing = true;
    setBusy(true);
    setError('');
    try {
      await n.completeOnboarding(profile, { newJourney: mode === 'new' });
      if (currentVisit.current !== visit) return;
      if (ownerRef.current !== finishOwner) return;
      await n.updateAppSettings({ unitSystem: weightUnit === 'lb' ? 'imperial' : 'metric' });
      if (currentVisit.current !== visit) return;
      if (ownerRef.current !== finishOwner) return;
      cancelDraft();
      await AsyncStorage.removeItem(finishDraftKey).catch(() => undefined);
      if (currentVisit.current !== visit) return;
      if (ownerRef.current !== finishOwner) return;
      // Setup is complete now so a connected health source syncs once.
      // Fresh status also covers permission granted in system settings.
      const status = await getHealthStatus(finishAccountId).catch(() => null);
      if (currentVisit.current !== visit) return;
      if (ownerRef.current !== finishOwner) return;
      if (status ? status.enabled : healthConnected) startHealthSyncOnce(finishOwner);
      // A completed save remains valid; never navigate away from the screen
      // the user opened while persistence or health status was pending.
      if (!mountedRef.current) return;
      void hapticGoalCelebration();
      router.replace('/');
    } catch (reason) {
      if (currentVisit.current === visit && mountedRef.current && ownerRef.current === finishOwner) {
        setError(reason instanceof Error ? reason.message : 'Your goals could not be saved. Please try again.');
      }
    } finally {
      visit.finishing = false;
      if (currentVisit.current === visit && mountedRef.current && ownerRef.current === finishOwner) setBusy(false);
    }
  };

  const connectHealth = async () => {
    if (visit.updatingHealth || healthBusy) return;
    const connectOwner = owner;
    const connectAccountId = n.user?.id;
    const onboardingDone = n.profile.onboardingCompleted;
    visit.healthIntent += 1;
    visit.updatingHealth = true;
    setHealthBusy(true);
    try {
      const status = await requestHealthAccess(connectAccountId);
      if (currentVisit.current !== visit || !mountedRef.current) return;
      if (ownerRef.current !== connectOwner) return;
      setHealthConnected(status.enabled);
      setHealthMessage(status.enabled ? `${HEALTH_PROVIDER_NAME} is connected. Your real steps can fill your day.` : status.message);
      if (status.enabled) {
        void hapticGoalCelebration();
        // Review setup can sync now. First setup syncs at finish.
        if (onboardingDone) startHealthSyncOnce(connectOwner);
      }
    } catch (reason) {
      if (currentVisit.current === visit && mountedRef.current && ownerRef.current === connectOwner) {
        setHealthMessage(reason instanceof Error ? reason.message : `${HEALTH_PROVIDER_NAME} could not be connected here.`);
      }
    } finally {
      visit.healthIntent += 1;
      visit.updatingHealth = false;
      if (currentVisit.current === visit && mountedRef.current && ownerRef.current === connectOwner) setHealthBusy(false);
    }
  };

  const disconnectHealth = async () => {
    if (visit.updatingHealth || healthBusy) return;
    const disconnectOwner = owner;
    const disconnectAccountId = n.user?.id;
    visit.healthIntent += 1;
    visit.updatingHealth = true;
    setHealthBusy(true);
    try {
      const status = await setHealthEnabled(false, disconnectAccountId);
      if (currentVisit.current !== visit || !mountedRef.current) return;
      if (ownerRef.current !== disconnectOwner) return;
      if (healthSyncedForRef.current === disconnectOwner) healthSyncedForRef.current = null;
      setHealthConnected(status.enabled);
      setHealthMessage(status.message);
      void hapticStrongSelection();
    } catch (reason) {
      if (currentVisit.current === visit && mountedRef.current && ownerRef.current === disconnectOwner) {
        setHealthMessage(reason instanceof Error ? reason.message : `${HEALTH_PROVIDER_NAME} could not be disconnected here.`);
      }
    } finally {
      visit.healthIntent += 1;
      visit.updatingHealth = false;
      if (currentVisit.current === visit && mountedRef.current && ownerRef.current === disconnectOwner) setHealthBusy(false);
    }
  };

  const pickGoal = (value: Profile['goal']) => {
    choose(() => {
      if (value === goal) return;
      setGoal(value);
      setPaceAcknowledged(false);
      if (value === 'gain' && (rate < paceMin('gain') || rate > paceMax('gain'))) setRate(0.3);
      if (value === 'lose' && (rate < paceMin('lose') || rate > paceMax('lose'))) setRate(0.5);
    });
  };

  const pickActivity = (item: typeof ACTIVITIES[number]) => {
    if (item.value === activity) {
      choose(() => undefined);
      return;
    }
    choose(() => {
      const bmrApprox = 10 * weightKg + 6.25 * heightCm - 5 * age + bmrConstant({ sex, calculationBasis });
      const oldBaseline = ACTIVITIES.find(entry => entry.value === activity)?.steps ?? dailySteps;
      const oldBurn = bmrApprox * activity + stepsKcal(Math.max(0, dailySteps - oldBaseline), weightKg);
      const newBurn = bmrApprox * item.value;
      const burnChange = Math.round(newBurn - oldBurn);
      setActivity(item.value);
      setDailySteps(item.steps);
      setActivityHint(`Step goal set to ${item.steps.toLocaleString()}. Daily burn changes by about ${burnChange >= 0 ? '+' : ''}${burnChange.toLocaleString()} kcal.`);
    });
  };

  const pickSex = (value: GenderOption, basis: CalculationBasis | undefined) => {
    setSex(value);
    setCalculationBasis(basis);
    setError('');
  };

  if (!n.ready) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.coral} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={{ paddingHorizontal: windowWidth < 350 ? 14 : 18, paddingTop: 10, gap: 12, width: '100%', maxWidth: 610, alignSelf: 'center' }}>
        <View style={[s.row, { flexWrap: 'nowrap', gap: 10 }]}>
          <View style={{ width: 34, height: 34, flexShrink: 0, flexGrow: 0 }}><ThemeLogo size={34} /></View>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} maxFontSizeMultiplier={1.15} style={{ flex: 1, minWidth: 0, color: colors.text, fontSize: windowWidth < 350 ? 16.5 : 20, lineHeight: 26, fontWeight: '900', letterSpacing: -0.6 }}>
            Oakawol<Text style={{ color: colors.coral }}> Calorie Tracker</Text>
          </Text>
          <FeedbackPressable
            accessibilityRole="button"
            accessibilityLabel={n.user ? 'Connected' : 'Sign in'}
            onPress={() => { if (n.user) return; void hapticTabSelect(); router.push('/auth'); }}
            style={{
              flexShrink: 0,
              paddingHorizontal: windowWidth < 350 ? 12 : 16,
              paddingVertical: 8,
              borderRadius: 999,
              backgroundColor: n.user ? colors.green : colors.coral,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: n.user ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.24)',
              shadowColor: n.user ? colors.green : colors.coral,
              shadowOffset: { width: 0, height: 3 },
              shadowOpacity: 0.25,
              shadowRadius: 8,
              elevation: 4,
            }}
          >
            <Text style={{ color: colors.onAccent, fontSize: 13, lineHeight: 19, fontWeight: '900', letterSpacing: 0.3, includeFontPadding: true }}>{n.user ? 'Connected' : 'Sign in'}</Text>
          </FeedbackPressable>
        </View>
        <View style={{ gap: 10, paddingBottom: 10 }}>
          <View style={s.row}>
            <Text style={[s.eyebrow, { color: colors.muted }]}>A PLAN THAT FITS YOUR LIFE</Text>
            <Text style={[s.sub, { color: colors.muted, fontWeight: '800' }]}>{step + 1} of 5</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {TITLES.map((_, index) => { const segmentColors = [colors.orange, colors.blue, colors.purple, colors.green, colors.pink]; return (
              <EnterMotion key={`${index}:${index <= step}`} style={{ flex: 1 }}><View style={{ height: 6, borderRadius: 6, borderWidth: 1, borderColor: index <= step ? segmentColors[index] : colors.line, backgroundColor: index <= step ? segmentColors[index] : colors.cardInner }} /></EnterMotion>
            ); })}
          </View>
        </View>
      </View>

      <View style={{ flex: 1, backgroundColor: 'transparent' }}>
        <Page onScrollActivity={() => { lastScrollActivityAt.current = Date.now(); }}>
          <View style={{ width: '100%', maxWidth: 570, alignSelf: 'center', gap: 18 }}>
            <RoamingCompanion
              step={step}
              focus={companionFocus}
              name={name}
              rate={rate}
              goal={goal}
              spriteId={avatarId}
              steps={dailySteps}
              lastScrollActivityAt={lastScrollActivityAt}
            />
            <View style={{ gap: 7, backgroundColor: 'transparent' }}>
              <Text maxFontSizeMultiplier={1.25} style={[s.title, { fontSize: windowWidth < 350 ? 28 : 31, lineHeight: windowWidth < 350 ? 37 : 41, paddingTop: 2, color: colors.text, includeFontPadding: true }]}>{TITLES[step]}</Text>
              <Text maxFontSizeMultiplier={1.35} style={[s.sub, { color: colors.muted, fontSize: 14, lineHeight: 22, includeFontPadding: true }]}>{SUBTITLES[step]}</Text>
            </View>

            <EnterMotion key={step}>
            <Card style={{ backgroundColor: colors.card, borderColor: colors.line }}>
              {step === 0 && (
                <>
                  {([
                    ['lose', 'Lose weight', 'Build a steady and sustainable rhythm.', Sprout],
                    ['maintain', 'Maintain weight', 'Stay nourished and feel your best.', Heart],
                    ['gain', 'Gain weight', 'Fuel strength and gradual growth.', TrendingUp],
                  ] as const).map(([value, title, description, Icon]) => {
                    const active = goal === value;
                    return (
                      <MotionPressable
                        key={value}
                        accessibilityRole="radio"
                        accessibilityLabel={title}
                        accessibilityState={{ checked: active }}
                        onPress={() => pickGoal(value)}
                        style={{ borderRadius: 16, padding: windowWidth < 380 ? 14 : 17, borderWidth: active ? 2.5 : 1.5, borderColor: active ? colors.coral : colors.line, backgroundColor: active ? `${colors.coral}14` : colors.cardInner, gap: 8 }}
                      >
                        <Stamp active={active} />
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingRight: 34 }}>
                          <Icon color={active ? colors.coral : colors.muted} size={22} />
                          <Text style={[s.label, { flex: 1, fontSize: 15, lineHeight: 22, color: colors.text, includeFontPadding: true }]}>{title}</Text>
                        </View>
                        <Text style={[s.sub, { fontSize: 12, lineHeight: 19, color: colors.muted, includeFontPadding: true }]}>{description}</Text>
                      </MotionPressable>
                    );
                  })}
                </>
              )}

              {step === 1 && (goal === 'maintain' ? (
                <>
                  <Text style={[s.label, { color: colors.text }]}>Stay in your rhythm.</Text>
                  <Text style={[s.sub, { color: colors.muted }]}>Your target will match the current weight you enter next. No weekly weight change is planned.</Text>
                </>
              ) : (
                <>
                  <UnitToggle options={['kg', 'lb']} value={targetUnit} onChange={setTargetUnit} colors={colors} />
                  {targetUnit === 'kg' ? (
                    <WheelPicker key={`${owner}:target`} label="Target weight" value={targetKg} min={30} max={400} unit="kg" onChange={setTargetKg} onFocus={() => setCompanionFocus('target')} colors={colors} />
                  ) : (
                    <WheelPicker
                      label="Target weight"
                      value={Math.round(targetKg * KG_TO_LB)}
                      min={66}
                      max={882}
                      unit="lb"
                      onChange={value => setTargetKg(Math.max(30, Math.min(400, Math.round(value / KG_TO_LB * 10) / 10)))}
                      onFocus={() => setCompanionFocus('target')}
                      colors={colors}
                    />
                  )}
                  <PaceSlider
                    goal={goal}
                    rate={Math.min(paceMax(goal), Math.max(paceMin(goal), rate))}
                    onRateChange={value => { setCompanionFocus('pace'); setRate(value); setError(''); }}
                    acknowledged={paceAcknowledged}
                    onAcknowledgedChange={value => { setPaceAcknowledged(value); setError(''); }}
                    colors={colors}
                    weightKg={n.profile.onboardingCompleted ? n.profile.weight : undefined}
                    experience={n.profile.trainingExperience}
                    maintenanceKcal={maintenanceKcal}
                    calorieFloorKcal={calorieFloor(n.profile)}
                  />
                  {(rate < paceMin(goal) || rate > paceMax(goal)) && (
                    <Text style={[s.sub, { color: colors.muted, fontSize: 12 }]}>Saved pace {rate.toFixed(2)} kg a week stays unless you move the slider.</Text>
                  )}
                </>
              ))}

              {step === 2 && (
                <>
                  <Field label="Your name" value={name} onChange={value => { setName(value); setCompanionFocus('name'); }} onFocus={() => setCompanionFocus('name')} onBlur={() => setCompanionFocus('none')} />
                  <WheelPicker key={`${owner}:age`} label="Age" value={age} min={18} max={100} unit="years" onChange={setAge} onFocus={() => setCompanionFocus('age')} colors={colors} />
                  <View style={{ gap: 8 }}>
                    <View style={s.row}>
                      <Text style={[s.label, { fontSize: 14, lineHeight: 21, color: colors.text, includeFontPadding: true }]}>Height</Text>
                      <UnitToggle options={['cm', 'ft/in']} value={heightUnit} onChange={setHeightUnit} colors={colors} />
                    </View>
                    {heightUnit === 'cm' ? (
                      <WheelPicker key={`${owner}:height`} label="Height in cm" value={heightCm} min={100} max={250} unit="cm" onChange={setHeightCm} onFocus={() => setCompanionFocus('height')} colors={colors} />
                    ) : (
                      <WheelPicker
                        label="Height in feet and inches"
                        value={Math.round(heightCm / 2.54)}
                        min={39}
                        max={98}
                        unit="in"
                        formatValue={value => `${Math.floor(value / 12)}′${value % 12}″`}
                        onChange={value => setHeightCm(Math.round(value * 2.54))}
                        onFocus={() => setCompanionFocus('height')}
                        colors={colors}
                      />
                    )}
                  </View>
                  <View style={{ gap: 8 }}>
                    <View style={s.row}>
                      <Text style={[s.label, { fontSize: 14, lineHeight: 21, color: colors.text, includeFontPadding: true }]}>Current weight</Text>
                      <UnitToggle options={['kg', 'lb']} value={weightUnit} onChange={setWeightUnit} colors={colors} />
                    </View>
                    {weightUnit === 'kg' ? (
                      <WheelPicker key={`${owner}:weight`} label="Current weight" value={weightKg} min={30} max={400} unit="kg" onChange={setWeightKg} onFocus={() => setCompanionFocus('weight')} colors={colors} />
                    ) : (
                      <WheelPicker
                        label="Current weight"
                        value={Math.round(weightKg * KG_TO_LB)}
                        min={66}
                        max={882}
                        unit="lb"
                        onChange={value => setWeightKg(Math.max(30, Math.min(400, Math.round(value / KG_TO_LB * 10) / 10)))}
                        onFocus={() => setCompanionFocus('weight')}
                        colors={colors}
                      />
                    )}
                  </View>
                  <Text style={[s.sub, { color: colors.muted, fontSize: 12 }]}>
                    BMI {bmiValue.toFixed(1)}. {bmiHint}
                  </Text>
                  <GenderOptions value={sex} calculationBasis={calculationBasis} onChange={pickSex} />
                </>
              )}

              {step === 3 && (
                <>
                  {ACTIVITIES.map(item => {
                    const active = activity === item.value;
                    return (
                      <MotionPressable
                        key={item.value}
                        accessibilityRole="radio"
                        accessibilityLabel={item.title}
                        accessibilityState={{ checked: active }}
                        onPress={() => pickActivity(item)}
                        style={{
                          padding: windowWidth < 380 ? 12 : 14, borderRadius: 16, borderWidth: active ? 2.5 : 1.5,
                          borderColor: active ? colors.coral : colors.line,
                          backgroundColor: active ? `${colors.coral}14` : colors.cardInner,
                          flexDirection: 'row', alignItems: 'center', gap: windowWidth < 380 ? 10 : 13,
                        }}
                      >
                        <Stamp active={active} />
                        <View style={{ width: windowWidth < 380 ? 58 : 72, height: windowWidth < 380 ? 58 : 72, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                          <PixelAvatar spriteId={avatarId} size={windowWidth < 380 ? 52 : 64} pose={item.pose} selected={active} bare interactive={false} />
                        </View>
                        <View style={{ flex: 1, gap: 4, paddingRight: 24 }}>
                          <Text style={[s.label, { fontSize: 15, lineHeight: 22, color: colors.text, includeFontPadding: true }]}>{item.title}</Text>
                          <Text style={[s.sub, { fontSize: 12, lineHeight: 19, color: colors.muted, includeFontPadding: true }]}>{item.description}</Text>
                          <Text style={{ color: colors.coral, fontSize: 11, lineHeight: 16, fontWeight: '900', includeFontPadding: true }}>{item.steps.toLocaleString()} steps a day</Text>
                        </View>
                      </MotionPressable>
                    );
                  })}
                  {!!activityHint && <Text style={[s.sub, { color: colors.muted, fontSize: 12 }]}>{activityHint}</Text>}
                  {activity === 1.8 && <Text style={[s.sub, { color: colors.muted, fontSize: 12 }]}>Saved activity level stays unless you choose another level.</Text>}
                  <View style={{ marginTop: 4, paddingTop: 14, borderTopWidth: 1, borderColor: colors.line }}>
                    <StepsSlider value={Math.min(16000, Math.max(4000, dailySteps))} onChange={setDailySteps} colors={colors} />
                    {(dailySteps < 4000 || dailySteps > 16000) && (
                      <Text style={[s.sub, { color: colors.muted, fontSize: 12 }]}>Saved step goal {dailySteps.toLocaleString()} stays unless you move the slider.</Text>
                    )}
                  </View>
                  <View style={{ gap: 12, padding: windowWidth < 380 ? 14 : 16, borderRadius: 18, borderWidth: 1.5, borderColor: healthConnected ? colors.green : colors.line, backgroundColor: colors.cardInner }}>
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                      <View style={{ width: 52, height: 52, flexShrink: 0, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }}>
                        <HeartPulse color={Platform.OS === 'android' ? colors.green : colors.coral} size={30} strokeWidth={2.4} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                        <Text maxFontSizeMultiplier={1.2} style={{ color: colors.text, fontSize: 17, lineHeight: 23, fontWeight: '900', includeFontPadding: true }}>{HEALTH_PROVIDER_NAME}</Text>
                        <Text maxFontSizeMultiplier={1.3} style={{ color: colors.muted, fontSize: 13, lineHeight: 19, fontWeight: '700', includeFontPadding: true }}>{healthConnected ? 'Steps sync is on. Your real steps can fill your day.' : 'Sync your real steps, weight and recovery.'}</Text>
                      </View>
                    </View>
                    {healthConnected && (
                      <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 7, backgroundColor: `${colors.green}26`, borderWidth: 1, borderColor: colors.green }}>
                        <Check color={colors.green} size={15} strokeWidth={3.4} />
                        <Text style={{ color: colors.green, fontSize: 12.5, lineHeight: 18, fontWeight: '900', includeFontPadding: true }}>Connected</Text>
                      </View>
                    )}
                    {!healthConnected && (
                      <Text style={[s.sub, { color: colors.muted, fontSize: 12.5, lineHeight: 19, includeFontPadding: true }]}>
                        {healthMessage || `Connect ${HEALTH_PROVIDER_NAME} so your real steps can fill your day.`}
                      </Text>
                    )}
                    {healthConnected ? (
                      <View style={{ flexDirection: 'row', gap: 9 }}>
                        {Platform.OS === 'android' && (
                          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Manage Health Connect permissions" disabled={healthBusy} onPress={() => { void hapticStrongSelection(); void openHealthConnectSettings().catch(() => setHealthMessage('Health Connect settings could not open here.')); }} style={{ flex: 1, minWidth: 0, minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 13, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, paddingHorizontal: 8, paddingVertical: 10 }}>
                            <Settings2 color={colors.muted} size={16} />
                            <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19, fontWeight: '900', includeFontPadding: true }}>Manage</Text>
                          </FeedbackPressable>
                        )}
                        <FeedbackPressable accessibilityRole="button" accessibilityLabel={`Disconnect ${HEALTH_PROVIDER_NAME}`} disabled={healthBusy} onPress={() => void disconnectHealth()} style={{ flex: 1, minWidth: 0, minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 13, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, paddingHorizontal: 8, paddingVertical: 10, opacity: healthBusy ? 0.55 : 1 }}>
                          <Unplug color={colors.muted} size={16} />
                          <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19, fontWeight: '900', includeFontPadding: true }}>{healthBusy ? 'Working' : 'Disconnect'}</Text>
                        </FeedbackPressable>
                      </View>
                    ) : (
                      <Button title={healthBusy ? 'Opening' : 'Connect'} secondary disabled={healthBusy} onPress={() => { void connectHealth(); }} />
                    )}
                  </View>
                </>
              )}

              {step === 4 && (!targets || !minBurn) && (
                <Text style={[s.sub, { color: colors.muted }]}>Your plan could not be calculated from these details. Go back and check your age, height, weight and target.</Text>
              )}
              {step === 4 && targets && minBurn && (
                <>
                  <View style={{ alignItems: 'center' }}><PhaseOneAnimation kind="goalCelebration" size={92} loop={false} /></View>
                  <View style={{ gap: 4 }}>
                    <View style={{ minWidth: 0, gap: 3 }}>
                      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                        <Flame color={colors.orange} fill={colors.orange} size={20} />
                        <Text maxFontSizeMultiplier={1.2} style={[s.label, { flex: 1, minWidth: 0, lineHeight: 23, color: colors.text }]}>Your daily starting target</Text>
                      </View>
                      <Text style={[s.sub, { color: colors.muted, fontSize: 12 }]}>
                        {name.trim()} · {goal === 'lose' ? 'Lose weight' : goal === 'gain' ? 'Gain weight' : 'Maintain weight'} · {formatWeightKg(profile.targetWeight, (goal === 'maintain' ? weightUnit : targetUnit) === 'lb' ? 'imperial' : 'metric')} target · {dailySteps.toLocaleString()} steps a day
                      </Text>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8, paddingTop: 4, paddingBottom: 2 }}>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.68}
                      maxFontSizeMultiplier={1.12}
                      style={{ color: colors.blue, fontSize: windowWidth < 380 ? 42 : 48, lineHeight: windowWidth < 380 ? 52 : 60, fontWeight: '900', letterSpacing: -1.8, includeFontPadding: false }}
                    >
                      {targets.calories.toLocaleString().slice(0, Math.ceil(targets.calories.toLocaleString().length / 2))}<Text style={{ color: colors.orange }}>{targets.calories.toLocaleString().slice(Math.ceil(targets.calories.toLocaleString().length / 2))}</Text>
                    </Text>
                    <Text maxFontSizeMultiplier={1.2} style={[s.sub, { color: colors.muted, fontSize: 15, lineHeight: 22 }]}>kcal</Text>
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 9 }}>
                    {([
                      ['Protein', `${targets.protein} g`, colors.peach],
                      ['Carbs', `${targets.carbs} g`, colors.blue],
                      ['Fat', `${targets.fat} g`, colors.yellow],
                      ['Fiber', `${targets.fiber ?? fiberGoalG(profile)} g`, colors.green],
                      ['Water', formatWaterMl(targets.waterMl ?? waterGoalMl(profile), n.appSettings.waterUnit, 'compact'), colors.blue],
                    ] as const).map(([label, value, color]) => (
                      <View key={label} style={{ flexGrow: 1, flexBasis: '30%', minWidth: 0, gap: 3, paddingHorizontal: 10, paddingVertical: 10, borderRadius: 14, backgroundColor: colors.cardInner, borderWidth: 1, borderColor: `${color}88` }}>
                        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.15} style={{ color, fontSize: windowWidth < 380 ? 19 : 22, lineHeight: 27, fontWeight: '900', includeFontPadding: false }}>{value}</Text>
                        <Text style={[s.sub, { color, fontWeight: '800' }]}>{label}</Text>
                      </View>
                    ))}
                  </View>
                  <TdeeBreakdown value={minBurn} />
                  <Text style={[s.sub, { color: colors.muted, fontSize: 11 }]}>
                    {step4PaceSummary}
                  </Text>
                </>
              )}
            </Card>
            </EnterMotion>
            {!!error && <FeedbackBanner kind="error" message={error} />}
          </View>
        </Page>
      </View>

      <View
        style={{
          paddingHorizontal: windowWidth < 350 ? 14 : 18, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 12) + 8,
          backgroundColor: colors.bg, borderTopWidth: 1, borderColor: colors.line, gap: 9,
          width: '100%', maxWidth: 610, alignSelf: 'center',
        }}
      >
        <Button
          title={busy ? 'Saving your plan…' : step === 4 ? 'Start my journey' : 'Continue'}
          disabled={busy || (step === 4 && !targets)}
          onPress={() => { if (step === 4) void finish(); else next(); }}
          style={step === 4 ? { backgroundColor: colors.green, borderColor: colors.green, shadowColor: colors.green, shadowOpacity: 0.45, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6 } : undefined}
        />
        {step > 0 && (
          <FeedbackPressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            disabled={busy}
            onPress={() => { void hapticTabSelect(); setCompanionFocus('none'); setError(''); setStep(value => value === step ? Math.max(0, step - 1) : value); }}
            style={{
              alignSelf: 'center', paddingHorizontal: 22, paddingVertical: 8, borderRadius: 9,
              backgroundColor: colors.card, borderWidth: 2, borderColor: colors.orange,
              shadowColor: colors.orange, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.28, shadowRadius: 4, elevation: 4,
              opacity: busy ? 0.5 : 1,
            }}
          >
            <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19, fontWeight: '900', includeFontPadding: true }}>Back</Text>
          </FeedbackPressable>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}
