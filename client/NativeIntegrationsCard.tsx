import React, { useEffect, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { ArrowDown, ArrowUp, RotateCcw } from 'lucide-react-native';
import { useNutrition } from '../src/store';
import { getReminderSettings, setRemindersEnabled, type ReminderSettings } from '../src/services/notifications';
import { getHealthStatus, HEALTH_PROVIDER_NAME, openHealthConnectSettings, requestHealthAccess, setHealthEnabled, type HealthStatus } from '../src/services/healthKit';
import { HEALTH_PROVIDERS } from '../shared/healthProviders';
import { hapticTabSelect } from '../src/utils/haptics';
import { Card, Button, C, s } from './ui';
import { disableBackgroundSteps, enableBackgroundSteps, getBackgroundStepsStatus, type BackgroundStepsStatus } from '../src/services/backgroundSteps';
import { getChatPushConfigStatus, sendTestStepNotification } from '../src/services/chatNotifications';

const DEFAULT_PRIORITY = Platform.OS === 'android' ? ['Health Connect', 'Phone'] : ['Apple Health', 'Phone'];

export default function NativeIntegrationsCard() {
  const n = useNutrition();
  const account = n.user?.id;
  const [reminders, setReminders] = useState<ReminderSettings | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [backgroundSteps, setBackgroundSteps] = useState<BackgroundStepsStatus | null>(null);
  const chatPushConfigured = getChatPushConfigStatus().projectIdConfigured;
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
              {(Platform.OS === 'android' || Platform.OS === 'ios') && (
                <>
                  <Text style={[s.label, { marginTop: 8 }]}>Background steps (app band ho tab bhi)</Text>
                  <Text style={s.sub}>
                    {Platform.OS === 'android'
                      ? 'App band ho tab bhi Android lagbhag har 1 ghante steps check karega aur milestone (goal ka 25/50/75/100% ya har 2000 steps) par cute notification aayega. Iske liye Health Connect background read permission lagegi. Exact time Android decide karta hai, battery saver use aur delay kar sakta hai, aur app force-stop kar diya to dobara kholne tak check nahi hoga.'
                      : 'App band ho tab bhi Apple Health naye steps par app ko background me jagayega (lagbhag har 1 ghante) aur milestone (goal ka 25/50/75/100% ya har 2000 steps) par cute notification aayega. Exact time iOS decide karta hai. App ko swipe karke force-quit kar diya to iOS dobara kholne tak nahi jagayega. Apple read permission chhupata hai, isliye steps na dikhe to Apple Health me Oakawol ki permission check karo.'}
                  </Text>
                  <Text style={s.sub}>
                    Status: {backgroundSteps === null ? 'checking…' : [
                      backgroundSteps.enabled ? 'on' : 'off',
                      backgroundSteps.registered
                        ? (Platform.OS === 'android' ? 'background task registered' : 'Apple Health observer active')
                        : 'background check registered nahi hai',
                      `notification permission ${backgroundSteps.notificationPermission}`,
                      Platform.OS === 'android'
                        ? `Health Connect background permission ${backgroundSteps.healthBackgroundPermission ? 'granted' : 'nahi mili'}${backgroundSteps.healthBackgroundFeatureAvailable === false ? ' (is phone par feature available nahi hai)' : ''}`
                        : `Apple Health ${backgroundSteps.healthConnected ? 'connected' : 'connected nahi hai'}`,
                      backgroundSteps.lastCheckAt
                        ? `last background check ${new Date(backgroundSteps.lastCheckAt).toLocaleString()}${backgroundSteps.lastSteps !== null ? `, ${backgroundSteps.lastSteps.toLocaleString()} steps` : ''}`
                        : 'abhi tak koi background check nahi hua',
                    ].join(' · ')}
                  </Text>
                  {backgroundSteps?.enabled
                    ? <Button title="Background steps band karo" secondary disabled={busy} onPress={() => void act(async () => {
                        setMessage(await disableBackgroundSteps());
                        await refreshBackgroundSteps();
                      })} />
                    : <Button title="Background steps on karo" disabled={busy || !health?.enabled} onPress={() => void act(async () => {
                        setMessage(await enableBackgroundSteps(n.profile.dailyStepsGoal ?? 10000, account));
                        await refreshBackgroundSteps();
                      })} />}
                  {!health?.enabled && <Text style={s.sub}>Pehle upar se {HEALTH_PROVIDER_NAME} connect karo, fir background steps on hoga.</Text>}
                  <Button title="Test notification bhejo" secondary disabled={busy} onPress={() => void act(async () => {
                    await sendTestStepNotification();
                    setMessage('Test notification bhej diya. Upar banner dikhna chahiye.');
                    await refreshBackgroundSteps();
                  })} />
                  <Text style={s.sub}>
                    Chat push (app band ho tab dost ke message ka notification): {chatPushConfigured
                      ? 'push project configured hai. Notification permission ke baad token register hoga.'
                      : 'abhi configured nahi hai, isliye band app me chat message ka push nahi aayega. Iske liye EAS project id aur Apple/Google push credentials ke saath naya signed build lagega. Step milestone notifications iske bina bhi kaam karte hain.'}
                  </Text>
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
