import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, PanResponder, Platform, Share, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import Check from 'lucide-react-native/icons/check';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronUp from 'lucide-react-native/icons/chevron-up';
import HeartHandshake from 'lucide-react-native/icons/heart-handshake';
import Search from 'lucide-react-native/icons/search';
import Share2 from 'lucide-react-native/icons/share-2';
import X from 'lucide-react-native/icons/x';
import { useNutritionPick } from '../../src/store';
import { hapticStrongSelection, hapticTabSelect, hapticWheelTick } from '../../src/utils/haptics';
import { getReminderSettings, setRemindersEnabled } from '../../src/services/notifications';
import { ageFromDateOfBirth, formatWaterMl, HOME_NUTRIENT_PICKS, isValidClockTime, settingsSearchMatches } from '../../shared/appSettingsLogic';
import { formatHeightDraft, heightDraftCm, mergeLateLoadedField, parseLocalPersonalInfo } from '../../shared/profileDrafts';
import { playPopSound, setSoundSettings } from '../../src/utils/sounds';
import ProfileAvatar from '../ProfileAvatar';
import ProfilePhotoEditor from '../ProfilePhotoEditor';
import NativeIntegrationsCard from '../NativeIntegrationsCard';
import { IntelligenceSettings } from '../IntelligenceSettings';
import { AppUpdateCard } from '../AppUpdateCard';
import { AppVersionCard } from '../AppVersionCard';
import AnimationDiagnosticCard from '../AnimationDiagnosticCard';
import AppIconPicker from '../AppIconPicker';
import GenderOptions from '../GenderOptions';
import { useAppTheme } from '../../src/theme/ThemeContext';
import { chatMediaCacheStats, clearChatMediaCache, type ChatMediaCacheStats } from '../../src/lib/chatMediaCache';
import { chatMediaCacheSizeLabel } from '../../shared/chatMediaCacheLogic';
import { sha256 } from '../../shared/sha256';
import { videoStorageStatus } from '../../src/lib/roomChat';
import {
  videoStorageDetail,
  videoStorageFraction,
  videoStorageSizeLabel,
  type VideoStorageStatus,
} from '../../shared/videoStorage';
import { C, s, Page, Card, Heading, Button, Field } from '../ui';
import { FeedbackBanner, FeedbackPressable, type FeedbackKind } from '../Motion';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePullRefresh } from '../usePullRefresh';

const HOME_NUTRIENTS: readonly string[] = HOME_NUTRIENT_PICKS;
const OLD_LOCAL_KEY = 'oakawol.settings.local.v1';
const localKey = (accountId?: string) => `oakawol.settings.local.v2.${sha256(accountId || 'guest').slice(0, 24)}`;

const ToggleRow = React.memo(function ToggleRow({ label, detail, value, onChange }: { label: string; detail: string; value: boolean; onChange: (value: boolean) => void }) {
  useAppTheme();
  return (
    <View style={s.row}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: C.text, fontWeight: '700' }}>{label}</Text>
        <Text style={s.sub}>{detail}</Text>
      </View>
      <View style={{ alignItems: 'center', gap: 3 }}>
        <Switch
          accessibilityLabel={label}
          value={value}
          onValueChange={(next) => { void hapticStrongSelection(); onChange(next); }}
          trackColor={{ true: C.green, false: C.line }}
          thumbColor="#FFFFFF"
          ios_backgroundColor={C.line}
        />
        <Text style={{ color: value ? C.green : C.muted, fontSize: 12, fontWeight: '800' }}>{value ? 'On' : 'Off'}</Text>
      </View>
    </View>
  );
});

const ChoiceRow = React.memo(function ChoiceRow({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (value: string) => void }) {
  useAppTheme();
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.sub}>{label}</Text>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {options.map((option) => (
          <FeedbackPressable key={option} accessibilityRole="radio" accessibilityState={{ checked: value === option }} accessibilityLabel={`${label} ${option}`} onPress={() => { if (value === option) return; void hapticTabSelect(); onChange(option); }} style={[s.pill, { minHeight: 44, justifyContent: 'center' }, value === option && { backgroundColor: C.text, borderColor: C.text }]}>
            <Text style={[s.pillText, value === option && { color: C.bg }]}>{option}</Text>
          </FeedbackPressable>
        ))}
      </View>
    </View>
  );
});

