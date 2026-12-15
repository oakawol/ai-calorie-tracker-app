import React, { useEffect, useState } from 'react';
import { Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { ArrowDown, ArrowUp, Bell, Check, HeartPulse, MessageCircle, RotateCcw, Smartphone } from 'lucide-react-native';
import { useNutrition } from '../src/store';
import { getReminderSettings, setRemindersEnabled, type ReminderSettings } from '../src/services/notifications';
import { getHealthStatus, HEALTH_PROVIDER_NAME, openHealthConnectSettings, requestHealthAccess, setHealthEnabled, type HealthStatus } from '../src/services/healthKit';
import { hapticTabSelect } from '../src/utils/haptics';
import { Card, Button, C, s } from './ui';
import { disableBackgroundSteps, enableBackgroundSteps, getBackgroundStepsStatus, type BackgroundStepsStatus } from '../src/services/backgroundSteps';
import { getChatPushConfigStatus, registerChatNotifications, sendTestChatPush, sendTestStepNotification } from '../src/services/chatNotifications';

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
  const n = useNutrition();
  const account = n.user?.id;
  const { width } = useWindowDimensions();
  const compact = width < 380;
  const [reminders, setReminders] = useState<ReminderSettings | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [backgroundSteps, setBackgroundSteps] = useState<BackgroundStepsStatus | null>(null);
  const chatPushConfigured = getChatPushConfigStatus().nativeDirect;

  async function refreshBackgroundSteps() {
    setBackgroundSteps(await getBackgroundStepsStatus(account).catch(() => null));
  }

  useEffect(() => {
    let active = true;
    setReminders(null);
    setHealth(null);
    setBackgroundSteps(null);
    void getBackgroundStepsStatus(account).then(value => { if (active) setBackgroundSteps(value); }).catch(() => undefined);
    void Promise.all([getReminderSettings(account), getHealthStatus(account)])
      .then(([r, h]) => { if (active) { setReminders(r); setHealth(h); } })
      .catch((e) => { if (active) setMessage(e instanceof Error ? e.message : 'Please try again.'); });
    return () => { active = false; };
  }, [account]);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try { await fn(); } catch (e) { setMessage(e instanceof Error ? e.message : 'Please try again.'); } finally { setBusy(false); }
  }

  const savedPriority = (n.appSettings.healthSourcePriority ?? []).filter(source => DEFAULT_PRIORITY.includes(source));
  const priority = [...savedPriority, ...DEFAULT_PRIORITY.filter(source => !savedPriority.includes(source))];
  const move = (index: number, direction: -1 | 1) => {
    const next = [...priority];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item!);
    void hapticTabSelect();
    void n.updateAppSettings({ healthSourcePriority: next });
  };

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
        <Text style={s.sub}>Meals at 8:00, 13:00 and 20:00. Water at 10:00, 15:00 and 18:00.</Text>
        <Button
          title={reminders?.enabled ? 'Turn off reminders' : 'Turn on reminders'}
          secondary
          disabled={busy || !reminders?.supported}
          onPress={() => void act(async () => setReminders(await setRemindersEnabled(!reminders?.enabled, account)))}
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
          pill={<StatusPill label={health?.enabled ? 'Connected' : health ? 'Not connected' : 'Checking'} tone={health?.enabled ? 'good' : 'neutral'} />}
        />
        <Text style={s.sub}>Steps, active energy, weight, recovery and nutrition.</Text>
        {!health?.available && health && <Text style={s.sub}>{Platform.OS === 'android' ? 'Install or update Health Connect, then try again.' : 'Available in the iOS app with Apple Health enabled.'}</Text>}
        <View style={{ flexDirection: compact ? 'column' : 'row', gap: 10 }}>
          <Button
            style={{ flex: 1, minWidth: 0 }}
            title={health?.enabled ? 'Disconnect' : 'Connect'}
            secondary
            disabled={busy || !health?.available}
            onPress={() => void act(async () => setHealth(health?.enabled ? await setHealthEnabled(false, account) : await requestHealthAccess(account)))}
          />
          {health?.enabled && <Button style={{ flex: 1, minWidth: 0 }} title="Sync now" disabled={busy} onPress={() => void act(n.syncHealth)} />}
        </View>
        {Platform.OS === 'android' && health?.available && (
          <Button title="Manage permissions" secondary disabled={busy} onPress={() => void act(openHealthConnectSettings)} />
        )}
      </InnerCard>

      {(Platform.OS === 'android' || Platform.OS === 'ios') && (
        <InnerCard>
          <SectionTitle
            icon={<Smartphone color={C.blue} size={19} />}
            title="Background Steps"
            pill={<StatusPill label={backgroundSteps === null ? 'Checking' : backgroundOn ? 'On' : 'Off'} tone={backgroundOn ? 'good' : 'neutral'} />}
          />
          <Text style={s.sub}>Checks steps about hourly while the app is closed. Milestones can send a notification. {Platform.OS === 'ios' ? 'iOS' : 'Android'} controls the exact timing.</Text>
          <View>
            <StatusRow label={HEALTH_PROVIDER_NAME} value={backgroundSteps?.healthConnected ? 'Connected' : 'Not connected'} good={backgroundSteps?.healthConnected} />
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
                onPress={() => void act(async () => {
                  await disableBackgroundSteps();
                  setMessage('Background Steps is off.');
                  await refreshBackgroundSteps();
                })}
              />
            ) : (
              <Button
                style={{ flex: 1, minWidth: 0 }}
                title="Turn on"
                disabled={busy || !health?.enabled}
                onPress={() => void act(async () => {
                  await enableBackgroundSteps(n.profile.dailyStepsGoal ?? 10000, account);
                  setMessage('Background Steps is on.');
                  await refreshBackgroundSteps();
                })}
              />
            )}
            <Button
              style={{ flex: 1, minWidth: 0 }}
              title="Send test"
              secondary
              disabled={busy}
              onPress={() => void act(async () => {
                await sendTestStepNotification();
                setMessage('Test notification sent.');
                await refreshBackgroundSteps();
              })}
            />
          </View>
          {!health?.enabled && <Text style={s.sub}>Connect {HEALTH_PROVIDER_NAME} first.</Text>}
        </InnerCard>
      )}

      <InnerCard>
        <SectionTitle
          icon={<MessageCircle color={C.purple} size={19} />}
          title="Chat Push"
          pill={<StatusPill label={chatPushConfigured ? 'Direct push' : 'Not ready'} tone={chatPushConfigured ? 'good' : 'warn'} />}
        />
        <Text style={s.sub}>
          {chatPushConfigured
            ? 'Get chat alerts even when the app is closed. Tap Enable and allow notifications. A build with Firebase or Apple push setup is required.'
            : 'Closed app chat alerts need a new app build with push setup. Alerts inside the open app still work.'}
        </Text>
        <View style={{ flexDirection: compact ? 'column' : 'row', gap: 10 }}>
          <Button
            style={{ flex: 1, minWidth: 0 }}
            title="Enable chat alerts"
            disabled={busy}
            onPress={() => void act(async () => {
              const result = await registerChatNotifications();
              setMessage(result.push ? 'Chat alerts are on for this phone.'
                : result.reason === 'permission-denied' ? 'Allow Oakawol notifications in phone Settings, then tap Enable again.'
                : result.reason === 'native-setup-missing' || result.reason === 'no-project-id' ? 'This build has no Firebase or Apple push setup yet. A new IPA or APK is needed.'
                : 'Chat alerts could not register. Check internet and try again.');
            })}
          />
          <Button
            style={{ flex: 1, minWidth: 0 }}
            title="Send test alert"
            secondary
            disabled={busy}
            onPress={() => void act(async () => {
              const result = await sendTestChatPush();
              setMessage(result.accepted > 0 ? 'Test alert sent. It should arrive in a few seconds.'
                : result.reason === 'native-setup-missing' || result.reason === 'no-project-id' ? 'This build has no Firebase or Apple push setup yet. A new IPA or APK is needed.'
                : result.reason === 'permission-denied' ? 'Allow Oakawol notifications in phone Settings first.'
                : 'Test alert could not be sent yet.');
            })}
          />
        </View>
      </InnerCard>

      <InnerCard>
        <SectionTitle
          icon={<Smartphone color={C.green} size={19} />}
          title="Track with phone"
          pill={<StatusPill label="Not enabled" tone="warn" />}
        />
        <Text style={s.sub}>Phone only step tracking is off in this build. Connected health steps still appear.</Text>
      </InnerCard>

      <View style={{ gap: 10 }}>
        <View style={{ gap: 3 }}>
          <Text style={s.label}>Health source priority</Text>
          <Text style={s.sub}>The higher source wins when readings match.</Text>
        </View>
        {priority.map((source, index) => (
          <View key={source} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.cardInner, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 }}>
            <Text style={{ color: C.text, fontWeight: '800', flex: 1, minWidth: 0 }}>{index + 1}. {source}</Text>
            <Pressable accessibilityLabel={`Move ${source} up`} disabled={index === 0} onPress={() => move(index, -1)} style={{ opacity: index === 0 ? 0.45 : 1, width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }}>
              <ArrowUp color={C.muted} size={18} />
            </Pressable>
            <Pressable accessibilityLabel={`Move ${source} down`} disabled={index === priority.length - 1} onPress={() => move(index, 1)} style={{ opacity: index === priority.length - 1 ? 0.45 : 1, width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }}>
              <ArrowDown color={C.muted} size={18} />
            </Pressable>
          </View>
        ))}
        <Pressable accessibilityLabel="Reset health source priority" onPress={() => { void hapticTabSelect(); void n.updateAppSettings({ healthSourcePriority: DEFAULT_PRIORITY }); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 }}>
          <RotateCcw color={C.blue} size={16} />
          <Text style={{ color: C.blue, fontWeight: '800' }}>Reset priority order</Text>
        </Pressable>
      </View>

      {!!n.healthSyncMessage && <Text style={s.sub}>{n.healthSyncMessage}</Text>}
      {!!message && <Text accessibilityRole="alert" style={[s.sub, { color: C.text }]}>{message}</Text>}
    </Wrapper>
  );
}
