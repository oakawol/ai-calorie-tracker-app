import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform, Text, useWindowDimensions, View } from 'react-native';
import ArrowDown from 'lucide-react-native/icons/arrow-down';
import ArrowUp from 'lucide-react-native/icons/arrow-up';
import Bell from 'lucide-react-native/icons/bell';
import Check from 'lucide-react-native/icons/check';
import HeartPulse from 'lucide-react-native/icons/heart-pulse';
import RotateCcw from 'lucide-react-native/icons/rotate-ccw';
import Smartphone from 'lucide-react-native/icons/smartphone';
import { useNutritionPick } from '../src/store';
import { getReminderSettings, setRemindersEnabled, type ReminderSettings } from '../src/services/notifications';
import { getHealthStatus, HEALTH_PROVIDER_NAME, openHealthConnectSettings, requestHealthAccess, setHealthEnabled, type HealthStatus } from '../src/services/healthKit';
import { hapticTabSelect } from '../src/utils/haptics';
import { Card, Button, C, s } from './ui';
import { disableBackgroundSteps, enableBackgroundSteps, getBackgroundStepsStatus, type BackgroundStepsStatus } from '../src/services/backgroundSteps';
import { sendTestStepNotification } from '../src/services/chatNotifications';
import NtfyAlertsCard from './NtfyAlertsCard';
import { normalizedHealthPriority, reminderPlan } from '../shared/appSettingsLogic';
import { FeedbackPressable } from './Motion';

const DEFAULT_PRIORITY = Platform.OS === 'android' ? ['Health Connect', 'Phone'] : ['Apple Health', 'Phone'];

function StatusPill({ label, tone = 'neutral' }: { label: string; tone?: 'good' | 'warn' | 'neutral' }) {
  const color = tone === 'good' ? C.green : tone === 'warn' ? C.yellow : C.muted;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 0, borderWidth: 1, borderColor: color, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5, backgroundColor: `${color}22` }}>
      {tone === 'good' && <Check color={color} size={13} strokeWidth={3} />}
      <Text maxFontSizeMultiplier={1.15} style={{ color, fontSize: 11, lineHeight: 15, fontWeight: '900', includeFontPadding: true }}>{label}</Text>
    </View>
  );
}

function SectionTitle({ icon, title, pill }: { icon: React.ReactNode; title: string; pill: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ width: 38, height: 38, flexShrink: 0, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardInner, borderWidth: 1, borderColor: C.line }}>{icon}</View>
      <Text maxFontSizeMultiplier={1.18} style={{ flex: 1, minWidth: 0, color: C.text, fontSize: 17, lineHeight: 23, fontWeight: '900', includeFontPadding: true }}>{title}</Text>
      {pill}
    </View>
  );
}

function StatusRow({ label, value, good }: { label: string; value: string; good?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 9, borderTopWidth: 1, borderTopColor: C.line }}>
      <Text maxFontSizeMultiplier={1.2} style={{ flex: 1, minWidth: 0, color: C.muted, fontSize: 13, lineHeight: 19, fontWeight: '700', includeFontPadding: true }}>{label}</Text>
      <Text maxFontSizeMultiplier={1.2} style={{ maxWidth: '58%', flexShrink: 1, textAlign: 'right', color: good ? C.green : C.text, fontSize: 13, lineHeight: 19, fontWeight: '900', includeFontPadding: true }}>{value}</Text>
    </View>
  );
}

function InnerCard({ children }: { children: React.ReactNode }) {
  return <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 18, padding: 14, gap: 12, backgroundColor: C.cardInner, minWidth: 0 }}>{children}</View>;
}

export default function NativeIntegrationsCard({ embedded = false }: { embedded?: boolean }) {
  const { user } = useNutritionPick(['user']);
  // Reset health/reminder status before the next account is painted. A
  // remount also retires pending native actions from an earlier visit.
  return <NativeIntegrationsBody key={JSON.stringify(user?.id ?? null)} account={user?.id} embedded={embedded} />;
}

