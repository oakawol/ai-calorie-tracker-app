import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ArrowDown, ArrowUp, RotateCcw } from 'lucide-react-native';
import { useNutrition } from '../src/store';
import { getReminderSettings, setRemindersEnabled, type ReminderSettings } from '../src/services/notifications';
import { getHealthStatus, requestHealthAccess, setHealthEnabled, type HealthStatus } from '../src/services/healthKit';
import { HEALTH_PROVIDERS } from '../shared/healthProviders';
import { hapticTabSelect } from '../src/utils/haptics';
import { Card, Button, C, s } from './ui';

const EXTRA_PROVIDERS = [
  { id: 'whoop', name: 'WHOOP', method: 'WHOOP developer API', data: ['Recovery', 'Sleep', 'Strain', 'Workouts'], statusLabel: 'Credentials needed', detail: 'WHOOP needs a registered developer app and secure server callback. No WHOOP credentials are configured yet, so this cannot honestly connect.' },
  { id: 'google-health', name: 'Google Health', method: 'Health Connect on Android', data: ['Steps', 'Weight', 'Sleep', 'Workouts'], statusLabel: 'Android build needed', detail: 'Google Health data arrives through Health Connect on Android. It needs the native module and permissions in the Android build before it can connect.' },
  { id: 'phone', name: 'Track with phone', method: 'On device motion', data: ['Steps'], statusLabel: 'Not enabled', detail: 'Phone step tracking is not switched on in this build. Apple Health steps still show in Progress when connected.' },
];
const DEFAULT_PRIORITY = ['Apple Health', 'Garmin', 'WHOOP', 'Google Health', 'Phone'];

export default function NativeIntegrationsCard() {
  const n = useNutrition();
  const account = n.user?.id;
  const [reminders, setReminders] = useState<ReminderSettings | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    let active = true;
    setReminders(null);
    setHealth(null);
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
  const priority = n.appSettings.healthSourcePriority?.length ? n.appSettings.healthSourcePriority : DEFAULT_PRIORITY;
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
      <Text style={s.sub}>Connected health data syncs automatically when the app opens or returns to the foreground. Workout calories can raise your food budget when Dynamic Calories is on.</Text>
      {HEALTH_PROVIDERS.map((provider) => (
        <View key={provider.id} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 13, gap: 6 }}>
          <View style={[s.row, { alignItems: 'flex-start' }]}>
            <Text style={{ color: C.text, fontSize: 16, fontWeight: '700', flex: 1 }}>{provider.name}</Text>
            <Text style={{ color: provider.status === 'available' ? C.green : C.yellow, fontSize: 11, fontWeight: '700' }}>{provider.statusLabel}</Text>
          </View>
          <Text style={s.sub}>{provider.method} · {provider.data.join(' · ')}</Text>
          <Text style={s.sub}>{provider.detail}</Text>
          {provider.id === 'apple-health' && (
            <>
              <Text style={s.sub}>{health?.message ?? 'Checking Apple Health availability.'}</Text>
              <Button title={health?.enabled ? 'Disconnect Apple Health' : 'Connect Apple Health'} secondary disabled={busy || !health?.available} onPress={() => void act(async () => setHealth(health?.enabled ? await setHealthEnabled(false, account) : await requestHealthAccess(account)))} />
              {health?.enabled && <Button title="Sync Apple Health now" disabled={busy} onPress={() => void act(n.syncHealth)} />}
            </>
          )}
        </View>
      ))}
      {EXTRA_PROVIDERS.map((provider) => (
        <View key={provider.id} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 13, gap: 6 }}>
          <View style={[s.row, { alignItems: 'flex-start' }]}>
            <Text style={{ color: C.text, fontSize: 16, fontWeight: '700', flex: 1 }}>{provider.name}</Text>
            <Text style={{ color: C.yellow, fontSize: 11, fontWeight: '700' }}>{provider.statusLabel}</Text>
          </View>
          <Text style={s.sub}>{provider.method} · {provider.data.join(' · ')}</Text>
          <Text style={s.sub}>{provider.detail}</Text>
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