const SegmentSlider = React.memo(function SegmentSlider({ label, value, min, max, step, format, onChange }: {
  label: string; value: number | null; min: number; max: number; step: number; format: (value: number) => string; onChange: (value: number) => void;
}) {
  useAppTheme();
  const steps = Math.round((max - min) / step);
  const unset = value === null;
  const safeValue = value !== null && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min;
  const widthRef = useRef(0);
  const valueRef = useRef(safeValue);
  const unsetRef = useRef(unset);
  const emittedRef = useRef<number | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const previousSafeValueRef = useRef(safeValue);
  const sliderIdentity = `${label}:${min}:${max}:${step}:${unset}`;
  const previousSliderIdentityRef = useRef(sliderIdentity);
  if (previousSliderIdentityRef.current !== sliderIdentity) {
    emittedRef.current = null;
    previousSliderIdentityRef.current = sliderIdentity;
  }
  if (previousSafeValueRef.current !== safeValue) {
    if (safeValue !== emittedRef.current) emittedRef.current = null;
    previousSafeValueRef.current = safeValue;
  }
  valueRef.current = safeValue;
  unsetRef.current = unset;
  const emit = (next: number, force = false) => {
    if (emittedRef.current === next) return;
    if (next === valueRef.current && !(force && unsetRef.current)) return;
    emittedRef.current = next;
    void hapticWheelTick();
    onChangeRef.current(next);
  };
  const setFromX = (x: number, force = false) => {
    if (!widthRef.current) return;
    const ratio = Math.max(0, Math.min(1, x / widthRef.current));
    const next = min + Math.round(ratio * steps) * step;
    emit(next, force);
  };
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => true,
    onPanResponderMove: (event, gesture) => {
      if (Math.abs(gesture.dx) > 4 && Math.abs(gesture.dx) >= Math.abs(gesture.dy)) setFromX(event.nativeEvent.locationX);
    },
    onPanResponderRelease: (event, gesture) => {
      if (Math.abs(gesture.dx) < 10 && Math.abs(gesture.dy) < 10) setFromX(event.nativeEvent.locationX, true);
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [max, min, step, steps]);
  return (
    <View style={{ gap: 8 }}>
      <View style={s.row}>
        <Text style={s.sub}>{label}</Text>
        <Text style={{ color: C.text, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{unset ? 'Not set' : format(safeValue)}</Text>
      </View>
      <View
        {...pan.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: safeValue, text: unset ? 'Not set' : format(safeValue) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={event => {
          const current = emittedRef.current ?? safeValue;
          const gridIndex = (current - min) / step;
          const nextIndex = event.nativeEvent.actionName === 'increment'
            ? Math.floor(gridIndex + 0.000001) + 1
            : Math.ceil(gridIndex - 0.000001) - 1;
          const next = unset ? current : Math.max(min, Math.min(max, min + nextIndex * step));
          emit(next, unset);
        }}
        onLayout={event => { widthRef.current = event.nativeEvent.layout.width; }}
        style={{ height: 44, justifyContent: 'center' }}
      >
        <View pointerEvents="none" style={{ flexDirection: 'row', gap: steps > 20 ? 1 : 3 }}>
          {Array.from({ length: steps + 1 }, (_, index) => {
            const segmentValue = min + index * step;
            const active = !unset && segmentValue <= safeValue;
            return <View key={segmentValue} style={{ flex: 1, height: 18, borderRadius: 4, backgroundColor: active ? C.text : C.cardInner }} />;
          })}
        </View>
      </View>
    </View>
  );
});

export default function SettingsScreen() {
  const n = useNutritionPick(['appSettings', 'dynamicCaloriesEnabled', 'profile', 'signOut', 'updateAppSettings', 'updateProfile', 'user']);
  const pullRefresh = usePullRefresh();
  const { mode } = useAppTheme();
  const settings = n.appSettings;
  const [search, setSearch] = useState('');
  const [openSection, setOpenSection] = useState('Personal Info');
  const [message, setMessageText] = useState('');
  const [messageKind, setMessageKind] = useState<FeedbackKind>('error');
  const setMessage = (text: string, kind: FeedbackKind = 'error') => {
    setMessageText(text);
    setMessageKind(kind);
  };
  const insets = useSafeAreaInsets();
  const [name, setName] = useState(n.profile.displayName);
  const [phone, setPhone] = useState('');
  const [dob, setDob] = useState('');
  const [heightUnit, setHeightUnit] = useState<'cm' | 'in'>(n.appSettings.unitSystem === 'imperial' ? 'in' : 'cm');
  // Precise draft text from formatHeightDraft, so switching cm
  // and inches and back keeps the same height. Rounding to whole
  // cm or one inch decimal used to change a saved decimal height.
  const [heightInput, setHeightInput] = useState(formatHeightDraft(n.profile.height, n.appSettings.unitSystem === 'imperial' ? 'in' : 'cm'));
  const [bodyFat, setBodyFat] = useState<number | null>(n.profile.bodyFatPct === undefined ? null : n.profile.bodyFatPct);
  const [bodyFatTouched, setBodyFatTouched] = useState(false);
  const [pendingSex, setPendingSex] = useState(n.profile.sex);
  const [pendingBasis, setPendingBasis] = useState(n.profile.calculationBasis);
  const [formOwner, setFormOwner] = useState(n.user?.id);
  const dobOwnerRef = useRef<string | null>(null);
  const phoneDirtyRef = useRef(false);
  const dobDirtyRef = useRef(false);
  const localLoadedOwnerRef = useRef<string | null>(null);
  const [localLoadedOwner, setLocalLoadedOwner] = useState<string | null>(null);
  const localDraftOwnerRef = useRef<string | null>(null);
  const [localReadAttempt, setLocalReadAttempt] = useState(0);
  const [localReadFailed, setLocalReadFailed] = useState(false);
  const phoneEditVersion = useRef(0);
  const dobEditVersion = useRef(0);
  const wakingOwnerRef = useRef<string | undefined>(n.user?.id);
  const [wakingTimeInput, setWakingTimeInput] = useState(String(n.appSettings.wakingTime ?? '8:00 AM'));
  const [chatMediaScan, setChatMediaScan] = useState<{ owner: string; stats: ChatMediaCacheStats | null } | null>(null);
  const [chatMediaRevision, setChatMediaRevision] = useState(0);
  const chatMediaStats = chatMediaScan && chatMediaScan.owner === n.user?.id ? chatMediaScan.stats : undefined;
  const [savingPersonal, setSavingPersonal] = useState(false);
  const savingPersonalRef = useRef<symbol | null>(null);
  const savingBodyFatRef = useRef<symbol | null>(null);
  const bodyFatEditVersion = useRef(0);
  const [cloudVideoStorage, setCloudVideoStorage] = useState<VideoStorageStatus | null>(null);
  const [cloudVideoStorageChecked, setCloudVideoStorageChecked] = useState(false);

  useEffect(() => {
    let active = true;
    const ownerKey = n.user?.id ?? 'guest';
    // A retry within the same account keeps typed drafts, but a switch
    // must never carry another person's phone/date into the form.
    if (localDraftOwnerRef.current !== ownerKey) {
      localDraftOwnerRef.current = ownerKey;
      dobOwnerRef.current = null;
      phoneDirtyRef.current = false;
      dobDirtyRef.current = false;
      phoneEditVersion.current += 1;
      dobEditVersion.current += 1;
      setPhone('');
      setDob('');
    }
    localLoadedOwnerRef.current = null;
    setLocalLoadedOwner(null);
    setLocalReadFailed(false);
    void AsyncStorage.removeItem(OLD_LOCAL_KEY).catch(() => undefined);
    void AsyncStorage.getItem(localKey(n.user?.id)).then((raw) => {
      if (!active || latestAccountRef.current !== n.user?.id) return;
      const parsed = parseLocalPersonalInfo(raw);
      // A late load must not erase fields typed while storage was reading.
      setPhone(current => mergeLateLoadedField(current, parsed.phone, phoneDirtyRef.current));
      setDob(current => mergeLateLoadedField(current, parsed.dob, dobDirtyRef.current));
      dobOwnerRef.current = ownerKey;
      localLoadedOwnerRef.current = ownerKey;
      // The same render must contain loaded field values and permission to
      // save. A tap from a pre-hydration render cannot overwrite the record.
      setLocalLoadedOwner(ownerKey);
    }).catch(() => { if (active && latestAccountRef.current === n.user?.id) setLocalReadFailed(true); });
    return () => { active = false; };
  }, [n.user?.id, localReadAttempt]);

  // Age from date of birth changes only when Save is pressed below.
  // Typing a date must never mutate the saved profile.

  useEffect(() => {
    if (formOwner === n.user?.id) return;
    setFormOwner(n.user?.id);
    savingPersonalRef.current = null;
    savingBodyFatRef.current = null;
    bodyFatEditVersion.current += 1;
    setSavingPersonal(false);
    setName(n.profile.displayName);
    setHeightUnit(n.appSettings.unitSystem === 'imperial' ? 'in' : 'cm');
    setHeightInput(formatHeightDraft(n.profile.height, n.appSettings.unitSystem === 'imperial' ? 'in' : 'cm'));
    setBodyFat(n.profile.bodyFatPct === undefined ? null : n.profile.bodyFatPct);
    setBodyFatTouched(false);
    setPendingSex(n.profile.sex);
    setPendingBasis(n.profile.calculationBasis);
    setMessage('');
  }, [formOwner, n.appSettings.unitSystem, n.profile.bodyFatPct, n.profile.calculationBasis, n.profile.displayName, n.profile.height, n.profile.sex, n.user?.id]);

  // Untouched personal-info fields follow the saved profile and unit system
  // when they change elsewhere, so Save cannot revert a newer value with a
  // stale field. Fields the user edited keep their typed value.
  const prevFormSourceRef = useRef({
    name: n.profile.displayName, height: n.profile.height, sex: n.profile.sex,
    basis: n.profile.calculationBasis, bodyFat: n.profile.bodyFatPct,
    unitSystem: n.appSettings.unitSystem,
  });
  useEffect(() => {
    const prev = prevFormSourceRef.current;
    const source = {
      name: n.profile.displayName, height: n.profile.height, sex: n.profile.sex,
      basis: n.profile.calculationBasis, bodyFat: n.profile.bodyFatPct,
      unitSystem: n.appSettings.unitSystem,
    };
    // On a user change the reset above owns every field. Never convert the
    // previous user's typed height into the incoming user's unit system.
    if (formOwner !== n.user?.id) { prevFormSourceRef.current = source; return; }
    if (name === prev.name && source.name !== prev.name) setName(source.name);
    if (pendingSex === prev.sex && source.sex !== prev.sex) setPendingSex(source.sex);
    if (pendingBasis === prev.basis && source.basis !== prev.basis) setPendingBasis(source.basis);
    const prevBodyFat = prev.bodyFat === undefined ? null : prev.bodyFat;
    const nextBodyFat = source.bodyFat === undefined ? null : source.bodyFat;
    if (!bodyFatTouched && bodyFat === prevBodyFat && nextBodyFat !== prevBodyFat) setBodyFat(nextBodyFat);
    if (source.unitSystem !== prev.unitSystem) {
      const nextUnit = source.unitSystem === 'imperial' ? 'in' : 'cm';
      // A profile sync can change height and units together. An
      // untouched input still represents the previous saved height;
      // use the incoming height rather than turning it into an edit.
      const currentCm = heightInput === formatHeightDraft(prev.height, heightUnit) || heightInput === formatHeightDraft(source.height, heightUnit)
        ? source.height
        : Number(heightInput) > 0
          ? heightDraftCm(heightInput, heightUnit)
          : source.height;
      setHeightUnit(nextUnit);
      setHeightInput(formatHeightDraft(currentCm, nextUnit));
    } else if (source.height !== prev.height) {
      const shownCm = Number(heightInput) > 0
        ? Math.round(heightDraftCm(heightInput, heightUnit) * 10) / 10
        : null;
      if (shownCm === Math.round(prev.height * 10) / 10) {
        setHeightInput(formatHeightDraft(source.height, heightUnit));
      }
    }
    prevFormSourceRef.current = source;
  }, [bodyFat, bodyFatTouched, formOwner, heightInput, heightUnit, n.user?.id, n.appSettings.unitSystem, n.profile.bodyFatPct, n.profile.calculationBasis, n.profile.displayName, n.profile.height, n.profile.sex, name, pendingBasis, pendingSex]);

  const saveLocal = async (nextPhone: string, nextDob: string, owner: string | undefined) => {
    await AsyncStorage.setItem(localKey(owner), JSON.stringify({ phone: nextPhone, dob: nextDob }));
  };

  const sections = useMemo(() => [
    'Personal Info', 'App Settings', 'Chat Media', 'App Updates', 'Body Fat Precision', 'AI Scanner and Provider', 'Reset Password',
    'Manage Subscription', 'Help and Support', 'Refer a Friend', 'Sources', 'About', 'Log Out',
  ], []);
  const visibleSections = useMemo(() => {
    if (!search.trim()) return sections;
    const keywords: Record<string, string> = {
      'Personal Info': 'personal info name email phone date birth dob age gender height profile photo picture',
      'App Settings': 'app settings system appearance theme dark light black white mode unit navigation sound volume day cutoff home nutrients dynamic calories fasting water hydration glass waking sleep reminder reminders notifications integrations health steps icon',
      'Chat Media': 'chat media cache storage photos videos phone offline clear cloud video download',
      'App Updates': 'app updates update version ota download new',
      'Body Fat Precision': 'body fat precision percent lean mass',
      'AI Scanner and Provider': 'gemini google ai studio api key scanner ai intelligence openai compatible provider model vision image photo json byok own key base url endpoint server scanner test connection remove key quota',
      'Reset Password': 'reset change password sign in email code login forgot',
      'Manage Subscription': 'manage subscription plan free trial cancel premium pay',
      'Help and Support': 'help support stuck sync problem contact',
      'Refer a Friend': 'refer friend invite share',
      Sources: 'sources formula calculation privacy license database',
      About: 'about version privacy license animation',
      'Log Out': 'log out logout sign out account leave',
    };
    return sections.filter((section) => settingsSearchMatches(section, keywords[section] ?? '', search));
  }, [search, sections]);
  useEffect(() => {
    if (search.trim() && visibleSections.length) setOpenSection(current => visibleSections.includes(current) ? current : visibleSections[0]!);
  }, [search, visibleSections]);

  useEffect(() => {
    wakingOwnerRef.current = n.user?.id;
    setWakingTimeInput(String(settings.wakingTime ?? '8:00 AM'));
  }, [n.user?.id, settings.wakingTime]);
  const wakingOwnerMatches = wakingOwnerRef.current === n.user?.id;
  const wakingDraftRef = useRef({ input: wakingTimeInput, saved: settings.wakingTime, update: n.updateAppSettings, accountId: n.user?.id });
  wakingDraftRef.current = wakingOwnerMatches
    ? { input: wakingTimeInput, saved: settings.wakingTime, update: n.updateAppSettings, accountId: n.user?.id }
    : { input: String(settings.wakingTime ?? '8:00 AM'), saved: settings.wakingTime, update: n.updateAppSettings, accountId: n.user?.id };
  const latestAccountRef = useRef(n.user?.id);
  latestAccountRef.current = n.user?.id;
  const soundSaveSeqRef = useRef(0);
  useEffect(() => () => {
    const draft = wakingDraftRef.current;
    // Never save one account's waking draft into the next account.
    if (draft.accountId !== latestAccountRef.current) return;
    const wakingTime = draft.input.trim();
    if (isValidClockTime(wakingTime) && wakingTime !== draft.saved) void draft.update({ wakingTime }).catch(() => undefined);
  }, []);
  useEffect(() => {
    let active = true;
    void getReminderSettings(n.user?.id, settings).then(reminder => {
      if (active && latestAccountRef.current === n.user?.id && settings.automaticReminders !== reminder.enabled) {
        void n.updateAppSettings({ automaticReminders: reminder.enabled }).catch(() => undefined);
      }
    }).catch(() => undefined);
    return () => { active = false; };
  // Sync only when the account changes. Toggle handlers sync after each change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n.user?.id]);
  useEffect(() => {
    const owner = n.user?.id;
    if (openSection !== 'Chat Media' || !owner) return;
    let alive = true;
    const current = () => alive && latestAccountRef.current === owner;
    setChatMediaScan(null);
    void chatMediaCacheStats(owner, current).then(stats => {
      if (current()) setChatMediaScan({ owner, stats });
    }).catch(() => { if (current()) setChatMediaScan({ owner, stats: null }); });
    return () => { alive = false; };
  }, [chatMediaRevision, n.user?.id, openSection]);
  useEffect(() => {
    if (openSection !== 'Chat Media') return;
    setCloudVideoStorage(null);
    setCloudVideoStorageChecked(false);
    if (!n.user?.id) return;
    let alive = true;
    void videoStorageStatus()
      .then(status => {
        if (alive) { setCloudVideoStorage(status); setCloudVideoStorageChecked(true); }
      })
      .catch(() => {
        if (alive) { setCloudVideoStorage(null); setCloudVideoStorageChecked(true); }
      });
    return () => { alive = false; };
  }, [n.user?.id, openSection]);

  const persistBodyFat = async (value: number | undefined) => {
    const owner = n.user?.id;
    if (savingBodyFatRef.current || latestAccountRef.current !== owner) return;
    const saveId = Symbol();
    savingBodyFatRef.current = saveId;
    const version = bodyFatEditVersion.current;
    const current = () => savingBodyFatRef.current === saveId && latestAccountRef.current === owner;
    try {
      await n.updateProfile({ bodyFatPct: value });
      if (!current()) return;
      if (bodyFatEditVersion.current === version) {
        if (value === undefined) setBodyFat(null);
        setBodyFatTouched(false);
      }
      setMessage(value === undefined ? 'Body fat cleared. Mifflin-St Jeor now guides your burn estimate.' : `Body fat saved at ${value}%. Katch-McArdle now guides your burn estimate.`, 'success');
    } catch (error) {
      if (current()) setMessage(error instanceof Error ? error.message : (value === undefined ? 'Body fat could not clear.' : 'Body fat could not save.'));
    } finally {
      if (savingBodyFatRef.current === saveId) savingBodyFatRef.current = null;
    }
  };

  const sectionHeader = (title: string) => (
    <FeedbackPressable
      accessibilityRole="button"
      accessibilityLabel={`Toggle ${title}`}
      accessibilityState={{ expanded: openSection === title }}
      onPress={() => { void hapticTabSelect(); setOpenSection(openSection === title ? '' : title); }}
      style={[s.row, { minHeight: 48 }]}
    >
      <Text style={[s.label, { flex: 1, minWidth: 0 }]}>{title}</Text>
      {openSection === title ? <ChevronUp color={C.muted} size={20} /> : <ChevronDown color={C.muted} size={20} />}
    </FeedbackPressable>
  );

  const sectionRowStyle = (title: string) => ({
    paddingHorizontal: 16,
    paddingVertical: 3,
    paddingBottom: openSection === title ? 16 : 3,
    gap: 12,
    borderBottomColor: C.line,
    borderBottomWidth: visibleSections.at(-1) === title ? 0 : StyleSheet.hairlineWidth,
  });

  const glassLabel = (ml: number) => formatWaterMl(ml, settings.waterUnit);
  const selectedHomeNutrients = (Array.isArray(settings.homeNutrients) ? settings.homeNutrients : []).filter((item) => HOME_NUTRIENTS.includes(item));

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <Page safeArea automaticallyAdjustKeyboardInsets={false} refreshing={pullRefresh.refreshing} onRefresh={pullRefresh.onRefresh}
      footer={message ? (
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="Dismiss message" onPress={() => setMessage('')}
          style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: Math.max(12, insets.bottom + 8), backgroundColor: C.bg }}>
          <FeedbackBanner kind={messageKind} message={message} />
        </FeedbackPressable>
      ) : undefined}>
      <Heading eyebrow="PREFERENCES" title="Settings" subtitle="Make Oakawol yours. Manage privacy, account and app preferences." />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.cardInner, borderRadius: 16, paddingHorizontal: 12, minHeight: 48 }}>
        <Search color={C.muted} size={18} />
        <TextInput
          accessibilityLabel="Search settings"
          placeholder="Search settings"
          placeholderTextColor={C.muted}
          value={search}
          onChangeText={setSearch}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          style={{ flex: 1, flexBasis: 0, minWidth: 0, color: C.text, paddingVertical: 12, fontSize: 15, lineHeight: 21, includeFontPadding: true }}
        />
        {!!search && (
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="Clear settings search" onPress={() => setSearch('')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <X color={C.muted} size={18} />
          </FeedbackPressable>
        )}
      </View>
      {visibleSections.length === 0 && <Card style={{ alignItems: 'center', paddingVertical: 24 }}><Search color={C.muted} size={24} /><Text style={s.label}>No settings match that search.</Text><Text style={[s.sub, { textAlign: 'center' }]}>Try a different word or clear your search.</Text></Card>}

      {visibleSections.length > 0 && (
      <View style={{ backgroundColor: C.card, borderRadius: 18 }}>
      {visibleSections.includes('Personal Info') && (
        <View style={sectionRowStyle('Personal Info')}>
          {sectionHeader('Personal Info')}
          {openSection === 'Personal Info' && formOwner === n.user?.id && (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <ProfileAvatar name={n.profile.displayName} userId={n.user?.id} photoUpdatedAt={n.profile.profilePhotoUpdatedAt} localPhotoUri={n.profile.profilePhotoDataUri} size={64} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} ellipsizeMode="tail" style={{ color: C.text, fontWeight: '800', fontSize: 17 }}>{n.profile.displayName}</Text>
                  <Text numberOfLines={1} ellipsizeMode="tail" style={s.sub}>{n.user?.email ?? 'Guest on this device'}{n.user ? ' · email verified by sign in' : ''}</Text>
                </View>
              </View>
              <ProfilePhotoEditor compact />
              <Field label="Full name" value={name} onChange={setName} autoCapitalize="words" />
              <Field label="Email" value={n.user?.email ?? 'Not signed in'} onChange={() => undefined} readOnly />
              <Text style={s.sub}>{n.user ? 'Email is verified through your sign in. Changing email is not available in this build.' : 'Sign in to verify an email for sync and weekly reports.'}</Text>
              <Field label="Phone with country code" value={phone} onChange={(value) => { phoneDirtyRef.current = true; phoneEditVersion.current++; setPhone(value); }} keyboardType="phone-pad" />
              <Text style={s.sub}>Phone is stored only on this device for now. WhatsApp verification is not connected yet, so no code is sent.</Text>
              <Field label="Date of birth year month day" value={dob} onChange={(value) => { dobOwnerRef.current = n.user?.id ?? 'guest'; dobDirtyRef.current = true; setDob(value); dobEditVersion.current++; }} keyboardType="numbers-and-punctuation" />
              <Text style={s.sub}>Date of birth is stored only on this device. Saving updates your profile age from this date for calculations.</Text>
              <GenderOptions value={pendingSex} calculationBasis={pendingBasis} onChange={(sex, calculationBasis) => { setPendingSex(sex); setPendingBasis(calculationBasis); }} />
              <ChoiceRow
                label="Height unit"
                options={['cm', 'in']}
                value={heightUnit}
                onChange={(value) => {
                  const next = value as 'cm' | 'in';
                  const currentCm = heightInput === formatHeightDraft(n.profile.height, heightUnit)
                    ? n.profile.height
                    : Number(heightInput) > 0
                      ? heightDraftCm(heightInput, heightUnit)
                      : n.profile.height;
                  setHeightUnit(next);
                  setHeightInput(formatHeightDraft(currentCm, next));
                }}
              />
              <Field label={heightUnit === 'cm' ? 'Height (cm)' : 'Height (in)'} value={heightInput} onChange={setHeightInput} keyboardType="decimal-pad" />
              <Button title="Save personal info" disabled={savingPersonal} onPress={() => {
                if (savingPersonalRef.current || latestAccountRef.current !== n.user?.id) return;
                if (localLoadedOwnerRef.current !== (n.user?.id ?? 'guest') || localLoadedOwner !== (n.user?.id ?? 'guest')) {
                  if (localReadFailed) {
                    setLocalReadAttempt(attempt => attempt + 1);
                    setMessage('Phone and date of birth could not be read. Retrying safely; tap Save again after they load.');
                  } else setMessage('Phone and date of birth are still loading on this device. Try Save again in a moment.');
                  return;
                }
                const heightCm = Math.round(heightDraftCm(heightInput, heightUnit) * 10) / 10;
                const heightChanged = !Number.isFinite(heightCm)
                  || Math.round(heightCm * 10) !== Math.round(n.profile.height * 10);
                if (heightChanged && (!Number.isFinite(heightCm) || heightCm < 100 || heightCm > 250)) { setMessage('Height should be between 100 and 250 cm.'); return; }
                const cleanName = name.trim();
                if (!cleanName || cleanName.length > 100) { setMessage('Enter your name, up to 100 characters.'); return; }
                const cleanPhone = phone.trim();
                const phoneDigits = cleanPhone.replace(/\D/g, '').length;
                if (cleanPhone && (!/^\+?[0-9][0-9 ()-]{6,19}$/.test(cleanPhone) || phoneDigits < 7 || phoneDigits > 15)) { setMessage('Enter a valid phone number with country code, or leave it blank.'); return; }
                const cleanDob = dob.trim();
                const dobAge = cleanDob ? ageFromDateOfBirth(cleanDob) : null;
                if (cleanDob && dobAge === null) {
                  setMessage('Enter a real date of birth with year first, then month, then day, or leave it blank.'); return;
                }
                if (dobAge !== null && (dobAge < 18 || dobAge > 100)) {
                  setMessage('Date of birth should give an age between 18 and 100 years.'); return;
                }
                const ownerAtTap = n.user?.id;
                const phoneVersionAtTap = phoneEditVersion.current;
                const dobVersionAtTap = dobEditVersion.current;
                const saveId = Symbol();
                const current = () => savingPersonalRef.current === saveId && latestAccountRef.current === ownerAtTap;
                savingPersonalRef.current = saveId;
                setSavingPersonal(true);
                void (async () => {
                  let profileSaved = false;
                  try {
                    const patch: Parameters<typeof n.updateProfile>[0] = {};
                    if (cleanName !== n.profile.displayName) patch.displayName = cleanName;
                    if (heightChanged) patch.height = heightCm;
                    if (pendingSex !== n.profile.sex) patch.sex = pendingSex;
                    if (pendingBasis !== n.profile.calculationBasis) patch.calculationBasis = pendingBasis;
                    if (dobAge !== null && dobAge !== n.profile.age) patch.age = dobAge;
                    if (Object.keys(patch).length) await n.updateProfile(patch);
                    profileSaved = true;
                    if (!current()) return;
                    await saveLocal(cleanPhone, cleanDob, ownerAtTap);
                    if (!current()) return;
                    // Newer keystrokes during an in-flight save belong to
                    // the next save, not the older normalized payload.
                    if (phoneEditVersion.current === phoneVersionAtTap) {
                      phoneDirtyRef.current = false;
                      setPhone(cleanPhone);
                    }
                    if (dobEditVersion.current === dobVersionAtTap) {
                      dobDirtyRef.current = false;
                      setDob(cleanDob);
                    }
                    setMessage('Personal info saved. Phone and date of birth stay on this device.', 'success');
                  } catch (error) {
                    if (!current()) return;
                    const detail = error instanceof Error ? error.message : 'Could not save personal info.';
                    setMessage(profileSaved ? `Profile saved, but phone and date of birth could not save on this device. ${detail}` : detail, profileSaved ? 'info' : 'error');
                  } finally {
                    if (savingPersonalRef.current === saveId) {
                      savingPersonalRef.current = null;
                      setSavingPersonal(false);
                    }
                  }
                })();
              }} />
            </>
          )}
        </View>
      )}

      {visibleSections.includes('App Settings') && (
        <View style={sectionRowStyle('App Settings')}>
          {sectionHeader('App Settings')}
          {openSection === 'App Settings' && (
            <>
              <Text style={s.label}>System</Text>
              <Text style={s.sub}>Appearance follows your phone. Pure Black in dark mode and Pure White in light mode.</Text>
              <AppIconPicker />
              <ChoiceRow label="Unit system" options={['Metric', 'Imperial']} value={settings.unitSystem === 'metric' ? 'Metric' : 'Imperial'} onChange={(value) => { const ownerAtTap = n.user?.id; void n.updateAppSettings({ unitSystem: value === 'Metric' ? 'metric' : 'imperial' }).catch((error) => { if (latestAccountRef.current === ownerAtTap) setMessage(error instanceof Error ? error.message : 'Unit system could not save.'); }); }} />
              <ChoiceRow label="Navigation bar style" options={['Floating', 'Classic']} value={settings.navigationStyle === 'floating' ? 'Floating' : 'Classic'} onChange={(value) => { const ownerAtTap = n.user?.id; void n.updateAppSettings({ navigationStyle: value === 'Floating' ? 'floating' : 'classic' }).catch((error) => { if (latestAccountRef.current === ownerAtTap) setMessage(error instanceof Error ? error.message : 'Navigation bar style could not save.'); }); }} />
              <ToggleRow label="Sound effects" detail="Gentle sounds for saved meals, water and wins." value={settings.soundEffects} onChange={(soundEffects) => {
                const ownerAtTap = n.user?.id;
                const seq = ++soundSaveSeqRef.current;
                const prevEnabled = settings.soundEffects;
                const prevVolume = settings.soundVolume;
                setSoundSettings(soundEffects, prevVolume);
                void n.updateAppSettings({ soundEffects }).catch((error) => {
                  if (latestAccountRef.current !== ownerAtTap) return;
                  if (soundSaveSeqRef.current === seq) setSoundSettings(prevEnabled, prevVolume);
                  setMessage(error instanceof Error ? error.message : 'Sound effects could not save.');
                });
                if (soundEffects) void playPopSound();
              }} />
              <SegmentSlider label="Sound volume" value={Math.round(settings.soundVolume * 10)} min={0} max={10} step={1} format={(value) => `${value * 10}%`} onChange={(value) => {
                const ownerAtTap = n.user?.id;
                const seq = ++soundSaveSeqRef.current;
                const prevEnabled = settings.soundEffects;
                const prevVolume = settings.soundVolume;
                setSoundSettings(prevEnabled, value / 10);
                void n.updateAppSettings({ soundVolume: value / 10 }).catch((error) => {
                  if (latestAccountRef.current !== ownerAtTap) return;
                  if (soundSaveSeqRef.current === seq) setSoundSettings(prevEnabled, prevVolume);
                  setMessage(error instanceof Error ? error.message : 'Sound volume could not save.');
                });
                void playPopSound();
              }} />

              <Text style={[s.label, { color: C.text, marginTop: 8 }]}>Features</Text>
              <SegmentSlider label="Day cutoff hour" value={settings.dayCutoffHour} min={0} max={6} step={1} format={(value) => `${String(value).padStart(2, '0')}:00`} onChange={(dayCutoffHour) => { const ownerAtTap = n.user?.id; void n.updateAppSettings({ dayCutoffHour }).catch((error) => { if (latestAccountRef.current === ownerAtTap) setMessage(error instanceof Error ? error.message : 'Day cutoff hour could not save.'); }); }} />
              <Text style={s.sub}>Meals and water logged before this hour count toward the previous diary day.</Text>

              <Text style={[s.label, { color: C.text, marginTop: 8 }]}>Nutrition</Text>
              <Text style={s.sub}>Home nutrients. Pick up to 2 extra nutrients to show on Home. Already on Home: calories, protein, fiber, carbs, fats, sugar and water.</Text>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                {HOME_NUTRIENTS.map((nutrient) => {
                  const selectedNutrients = selectedHomeNutrients;
                  const active = selectedNutrients.includes(nutrient);
                  return (
                    <FeedbackPressable
                      key={nutrient}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: active }}
                      accessibilityLabel={`Home nutrient ${nutrient}`}
                      onPress={() => {
                        void hapticTabSelect();
                        const next = active
                          ? selectedNutrients.filter((item) => item !== nutrient)
                          : selectedNutrients.length >= 2
                            ? [...selectedNutrients.slice(1), nutrient]
                            : [...selectedNutrients, nutrient];
                        const ownerAtTap = n.user?.id;
                        void n.updateAppSettings({ homeNutrients: next }).catch((error) => { if (latestAccountRef.current === ownerAtTap) setMessage(error instanceof Error ? error.message : 'Home nutrients could not save.'); });
                      }}
                      style={[s.pill, { flexDirection: 'row', alignItems: 'center', gap: 5 }, active && { backgroundColor: C.text, borderColor: C.text }]}
                    >
                      {active && <Check color={C.bg} size={13} />}
                      <Text style={[s.pillText, active && { color: C.bg }]}>{nutrient}</Text>
                    </FeedbackPressable>
                  );
                })}
              </View>
              <ToggleRow
                label="Dynamic Calories"
                detail="Adjusts your eating target with daily steps and activity."
                value={n.dynamicCaloriesEnabled}
                onChange={(dynamicCalories) => {
                  const ownerAtTap = n.user?.id;
                  // updateProfile writes the profile and settings flag in one mutation.
                  void n.updateProfile({ dynamicCalories }).catch((error) => { if (latestAccountRef.current === ownerAtTap) setMessage(error instanceof Error ? error.message : 'Dynamic Calories could not save.'); });
                }}
              />
              <ToggleRow label="Fasting tracker" detail="Shows a fasting timer on the Nutrition tab." value={settings.fastingTracker} onChange={(fastingTracker) => { const ownerAtTap = n.user?.id; void n.updateAppSettings({ fastingTracker }).catch((error) => { if (latestAccountRef.current === ownerAtTap) setMessage(error instanceof Error ? error.message : 'Fasting tracker could not save.'); }); }} />
              <ChoiceRow label="Hydration unit" options={['ml', 'fl oz']} value={settings.waterUnit === 'ml' ? 'ml' : 'fl oz'} onChange={(value) => { const ownerAtTap = n.user?.id; void n.updateAppSettings({ waterUnit: value === 'ml' ? 'ml' : 'fl oz' === value ? 'floz' : 'ml' }).catch((error) => { if (latestAccountRef.current === ownerAtTap) setMessage(error instanceof Error ? error.message : 'Hydration unit could not save.'); }); }} />
              <Text style={s.sub}>Glass size</Text>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                {[100, 150, 200, 250, 300].map((ml) => (
                  <FeedbackPressable key={ml} accessibilityRole="radio" accessibilityState={{ checked: settings.glassSizeMl === ml }} accessibilityLabel={`Glass size ${glassLabel(ml)}`} onPress={() => { if (settings.glassSizeMl === ml) return; const ownerAtTap = n.user?.id; void hapticWheelTick(); void n.updateAppSettings({ glassSizeMl: ml }).catch((error) => { if (latestAccountRef.current === ownerAtTap) setMessage(error instanceof Error ? error.message : 'Glass size could not save.'); }); }} style={[s.pill, settings.glassSizeMl === ml && { backgroundColor: C.text, borderColor: C.text }]}>
                    <Text style={[s.pillText, settings.glassSizeMl === ml && { color: C.bg }]}>{glassLabel(ml)}</Text>
                  </FeedbackPressable>
                ))}
              </View>

              <Text style={[s.label, { color: C.text, marginTop: 8 }]}>Notifications and Reminders</Text>
              <Field label="Waking time" keyboardType="numbers-and-punctuation" value={wakingOwnerMatches ? wakingTimeInput : String(settings.wakingTime ?? '8:00 AM')} onChange={(value) => { wakingOwnerRef.current = n.user?.id; setWakingTimeInput(value); }} onBlur={() => {
                if (!wakingOwnerMatches || wakingOwnerRef.current !== n.user?.id) return;
                const wakingTime = wakingTimeInput.trim();
                if (!isValidClockTime(wakingTime) || wakingTime === settings.wakingTime) return;
                const ownerAtTap = n.user?.id;
                void n.updateAppSettings({ wakingTime }).catch((error) => { if (latestAccountRef.current === ownerAtTap) setMessage(error instanceof Error ? error.message : 'Waking time could not save.'); });
              }} />
              {wakingOwnerMatches && !isValidClockTime(wakingTimeInput) && <Text style={s.sub}>Use a full time like 8:00 AM. Your last valid reminder schedule stays active.</Text>}
              <SegmentSlider label="Reminder frequency per day" value={settings.reminderFrequency} min={1} max={6} step={1} format={(value) => `${value} times`} onChange={(reminderFrequency) => { const ownerAtTap = n.user?.id; void n.updateAppSettings({ reminderFrequency }).catch((error) => { if (latestAccountRef.current === ownerAtTap) setMessage(error instanceof Error ? error.message : 'Reminder frequency could not save.'); }); }} />
              <ToggleRow
                label="Automatic reminders"
                detail="Meal and water reminders on this device. Permission is asked when you turn this on."
                value={settings.automaticReminders}
                onChange={(automaticReminders) => {
                  const ownerAtTap = n.user?.id;
                  const draftWaking = wakingOwnerMatches && wakingOwnerRef.current === ownerAtTap ? wakingTimeInput.trim() : '';
                  const effectiveSettings = isValidClockTime(draftWaking) && draftWaking !== settings.wakingTime
                    ? { ...settings, wakingTime: draftWaking }
                    : settings;
                  if (effectiveSettings !== settings) {
                    void n.updateAppSettings({ wakingTime: draftWaking }).catch(() => undefined);
                  }
                  void setRemindersEnabled(automaticReminders, ownerAtTap, effectiveSettings)
                    .then(async (reminder) => {
                      if (latestAccountRef.current !== ownerAtTap) return;
                      await n.updateAppSettings({ automaticReminders: reminder.enabled });
                      if (latestAccountRef.current === ownerAtTap) setMessage(reminder.enabled ? 'Reminders are on for this device.' : 'Reminders are off.', 'success');
                    })
                    .catch(async (error) => {
                      if (latestAccountRef.current !== ownerAtTap) return;
                      const reminder = await getReminderSettings(ownerAtTap, settings).catch(() => null);
                      if (latestAccountRef.current !== ownerAtTap) return;
                      if (reminder) await n.updateAppSettings({ automaticReminders: reminder.enabled }).catch(() => undefined);
                      if (latestAccountRef.current === ownerAtTap) setMessage(error instanceof Error ? error.message : 'Reminders could not change.');
                    });
                }}
              />
              <Text style={s.sub}>Reminder times start after your waking time and spread through the day by your chosen frequency.</Text>

              <Text style={[s.label, { color: C.text, marginTop: 8 }]}>Integrations</Text>
              <Text style={s.sub}>Health, notifications and phone tracking are below.</Text>
            </>
          )}
        </View>
      )}
      {visibleSections.includes('App Settings') && openSection === 'App Settings' && <NativeIntegrationsCard />}

      {visibleSections.includes('Chat Media') && (
        <View style={sectionRowStyle('Chat Media')}>
          {sectionHeader('Chat Media')}
          {openSection === 'Chat Media' && (
            <>
              <Text style={{ color: C.text, fontWeight: '900', fontSize: 18, lineHeight: 23, includeFontPadding: true }}>Chat media on phone</Text>
              <Text style={s.sub}>Cached photos and videos can open offline. Large videos normally stream instead of keeping a complete playback copy.</Text>
              {n.user ? (
                <>
                  <View style={{ backgroundColor: C.cardInner, borderRadius: 16, padding: 16, gap: 5 }}>
                    <Text style={{ color: C.text, fontWeight: '900', fontSize: 17, lineHeight: 22, includeFontPadding: true }}>
                      {chatMediaStats ? `${chatMediaStats.photos} photos · ${chatMediaStats.videos} videos`
                        : chatMediaStats === null ? 'Storage unavailable' : 'Checking storage…'}
                    </Text>
                    <Text style={s.sub}>{chatMediaStats ? `${chatMediaCacheSizeLabel(chatMediaStats.bytes)} on this phone${chatMediaStats.chats ? ` · ${chatMediaStats.chats} ${chatMediaStats.chats === 1 ? 'chat' : 'chats'}` : ''}`
                      : 'Local photos and videos on this phone'}</Text>
                  </View>
                  <Button
                    title="Clear chat media cache"
                    secondary
                    onPress={() => {
                      void hapticStrongSelection();
                      const cleared = clearChatMediaCache(n.user?.id);
                      setChatMediaScan(null);
                      setChatMediaRevision(value => value + 1);
                      if (cleared) setMessage('Chat media cache cleared. Media can cache again when you open a chat.', 'success');
                      else setMessage('Some cached files could not be cleared. Please try again.');
                    }}
                  />
                  <View style={{ backgroundColor: C.cardInner, borderRadius: 16, padding: 16, gap: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Text style={{ flex: 1, minWidth: 0, color: C.text, fontWeight: '900', fontSize: 17, lineHeight: 22, includeFontPadding: true }}>
                        Cloud video storage
                      </Text>
                      <Text style={{ color: cloudVideoStorage?.alertLevel ? C.danger : C.coral, fontWeight: '900', fontSize: 14, lineHeight: 19, fontVariant: ['tabular-nums'], includeFontPadding: true }}>
                        {cloudVideoStorage
                          ? `${videoStorageSizeLabel(cloudVideoStorage.usedBytes)} of ${videoStorageSizeLabel(cloudVideoStorage.freeBytes)}`
                          : cloudVideoStorageChecked ? 'Unavailable' : 'Checking'}
                      </Text>
                    </View>
                    <View style={{ height: 8, borderRadius: 999, overflow: 'hidden', backgroundColor: C.card }}>
                      <View style={{
                        width: `${cloudVideoStorage ? Math.round(videoStorageFraction(cloudVideoStorage) * 100) : 0}%`,
                        height: '100%',
                        borderRadius: 999,
                        backgroundColor: cloudVideoStorage?.alertLevel ? C.danger : C.green,
                      }} />
                    </View>
                    <Text style={s.sub}>{cloudVideoStorageChecked && !cloudVideoStorage ? 'Could not check cloud storage. Reopen Chat Media to retry.' : videoStorageDetail(cloudVideoStorage)}</Text>
                    {!!cloudVideoStorage?.configured && (cloudVideoStorage.cloudVideos > 0 || cloudVideoStorage.serverVideos > 0) && (
                      <Text style={s.sub}>
                        {cloudVideoStorage.cloudVideos} cloud videos · {cloudVideoStorage.serverVideos} server videos
                      </Text>
                    )}
                  </View>
                  <Text style={s.sub}>Saved media stays private inside this app for your account. It clears when you log out or switch account.</Text>
                </>
              ) : (
                <Text style={s.sub}>Sign in to save chat media on this phone.</Text>
              )}
            </>
          )}
        </View>
      )}

      {visibleSections.includes('App Updates') && (
        <>
          <View style={sectionRowStyle('App Updates')}>{sectionHeader('App Updates')}</View>
          {openSection === 'App Updates' && <AppUpdateCard />}
        </>
      )}

      {visibleSections.includes('Body Fat Precision') && (
        <View style={sectionRowStyle('Body Fat Precision')}>
          {sectionHeader('Body Fat Precision')}
          {openSection === 'Body Fat Precision' && formOwner === n.user?.id && (
            <>
              <Text style={s.sub}>Slide in one percent steps. Each step gives a small haptic tick so you can feel the number.</Text>
              <SegmentSlider label="Body fat" value={bodyFat} min={5} max={60} step={1} format={(value) => `${!bodyFatTouched && n.profile.bodyFatPct !== undefined ? n.profile.bodyFatPct : value}%`} onChange={(value) => { bodyFatEditVersion.current += 1; setBodyFatTouched(true); setBodyFat(value); }} />
              <Text style={s.sub}>With body fat saved, resting burn uses Katch-McArdle from lean mass. Without it, resting burn uses Mifflin-St Jeor from weight, height, age and sex.</Text>
              <Button title="Save body fat" onPress={() => {
                if (bodyFat === null) { setMessage('Move the body fat slider first, then save.'); return; }
                if (!bodyFatTouched) { setMessage(n.profile.bodyFatPct === undefined ? 'Move the body fat slider first, then save.' : `Body fat already saved at ${n.profile.bodyFatPct}%.`, n.profile.bodyFatPct === undefined ? 'error' : 'success'); return; }
                void persistBodyFat(bodyFat);
              }} />
              <Button title="Clear body fat and use Mifflin-St Jeor" secondary disabled={bodyFat === null} onPress={() => void persistBodyFat(undefined)} />
            </>
          )}
        </View>
      )}

      {visibleSections.includes('AI Scanner and Provider') && (
        <>
          <View style={sectionRowStyle('AI Scanner and Provider')}>{sectionHeader('AI Scanner and Provider')}</View>
          {openSection === 'AI Scanner and Provider' && <IntelligenceSettings />}
        </>
      )}

      {visibleSections.includes('Reset Password') && (
        <View style={sectionRowStyle('Reset Password')}>
          {sectionHeader('Reset Password')}
          {openSection === 'Reset Password' && (
            <>
              <Text style={s.sub}>Your Oakawol account signs in with a one time email code, so there is no password to reset. Sign out and request a fresh code whenever you need access.</Text>
              {n.user
                ? <Text style={s.sub}>You are signed in as {n.user.email}.</Text>
                : <Button title="Go to sign in" secondary onPress={() => router.push('/auth')} />}
            </>
          )}
        </View>
      )}

      {visibleSections.includes('Manage Subscription') && (
        <View style={sectionRowStyle('Manage Subscription')}>
          {sectionHeader('Manage Subscription')}
          {openSection === 'Manage Subscription' && (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <HeartHandshake color={C.green} size={24} />
                <Text style={{ color: C.text, fontWeight: '800', fontSize: 17 }}>Free for friends</Text>
              </View>
              <Text style={s.sub}>Oakawol Calorie Tracker is free for you and your friends right now. There is no paid plan, no trial clock and nothing to cancel. If a paid plan ever arrives, it will be explained here before any charge.</Text>
            </>
          )}
        </View>
      )}

      {visibleSections.includes('Help and Support') && (
        <View style={sectionRowStyle('Help and Support')}>
          {sectionHeader('Help and Support')}
          {openSection === 'Help and Support' && (
            <>
              <Text style={s.sub}>Stuck on a number or a sync. Check Sources below for how targets are calculated, then check Integrations for health connection state.</Text>
              <Text style={s.sub}>For account or photo help, sign in with your Oakawol email and mention the date and screen where the problem happened.</Text>
              <SupportSummaryButton mode={mode} />
            </>
          )}
        </View>
      )}

      {visibleSections.includes('Refer a Friend') && (
        <View style={sectionRowStyle('Refer a Friend')}>
          {sectionHeader('Refer a Friend')}
          {openSection === 'Refer a Friend' && (
            <>
              <Text style={s.sub}>Invite a friend to grow their own cozy garden of habits with you.</Text>
              <Button title="Share Oakawol with a friend" onPress={() => void Share.share({ message: 'Try Oakawol Calorie Tracker with me. Cozy pixel garden, honest nutrition targets, weekly reports and milestones we can cheer on together.' }).catch(() => undefined)} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Share2 color={C.muted} size={16} />
                <Text style={s.sub}>Sharing opens your device share sheet. Nothing is sent without your tap.</Text>
              </View>
            </>
          )}
        </View>
      )}

      {visibleSections.includes('Sources') && (
        <View style={sectionRowStyle('Sources')}>
          {sectionHeader('Sources')}
          {openSection === 'Sources' && (
            <>
              <Text style={s.label}>Calculation Sources</Text>
              <Text style={s.sub}>Every formula below is written in our own words so you can check your targets.</Text>
              <Text style={{ color: C.text, fontWeight: '800' }}>Resting burn with Mifflin-St Jeor</Text>
              <Text style={s.sub}>Men: BMR = 5 + 10 x weight kg + 6.25 x height cm - 5 x age.</Text>
              <Text style={s.sub}>Women: BMR = -161 + 10 x weight kg + 6.25 x height cm - 5 x age.</Text>
              <Text style={s.sub}>When body fat is saved, Katch-McArdle estimates resting burn from lean mass instead.</Text>
              <Text style={{ color: C.text, fontWeight: '800' }}>BMI</Text>
              <Text style={s.sub}>BMI = weight kg divided by height in metres squared. BMI helps choose fitness goals and protein basis.</Text>
              <Text style={{ color: C.text, fontWeight: '800' }}>Daily calorie targets</Text>
              <Text style={s.sub}>Maintenance TDEE = BMR x activity factor. Weight loss calories subtract a factor times your recommended fat loss rate. Muscle gain surplus is about weekly gain kg x 1000. Lean Bulk is 0.25 to 0.35 kg a week and about +250 to +350 kcal. Steady Bulk is 0.40 to 0.50 kg and about +400 to +500 kcal. Fast Bulk is 0.55 to 0.75 kg and about +550 to +750 kcal with more fat gain likely. Hold the target for 2 to 3 weeks and adjust by 50 to 100 kcal only with enough weigh-ins and food logging.</Text>
              <Text style={s.sub}>Activity factors: little or no activity 1.2 · lightly active 1.375 · moderately active 1.45 · very active 1.625 · dynamic movement 1.8.</Text>
              <Text style={{ color: C.text, fontWeight: '800' }}>Protein</Text>
              <Text style={s.sub}>Standard protein = weight x goal factor. When BMI is above 27.5, lean body mass is used instead. Men lean mass = 0.407 x weight + 0.267 x height - 19.2. Women lean mass = 0.252 x weight + 0.473 x height - 48.3. A custom protein goal replaces the standard value. For muscle gain a custom value is kept inside 1.6 to 2.2 g per kg of the same basis. The final protein goal is also capped at 40 percent of daily calories.</Text>
              <Text style={s.sub}>Goal factors: lose weight 1.6 g per kg · gain muscle 2.0 g per kg · maintain weight 1.4 g per kg. The result is rounded to the nearest 5 g before the calorie cap.</Text>
              <Text style={{ color: C.text, fontWeight: '800' }}>Fat</Text>
              <Text style={s.sub}>Fat goal = weight x 0.7 g per kg with a minimum of 30 g a day. Above BMI 27.5 the same 0.7 factor uses lean body mass.</Text>
              <Text style={{ color: C.text, fontWeight: '800' }}>Fiber</Text>
              <Text style={s.sub}>Men: 30 g a day under age 50 and 25 g a day at 50 plus. Women: 25 g a day under age 50 and 21 g a day at 50 plus.</Text>
              <Text style={{ color: C.text, fontWeight: '800' }}>AI Coach</Text>
              <Text style={s.sub}>AI Coach text tries Gemini 3.5 Flash Lite first. Cloudflare Workers AI Gemma 4 26B is the fallback. Voice conversation uses Gemini 4 Live first with Gemini 3.8 Live as backup. It sends live microphone audio and a compact diary summary through the private Oakawol server. Raw voice is not stored. The transcript is saved in your AI Coach history.</Text>
              <Text style={{ color: C.text, fontWeight: '800' }}>Food photo scanning</Text>
              <Text style={s.sub}>GPT-6 Luna through Pollinations reads food photos and packet label photos first. If GPT-6 Luna is unavailable, returns an unusable answer, or an exact pack cannot be validated, the same photo automatically goes to Qwen3.7 Flash through Vercel AI Gateway, then Google Gemini 3.5 Flash Lite, then Command A Vision. If packaged food is detected, the server also searches Exa on the web to match one exact pack and fill weight, serving, sodium and other nutrition. Open Food Facts is a search fallback. Ambiguous packs stay unknown and ask for the back label. For two packet photos, printed back label numbers always win and search only fills missing values. Food voice logging sends live microphone audio through the private Oakawol server to Gemini Transcribe Live 1 for words only. If live words pause, the same recording on your phone goes to Gemini Transcribe 1 instead. Typed food logging and voice food logging use GPT-6 Luna to find each food and quantity. Branded packaged or restaurant items are searched on Exa for exact nutrition with a Web matched badge. Home meals stay AI estimates with no web search. Qwen3.7 Flash and then Gemini text are parser fallbacks. AI Coach does not use GPT-6 Luna. Generated food images use FLUX.2 klein 4B and reuse a cached image for the same food and quantity. Raw voice is not stored by Oakawol. Free tier content may be used by Google to improve products. If an exact pack cannot be matched safely, the app asks you to scan the back label or check the label numbers before saving. Numbers are always shown for you to check and edit before saving.</Text>
              <Text style={{ color: C.text, fontWeight: '800' }}>Companion and profile photo</Text>
              <Text style={s.sub}>The companion sprite was generated for Oakawol Calorie Tracker and finished by Oakawol. Your profile photo is stored privately with your account and is shown only to you and members of chat rooms you join.</Text>
              <Text style={{ color: C.text, fontWeight: '800' }}>Chat media on phone</Text>
              <Text style={s.sub}>Chat photos stay on the private server. Chat videos up to 500 MB upload in safe parts while the app stays open. The final video targets 100 MB with best quality kept when a long video needs more space. Final chat videos use private Cloudflare storage when it is connected and stay on the private server when it is not. Only room members can ask the server for a short signed video link. Private app storage can retain up to 30 photo groups and 30 video playback copies per chat, plus up to 200 thumbnails of each type. Recent items may preload, depending on size. Large videos usually stream; older media can cache when opened. You can clear this cache in Settings. It also clears on logout, account switch and account deletion.</Text>
              <Text style={{ color: C.text, fontWeight: '800' }}>Food database sources</Text>
              <Text style={s.sub}>Barcode and packaged product data: Open Food Facts contributors. Database licence: Open Database License. Product page: world.openfoodfacts.org. Crowd sourced label data can be wrong or incomplete, so the app shows warnings and lets you correct it.</Text>
              <Text style={s.sub}>Generic food nutrition: U.S. Department of Agriculture, Agricultural Research Service, FoodData Central. Data are public domain under CC0 1.0. Source: fdc.nal.usda.gov.</Text>
              <Text style={s.sub}>Indian dishes, street food, restaurant servings and world fruits: Oakawol curated serving estimates. Home recipe oil, ghee, sugar and portion size can change the real number.</Text>
              <Text style={s.sub}>Indian Food Composition Tables 2017 by ICMR National Institute of Nutrition is a reference for Indian ingredients. Its table values are not copied into this app because electronic product use needs prior written permission.</Text>
              <Text style={s.sub}>Your corrected barcode products stay saved on this phone and appear again on the next scan.</Text>
              <View style={{ backgroundColor: C.cardInner, borderRadius: 12, padding: 12 }}>
                <Text style={[s.sub, { color: C.text }]}>Important note: these are estimates and individual needs vary. Talk to a qualified healthcare professional before making big changes to food, training or medication.</Text>
              </View>
            </>
          )}
        </View>
      )}

      {visibleSections.includes('About') && (
        <View style={sectionRowStyle('About')}>
          {sectionHeader('About')}
          {openSection === 'About' && (
            <>
              <AppVersionCard />
              {__DEV__ && <AnimationDiagnosticCard />}
              <Text style={s.sub}>A cozy pixel companion for food, training, water, recovery and steady progress.</Text>
              <Text style={s.sub}>Built first for oakawol and friends. Honest numbers, no fake connections and a garden that grows with your habits.</Text>
              <Text style={{ color: C.text, fontWeight: '800' }}>License</Text>
              <Text style={s.sub}>Personal use build shared with friends. App code and artwork stay with their owners unless a file says otherwise.</Text>
              <Text style={s.sub}>Animated weather icons: Meteocons by Bas Milius. MIT License. Weather data: Open Meteo.</Text>
              <Text style={{ color: C.text, fontWeight: '800' }}>Privacy</Text>
              <Text style={s.sub}>Guest data stays on this device. Signed in meal photos are private to your account on your private server. Recent chat photos and videos also stay in private app storage on this phone for offline opening. Scanner keys you save stay in secure device storage and are never built into the app. Meal photos go to the scanner saved in AI and scanner settings. Health data from Apple Health or Health Connect is used only for your steps, active calories, weight and recovery and to save meals and weight you log. It is not sold.</Text>
            </>
          )}
        </View>
      )}

      {visibleSections.includes('Log Out') && (
        <View style={sectionRowStyle('Log Out')}>
          {sectionHeader('Log Out')}
          {openSection === 'Log Out' && (
            n.user ? (
              <>
                <Text style={s.sub}>Signed in as {n.user.email}. Your synced diary stays safe on your account.</Text>
                <Button title="Log out" onPress={() => void n.signOut().then(() => setMessage('Logged out. See you soon.', 'success')).catch((error) => setMessage(error instanceof Error ? error.message : 'Log out failed.'))} />
              </>
            ) : (
              <>
                <Text style={s.sub}>You are browsing as a guest on this device, so there is no account session to log out.</Text>
                <Button title="Sign in" secondary onPress={() => router.push('/auth')} />
              </>
            )
          )}
        </View>
      )}
      </View>
      )}
    </Page>
    </KeyboardAvoidingView>
  );
}

// Granular button: the meal count is read only for the share text, so
// picking logs here keeps a new meal from rerendering all of Settings.
const SupportSummaryButton = React.memo(function SupportSummaryButton({ mode }: { mode: string }) {
  const d = useNutritionPick(['logs', 'user']);
  return <Button title="Share a support summary" secondary onPress={() => void Share.share({ message: `Oakawol Calorie Tracker support. Account ${d.user?.email ?? 'guest'}. Meals ${d.logs.length}. Theme ${mode}.` }).catch(() => undefined)} />;
});
