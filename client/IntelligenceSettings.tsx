import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Platform, Text, TextInput, View } from 'react-native';
import { useNutritionPick } from '../src/store';
import { getScannerSettings, saveScannerSettings, clearScannerApiKey, clearOpenAiKey, scannerFocusSync, scannerPrivacyLines, testGeminiApiKey, testOpenAiConnection, GEMINI_KEY_TEST_SUCCESS, OPENAI_TEST_SUCCESS, type ScannerDraftDirty, type ScannerMode } from '../src/lib/scannerSettings';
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
  const settingsRevision = useRef(0);
  const activeRunRef = useRef<object | null>(null);
  useEffect(() => () => { activeRunRef.current = null; }, []);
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
  // Unsaved draft guard. A field edited here stays as typed when the
  // screen regains focus, while saved truth still refreshes. Typed
  // keys need no flag because focus never writes them.
  const dirtyRef = useRef<ScannerDraftDirty>({ mode: false, baseUrl: false, model: false });
  const draftRef = useRef({ mode: 'proxy' as ScannerMode, baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' });
  draftRef.current = { mode, baseUrl, model };
  const pickMode = (value: ScannerMode) => {
    dirtyRef.current.mode = true;
    setMode(value);
  };
  // Profile and Settings each mount a copy; re-read on focus so editing
  // scanner settings in one place cannot leave the other copy stale.
  // Typed but unsaved drafts stay only for the same account and
  // survive focus. Only an account change clears them.
  useEffect(() => {
    if (previousOwnerRef.current === owner) return;
    previousOwnerRef.current = owner;
    runGenerationRef.current += 1;
    activeRunRef.current = null;
    dirtyRef.current = { mode: false, baseUrl: false, model: false };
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
    const revisionAtStart = settingsRevision.current;
    void getScannerSettings().then(settings => {
      if (!live || ownerRef.current !== ownerAtStart || revisionAtStart !== settingsRevision.current) return;
      // Read the draft at resolve time, not focus time, so typing
      // while this load is in flight is preserved too. Keys stay
      // untouched here, which keeps an unsaved key draft alive.
      const synced = scannerFocusSync(settings, draftRef.current, dirtyRef.current);
      setMode(synced.mode); setSavedMode(synced.savedMode);
      setHasKey(synced.hasApiKey); setHasOpenAiKey(synced.hasOpenAiKey);
      setBaseUrl(synced.baseUrl); setModel(synced.model);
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
    if (activeRunRef.current || ownerRef.current !== owner) return;
    const runToken = {};
    activeRunRef.current = runToken;
    const generation = runGenerationRef.current;
    const ownerAtStart = owner;
    const isCurrent = () => activeRunRef.current === runToken && generation === runGenerationRef.current && ownerRef.current === ownerAtStart;
    setBusy(true); setMessage('');
    try {
      await action(isCurrent);
      if (isCurrent()) setMessage(success);
    } catch (e) {
      if (isCurrent()) setMessage(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      if (isCurrent()) { activeRunRef.current = null; setBusy(false); }
    }
  };
  return <><Wrapper style={{ gap: 12 }}><Text style={s.label}>Adaptive energy estimate</Text><Text style={s.sub}>{adaptive.reason}</Text><Text style={s.sub}>{adaptive.days} days in your weight window · {adaptive.completeDays} complete diaries</Text>{adaptive.status === 'ready' && <><Text style={s.label}>{adaptive.tdee} kcal/day estimated maintenance</Text><Text style={s.sub}>Suggested daily target: {adaptive.suggestedGoals.calories} kcal. Review this estimate before applying.</Text><Button title="Apply adaptive goals" disabled={busy} onPress={() => void run(() => n.updateGoals(adaptive.suggestedGoals), 'Adaptive targets saved.')} /></>}</Wrapper>
    <Wrapper style={{ gap: 12 }}><Text style={s.label}>{mode === 'byok' ? 'Gemini API key and AI scanner' : mode === 'openai' ? 'OpenAI compatible scanner' : 'Server scanner'}</Text>{scannerPrivacyLines(mode, savedMode, Platform.OS === 'web').map(line => <Text key={line} style={s.sub}>{line}</Text>)}<View style={{flexDirection: 'row', gap: 8, flexWrap: 'wrap'}}>{(['proxy', 'byok', 'openai'] as const).map(value => <Button key={value} title={`${value === 'proxy' ? 'Server scanner' : value === 'byok' ? 'My Gemini key' : 'OpenAI compatible'}${savedMode === value ? ' ✓' : mode === value ? ' (unsaved)' : ''}`} secondary={mode !== value} selected={savedMode === value} disabled={busy} style={{ flexGrow: 1, flexBasis: '30%', minWidth: 132 }} onPress={() => pickMode(value)} />)}</View>
    {mode === 'byok' && <View style={{gap: 8}}><Text style={s.sub}>{hasKey ? 'A key is saved. Leave blank to keep it, or enter a replacement.' : 'Enter your Google AI Studio API key.'}</Text><TextInput accessibilityLabel="Gemini API key" secureTextEntry autoCapitalize="none" autoCorrect={false} style={s.input} placeholderTextColor={C.muted} selectionColor={C.coral} cursorColor={C.coral} value={key} onChangeText={setKey} editable={!busy} /></View>}
    {mode === 'byok' && <Button title="Test Gemini key" secondary disabled={busy} onPress={() => void run(() => testGeminiApiKey(key), GEMINI_KEY_TEST_SUCCESS)} />}
    {mode === 'openai' && <View style={{gap: 8}}>
      <Text style={s.sub}>Base URL</Text>
      <TextInput accessibilityLabel="OpenAI compatible base URL" autoCapitalize="none" autoCorrect={false} keyboardType="url" style={s.input} placeholderTextColor={C.muted} selectionColor={C.coral} cursorColor={C.coral} value={baseUrl} onChangeText={value => { dirtyRef.current.baseUrl = true; setBaseUrl(value); }} editable={!busy} placeholder="https://api.openai.com/v1" />
      <Text style={s.sub}>Vision model</Text>
      <TextInput accessibilityLabel="OpenAI compatible model" autoCapitalize="none" autoCorrect={false} style={s.input} placeholderTextColor={C.muted} selectionColor={C.coral} cursorColor={C.coral} value={model} onChangeText={value => { dirtyRef.current.model = true; setModel(value); }} editable={!busy} placeholder="gpt-4o-mini" />
      <Text style={s.sub}>{hasOpenAiKey ? 'A key is saved. Leave blank to keep it, or enter a replacement.' : 'API key'}</Text>
      <TextInput accessibilityLabel="OpenAI compatible API key" secureTextEntry autoCapitalize="none" autoCorrect={false} style={s.input} placeholderTextColor={C.muted} selectionColor={C.coral} cursorColor={C.coral} value={openAiKey} onChangeText={setOpenAiKey} editable={!busy} />
    </View>}
    {mode === 'openai' && <Button title="Test text connection" secondary disabled={busy} onPress={() => void run(() => testOpenAiConnection({ key: openAiKey, baseUrl, model }), OPENAI_TEST_SUCCESS)} />}
    <Button title="Save scanner settings" disabled={busy} onPress={() => void run(async (isCurrent) => { await saveScannerSettings(mode, mode === 'byok' ? key : '', mode === 'openai' ? { key: openAiKey, baseUrl, model } : undefined); if (!isCurrent()) return; settingsRevision.current++; if (mode === 'byok') setKey(''); if (mode === 'openai') setOpenAiKey(''); dirtyRef.current.mode = false; if (mode === 'openai') { dirtyRef.current.baseUrl = false; dirtyRef.current.model = false; } const saved = await getScannerSettings(); if (!isCurrent()) return; setSavedMode(saved.mode); setHasKey(saved.hasApiKey); setHasOpenAiKey(saved.hasOpenAiKey); if (mode === 'openai') { setBaseUrl(saved.openAiBaseUrl); setModel(saved.openAiModel); } }, 'Scanner settings saved.')} />
    {hasKey && <Button title="Remove Gemini key" secondary disabled={busy} onPress={() => void run(async (isCurrent) => { const wasSavedMode = savedMode === 'byok'; await clearScannerApiKey(); if (!isCurrent()) return; settingsRevision.current++; setKey(''); setHasKey(false); if (wasSavedMode) { setSavedMode('proxy'); if (mode === 'byok') { dirtyRef.current.mode = false; setMode('proxy'); } } const saved = await getScannerSettings().catch(() => null); if (!isCurrent() || !saved) return; setSavedMode(saved.mode); setHasKey(saved.hasApiKey); setHasOpenAiKey(saved.hasOpenAiKey); }, 'Gemini key removed.')} />}
    {hasOpenAiKey && <Button title="Remove OpenAI compatible key" secondary disabled={busy} onPress={() => void run(async (isCurrent) => { const wasSavedMode = savedMode === 'openai'; await clearOpenAiKey(); if (!isCurrent()) return; settingsRevision.current++; setOpenAiKey(''); setHasOpenAiKey(false); if (wasSavedMode) { setSavedMode('proxy'); if (mode === 'openai') { dirtyRef.current.mode = false; setMode('proxy'); } } const saved = await getScannerSettings().catch(() => null); if (!isCurrent() || !saved) return; setSavedMode(saved.mode); setHasKey(saved.hasApiKey); setHasOpenAiKey(saved.hasOpenAiKey); }, 'OpenAI compatible key removed.')} />}
    </Wrapper>{!!message && <Text accessibilityRole="alert" style={[s.sub, { color: C.text }]}>{message}</Text>}</>;
}