function NativeIntegrationsBody({ embedded, account }: { embedded: boolean; account?: string }) {
  const n = useNutritionPick(['appSettings', 'healthSyncMessage', 'profile', 'syncHealth', 'updateAppSettings', 'user']);
  const live = useRef(false);
  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  const { width } = useWindowDimensions();
  const compact = width < 380;
  const [reminders, setReminders] = useState<ReminderSettings | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [backgroundSteps, setBackgroundSteps] = useState<BackgroundStepsStatus | null>(null);

  const busyRef = useRef<{ owner: string | undefined; token: number } | null>(null);
  const busyTokenRef = useRef(0);
  const accountRef = useRef(n.user?.id);
  accountRef.current = n.user?.id;
  // A permission dialog can foreground the app while its action is still
  // settling. Let the newest observation win, not the last promise to finish.
  const healthRead = useRef(0);
  const stepsRead = useRef(0);
  const lastHealthResult = useRef(0);
  const lastStepsResult = useRef(0);
  const refreshBackgroundSteps = useCallback(async (targetAccount: typeof account) => {
    if (!live.current) return;
    const read = ++stepsRead.current;
    try {
      const next = await getBackgroundStepsStatus(targetAccount);
      if (live.current && read > lastStepsResult.current && accountRef.current === targetAccount) {
        lastStepsResult.current = read;
        setBackgroundSteps(next);
      }
    } catch { /* Keep the last known state until a successful refresh. */ }
  }, []);
  const refreshHealth = useCallback(async (targetAccount: typeof account, reportError = false) => {
    if (!live.current) return;
    const read = ++healthRead.current;
    try {
      const next = await getHealthStatus(targetAccount);
      if (live.current && read > lastHealthResult.current && accountRef.current === targetAccount) {
        lastHealthResult.current = read;
        setHealth(next);
      }
    } catch (e) {
      if (live.current && reportError && read === healthRead.current && accountRef.current === targetAccount) {
        setMessage(e instanceof Error ? e.message : 'Please try again.');
      }
    }
  }, []);
  const invalidateStatusReads = useCallback(() => {
    lastHealthResult.current = ++healthRead.current;
    lastStepsResult.current = ++stepsRead.current;
  }, []);
  const publishHealth = (next: HealthStatus) => {
    lastHealthResult.current = ++healthRead.current;
    setHealth(next);
  };

  useEffect(() => {
    setReminders(null);
    setHealth(null);
    setBackgroundSteps(null);
    setMessage('');
    if (busyRef.current?.owner !== account) busyRef.current = null;
    setBusy(busyRef.current !== null);
    void refreshBackgroundSteps(account);
    void refreshHealth(account, true);
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      void refreshHealth(account);
      void refreshBackgroundSteps(account);
    });
    return () => {
      invalidateStatusReads();
      subscription.remove();
    };
  }, [account, invalidateStatusReads, refreshBackgroundSteps, refreshHealth]);
  const { wakingTime, sleepingTime, reminderFrequency, automaticReminders } = n.appSettings;
  useEffect(() => {
    let active = true;
    void getReminderSettings(account, { wakingTime, sleepingTime, reminderFrequency })
      .then(r => {
        if (!active || !live.current || accountRef.current !== account) return;
        setReminders(r);
        if (automaticReminders !== r.enabled) void n.updateAppSettings({ automaticReminders: r.enabled }).catch(() => undefined);
      })
      .catch(() => undefined);
    return () => { active = false; };
  // updateAppSettings is a stable action.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, automaticReminders, reminderFrequency, sleepingTime, wakingTime]);

  async function act(fn: (isCurrent: () => boolean) => Promise<void>) {
    const owner = account;
    if (!live.current || (busyRef.current && busyRef.current.owner === owner)) return;
    const token = busyTokenRef.current + 1;
    busyTokenRef.current = token;
    busyRef.current = { owner, token };
    const isCurrent = () => live.current && accountRef.current === owner && busyRef.current?.token === token;
    setBusy(true);
    setMessage('');
    try {
      await fn(isCurrent);
    } catch (e) {
      if (isCurrent()) setMessage(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      if (busyRef.current?.token === token) busyRef.current = null;
      if (live.current && accountRef.current === owner && busyRef.current === null) setBusy(false);
    }
  }

  // Map the saved provider name to this phone first. A priority saved
  // on iOS as Apple Health must still mean the health source first on
  // Android, not fall back to Phone first.
  const priority = normalizedHealthPriority(n.appSettings.healthSourcePriority, Platform.OS);
  const move = (index: number, direction: -1 | 1) => {
    const next = [...priority];
    const target = index + direction;
    if (!live.current || target < 0 || target >= next.length) return;
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item!);
    void hapticTabSelect();
    const owner = account;
    void n.updateAppSettings({ healthSourcePriority: next })
      .then(() => { if (live.current && accountRef.current === owner) return n.syncHealth(); return undefined; })
      .catch(() => undefined);
  };

  const scheduleLabel = useMemo(() => {
    const plan = reminderPlan(wakingTime, reminderFrequency, sleepingTime);
    return plan.length
      ? `${plan.map(item => `${String(item.hour).padStart(2, '0')}:${String(item.minute).padStart(2, '0')}`).join(', ')}. Based on waking time and frequency.`
      : 'No reminder time fits in your day. Change your waking time in Settings first.';
  }, [wakingTime, reminderFrequency, sleepingTime]);
  const defaultPrioritySaved = n.appSettings.healthSourcePriority?.length === DEFAULT_PRIORITY.length
    && DEFAULT_PRIORITY.every((source, i) => n.appSettings.healthSourcePriority[i] === source);
  const backgroundOn = backgroundSteps?.enabled === true;
  const notificationLabel = backgroundSteps === null
    ? 'Checking'
    : backgroundSteps.notificationPermission === 'granted'
      ? 'Allowed'
      : backgroundSteps.notificationPermission === 'denied'
        ? 'Not allowed'
        : backgroundSteps.notificationPermission === 'unsupported'
          ? 'Unavailable'
          : 'Not asked yet';
  const lastCheckLabel = backgroundSteps?.lastCheckAt
    ? `${new Date(backgroundSteps.lastCheckAt).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}${backgroundSteps.lastSteps !== null ? ` · ${backgroundSteps.lastSteps.toLocaleString()} steps` : ''}`
    : 'Not yet';

  const Wrapper = embedded ? View : Card;
  return (
    <Wrapper style={{ gap: 14 }}>
      <View style={{ gap: 4 }}>
        <Text style={s.label}>Reminders and health sync</Text>
        <Text style={s.sub}>Simple controls. Clear status.</Text>
      </View>

      <InnerCard>
        <SectionTitle
          icon={<Bell color={C.yellow} size={19} />}
          title="Meal and water reminders"
          pill={<StatusPill label={reminders?.enabled ? 'On' : 'Off'} tone={reminders?.enabled ? 'good' : 'neutral'} />}
        />
        <Text style={s.sub}>{scheduleLabel}</Text>
        <Button
          title={reminders?.enabled ? 'Turn off reminders' : 'Turn on reminders'}
          secondary
          disabled={busy || !reminders?.supported}
          onPress={() => void act(async (isCurrent) => {
            const next = await setRemindersEnabled(!reminders?.enabled, account, n.appSettings);
            if (!isCurrent()) return;
            setReminders(next);
            await n.updateAppSettings({ automaticReminders: next.enabled });
          })}
        />
        {reminders && !reminders.supported && <Text style={s.sub}>Available in the iOS and Android app.</Text>}
      </InnerCard>

      <View style={{ gap: 4, marginTop: 2 }}>
        <Text style={s.label}>Integrations</Text>
        <Text style={s.sub}>Health data syncs when the app opens.</Text>
      </View>

      <InnerCard>
        <SectionTitle
          icon={<HeartPulse color={C.red} size={20} />}
          title={HEALTH_PROVIDER_NAME}
          pill={<StatusPill label={health?.enabled ? health.partial ? 'Partly connected' : 'Connected' : health ? 'Not connected' : 'Checking'} tone={health?.enabled ? health.partial ? 'warn' : 'good' : 'neutral'} />}
        />
        <Text style={s.sub}>Steps, active energy, weight, recovery and nutrition.</Text>
        {!!health?.message && <Text style={s.sub}>{health.message}</Text>}
        {!health?.available && health && <Text style={s.sub}>{Platform.OS === 'android' ? 'Install or update Health Connect, then try again.' : Platform.OS === 'ios' ? 'Available in the iOS app with Apple Health enabled.' : 'Available in the iOS and Android app.'}</Text>}
        <View style={{ flexDirection: compact ? 'column' : 'row', gap: 10 }}>
          <Button
            style={{ flex: 1, minWidth: 0 }}
            title={health?.enabled ? 'Disconnect' : 'Connect'}
            secondary
            disabled={busy || !health?.available}
            onPress={() => void act(async (isCurrent) => {
              const nextHealth = health?.enabled ? await setHealthEnabled(false, account) : await requestHealthAccess(account);
              if (!isCurrent()) return;
              publishHealth(nextHealth);
              // Connect resumes and disconnect pauses background steps.
              // Its status rows must be read again right after.
              await refreshBackgroundSteps(account);
              // A fresh connect starts sync right away once setup is done.
              // Allowed parts sync even when permission stays partial.
              if (nextHealth.enabled && n.profile.onboardingCompleted && isCurrent()) await n.syncHealth();
            })}
          />
          {health?.enabled && <Button style={{ flex: 1, minWidth: 0 }} title="Sync now" disabled={busy} onPress={() => void act(async (isCurrent) => { await n.syncHealth(); if (!isCurrent()) return; await refreshHealth(account, true); })} />}
        </View>
        {Platform.OS === 'android' && health?.available && (
          <Button title="Manage permissions" secondary disabled={busy} onPress={() => void act(openHealthConnectSettings)} />
        )}
        {Platform.OS === 'ios' && health?.enabled && health.partial && (
          // A clean review forces one full sync right away.
          // Meals saved in part then gain their missing parts.
          <Button title="Review permissions" secondary disabled={busy} onPress={() => void act(async (isCurrent) => { const nextHealth = await requestHealthAccess(account); if (!isCurrent()) return; publishHealth(nextHealth); await refreshBackgroundSteps(account); if (nextHealth.enabled && !nextHealth.partial && isCurrent()) await n.syncHealth(); })} />
        )}
      </InnerCard>

      {(Platform.OS === 'android' || Platform.OS === 'ios') && (
        <InnerCard>
          <SectionTitle
            icon={<Smartphone color={C.blue} size={19} />}
            title="Background health sync"
            pill={<StatusPill label={backgroundSteps === null ? 'Checking' : backgroundOn ? 'On' : 'Off'} tone={backgroundOn ? 'good' : 'neutral'} />}
          />
          <Text style={s.sub}>Reads existing step totals from the connected health provider about hourly while the app is closed. Oakawol does not count steps itself. Milestones can send a notification. {Platform.OS === 'ios' ? 'iOS' : 'Android'} controls the exact timing.</Text>
          <View>
            <StatusRow label={HEALTH_PROVIDER_NAME} value={backgroundSteps?.healthStepsConnected ? 'Connected' : backgroundSteps?.healthConnected ? 'Steps reading off' : 'Not connected'} good={backgroundSteps?.healthStepsConnected} />
            <StatusRow label="Notifications" value={notificationLabel} good={backgroundSteps?.notificationPermission === 'granted'} />
            {Platform.OS === 'android' && (
              <StatusRow
                label="Background permission"
                value={backgroundSteps?.healthBackgroundFeatureAvailable === false ? 'Unavailable' : backgroundSteps?.healthBackgroundPermission ? 'Allowed' : 'Not allowed'}
                good={backgroundSteps?.healthBackgroundPermission === true}
              />
            )}
            <StatusRow label="Last check" value={lastCheckLabel} />
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {backgroundOn ? (
              <Button
                style={{ flex: 1, minWidth: 0 }}
                title="Turn off"
                secondary
                disabled={busy}
                onPress={() => void act(async (isCurrent) => {
                  await disableBackgroundSteps();
                  if (!isCurrent()) return;
                  setMessage('Background Steps is off.');
                  await refreshBackgroundSteps(account);
                })}
              />
            ) : (
              <Button
                style={{ flex: 1, minWidth: 0 }}
                title="Turn on"
                disabled={busy || !health?.enabled}
                onPress={() => void act(async (isCurrent) => {
                  const nextMessage = await enableBackgroundSteps(n.profile.dailyStepsGoal && n.profile.dailyStepsGoal > 0 ? n.profile.dailyStepsGoal : 8000, account);
                  if (!isCurrent()) return;
                  setMessage(nextMessage);
                  await refreshBackgroundSteps(account);
                })}
              />
            )}
            <Button
              style={{ flex: 1, minWidth: 0 }}
              title="Send test"
              secondary
              disabled={busy}
              onPress={() => void act(async (isCurrent) => {
                await sendTestStepNotification();
                if (!isCurrent()) return;
                setMessage('Test notification sent.');
                await refreshBackgroundSteps(account);
              })}
            />
          </View>
          {!health?.enabled && <Text style={s.sub}>Connect {HEALTH_PROVIDER_NAME} first.</Text>}
        </InnerCard>
      )}

      <NtfyAlertsCard key={n.user?.id ?? 'guest'} accountId={n.user?.id ?? null} />


      <View style={{ gap: 10 }}>
        <View style={{ gap: 3 }}>
          <Text style={s.label}>Weight source priority</Text>
          <Text style={s.sub}>The higher source wins for matching weight readings only. Steps, sleep and active energy come from the connected health source.</Text>
        </View>
        {priority.map((source, index) => {
          // Stored priority keeps the canonical provider name so it
          // still matches on the phone. Web only changes the label
          // it shows, never the saved value.
          const sourceLabel = source === 'Phone' ? 'Manual weight entries' : Platform.OS === 'web' ? HEALTH_PROVIDER_NAME : source;
          return (
          <View key={source} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.cardInner, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 }}>
            <Text style={{ color: C.text, fontWeight: '800', flex: 1, minWidth: 0 }}>{index + 1}. {sourceLabel}</Text>
            <FeedbackPressable accessibilityLabel={`Move ${sourceLabel} up`} disabled={index === 0} onPress={() => move(index, -1)} style={{ opacity: index === 0 ? 0.45 : 1, width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }}>
              <ArrowUp color={C.muted} size={18} />
            </FeedbackPressable>
            <FeedbackPressable accessibilityLabel={`Move ${sourceLabel} down`} disabled={index === priority.length - 1} onPress={() => move(index, 1)} style={{ opacity: index === priority.length - 1 ? 0.45 : 1, width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }}>
              <ArrowDown color={C.muted} size={18} />
            </FeedbackPressable>
          </View>
          );
        })}
        <FeedbackPressable accessibilityLabel="Reset health source priority" disabled={defaultPrioritySaved} onPress={() => { if (!live.current || defaultPrioritySaved) return; void hapticTabSelect(); const owner = account; void n.updateAppSettings({ healthSourcePriority: DEFAULT_PRIORITY }).then(() => { if (live.current && accountRef.current === owner) return n.syncHealth(); return undefined; }).catch(() => undefined); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, opacity: defaultPrioritySaved ? 0.45 : 1 }}>
          <RotateCcw color={C.blue} size={16} />
          <Text style={{ color: C.blue, fontWeight: '800' }}>Reset priority order</Text>
        </FeedbackPressable>
      </View>

      {!!n.healthSyncMessage && <Text style={s.sub}>{n.healthSyncMessage}</Text>}
      {!!message && <Text accessibilityRole="alert" style={[s.sub, { color: C.text }]}>{message}</Text>}
    </Wrapper>
  );
}
