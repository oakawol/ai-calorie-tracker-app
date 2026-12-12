import React, { useEffect, useState } from 'react';
import { Platform, Text, TextInput, View } from 'react-native';
import { useNutrition } from '../src/store';
import { getScannerSettings, saveScannerSettings, clearScannerApiKey, testGeminiApiKey } from '../src/lib/scannerSettings';
import { calculateAdaptiveTdee, completedIntakeFromLogs } from '../shared/algorithms';
import { localDate } from '../shared/dates';
import { Button, Card, s } from './ui';
export function IntelligenceSettings() {
  const n = useNutrition();
  const [mode, setMode] = useState<'proxy' | 'byok'>('proxy');
  const [key, setKey] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void getScannerSettings().then(settings => { setMode(settings.mode); setHasKey(settings.hasApiKey); }).catch(() => {}); }, []);
  const adaptive = calculateAdaptiveTdee({ profile: n.profile, weights: n.weights, intake: completedIntakeFromLogs(n.logs, n.completedDays), asOfDate: localDate() });
  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true); setMessage('');
    try { await action(); setMessage(success); } catch (e) { setMessage(e instanceof Error ? e.message : 'Please try again.'); } finally { setBusy(false); }
  };
  return <><Card><Text style={s.label}>Adaptive energy estimate</Text><Text style={s.sub}>{adaptive.reason}</Text><Text style={s.sub}>{adaptive.days} days in your weight window · {adaptive.completeDays} complete diaries</Text>{adaptive.status === 'ready' && <><Text style={s.label}>{adaptive.tdee} kcal/day estimated maintenance</Text><Text style={s.sub}>Suggested daily target: {adaptive.suggestedGoals.calories} kcal. Review this estimate before applying.</Text><Button title="Apply adaptive goals" disabled={busy} onPress={() => void run(() => n.updateGoals(adaptive.suggestedGoals), 'Adaptive targets saved.')} /></>}</Card>
    <Card><Text style={s.label}>AI meal scanner</Text><Text style={s.sub}>Choose your authenticated server scanner or your own Google AI Studio key.</Text><Text style={s.sub}>No Gemini key is built into this app. Get a free key from Google AI Studio, then paste it here. With your own key, meal photos are sent directly to Google and use your personal API quota.</Text><View style={{flexDirection: 'row', gap: 8, flexWrap: 'wrap'}}>{(['proxy', 'byok'] as const).map(value => <Button key={value} title={value === 'proxy' ? 'Server scanner' : 'Use my Gemini key'} secondary={mode !== value} onPress={() => setMode(value)} />)}</View>
    <Text style={s.sub}>{Platform.OS === 'web' ? 'In this browser, your key stays in memory and clears on reload.' : 'Your key stays in secure device storage and is sent to Google when scanning.'}</Text>
    {mode === 'byok' && <View style={{gap: 8}}><Text style={s.sub}>{hasKey ? 'A key is saved. Leave blank to keep it, or enter a replacement.' : 'Enter your Google AI Studio API key.'}</Text><TextInput accessibilityLabel="Gemini API key" secureTextEntry autoCapitalize="none" autoCorrect={false} style={s.input} value={key} onChangeText={setKey} /></View>}
    {mode === 'byok' && <Button title="Test Gemini key" secondary disabled={busy} onPress={() => void run(() => testGeminiApiKey(key), 'Gemini key works.')} />}
    <Button title="Save scanner settings" disabled={busy} onPress={() => void run(async () => { await saveScannerSettings(mode, key); setKey(''); setHasKey((await getScannerSettings()).hasApiKey); }, 'Scanner settings saved.')} />
    {hasKey && <Button title="Remove Gemini key" secondary disabled={busy} onPress={() => void run(async () => { await clearScannerApiKey(); setKey(''); setHasKey(false); setMode('proxy'); }, 'Gemini key removed.')} />}
    </Card>{!!message && <Text accessibilityRole="alert" style={s.sub}>{message}</Text>}</>;
}
