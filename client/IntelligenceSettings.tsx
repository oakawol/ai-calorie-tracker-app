import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Platform, Text, TextInput, View } from 'react-native';
import { useNutritionPick } from '../src/store';
import { getScannerSettings, saveScannerSettings, clearScannerApiKey, clearOpenAiKey, testGeminiApiKey, testOpenAiConnection, type ScannerMode } from '../src/lib/scannerSettings';
import { calculateAdaptiveTdee, completedIntakeFromLogs } from '../shared/algorithms';
import { Button, C, Card, s } from './ui';
export function IntelligenceSettings({ embedded = false }: { embedded?: boolean }) {
  const Wrapper = embedded ? View : Card;
  const n = useNutritionPick(['completedDays', 'logs', 'profile', 'todayDate', 'updateGoals', 'user', 'weights']);
  const owner = n.user?.id ?? 'guest';
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const previousOwnerRef = useRef(owner);
  const runGenerationRef = useRef(0);
  const [mode, setMode] = useState<ScannerMode>('proxy');
  const [savedMode, setSavedMode] = useState<ScannerMode>('proxy');
  const [openAiKey, setOpenAiKey] = useState('');
  const [hasOpenAiKey, setHasOpenAiKey] = useState(false);
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [model, setModel] = useState('gpt-4o-mini');
  const [key, setKey] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  // Profile and Settings each mount a copy; re-read on focus so editing
  // scanner settings in one place cannot leave the other copy stale.
  // Typed but unsaved keys stay only for the same account.
  useEffect(() => {
    if (previousOwnerRef.current === owner) return;
    previousOwnerRef.current = owner;
    runGenerationRef.current += 1;
    setKey('');
    setOpenAiKey('');
    setMessage('');
    setBusy(false);
    setHasKey(false);
    setHasOpenAiKey(false);
    setMode('proxy');
    setSavedMode('proxy');
    setBaseUrl('https://api.openai.com/v1');
    setModel('gpt-4o-mini');
  }, [owner]);
  useFocusEffect(useCallback(() => {
    let live = true;
    const ownerAtStart = owner;
    void getScannerSettings().then(settings => {
      if (!live || ownerRef.current !== ownerAtStart) return;
      setMode(settings.mode); setSavedMode(settings.mode);
      setHasKey(settings.hasApiKey); setHasOpenAiKey(settings.hasOpenAiKey);
      setBaseUrl(settings.openAiBaseUrl); setModel(settings.openAiModel);
    }).catch(() => {});
    return () => { live = false; };
  }, [owner]));
  const adaptive = useMemo(() => {
    try {
      return calculateAdaptiveTdee({ profile: n.profile, weights: n.weights, intake: completedIntakeFromLogs(n.logs, n.completedDays, n.todayDate), asOfDate: n.todayDate });
    } catch {
      // A bad profile or diary value must not crash the whole Profile tab.
      return { status: 'insufficient-data' as const, reason: 'Add valid profile details and complete diaries to unlock an estimate.', tdee: 0, baselineTdee: 0, suggestedGoals: { calories: 0, protein: 0, carbs: 0, fat: 0 }, averageIntake: null, weightChangeKgPerWeek: null, days: 0, completeDays: 0 };
    }
  }, [n.completedDays, n.logs, n.profile, n.todayDate, n.weights]);
  const run = async (action: (isCurrent: () => boolean) => Promise<void>, success: string) => {
    const generation = runGenerationRef.current;
    const ownerAtStart = owner;
    const isCurrent = () => generation === runGenerationRef.current && ownerRef.current === ownerAtStart;
    setBusy(true); setMessage('');
    try {
      await action(isCurrent);
      if (isCurrent()) setMessage(success);
    } catch (e) {
      if (isCurrent()) setMessage(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      if (isCurrent()) setBusy(false);
    }
  };
  return <><Wrapper style={{ gap: 12 }}><Text style={s.label}>Adaptive energy estimate</Text><Text style={s.sub}>{adaptive.reason}</Text><Text style={s.sub}>{adaptive.days} days in your weight window · {adaptive.completeDays} complete diaries</Text>{adaptive.status === 'ready' && <><Text style={s.label}>{adaptive.tdee} kcal/day estimated maintenance</Text><Text style={s.sub}>Suggested daily target: {adaptive.suggestedGoals.calories} kcal. Review this estimate before applying.</Text><Button title="Apply adaptive goals" disabled={busy} onPress={() => void run(() => n.updateGoals(adaptive.suggestedGoals), 'Adaptive targets saved.')} /></>}</Wrapper>
    <Wrapper style={{ gap: 12 }}><Text style={s.label}>Gemini API key and AI scanner</Text><Text style={s.sub}>Server scanner is selected automatically. It runs on your private server and needs your Oakawol email sign in. No key is needed for it. You can still switch to your own Gemini key or any OpenAI compatible provider.</Text><Text style={s.sub}>No Gemini key is built into this app. Get a free key from Google AI Studio, then paste it here. With your own key, meal photos are sent directly to Google and use your personal API quota.</Text><View style={{flexDirection: 'row', gap: 8, flexWrap: 'wrap'}}>{(['proxy', 'byok', 'openai'] as const).map(value => <Button key={value} title={`${value === 'proxy' ? 'Server scanner' : value === 'byok' ? 'My Gemini key' : 'OpenAI compatible'}${savedMode === value ? ' ✓' : mode === value ? ' (unsaved)' : ''}`} secondary={mode !== value} selected={savedMode === value} style={{ flexGrow: 1, flexBasis: '30%', minWidth: 132 }} onPress={() => setMode(value)} />)}</View>
    <Text style={s.sub}>{Platform.OS === 'web' ? 'In this browser, your key stays in memory and clears on reload.' : 'Your key stays in secure device storage and is sent to Google when scanning.'}</Text>
    {mode === 'byok' && <View style={{gap: 8}}><Text style={s.sub}>{hasKey ? 'A key is saved. Leave blank to keep it, or enter a replacement.' : 'Enter your Google AI Studio API key.'}</Text><TextInput accessibilityLabel="Gemini API key" secureTextEntry autoCapitalize="none" autoCorrect={false} style={s.input} placeholderTextColor={C.muted} selectionColor={C.coral} cursorColor={C.coral} value={key} onChangeText={setKey} /></View>}
    {mode === 'byok' && <Button title="Test Gemini key" secondary disabled={busy} onPress={() => void run(() => testGeminiApiKey(key), 'Gemini key works.')} />}
    {mode === 'openai' && <View style={{gap: 8}}>
      <Text style={s.sub}>Works with OpenAI, OpenRouter, Groq, Together and other OpenAI compatible APIs. Pick a model that supports images. Your key stays on this device. Photos and typed meals go only to your provider. Voice recording needs Server scanner or your Gemini key.</Text>
      <Text style={s.sub}>Base URL</Text>
      <TextInput accessibilityLabel="OpenAI compatible base URL" autoCapitalize="none" autoCorrect={false} keyboardType="url" style={s.input} placeholderTextColor={C.muted} selectionColor={C.coral} cursorColor={C.coral} value={baseUrl} onChangeText={setBaseUrl} placeholder="https://api.openai.com/v1" />
      <Text style={s.sub}>Vision model</Text>
      <TextInput accessibilityLabel="OpenAI compatible model" autoCapitalize="none" autoCorrect={false} style={s.input} placeholderTextColor={C.muted} selectionColor={C.coral} cursorColor={C.coral} value={model} onChangeText={setModel} placeholder="gpt-4o-mini" />
      <Text style={s.sub}>{hasOpenAiKey ? 'A key is saved. Leave blank to keep it, or enter a replacement.' : 'API key'}</Text>
      <TextInput accessibilityLabel="OpenAI compatible API key" secureTextEntry autoCapitalize="none" autoCorrect={false} style={s.input} placeholderTextColor={C.muted} selectionColor={C.coral} cursorColor={C.coral} value={openAiKey} onChangeText={setOpenAiKey} />
    </View>}
    {mode === 'openai' && <Button title="Test connection" secondary disabled={busy} onPress={() => void run(() => testOpenAiConnection({ key: openAiKey, baseUrl, model }), 'Provider connection works.')} />}
    <Button title="Save scanner settings" disabled={busy} onPress={() => void run(async (isCurrent) => { await saveScannerSettings(mode, mode === 'byok' ? key : '', mode === 'openai' ? { key: openAiKey, baseUrl, model } : undefined); if (!isCurrent()) return; if (mode === 'byok') setKey(''); if (mode === 'openai') setOpenAiKey(''); const saved = await getScannerSettings(); if (!isCurrent()) return; setSavedMode(saved.mode); setHasKey(saved.hasApiKey); setHasOpenAiKey(saved.hasOpenAiKey); }, 'Scanner settings saved.')} />
    {hasKey && <Button title="Remove Gemini key" secondary disabled={busy} onPress={() => void run(async (isCurrent) => { const wasSavedMode = savedMode === 'byok'; await clearScannerApiKey(); if (!isCurrent()) return; setKey(''); setHasKey(false); if (wasSavedMode) { setSavedMode('proxy'); if (mode === 'byok') setMode('proxy'); } const saved = await getScannerSettings().catch(() => null); if (!isCurrent() || !saved) return; setSavedMode(saved.mode); setHasKey(saved.hasApiKey); setHasOpenAiKey(saved.hasOpenAiKey); }, 'Gemini key removed.')} />}
    {hasOpenAiKey && <Button title="Remove OpenAI compatible key" secondary disabled={busy} onPress={() => void run(async (isCurrent) => { const wasSavedMode = savedMode === 'openai'; await clearOpenAiKey(); if (!isCurrent()) return; setOpenAiKey(''); setHasOpenAiKey(false); if (wasSavedMode) { setSavedMode('proxy'); if (mode === 'openai') setMode('proxy'); } const saved = await getScannerSettings().catch(() => null); if (!isCurrent() || !saved) return; setSavedMode(saved.mode); setHasKey(saved.hasApiKey); setHasOpenAiKey(saved.hasOpenAiKey); }, 'OpenAI compatible key removed.')} />}
    </Wrapper>{!!message && <Text accessibilityRole="alert" style={[s.sub, { color: C.text }]}>{message}</Text>}</>;
}
