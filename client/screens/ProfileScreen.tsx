import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useIsFocused, router } from 'expo-router';
import Bell from 'lucide-react-native/icons/bell';
import CalendarRange from 'lucide-react-native/icons/calendar-range';
import ChartNoAxesCombined from 'lucide-react-native/icons/chart-no-axes-combined';
import CircleUserRound from 'lucide-react-native/icons/circle-user-round';
import ImagePlus from 'lucide-react-native/icons/image-plus';
import PencilLine from 'lucide-react-native/icons/pencil-line';
import SettingsIcon from 'lucide-react-native/icons/settings';
import ShieldCheck from 'lucide-react-native/icons/shield-check';
import Sparkles from 'lucide-react-native/icons/sparkles';
import Target from 'lucide-react-native/icons/target';
import TriangleAlert from 'lucide-react-native/icons/triangle-alert';
import NativeIntegrationsCard from '../NativeIntegrationsCard';
import PixelAvatar from '../PixelAvatar';
import ProfileAvatar from '../ProfileAvatar';
import ProfilePhotoEditor from '../ProfilePhotoEditor';
import ProfileSection from '../ProfileSection';
import CurrentJourneyCard, { CurrentJourneyCollapsed, friendlyJourneyDate, JourneyDirectionIcon, journeyGoalReached, journeyProgress } from '../CurrentJourneyCard';
import ThemeLogo from '../ThemeLogo';
import GenderOptions from '../GenderOptions';
import { genderLabel } from '../../shared/gender';
import { COMPANION_SPRITE_ID } from '../../shared/profilePhoto';
import { IntelligenceSettings } from '../IntelligenceSettings';
import { hapticStrongSelection, hapticTabSelect } from '../../src/utils/haptics';
import { useNutritionPick } from '../../src/store';
import { bmi, calculateBmr, calculateDailyTargets, calculateGoals, calculateMinBurnToday, calculateTdee, fiberGoalG, maintainStableDays, proteinGoalG, resolveFiberGoalG, resolveWaterGoalMl, targetDirectionError, waterGoalMl } from '../../shared/nutrition';
import { localDate, shiftDate } from '../../shared/dates';
import { effectivePacePlan, snapPace } from '../../shared/pace';
import { journeyTargetError } from '../../shared/profileTargets';
import { calorieFloor } from '../../shared/gender';
import { TdeeBreakdown } from '../../src/components/TdeeBreakdown';
import type { Profile } from '../../shared/types';
import { C, s, Page, Card, Heading, Button, Field, Progress } from '../ui';
import { useAppTheme } from '../../src/theme/ThemeContext';
import { usePullRefresh } from '../usePullRefresh';
import { formatHeightCm, formatWaterMl, formatWeightKg, heightCmFromInput, waterMlFromInput, waterValueMl, weightKgFromInput, weightValueKg, weeklyRateKgFromInput, weeklyRateValueKg, isValidWeightKg, weightHistoryBounds } from '../../shared/appSettingsLogic';
import { FeedbackPressable } from '../Motion';
import { convertNumberDraft, convertProfileRawDraft, formatHeightDraft } from '../../shared/profileDrafts';

const GOAL_FIELDS = ['displayName', 'age', 'height', 'weight', 'targetWeight', 'bodyFatPct', 'weeklyRateKg', 'dailyStepsGoal', 'sex', 'calculationBasis', 'activity', 'goal'] as const;
const sameGoalProfile = (a: Profile, b: Profile) => GOAL_FIELDS.every((field) => (a[field] ?? null) === (b[field] ?? null));

function reconcileSavedDraft(current: Profile, submitted: Profile, saved: Partial<Profile>): Profile {
  const next = { ...current, ...saved };
  if (current === submitted) return next;
  for (const key of GOAL_FIELDS) {
    if (!Object.is(current[key], submitted[key])) Object.assign(next, { [key]: current[key] });
  }
  return next;
}

function clearSubmittedText(current: Record<string, string>, submitted: Record<string, string>, keys = Object.keys(submitted)) {
  let next = current;
  for (const key of keys) {
    if (current[key] === undefined || current[key] !== submitted[key]) continue;
    if (next === current) next = { ...current };
    delete next[key];
  }
  return next;
}

