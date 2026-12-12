import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useNutrition } from '../src/store';
import { getReminderSettings, setRemindersEnabled, type ReminderSettings } from '../src/services/notifications';
import { getHealthStatus, requestHealthAccess, setHealthEnabled, type HealthStatus } from '../src/services/healthKit';
import { HEALTH_PROVIDERS } from '../shared/healthProviders';
import { Card, Button, C, s } from './ui';

export default function NativeIntegrationsCard() {
  const n = useNutrition(), account = n.user?.id;
  const [reminders, setReminders] = useState<ReminderSettings | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    let active = true;
    setReminders(null); setHealth(null);
    void Promise.all([getReminderSettings(account), getHealthStatus(account)])
      .then(([r, h]) => { if (active) { setReminders(r); setHealth(h); } })
      .catch(e => { if (active) setMessage(e instanceof Error ? e.message : 'Please try again.'); });
    return () => { active = false; };
  }, [account]);
  async function act(fn: () => Promise<void>) {
    setBusy(true); setMessage('');
    try { await fn(); } catch (e) { setMessage(e instanceof Error ? e.message : 'Please try again.'); } finally { setBusy(false); }
  }
  return <Card>
    <Text style={s.label}>Reminders and health sync</Text>
    <Text style={s.sub}>Meal reminders at 08:00, 13:00, and 20:00. Water at 10:00, 15:00, and 18:00 in device local time. Permission is requested when you enable them.</Text>
    <Button title={reminders?.enabled ? 'Disable reminders' : 'Enable reminders'} secondary disabled={busy || !reminders?.supported} onPress={() => void act(async () => setReminders(await setRemindersEnabled(!reminders?.enabled, account)))} />
    {reminders && !reminders.supported && <Text style={s.sub}>Reminders are available in the iOS or Android app.</Text>}
    <Text style={[s.label, { marginTop: 8 }]}>Health data sources</Text>
    <Text style={s.sub}>Connected health data syncs automatically every time the app opens or returns to the foreground. Activity is context and does not increase your food budget.</Text>
    {HEALTH_PROVIDERS.map(provider => <View key={provider.id} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 13, gap: 6 }}>
      <View style={[s.row, { justifyContent: 'space-between', alignItems: 'flex-start' }]}>
        <Text style={{ color: C.text, fontSize: 16, fontWeight: '700', flex: 1 }}>{provider.name}</Text>
        <Text style={{ color: provider.status === 'available' ? C.green : C.yellow, fontSize: 11, fontWeight: '700' }}>{provider.statusLabel}</Text>
      </View>
      <Text style={s.sub}>{provider.method} · {provider.data.join(' · ')}</Text>
      <Text style={s.sub}>{provider.detail}</Text>
      {provider.id === 'apple-health' && <>
        <Text style={s.sub}>{health?.message ?? 'Checking Apple Health availability…'}</Text>
        <Button title={health?.enabled ? 'Disconnect Apple Health' : 'Connect Apple Health'} secondary disabled={busy || !health?.available} onPress={() => void act(async () => setHealth(health?.enabled ? await setHealthEnabled(false, account) : await requestHealthAccess(account)))} />
        {health?.enabled && <Button title="Sync Apple Health now" disabled={busy} onPress={() => void act(n.syncHealth)} />}
      </>}
    </View>)}
    {!!n.healthSyncMessage && <Text style={s.sub}>{n.healthSyncMessage}</Text>}
    {!!message && <Text accessibilityRole="alert" style={s.error}>{message}</Text>}
  </Card>;
}
