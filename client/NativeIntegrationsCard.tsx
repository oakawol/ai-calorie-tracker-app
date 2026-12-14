import React, { useEffect, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { ArrowDown, ArrowUp, RotateCcw } from 'lucide-react-native';
import { useNutrition } from '../src/store';
import { getReminderSettings, setRemindersEnabled, type ReminderSettings } from '../src/services/notifications';
import { getHealthStatus, HEALTH_PROVIDER_NAME, openHealthConnectSettings, requestHealthAccess, setHealthEnabled, type HealthStatus } from '../src/services/healthKit';
import { HEALTH_PROVIDERS } from '../shared/healthProviders';
import { hapticTabSelect } from '../src/utils/haptics';
import { Card, Button, C, s } from './ui';
import { androidBackgroundStepsRegistered, enableAndroidBackgroundSteps } from '../src/services/androidStepTask';

const DEFAULT_PRIORITY = Platform.OS === 'android' ? ['Health Connect', 'Phone'] : ['Apple Health', 'Phone'];

export default function NativeIntegrationsCard() {
  const n = useNutrition();
  const account = n.user?.id;
  const [reminders, setReminders] = useState<ReminderSettings | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [backgroundSteps, setBackgroundSteps] = useState(false);
  useEffect(() => {
    let active = true;
    setReminders(null);
    setHealth(null);
    void androidBackgroundStepsRegistered().then(value => { if (active) setBackgroundSteps(value); }).catch(() => undefined);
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
  return (
    <Card>
      <Text style={s.label}>Reminders and health sync</Text>
      <Text style={s.sub}>Meal reminders at 08:00, 13:00 and 20:00. Water at 10:00, 15:00 and 18:00 in device local time. Permission is requested when you enable them.</Text>
      <Button title={reminders?.enabled ? 'Disable reminders' : 'Enable reminders'} secondary disabled={busy || !reminders?.supported} onPress={() => void act(async () => setReminders(await setRemindersEnabled(!reminders?.enabled, account)))} />
      {reminders && !reminders.supported && <Text style={s.sub}>Reminders are available in the iOS or Android app.</Text>}
      <Text style={[s.label, { marginTop: 8 }]}>Integrations</Text>
      <Text style={s.sub}>Connected health data syncs automatically when the app opens or returns to the foreground. Real steps raise your minimum burn for the day.</Text>
      {HEALTH_PROVIDERS.filter(provider => provider.id === 'phone' || provider.id === (Platform.OS === 'android' ? 'health-connect' : 'apple-health')).map((provider) => (
        <View key={provider.id} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 13, gap: 6 }}>
          <View style={[s.row, { alignItems: 'flex-start' }]}>
            <Text style={{ color: C.text, fontSize: 16, fontWeight: '700', flex: 1 }}>{provider.name}</Text>
            <Text style={{ color: provider.status === 'available' ? C.green : C.yellow, fontSize: 11, fontWeight: '700' }}>{provider.statusLabel}</Text>
          </View>
          <Text style={s.sub}>{provider.method} · {provider.data.join(' · ')}</Text>
          <Text style={s.sub}>{provider.detail}</Text>
          {provider.id !== 'phone' && (
            <>
              <Text style={s.sub}>{health?.message ?? `Checking ${HEALTH_PROVIDER_NAME} availability.`}</Text>
              <Button title={health?.enabled ? `Disconnect ${HEALTH_PROVIDER_NAME}` : `Connect ${HEALTH_PROVIDER_NAME}`} secondary disabled={busy || !health?.available} onPress={() => void act(async () => setHealth(health?.enabled ? await setHealthEnabled(false, account) : await requestHealthAccess(account)))} />
              {health?.enabled && <Button title={`Sync ${HEALTH_PROVIDER_NAME} now`} disabled={busy} onPress={() => void act(n.syncHealth)} />}
              {Platform.OS === 'android' && health?.available && <Button title="Manage Health Connect permissions" secondary disabled={busy} onPress={() => void act(openHealthConnectSettings)} />}
              {Platform.OS === 'android' && health?.enabled && (
                <>
                  <Text style={s.sub}>Background steps: app band ho tab bhi har 1 ghante ke aas paas steps check honge aur milestone par cute notification aayega. Iske liye Health Connect background read permission lagegi. Battery par halka asar padega.</Text>
                  <Button title={backgroundSteps ? 'Background steps on hai' : 'Background steps on karo'} secondary={backgroundSteps} disabled={busy} onPress={() => void act(async () => {
                    const result = await enableAndroidBackgroundSteps(n.profile.dailyStepsGoal ?? 10000, account);
                    setBackgroundSteps(true);
                    setMessage(result);
                  })} />
                </>
              )}
            </>
          )}
        </View>
      ))}
      <Text style={[s.label, { marginTop: 8 }]}>Health data source priority</Text>
      <Text style={s.sub}>When two sources report the same reading, the higher source wins. Use arrows to reorder.</Text>
      {priority.map((source, index) => (
        <View key={source} style={[s.row, { backgroundColor: C.cardInner, borderRadius: 12, padding: 12 }]}>
          <Text style={{ color: C.text, fontWeight: '700', flex: 1 }}>{index + 1}. {source}</Text>
          <Pressable accessibilityLabel={`Move ${source} up`} disabled={index === 0} onPress={() => move(index, -1)} style={{ opacity: index === 0 ? 0.3 : 1, padding: 6 }}>
            <ArrowUp color={C.muted} size={18} />
          </Pressable>
          <Pressable accessibilityLabel={`Move ${source} down`} disabled={index === priority.length - 1} onPress={() => move(index, 1)} style={{ opacity: index === priority.length - 1 ? 0.3 : 1, padding: 6 }}>
            <ArrowDown color={C.muted} size={18} />
          </Pressable>
        </View>
      ))}
      <Pressable accessibilityLabel="Reset health source priority" onPress={() => { void hapticTabSelect(); void n.updateAppSettings({ healthSourcePriority: DEFAULT_PRIORITY }); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <RotateCcw color={C.coral} size={16} />
        <Text style={{ color: C.coral, fontWeight: '700' }}>Reset priority order</Text>
      </Pressable>
      {!!n.healthSyncMessage && <Text style={s.sub}>{n.healthSyncMessage}</Text>}
      {!!message && <Text accessibilityRole="alert" style={s.error}>{message}</Text>}
    </Card>
  );
}