export default function ProfileScreen() {
  const focused = useIsFocused();
  useAppTheme();
  const n = useNutritionPick(['appSettings', 'authKind', 'baseGoals', 'deleteAccount', 'dynamicCaloriesEnabled', 'dynamicExtraCalories', 'goals', 'profile', 'resetDemo', 'setWeeklyReportEmail', 'signOut', 'todayDate', 'updateGoals', 'updateProfile', 'user', 'weeklyReportEmail', 'weights']);
  const pullRefresh = usePullRefresh();
  const [p, setP] = useState<Profile>(n.profile);
  const [savedGoalProfile, setSavedGoalProfile] = useState<Profile>(n.profile);
  const goalDirty = !sameGoalProfile(p, savedGoalProfile);
  const [message, setMessage] = useState('');
  const [messageIsError, setMessageIsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmResetDemo, setConfirmResetDemo] = useState(false);
  useEffect(() => { setConfirmResetDemo(false); }, [n.user?.id]);
  const [deleteText, setDeleteText] = useState('');
  const [showCalculation, setShowCalculation] = useState(false);
  const [weeklyReport, setWeeklyReport] = useState<boolean | null>(null);
  const [weeklyReportStatus, setWeeklyReportStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const unitSystem = n.appSettings.unitSystem;
  const waterUnit = n.appSettings.waterUnit;
  const savedTargets = useMemo(() => ({
    calories: n.baseGoals.calories,
    protein: n.baseGoals.protein,
    carbs: n.baseGoals.carbs,
    fat: n.baseGoals.fat,
    fiber: resolveFiberGoalG(n.profile, n.baseGoals),
    waterMl: resolveWaterGoalMl(n.profile, n.baseGoals),
  }), [n.baseGoals, n.profile]);
  // Saved journey values as field text. Untouched fields follow these when
  // the diary or profile changes elsewhere, so a later save cannot revert
  // a newer target with a stale field.
  const journeySource = useMemo(() => ({
    fatLossRate: String(Number(weeklyRateValueKg(n.profile.weeklyRateKg ?? (n.profile.goal === 'gain' ? 0.3 : 0.5), unitSystem).toFixed(2))),
    // Show the actual goal in use. A custom request can be capped by the
    // calorie budget or the bulk range, and the field must not lie.
    proteinGoal: String(n.goals.protein),
    fiberGoal: String(savedTargets.fiber),
    stepsGoal: String(n.profile.dailyStepsGoal ?? 8000),
    waterGoal: String(waterUnit === 'floz' ? Number(waterValueMl(savedTargets.waterMl, waterUnit).toFixed(1)) : Number((savedTargets.waterMl / 1000).toFixed(2))),
    weightGoal: String(Number(weightValueKg(n.profile.targetWeight, unitSystem).toFixed(1))),
  }), [n.goals.protein, n.profile, savedTargets, unitSystem, waterUnit]);
  const [fatLossRate, setFatLossRate] = useState(journeySource.fatLossRate);
  const [proteinGoal, setProteinGoal] = useState(journeySource.proteinGoal);
  const [fiberGoal, setFiberGoal] = useState(journeySource.fiberGoal);
  const [stepsGoal, setStepsGoal] = useState(journeySource.stepsGoal);
  const [waterGoal, setWaterGoal] = useState(journeySource.waterGoal);
  const [weightGoal, setWeightGoal] = useState(journeySource.weightGoal);
  const journeyDirtyRef = useRef({ fatLossRate: false, weightGoal: false, waterGoal: false });
  // The form remains editable during a save. Each field owns its own edit
  // ticket so an older completion can normalize only the submitted draft.
  const journeyRevisions = useRef({ fatLossRate: 0, proteinGoal: 0, fiberGoal: 0, stepsGoal: 0, waterGoal: 0, weightGoal: 0 });
  const currentUnits = useRef({ unitSystem, waterUnit });
  currentUnits.current = { unitSystem, waterUnit };
  const prevJourneySource = useRef(journeySource);
  useEffect(() => {
    const prev = prevJourneySource.current;
    if (!journeyDirtyRef.current.fatLossRate && fatLossRate === prev.fatLossRate && journeySource.fatLossRate !== prev.fatLossRate) setFatLossRate(journeySource.fatLossRate);
    if (proteinGoal === prev.proteinGoal && journeySource.proteinGoal !== prev.proteinGoal) setProteinGoal(journeySource.proteinGoal);
    if (fiberGoal === prev.fiberGoal && journeySource.fiberGoal !== prev.fiberGoal) setFiberGoal(journeySource.fiberGoal);
    if (stepsGoal === prev.stepsGoal && journeySource.stepsGoal !== prev.stepsGoal) setStepsGoal(journeySource.stepsGoal);
    if (!journeyDirtyRef.current.waterGoal && waterGoal === prev.waterGoal && journeySource.waterGoal !== prev.waterGoal) setWaterGoal(journeySource.waterGoal);
    if (!journeyDirtyRef.current.weightGoal && weightGoal === prev.weightGoal && journeySource.weightGoal !== prev.weightGoal) setWeightGoal(journeySource.weightGoal);
    prevJourneySource.current = journeySource;
  // Primitive source fields are the deps; the object identity changes each render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fatLossRate, proteinGoal, fiberGoal, stepsGoal, waterGoal, weightGoal,
    journeySource.fatLossRate, journeySource.proteinGoal, journeySource.fiberGoal,
    journeySource.stepsGoal, journeySource.waterGoal, journeySource.weightGoal]);
  const dynamicOn = n.dynamicCaloriesEnabled;
  const profileScrollRef = useRef<ScrollView | null>(null);
  const profileScrollOffset = useRef(0);
  const profileViewportHeight = useRef(0);
  const sectionOffsets = useRef<Record<string, number>>({});
  const sectionGroupOffset = useRef(0);
  const [editJourneyExpanded, setEditJourneyExpanded] = useState(false);
  const formAccountRef = useRef<string | undefined>(n.user?.id);
  const accountRef = useRef<string | undefined>(n.user?.id);
  accountRef.current = n.user?.id;
  const actSeqRef = useRef(0);
  const actPendingRef = useRef(false);
  const [rawFields, setRawFields] = useState<Record<string, string>>({});
  const rawValue = (key: string, computed: string) => rawFields[key] ?? computed;
  const setRawField = (key: string, value: string) => setRawFields(prev => ({ ...prev, [key]: value }));
  const prevUnitsRef = useRef({ unitSystem, waterUnit });
  const prevExternalProfileRef = useRef(n.profile);

  useEffect(() => {
    const prev = prevUnitsRef.current;
    if (prev.unitSystem === unitSystem && prev.waterUnit === waterUnit) return;
    prevUnitsRef.current = { unitSystem, waterUnit };
    // A unit switch converts typed drafts. It must not reset a
    // journey draft to the saved value or clear a raw field
    // draft such as a half typed height or weight.
    const fromImperial = prev.unitSystem === 'imperial';
    const toImperial = unitSystem === 'imperial';
    if (prev.unitSystem !== unitSystem) {
      const factor = toImperial ? 2.2046226218 : 1 / 2.2046226218;
      if (journeyDirtyRef.current.fatLossRate) {
        setFatLossRate(current => convertNumberDraft(current, factor, 2));
      } else setFatLossRate(journeySource.fatLossRate);
      if (journeyDirtyRef.current.weightGoal) {
        setWeightGoal(current => convertNumberDraft(current, factor, 1));
      } else setWeightGoal(journeySource.weightGoal);
      setRawFields(current => Object.fromEntries(
        Object.entries(current).map(([key, value]) => [
          key, convertProfileRawDraft(key, value, fromImperial, toImperial),
        ]),
      ));
    }
    if (prev.waterUnit !== waterUnit) {
      if (journeyDirtyRef.current.waterGoal) {
        setWaterGoal(current => waterUnit === 'floz'
          ? convertNumberDraft(current, 33.8140226, 1)
          : convertNumberDraft(current, 1 / 33.8140226, 2));
      } else setWaterGoal(journeySource.waterGoal);
    }
  // journeySource is derived from the profile and units in the deps.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitSystem, waterUnit]);
  const weeklyReportRequestRef = useRef(0);
  const loadWeeklyReportEmail = useCallback(() => {
    const requestId = ++weeklyReportRequestRef.current;
    if (n.authKind !== 'oracle' || !n.user?.id) {
      setWeeklyReport(null);
      setWeeklyReportStatus('loading');
      return;
    }
    setWeeklyReportStatus('loading');
    void n.weeklyReportEmail(n.user.id)
      .then((value) => {
        if (weeklyReportRequestRef.current !== requestId) return;
        setWeeklyReport(value);
        setWeeklyReportStatus('ready');
      })
      .catch(() => {
        if (weeklyReportRequestRef.current !== requestId) return;
        setWeeklyReport(null);
        setWeeklyReportStatus('error');
      });
  // Refetch per account, not only when the auth kind flips.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n.authKind, n.user?.id]);
  useEffect(() => {
    setWeeklyReport(null);
    loadWeeklyReportEmail();
    return () => { weeklyReportRequestRef.current += 1; };
  }, [loadWeeklyReportEmail]);

  useEffect(() => {
    if (formAccountRef.current !== n.user?.id) {
      formAccountRef.current = n.user?.id;
      setP(n.profile);
      setSavedGoalProfile(n.profile);
      setFatLossRate(journeySource.fatLossRate);
      setProteinGoal(journeySource.proteinGoal);
      setFiberGoal(journeySource.fiberGoal);
      setStepsGoal(journeySource.stepsGoal);
      setWaterGoal(journeySource.waterGoal);
      setWeightGoal(journeySource.weightGoal);
      setMessage('');
      setMessageIsError(false);
      setRawFields({});
      journeyDirtyRef.current = { fatLossRate: false, weightGoal: false, waterGoal: false };
      prevExternalProfileRef.current = n.profile;
      setConfirmDelete(false);
      setDeleteText('');
      actSeqRef.current += 1;
      actPendingRef.current = false;
      setBusy(false);
      return;
    }
    // Per field external sync. A field changed in Settings or
    // onboarding follows the new saved value and its stale raw
    // text clears, even while another field here is dirty. A
    // field typed here keeps its draft.
    const prevExternal = prevExternalProfileRef.current;
    if (!sameGoalProfile(n.profile, prevExternal)) {
      const untouched = GOAL_FIELDS.filter(field =>
        (p[field] ?? null) === (prevExternal[field] ?? null)
        && (n.profile[field] ?? null) !== (prevExternal[field] ?? null));
      if (untouched.length) {
        setP(current => {
          const next = { ...current };
          for (const field of untouched) {
            (next as unknown as Record<string, unknown>)[field] = n.profile[field];
          }
          return next;
        });
        setRawFields(current => {
          const next = { ...current };
          for (const field of untouched) delete next[field];
          return next;
        });
      }
      setSavedGoalProfile(n.profile);
    }
    prevExternalProfileRef.current = n.profile;
  // journeySource is derived from the profile and goals in the deps.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goalDirty, n.goals.fiber, n.goals.protein, n.profile, n.user?.id, p, savedGoalProfile]);

  const finalTargets = useMemo(() => {
    try { return calculateDailyTargets(p); } catch { return null; }
  }, [p]);
  const minBurn = useMemo(() => {
    if (!showCalculation || !finalTargets) return null;
    try { return calculateMinBurnToday(p, { steps: 0 }); } catch { return null; }
  }, [finalTargets, p, showCalculation]);
  const weightRange = useMemo(() => weightHistoryBounds(n.weights, n.todayDate), [n.weights, n.todayDate]);
  const { bmr, bmiValue } = useMemo(() => {
    try {
      const latest = weightRange.last;
      const profile = latest === undefined ? n.profile : { ...n.profile, weight: latest };
      const bmiResult = bmi(profile);
      return { bmr: calculateBmr(profile), bmiValue: Number.isFinite(bmiResult) ? bmiResult : null };
    } catch {
      return { bmr: null, bmiValue: null };
    }
  }, [n.profile, weightRange.last]);

  const act = async (fn: (current: () => boolean) => Promise<unknown>, success: string, ownerAtTap = n.user?.id ?? 'guest') => {
    // Two taps can reach the same native button before disabled is painted.
    if (actPendingRef.current || (accountRef.current ?? 'guest') !== ownerAtTap) return;
    actPendingRef.current = true;
    const seq = ++actSeqRef.current;
    const current = () => actSeqRef.current === seq && (accountRef.current ?? 'guest') === ownerAtTap;
    setBusy(true);
    setMessage('');
    setMessageIsError(false);
    try {
      const result = await fn(current);
      if (current()) {
        setMessageIsError(false);
        setMessage(typeof result === 'string' ? result : success);
      }
    } catch (e) {
      if (current()) {
        setMessageIsError(true);
        setMessage(e instanceof Error ? e.message : 'Something went wrong.');
      }
    } finally {
      if (current()) {
        actPendingRef.current = false;
        setBusy(false);
      }
    }
  };

  const latestWeight = weightRange.last ?? n.profile.weight;
  const startWeight = isValidWeightKg(n.profile.startWeight) ? n.profile.startWeight : weightRange.first ?? n.profile.weight;
  const goalWeight = n.profile.targetWeight;
  const journeyDone = journeyProgress(startWeight, latestWeight, goalWeight, n.profile.goal);
  const journeyPace = useMemo(() => {
    let maintenanceKcal: number | undefined;
    let floorKcal: number | undefined;
    try {
      maintenanceKcal = calculateTdee(n.profile);
      floorKcal = calorieFloor(n.profile);
    } catch {
      maintenanceKcal = undefined;
      floorKcal = undefined;
    }
    return effectivePacePlan({
      goal: n.profile.goal,
      selectedRateKg: n.profile.weeklyRateKg,
      weightKg: latestWeight,
      experience: n.profile.trainingExperience,
      maintenanceKcal,
      calorieFloorKcal: floorKcal,
    });
  }, [latestWeight, n.profile]);
  const previewPace = useMemo(() => {
    let maintenanceKcal: number | undefined;
    let floorKcal: number | undefined;
    try {
      maintenanceKcal = calculateTdee(p);
      floorKcal = calorieFloor(p);
    } catch {
      maintenanceKcal = undefined;
      floorKcal = undefined;
    }
    return effectivePacePlan({
      goal: p.goal,
      selectedRateKg: p.weeklyRateKg,
      weightKg: p.weight,
      experience: p.trainingExperience,
      maintenanceKcal,
      calorieFloorKcal: floorKcal,
    });
  }, [p]);
  const weeklyRate = journeyPace.effectiveRateKg;
  const remainingKg = Math.abs(latestWeight - goalWeight);
  const expectedGoalDate = n.profile.goal !== 'maintain' && journeyDone < 1 && weeklyRate > 0 && remainingKg > 0.05
    ? shiftDate(n.todayDate, Math.ceil((remainingKg / weeklyRate) * 7))
    : null;
  const goalName = n.profile.goal === 'lose' ? 'Lose weight' : n.profile.goal === 'gain' ? 'Healthy gain' : 'Maintain journey';
  const stableDays = useMemo(
    () => n.profile.goal === 'maintain'
      ? maintainStableDays(n.weights, goalWeight, n.todayDate)
      : 0,
    [goalWeight, n.profile.goal, n.todayDate, n.weights],
  );
  const scrollSectionIntoView = useCallback((id: string) => {
    const sectionY = sectionOffsets.current[id];
    if (sectionY === undefined) return;
    // Sections now share a single surface; their layout is relative to its top.
    const y = sectionGroupOffset.current + sectionY;
    const viewport = profileViewportHeight.current;
    const offset = profileScrollOffset.current;
    const headerBottom = y + 96;
    const visibleBottom = offset + Math.max(320, viewport - 150);
    if (y >= offset + 8 && headerBottom <= visibleBottom) return;
    requestAnimationFrame(() => {
      profileScrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
    });
  }, []);
  // Stable callbacks so the memoised stats section is not defeated by a
  // fresh sectionProps object on every Profile render.
  const expandStatsSection = useCallback(() => scrollSectionIntoView('your-stats'), [scrollSectionIntoView]);
  const layoutStatsSection = useCallback((y: number) => { sectionOffsets.current['your-stats'] = y; }, []);
  const sectionPropsCacheRef = useRef<Record<string, { onExpand: () => void; onLayout: (y: number) => void }>>({});
  const sectionProps = useCallback((id: string) => {
    const cache = sectionPropsCacheRef.current;
    if (!cache[id]) {
      cache[id] = {
        onExpand: () => scrollSectionIntoView(id),
        onLayout: (y: number) => { sectionOffsets.current[id] = y; },
      };
    }
    return cache[id]!;
  }, [scrollSectionIntoView]);
  const openEditJourney = () => {
    setEditJourneyExpanded(true);
    requestAnimationFrame(() => {
      const y = sectionOffsets.current['edit-journey'];
      if (y !== undefined) profileScrollRef.current?.scrollTo({ y: Math.max(0, sectionGroupOffset.current + y - 12), animated: true });
    });
  };
  const weekStart = shiftDate(n.todayDate, -6);
  const hasProfilePhoto = Boolean(n.profile.profilePhotoDataUri || n.profile.profilePhotoUpdatedAt);

  // Manual target truth. Saving a name, age, weight, body fat or steps
  // change keeps a manual target in the store, so the preview must show
  // that manual target. Only an explicit goal change previews formula.
  const explicitGoalFields = ['height', 'targetWeight', 'weeklyRateKg', 'sex', 'calculationBasis', 'activity', 'goal'] as const;
  const explicitGoalChanged = explicitGoalFields.some(
    field => (p[field] ?? null) !== (savedGoalProfile[field] ?? null),
  );
  const goalsLookCustom = useMemo(() => {
    if (n.baseGoals.manualGoals) return true;
    try {
      const formula = calculateDailyTargets(savedGoalProfile);
      return Math.abs(formula.calories - n.baseGoals.calories) > 0.5
        || Math.abs(formula.protein - n.baseGoals.protein) > 0.5
        || Math.abs(formula.carbs - n.baseGoals.carbs) > 0.5
        || Math.abs(formula.fat - n.baseGoals.fat) > 0.5;
    } catch { return true; }
  }, [savedGoalProfile, n.baseGoals]);
  const manualPreview = goalDirty && goalsLookCustom && !explicitGoalChanged;
  const displayTargets = !goalDirty
    ? savedTargets
    : manualPreview
      ? {
          ...savedTargets,
          fiber: p.age !== savedGoalProfile.age
            ? (() => { try { return fiberGoalG(p); } catch { return savedTargets.fiber; } })()
            : savedTargets.fiber,
          waterMl: p.weight !== savedGoalProfile.weight && !n.baseGoals.manualGoals && !p.waterGoalMl
            ? (() => { try { return waterGoalMl(p); } catch { return savedTargets.waterMl; } })()
            : savedTargets.waterMl,
        }
      : finalTargets;
  const saveJourney = () => {
    const changed = {
      rate: fatLossRate !== journeySource.fatLossRate,
      protein: proteinGoal !== journeySource.proteinGoal,
      fiber: fiberGoal !== journeySource.fiberGoal,
      steps: stepsGoal !== journeySource.stepsGoal,
      water: waterGoal !== journeySource.waterGoal,
      weight: weightGoal !== journeySource.weightGoal,
    };
    if (!Object.values(changed).some(Boolean)) { setMessageIsError(false); setMessage('Journey targets already saved.'); return; }
    const targetKg = weightKgFromInput(Number(weightGoal), unitSystem);
    const waterMl = waterUnit === 'floz' ? waterMlFromInput(Number(waterGoal), waterUnit) : Number(waterGoal) * 1000;
    // No silent clamp. A target outside the supported range is
    // rejected with the exact range and nothing is saved.
    const targetError = journeyTargetError({
      goal: n.profile.goal,
      rateKgPerWeek: changed.rate ? weeklyRateKgFromInput(Number(fatLossRate), unitSystem) : undefined,
      proteinG: changed.protein ? Number(proteinGoal) : undefined,
      fiberG: changed.fiber ? Number(fiberGoal) : undefined,
      steps: changed.steps ? Number(stepsGoal) : undefined,
      waterMl: changed.water ? waterMl : undefined,
      weightKg: changed.weight ? targetKg : undefined,
    });
    if (targetError) { setMessageIsError(true); setMessage(targetError); return; }
    const journeyDirectionError = changed.weight
      ? targetDirectionError(n.profile.goal, latestWeight, targetKg)
      : null;
    if (journeyDirectionError) { setMessageIsError(true); setMessage(journeyDirectionError); return; }
    const ownerAtTap = n.user?.id ?? 'guest';
    void act(async current => {
      const patch: Partial<Profile> = {};
      const savedNotes: string[] = [];
      if (changed.rate) {
        const rateKg = weeklyRateKgFromInput(Number(fatLossRate), unitSystem);
        patch.weeklyRateKg = n.profile.goal === 'gain' ? snapPace(rateKg, 'gain') : rateKg;
        if (Math.abs(patch.weeklyRateKg - rateKg) > 0.001) {
          savedNotes.push(`Bulk pace uses ${patch.weeklyRateKg.toFixed(2)} kg a week, the nearest supported pace step.`);
        }
      }
      if (changed.protein) patch.proteinGoalG = Number(proteinGoal);
      if (changed.fiber) patch.fiberGoalG = Number(fiberGoal);
      if (changed.steps) patch.dailyStepsGoal = Number(stepsGoal);
      if (changed.water) patch.waterGoalMl = Math.round(waterMl);
      if (changed.weight) patch.targetWeight = targetKg;
      // The real protein goal can be capped by the calorie budget or the
      // bulk range. After save the field must show that capped goal, not
      // the larger number that was typed. Manual calorie goals cap
      // against the saved calories. Formula goals cap in the formula.
      let cappedProteinGoal: number | null = null;
      if (patch.proteinGoalG !== undefined) {
        try {
          const nextProfile = { ...n.profile, ...patch };
          const formulaGoals = calculateDailyTargets(nextProfile);
          const currentFormula = calculateDailyTargets(n.profile);
          const goalsLookCustom = Boolean(n.baseGoals.manualGoals)
            || Math.abs(currentFormula.calories - n.baseGoals.calories) > 0.5
            || Math.abs(currentFormula.protein - n.baseGoals.protein) > 0.5
            || Math.abs(currentFormula.carbs - n.baseGoals.carbs) > 0.5
            || Math.abs(currentFormula.fat - n.baseGoals.fat) > 0.5;
          const explicitFormulaChange = (patch.weeklyRateKg !== undefined && patch.weeklyRateKg !== n.profile.weeklyRateKg)
            || (patch.targetWeight !== undefined && patch.targetWeight !== n.profile.targetWeight);
          cappedProteinGoal = goalsLookCustom && !explicitFormulaChange
            ? Math.min(proteinGoalG(nextProfile), Math.round(n.baseGoals.calories * 0.4 / 4))
            : formulaGoals.protein;
        } catch {
          cappedProteinGoal = n.goals.protein;
        }
      }
      const submitted = { ...journeyRevisions.current };
      await n.updateProfile(patch);
      if (!current()) return;
      setP(prev => reconcileSavedDraft(prev, p, patch));
      setSavedGoalProfile(prev => ({ ...prev, ...patch }));
      const unchanged = (key: keyof typeof submitted) => submitted[key] === journeyRevisions.current[key];
      const units = currentUnits.current;
      if (patch.weeklyRateKg !== undefined && unchanged('fatLossRate')) {
        setFatLossRate(String(Number(weeklyRateValueKg(patch.weeklyRateKg, units.unitSystem).toFixed(2))));
        journeyDirtyRef.current.fatLossRate = false;
      }
      if (patch.proteinGoalG !== undefined && unchanged('proteinGoal')) setProteinGoal(String(cappedProteinGoal ?? patch.proteinGoalG));
      if (patch.fiberGoalG !== undefined && unchanged('fiberGoal')) setFiberGoal(String(patch.fiberGoalG));
      if (patch.dailyStepsGoal !== undefined && unchanged('stepsGoal')) setStepsGoal(String(patch.dailyStepsGoal));
      if (patch.waterGoalMl !== undefined && unchanged('waterGoal')) {
        setWaterGoal(String(units.waterUnit === 'floz' ? Number(waterValueMl(patch.waterGoalMl, units.waterUnit).toFixed(1)) : Number((patch.waterGoalMl / 1000).toFixed(2))));
        journeyDirtyRef.current.waterGoal = false;
      }
      if (patch.targetWeight !== undefined && unchanged('weightGoal')) {
        setWeightGoal(String(Number(weightValueKg(patch.targetWeight, units.unitSystem).toFixed(1))));
        journeyDirtyRef.current.weightGoal = false;
      }
      setRawFields(current => clearSubmittedText(current, rawFields, Object.keys(patch)));
      if (patch.proteinGoalG !== undefined && cappedProteinGoal !== null
        && cappedProteinGoal !== patch.proteinGoalG) {
        savedNotes.push(`Protein goal in use is ${cappedProteinGoal} g because your calorie target caps protein. Your typed ${patch.proteinGoalG} g request is saved.`);
      }
      return savedNotes.length
        ? `Journey targets saved. ${savedNotes.join(' ')}`
        : 'Journey targets saved.';
    }, 'Journey targets saved.', ownerAtTap);
  };
  return (
    <Page keyboardShouldPersistTaps="handled" refreshing={pullRefresh.refreshing} onRefresh={pullRefresh.onRefresh} scrollRef={profileScrollRef} onScrollOffset={(offset) => { profileScrollOffset.current = offset; }} onViewportHeight={(height) => { profileViewportHeight.current = height; }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <ThemeLogo size={52} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Heading eyebrow="YOUR ACCOUNT" title="Profile" subtitle="Your progress, goals and preferences." />
        </View>
      </View>
      <Card>
        <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <ProfileAvatar name={n.profile.displayName} userId={n.user?.id} photoUpdatedAt={n.profile.profilePhotoUpdatedAt} localPhotoUri={n.profile.profilePhotoDataUri} size={88} />
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Text numberOfLines={2} maxFontSizeMultiplier={1.3} style={[s.title, { fontSize: 25, lineHeight: 32 }]}>{n.profile.displayName}</Text>
            <Text style={s.sub}>{n.profile.age} years · {genderLabel(n.profile.sex)}</Text>
            <Text style={s.sub}>{n.user ? 'Private account' : 'On this device'}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {[
            ['Weight', formatWeightKg(latestWeight, unitSystem)],
            ['Height', formatHeightCm(n.profile.height, unitSystem)],
            ['BMI', bmiValue !== null ? bmiValue.toFixed(1) : 'Unknown'],
            ['Resting burn (BMR)', bmr !== null ? `${bmr.toLocaleString()} kcal` : 'Unknown'],
          ].map(([label, value]) => (
            <View key={label} style={{ flexGrow: 1, flexBasis: '45%', minWidth: 112, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, paddingHorizontal: 3, paddingVertical: 9, gap: 2 }}>
              <Text style={[s.sub, { fontSize: 12, lineHeight: 16 }]}>{label}</Text>
              <Text style={{ color: C.text, fontSize: 17, lineHeight: 22, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{value}</Text>
            </View>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, flexBasis: '47%', minWidth: 0 }}>
            <Button title={n.profile.onboardingCompleted ? 'Review onboarding' : 'Complete setup'} secondary onPress={() => router.push({ pathname: '/onboarding', params: { mode: 'review' } })} />
          </View>
          {!n.user && (
            <View style={{ flex: 1, flexBasis: '47%', minWidth: 0 }}>
              <Button title="Sign in or create account" onPress={() => router.push('/auth')} />
            </View>
          )}
        </View>
      </Card>

      {!!message && <View style={{ backgroundColor: C.cardInner, borderWidth: 1, borderColor: messageIsError ? C.danger : C.green, borderRadius: 14, padding: 12 }}><Text accessibilityRole="alert" style={[s.sub, { color: messageIsError ? C.danger : C.text }]}>{message}</Text></View>}
      {/* One grouped list; each accordion retains its own lazy body and scroll offset. */}
      <View onLayout={event => { sectionGroupOffset.current = event.nativeEvent.layout.y; }} style={{ backgroundColor: C.card, borderRadius: 18, overflow: 'hidden' }}>
      <ProfileSection id="profile-photo" title="Profile photo" summary={hasProfilePhoto ? 'Your photo is showing in header, Social and chat' : 'Add your photo or keep your initials'} icon={<ImagePlus color={C.text} size={22} />} {...sectionProps('profile-photo')}>
        <ProfilePhotoEditor embedded />
      </ProfileSection>
      <ProfileSection id="weekly-report" title="Weekly Report" summary={`${friendlyJourneyDate(weekStart)} to ${friendlyJourneyDate(n.todayDate)}`} icon={<CalendarRange color={C.text} size={22} />} {...sectionProps('weekly-report')}>
        <Text style={s.sub}>Nutrition, activity, progress and clear actions for next week.</Text>
        <Button title="Open weekly report" onPress={() => router.push('/weekly-report' as never)} />
      </ProfileSection>

      <ProfileSection
        id="current-journey"
        title="Current Journey"
        summary={weightRange.last === undefined ? 'Add your first weight to build your path' : `${goalName} · ${Math.round(journeyDone * 100)}% complete${expectedGoalDate ? ` · Goal ${friendlyJourneyDate(expectedGoalDate)}` : journeyGoalReached(n.profile.goal, latestWeight, goalWeight) ? ' · Goal reached' : ''}`}
        icon={<JourneyDirectionIcon goal={n.profile.goal} />}
        collapsedContent={weightRange.last !== undefined ? <CurrentJourneyCollapsed latestWeight={latestWeight} goalWeight={goalWeight} progress={journeyDone} goal={n.profile.goal} unitSystem={unitSystem} /> : undefined}
        collapsedContentHeight={50}
        {...sectionProps('current-journey')}
      >
        <CurrentJourneyCard
          goal={n.profile.goal}
          hasWeight={weightRange.last !== undefined}
          startWeight={startWeight}
          latestWeight={latestWeight}
          goalWeight={goalWeight}
          weeklyRate={weeklyRate}
          surplusKcal={journeyPace.surplusKcal}
          bulkTier={journeyPace.bulkTier ?? undefined}
          expectedGoalDate={expectedGoalDate}
          stableDays={stableDays}
          calories={n.goals.calories}
          protein={n.goals.protein}
          carbs={n.goals.carbs}
          fat={n.goals.fat}
          onEdit={openEditJourney}
          onStart={() => router.push({ pathname: '/onboarding', params: { mode: 'new' } })} unitSystem={unitSystem} dynamicExtraCalories={n.dynamicExtraCalories}
        />
      </ProfileSection>

      <YourStatsSection onExpand={expandStatsSection} onLayout={layoutStatsSection} />

      <ProfileSection id="reminders-health" title="Reminders and health sync" summary="Reminders, health connection, background steps and chat push" icon={<Bell color={C.text} size={22} />} {...sectionProps('reminders-health')}>
        <NativeIntegrationsCard embedded />
      </ProfileSection>

      <ProfileSection id="edit-journey" title="Edit Current Journey" summary={`Protein ${journeySource.proteinGoal} g · steps ${journeySource.stepsGoal} · water ${journeySource.waterGoal} ${waterUnit === 'floz' ? 'fl oz' : 'L'}`} icon={<PencilLine color={C.text} size={22} />} expanded={editJourneyExpanded} onExpandedChange={setEditJourneyExpanded} {...sectionProps('edit-journey')}>
        <Button title="Start a new journey" secondary onPress={() => router.push({ pathname: '/onboarding', params: { mode: 'new' } })} />
        <View style={s.row}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: C.text, fontWeight: '700' }}>Dynamic Calories</Text>
            <Text style={s.sub}>Real extra steps above your activity baseline raise today target. {n.dynamicExtraCalories > 0 ? `Added ${n.dynamicExtraCalories} kcal today.` : 'No extra calories added yet.'}</Text>
          </View>
          <Switch
            accessibilityLabel="Dynamic Calories toggle"
            value={dynamicOn}
            onValueChange={(value) => {
              void hapticStrongSelection();
              const ownerAtTap = n.user?.id;
              // Both flags are already persisted by the same profile mutation.
              void n.updateProfile({ dynamicCalories: value }).catch((error) => {
                if (accountRef.current !== ownerAtTap) return;
                setMessageIsError(true);
                setMessage(error instanceof Error ? error.message : 'Dynamic Calories could not save.');
              });
            }}
            trackColor={{ true: C.green, false: C.line }}
            thumbColor="#FFFFFF"
            ios_backgroundColor={C.line}
          />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          <Field label={n.profile.goal === 'gain' ? `Bulk target ${unitSystem === 'imperial' ? 'lb' : 'kg'} per week` : `Fat loss target ${unitSystem === 'imperial' ? 'lb' : 'kg'} per week`} value={fatLossRate} onChange={(value) => { journeyRevisions.current.fatLossRate++; journeyDirtyRef.current.fatLossRate = true; setFatLossRate(value); }} keyboard />
          <Field label="Protein goal g" value={proteinGoal} onChange={value => { journeyRevisions.current.proteinGoal++; setProteinGoal(value); }} keyboardType="number-pad" />
          <Field label="Fiber goal g" value={fiberGoal} onChange={value => { journeyRevisions.current.fiberGoal++; setFiberGoal(value); }} keyboardType="number-pad" />
          <Field label="Steps goal" value={stepsGoal} onChange={value => { journeyRevisions.current.stepsGoal++; setStepsGoal(value); }} keyboardType="number-pad" />
          <Field label={waterUnit === 'floz' ? 'Water goal fl oz' : 'Water goal litres'} value={waterGoal} onChange={(value) => { journeyRevisions.current.waterGoal++; journeyDirtyRef.current.waterGoal = true; setWaterGoal(value); }} keyboard />
          <Field label={unitSystem === 'imperial' ? 'Weight goal lb' : 'Weight goal kg'} value={weightGoal} onChange={(value) => { journeyRevisions.current.weightGoal++; journeyDirtyRef.current.weightGoal = true; setWeightGoal(value); }} keyboard />
        </View>
        <Button title="Save journey targets" disabled={busy} onPress={saveJourney} />
      </ProfileSection>

      <ProfileSection id="daily-target" title="Your daily target" summary={displayTargets ? `${goalDirty ? 'Preview ' : 'Saved '}${displayTargets.calories.toLocaleString()} kcal · protein ${displayTargets.protein} g · carbs ${displayTargets.carbs} g · fat ${displayTargets.fat} g${!goalDirty && n.dynamicExtraCalories > 0 ? ` · dynamic plus ${n.dynamicExtraCalories.toLocaleString()} kcal today` : ''}` : 'Add valid details to calculate your target'} badge={goalDirty ? 'Unsaved' : undefined} icon={<Target color={C.text} size={22} />} {...sectionProps('daily-target')}>
        {displayTargets ? <View style={{ gap: 4 }}><Text style={s.sub}>{manualPreview ? 'Manual target stays. Save your profile changes to use them.' : goalDirty ? 'Formula preview only. Save to use this target.' : n.dynamicExtraCalories > 0 ? `Saved base target. Dynamic Calories adds ${n.dynamicExtraCalories.toLocaleString()} kcal today for a today target of ${n.goals.calories.toLocaleString()} kcal.` : 'Saved base target.'}</Text><Text style={{ color: C.coral, fontSize: 34, fontWeight: '900' }}>{displayTargets.calories.toLocaleString()} kcal</Text><Text style={s.sub}>Protein {displayTargets.protein} g · Carbs {displayTargets.carbs} g · Fat {displayTargets.fat} g · Fiber {displayTargets.fiber ?? resolveFiberGoalG(n.profile, n.baseGoals)} g · Water {formatWaterMl(displayTargets.waterMl ?? 2500, waterUnit, 'compact')} · Steps {((goalDirty ? p.dailyStepsGoal : n.profile.dailyStepsGoal) ?? 8000).toLocaleString()}</Text></View> : <Text style={s.sub}>Enter valid details to see your daily target.</Text>}
        {p.goal === 'gain'
          ? <Text style={s.sub}>{previewPace.bulkTier} · About +{previewPace.surplusKcal.toLocaleString()} kcal surplus · Effective pace {previewPace.effectiveRateKg.toFixed(2)} kg a week · Hold 2 to 3 weeks before a 50 to 100 kcal trend adjustment.</Text>
          : p.goal === 'lose'
            ? <Text style={s.sub}>About {previewPace.deficitKcal.toLocaleString()} kcal deficit · Effective pace {previewPace.effectiveRateKg.toFixed(2)} kg a week{previewPace.capped ? ' after safety caps' : ''}.</Text>
            : null}
        <Field label="Display name" value={p.displayName} onChange={(displayName) => setP(previous => ({ ...previous, displayName }))} autoCapitalize="words" />
        <View style={[s.row, { flexWrap: 'wrap' }]}>
          {(['age', 'height', 'weight', 'targetWeight'] as const).map((key) => (
            <Field
              key={key}
              label={{ age: 'Age', height: unitSystem === 'imperial' ? 'Height (in)' : 'Height (cm)', weight: unitSystem === 'imperial' ? 'Weight (lb)' : 'Weight (kg)', targetWeight: unitSystem === 'imperial' ? 'Target weight (lb)' : 'Target weight (kg)' }[key]}
              value={rawValue(key, key === 'height' ? formatHeightDraft(p.height, unitSystem === 'imperial' ? 'in' : 'cm') : String(key === 'weight' || key === 'targetWeight' ? Number(weightValueKg(p[key], unitSystem).toFixed(1)) : p[key]))}
              onChange={(value) => { setRawField(key, value); setP(previous => ({ ...previous, [key]: value === '' ? 0 : key === 'height' ? heightCmFromInput(Number(value), unitSystem) : key === 'weight' || key === 'targetWeight' ? weightKgFromInput(Number(value), unitSystem) : Number(value) })); }}
              keyboardType={key === 'age' ? 'number-pad' : 'decimal-pad'}
            />
          ))}
        </View>
        <Field label="Body fat percent optional" value={rawValue('bodyFatPct', p.bodyFatPct === undefined ? '' : String(p.bodyFatPct))} onChange={(value) => { setRawField('bodyFatPct', value); setP(previous => ({ ...previous, bodyFatPct: value.trim() ? Number(value) : undefined })); }} keyboard />
        <Field label={unitSystem === 'imperial' ? 'Weekly rate lb per week optional' : 'Weekly rate kg per week optional'} value={rawValue('weeklyRateKg', p.weeklyRateKg === undefined ? '' : String(Number(weeklyRateValueKg(p.weeklyRateKg, unitSystem).toFixed(2))))} onChange={(value) => { setRawField('weeklyRateKg', value); setP(previous => ({ ...previous, weeklyRateKg: value.trim() ? weeklyRateKgFromInput(Number(value), unitSystem) : undefined })); }} keyboard />
        <Field label="Daily steps goal" value={rawValue('dailyStepsGoal', String(p.dailyStepsGoal ?? 8000))} onChange={(value) => { setRawField('dailyStepsGoal', value); setP(previous => ({ ...previous, dailyStepsGoal: value.trim() ? Number(value) : undefined })); }} keyboardType="number-pad" />
        
        <GenderOptions value={p.sex} calculationBasis={p.calculationBasis} onChange={(sex, calculationBasis) => setP(previous => ({ ...previous, sex, calculationBasis }))} />
        <Text style={s.sub}>How active is your day?</Text>
        <View style={{ gap: 10 }}>
          {([[1.2, 'Mostly sitting', 'Desk job or study all day', 'sitting'], [1.375, 'Lightly active', 'College, home work, some walking', 'standing'], [1.45, 'Moderately active', 'Walking daily or gym 3 to 5 days', 'walking'], [1.625, 'Very active', 'Field work or hard training most days', 'running'], [1.8, 'Dynamic movement', 'Moving all day with hard training', 'running']] as const).map(([activity, label, note, pose]) => (
            <FeedbackPressable key={activity} accessibilityRole="radio" accessibilityState={{ checked: p.activity === activity }} accessibilityLabel={label} onPress={() => { void hapticTabSelect(); setP(previous => ({ ...previous, activity })); }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: p.activity === activity ? C.text : C.line, backgroundColor: C.cardInner }}>
              <View style={{ width: 72, height: 72, borderRadius: 16, backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                <PixelAvatar spriteId={COMPANION_SPRITE_ID} size={64} pose={pose} selected={p.activity === activity} animated={focused && p.activity === activity} bare interactive={false} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={{ color: C.text, fontSize: 15, fontWeight: '800' }}>{label}</Text>
                <Text style={{ color: C.muted, fontSize: 12 }}>{note}</Text>
              </View>
              {p.activity === activity && (
                <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: C.text, borderWidth: 1, borderColor: C.text, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0, elevation: 0 }}>
                  <Text style={{ color: C.bg, fontSize: 19, fontWeight: '800' }}>✓</Text>
                </View>
              )}
            </FeedbackPressable>
          ))}
        </View>
        <Text style={s.sub}>Your focus</Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {(['lose', 'maintain', 'gain'] as const).map((goal) => (
            <FeedbackPressable key={goal} accessibilityRole="radio" accessibilityState={{ checked: p.goal === goal }} accessibilityLabel={goal === 'lose' ? 'Lose weight' : goal === 'gain' ? 'Build muscle' : 'Maintain'} onPress={() => { void hapticStrongSelection(); setP(previous => ({ ...previous, goal })); }} style={[s.pill, p.goal === goal && { backgroundColor: C.text, borderColor: C.text }]}>
              <Text style={[s.pillText, p.goal === goal && { color: C.bg }]}>{goal === 'lose' ? 'Lose weight' : goal === 'gain' ? 'Build muscle' : 'Maintain'}</Text>
            </FeedbackPressable>
          ))}
        </View>
        <Button title={showCalculation ? 'Hide calculation detail' : 'See calculation detail'} secondary onPress={() => setShowCalculation(value => !value)} />
        {showCalculation && minBurn && <TdeeBreakdown value={minBurn} />}
        {goalDirty && (
          <View style={{ backgroundColor: C.cardInner, borderColor: C.yellow, borderWidth: 1.5, borderRadius: 16, padding: 10, gap: 8 }}>
            <Text style={s.sub}>{manualPreview ? 'You changed profile details. Your manual daily target stays after save.' : 'You changed your goal settings. Save to use the new daily target.'}</Text>
            <Button title="Save my daily target" disabled={busy} onPress={() => { const ownerAtTap = n.user?.id ?? 'guest'; void act(async current => {
              const displayName = p.displayName.trim();
              if (!displayName || displayName.length > 100) throw new Error('Enter your name, up to 100 characters.');
              // Merge only the goal fields onto the latest profile, so a
              // photo or journey change made while this form was dirty is
              // not reverted by the stale form snapshot.
              const merged: Profile = { ...n.profile };
              for (const field of GOAL_FIELDS) {
                if ((p[field] ?? null) !== (savedGoalProfile[field] ?? null)) {
                  (merged as unknown as Record<string, unknown>)[field] = field === 'displayName' ? displayName : p[field];
                }
              }
              if (!Number.isInteger(merged.age) || merged.age < 18 || merged.age > 100) throw new Error('Enter a whole age between 18 and 100.');
              if (merged.dailyStepsGoal !== undefined && (!Number.isInteger(merged.dailyStepsGoal) || merged.dailyStepsGoal < 1 || merged.dailyStepsGoal > 30000)) throw new Error('Steps goal should be a whole number between 1 and 30,000.');
              if (!Number.isFinite(merged.height) || merged.height < 100 || merged.height > 250) throw new Error('Enter a height between 100 and 250 cm.');
              if (!Number.isFinite(merged.weight) || merged.weight < 30 || merged.weight > 400) throw new Error('Enter a weight between 30 and 400 kg.');
              if (!Number.isFinite(merged.targetWeight) || merged.targetWeight < 30 || merged.targetWeight > 400) throw new Error('Enter a target weight between 30 and 400 kg.');
              const directionChanged = merged.goal !== savedGoalProfile.goal
                || merged.weight !== savedGoalProfile.weight
                || merged.targetWeight !== savedGoalProfile.targetWeight;
              const directionError = directionChanged
                ? targetDirectionError(merged.goal, merged.weight, merged.targetWeight)
                : null;
              if (directionError) throw new Error(directionError);
              const submitted = { ...journeyRevisions.current };
              await n.updateGoals(calculateGoals(merged), merged);
              if (!current()) return;
              setP(current => reconcileSavedDraft(current, p, merged));
              setSavedGoalProfile(merged);
              prevExternalProfileRef.current = merged;
              setRawFields(current => clearSubmittedText(current, rawFields));
              const unchanged = (key: keyof typeof submitted) => submitted[key] === journeyRevisions.current[key];
              const units = currentUnits.current;
              if (merged.weeklyRateKg !== savedGoalProfile.weeklyRateKg && unchanged('fatLossRate')) {
                journeyDirtyRef.current.fatLossRate = false;
                setFatLossRate(String(Number(weeklyRateValueKg(merged.weeklyRateKg ?? (merged.goal === 'gain' ? 0.3 : 0.5), units.unitSystem).toFixed(2))));
              }
              if (merged.dailyStepsGoal !== savedGoalProfile.dailyStepsGoal && unchanged('stepsGoal')) setStepsGoal(String(merged.dailyStepsGoal ?? 8000));
              if (merged.targetWeight !== savedGoalProfile.targetWeight && unchanged('weightGoal')) {
                journeyDirtyRef.current.weightGoal = false;
                setWeightGoal(String(Number(weightValueKg(merged.targetWeight, units.unitSystem).toFixed(1))));
              }
            }, 'Your goals are updated.', ownerAtTap); }} />
          </View>
        )}
      </ProfileSection>

      <ProfileSection id="ai-scanner" title="AI and scanner" summary="Adaptive energy estimate and scanner settings" icon={<Sparkles color={C.text} size={22} />} {...sectionProps('ai-scanner')}>
        <IntelligenceSettings embedded />
      </ProfileSection>
      <ProfileSection id="settings" title="Settings" summary="Personal info, app settings, sources and subscription" icon={<SettingsIcon color={C.text} size={22} />} {...sectionProps('settings')}>
        <Text style={s.sub}>Open the full Settings page for account, sources, app icon and more.</Text>
        <Button title="Open Settings" onPress={() => router.push('/settings' as never)} />
      </ProfileSection>

      <ProfileSection id="account" title="Your account" summary={n.user ? (n.user.email ?? 'Signed in') : 'Local mode · sign in to sync'} icon={<CircleUserRound color={C.text} size={22} />} {...sectionProps('account')}>
        <Text style={s.sub}>{n.user ? n.user.email : 'You are in local mode on this device. Sign in with your Oakawol email account to sync with your private server.'}</Text>
        {n.user ? (
          <Button title="Sign out" secondary disabled={busy} onPress={() => void act(() => n.signOut(), 'Signed out.')} />
        ) : (
          <>
            <Button title="Sign in with email code" onPress={() => router.push('/auth' as never)} />
            {!confirmResetDemo ? (
              <Button title="Reset demo data" secondary disabled={busy} onPress={() => setConfirmResetDemo(true)} />
            ) : (
              <>
                <Text style={[s.sub, { color: C.danger, fontWeight: '800' }]}>This replaces your guest diary on this device with sample data. Your real meals and progress will be removed. This cannot be undone.</Text>
                <Button title="Confirm reset demo data" disabled={busy} onPress={() => void act(async current => { await n.resetDemo(); if (current()) setConfirmResetDemo(false); }, 'Demo restored.')} />
                <Button title="Keep my diary" secondary disabled={busy} onPress={() => setConfirmResetDemo(false)} />
              </>
            )}
          </>
        )}
      </ProfileSection>

      {n.authKind === 'oracle' && (<>
        <ProfileSection id="privacy-reports" title="Privacy" summary={`Weekly PDF email ${weeklyReportStatus === 'loading' ? 'checking' : weeklyReportStatus === 'error' ? 'unavailable' : weeklyReport ? 'on' : 'off'} · private meal photos`} icon={<ShieldCheck color={C.text} size={22} />} {...sectionProps('privacy-reports')}>
          <Text style={s.label}>Your private meal photos</Text>
          <Text style={s.sub}>Meal photos you save while signed in are stored privately on your private server for your account only. Other users cannot open them. Deleting a meal removes its photo when nothing else uses it.</Text>
          <View style={s.row}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={s.label}>Weekly PDF report email</Text>
              <Text style={s.sub}>Every Monday morning we email a PDF summary of your week to {n.user?.email}.</Text>
            </View>
            <View style={{ alignItems: 'center', gap: 3 }}>
              <Switch accessibilityLabel="Weekly PDF report email switch" value={weeklyReport === true} disabled={busy || weeklyReportStatus !== 'ready'}
                onValueChange={(value) => { void hapticStrongSelection(); const ownerAtTap = n.user?.id ?? 'guest'; void act(async current => { const saved = await n.setWeeklyReportEmail(value, ownerAtTap); if (current()) { setWeeklyReport(saved); setWeeklyReportStatus('ready'); } }, 'Weekly report email setting saved.', ownerAtTap); }}
                trackColor={{ true: C.green, false: C.line }} thumbColor="#FFFFFF" ios_backgroundColor={C.line} />
              <Text style={{ color: weeklyReportStatus === 'error' ? C.danger : weeklyReport ? C.green : C.muted, fontSize: 12, fontWeight: '900' }}>{weeklyReportStatus === 'loading' ? 'Loading' : weeklyReportStatus === 'error' ? 'Unavailable' : weeklyReport ? 'On' : 'Off'}</Text>
            </View>
          </View>
          {weeklyReportStatus === 'error' && (
            <View style={{ gap: 8 }}>
              <Text accessibilityRole="alert" style={[s.sub, { color: C.danger }]}>Could not load your weekly PDF email setting. Check your connection and try again.</Text>
              <Button title="Retry" secondary disabled={busy} onPress={loadWeeklyReportEmail} />
            </View>
          )}
        </ProfileSection>
        <ProfileSection id="danger-zone" title="Danger zone" summary="Permanently delete your account and private data" danger icon={<TriangleAlert color={C.danger} size={22} />} {...sectionProps('danger-zone')}>
          <Text style={[s.label, { color: C.danger }]}>Delete account</Text>
          <Text style={[s.sub, { color: C.text }]}>This permanently deletes your Oakawol account, diary and private meal photos from the live server. Private backups expire within 14 days. This cannot be undone.</Text>
          {!confirmDelete ? (
            <FeedbackPressable accessibilityRole="button" accessibilityLabel="Delete my account" disabled={busy} onPress={() => setConfirmDelete(true)}
              style={{ backgroundColor: C.danger, borderRadius: 14, paddingVertical: 14, alignItems: 'center' }}>
              <Text style={{ color: C.onDanger, fontSize: 14, fontWeight: '900' }}>Delete my account</Text>
            </FeedbackPressable>
          ) : (
            <>
              <Text style={[s.sub, { color: C.danger, fontWeight: '800' }]}>Type DELETE to confirm. This cannot be undone.</Text>
              <TextInput accessibilityLabel="Type DELETE to confirm account deletion" value={deleteText} onChangeText={setDeleteText} autoCapitalize="characters" autoCorrect={false}
                placeholder="DELETE" placeholderTextColor={C.muted} style={[s.input, { borderColor: C.danger, color: C.text, backgroundColor: C.dangerSurfaceInner }]} selectionColor={C.danger} cursorColor={C.danger} />
              <FeedbackPressable accessibilityRole="button" accessibilityLabel="Permanently delete my account" disabled={busy || deleteText !== 'DELETE'}
                onPress={() => void act(async current => { await n.deleteAccount(); if (current()) { setConfirmDelete(false); setDeleteText(''); } }, 'Your account and private photos were deleted.')}
                style={{ backgroundColor: deleteText === 'DELETE' ? C.danger : C.dangerSurfaceInner, borderWidth: 1, borderColor: C.danger, borderRadius: 14, paddingVertical: 14, alignItems: 'center' }}>
                <Text style={{ color: deleteText === 'DELETE' ? C.onDanger : C.muted, fontSize: 14, fontWeight: '900' }}>Permanently delete my account</Text>
              </FeedbackPressable>
              <Button title="Keep my account" secondary disabled={busy} onPress={() => { setConfirmDelete(false); setDeleteText(''); }} />
            </>
          )}
        </ProfileSection>
      </>)}
      </View>
      {/* Keep the visual footer near the action; only the first copy announces the result. */}
      {!!message && <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ backgroundColor: C.cardInner, borderWidth: 1, borderColor: messageIsError ? C.danger : C.green, borderRadius: 14, padding: 12 }}><Text style={[s.sub, { color: messageIsError ? C.danger : C.text }]}>{message}</Text></View>}
    </Page>
  );
}

// Granular section: picks only logs and streak, so logging a meal no
// longer rerenders the whole Profile form while this tab stays mounted.
const YourStatsSection = React.memo(function YourStatsSection({ onExpand, onLayout }: {
  onExpand: () => void; onLayout: (y: number) => void;
}) {
  useAppTheme();
  const d = useNutritionPick(['logs', 'streak']);
  return (
    <ProfileSection id="your-stats" title="Your stats" summary={`${d.streak.current} day streak · ${d.logs.length} meals logged`} icon={<ChartNoAxesCombined color={C.text} size={22} />} onExpand={onExpand} onLayout={onLayout}>
      <YourStatsContent />
    </ProfileSection>
  );
});

// The all-time reduction is needed only after the stats section has been
// opened. The collapsed summary above needs just diary length and streak.
const YourStatsContent = React.memo(function YourStatsContent() {
  useAppTheme();
  const d = useNutritionPick(['logs', 'streak']);
  const stats = useMemo<[string, string, string][]>(() => {
    let firstMealDate: string | undefined;
    let calories = 0;
    let protein = 0;
    for (const log of d.logs) {
      if (!firstMealDate || log.date < firstMealDate) firstMealDate = log.date;
      if (Number.isFinite(log.macros.calories)) calories += log.macros.calories;
      if (Number.isFinite(log.macros.protein)) protein += log.macros.protein;
    }
    return [
      ['Longest streak', `${d.streak.longest} days`, `Current ${d.streak.current} days`],
      ['Meals logged', String(d.logs.length), firstMealDate ? `First meal ${firstMealDate}` : 'No meals yet'],
      ['Calories consumed', `${Math.round(calories).toLocaleString()} kcal`, 'All time from your diary'],
      ['Protein consumed', `${Math.round(protein).toLocaleString()} g`, 'All time from your diary'],
    ];
  }, [d.logs, d.streak.current, d.streak.longest]);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {stats.map(([label, value, detail]) => (
        <View key={label} style={{ flexGrow: 1, flexBasis: '47%', minWidth: 0, backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 14, gap: 3 }}>
          <Text style={{ color: C.text, fontSize: 20, fontWeight: '800' }}>{value}</Text>
          <Text style={{ color: C.text, fontSize: 12, fontWeight: '700' }}>{label}</Text>
          <Text style={[s.sub, { fontSize: 11 }]}>{detail}</Text>
        </View>
      ))}
    </View>
  );
});
