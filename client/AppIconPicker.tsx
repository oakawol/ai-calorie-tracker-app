import React, { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { FlatList, Platform, Text, View } from 'react-native';
import FastImage from './FastImage';
import { chooseManualAppIcon, getAppIconState, setFestivalAppIconAuto } from '../src/services/appIcon';
import type { AppIconSlug } from '../src/data/appIcons';
import { useAppTheme } from '../src/theme/ThemeContext';
import { appIconSource } from './appIconSources';
import { hapticStrongSelection, hapticTabSelect } from '../src/utils/haptics';
import { FeedbackPressable } from './Motion';

const ICONS = [
  ['default', 'Default'],
  ['diwali', 'Diwali'],
  ['holi', 'Holi'],
  ['eid', 'Eid'],
  ['christmas', 'Christmas'],
  ['new-year', 'New Year'],
  ['independence-day', '15 August'],
  ['republic-day', '26 January'],
  ['raksha-bandhan', 'Rakhi'],
  ['janmashtami', 'Janmashtami'],
  ['navratri', 'Navratri'],
  ['halloween', 'Halloween'],
  ['mango-summer', 'Mango'],
  ['monsoon', 'Monsoon'],
  ['winter', 'Winter'],
  ['makar-sankranti', 'Sankranti'],
  ['lohri', 'Lohri'],
  ['pongal', 'Pongal'],
  ['basant-panchami', 'Basant'],
  ['maha-shivratri', 'Shivratri'],
  ['ram-navami', 'Ram Navami'],
  ['hanuman-jayanti', 'Hanuman'],
  ['ganesh-chaturthi', 'Ganesh'],
  ['durga-puja', 'Durga Puja'],
  ['dussehra', 'Dussehra'],
  ['valentine', 'Valentine'],
  ['ramadan', 'Ramadan'],
  ['eid-al-adha', 'Eid al Adha'],
] as const;

export default function AppIconPicker() {
  const { colors } = useAppTheme();
  const [selected, setSelected] = useState<AppIconSlug | null>(null);
  const [auto, setAuto] = useState<boolean | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [message, setMessage] = useState('');
  const focus = useRef(0);
  const read = useRef(0);
  const visible = useRef(false);
  const busyRef = useRef(false);
  const refresh = useCallback(() => {
    if (!visible.current) return;
    const id = ++read.current;
    setReadFailed(false);
    void getAppIconState().then(state => {
      if (visible.current && read.current === id) {
        setSelected(state.current);
        setAuto(state.auto);
      }
    }).catch(() => { if (visible.current && read.current === id) setReadFailed(true); });
  }, []);
  // A native icon change can take us away from Settings and finish after
  // we return. Only the current visit owns its selection and feedback.
  useFocusEffect(useCallback(() => {
    if (Platform.OS === 'web') return;
    visible.current = true;
    setMessage('');
    setAuto(null);
    setSelected(null);
    refresh();
    return () => { visible.current = false; focus.current++; read.current++; };
  }, [refresh]));
  if (Platform.OS === 'web') return null;
  const current = (visit: number) => visible.current && focus.current === visit;
  const finish = (visit: number) => {
    busyRef.current = false;
    if (visible.current && !current(visit)) refresh();
  };
  const choose = async (slug: AppIconSlug, label: string) => {
    if (!visible.current || busyRef.current) return;
    busyRef.current = true;
    const visit = focus.current;
    read.current++;
    void hapticTabSelect();
    try {
      const changed = await chooseManualAppIcon(slug);
      if (!current(visit)) return;
      setSelected(slug); setAuto(false);
      if (!changed) {
        setMessage('The icon will change after you install the new APK or IPA.');
        return;
      }
      void hapticStrongSelection();
      setMessage(`${label} icon is set. Auto is off. Check your home screen.`);
    } catch {
      if (current(visit)) {
        refresh();
        setMessage('The icon did not change. Reopen the app and try again.');
      }
    } finally { finish(visit); }
  };
  const toggleAuto = async () => {
    if (!visible.current || busyRef.current) return;
    busyRef.current = true;
    const visit = focus.current;
    read.current++;
    void hapticTabSelect();
    try {
      if (auto === null) return;
      const next = !auto;
      await setFestivalAppIconAuto(next);
      if (!current(visit)) return;
      const state = await getAppIconState();
      if (!current(visit)) return;
      setAuto(state.auto); setSelected(state.current);
      setMessage(state.auto ? 'Auto is on. The icon will change for festivals and return to your previous icon afterwards.' : 'Auto is off. Your chosen icon will stay.');
    } catch {
      if (current(visit)) setMessage('The auto setting could not be saved. Please try again.');
    } finally { finish(visit); }
  };
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: '900' }}>App icon</Text>
      <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}>Change your home screen icon for festivals. It stays the same app.</Text>
      <FeedbackPressable accessibilityRole={auto === null ? 'button' : 'switch'} accessibilityLabel={auto === null && readFailed ? 'Retry auto festival icon setting' : 'Auto festival app icon'}
        accessibilityState={auto === null ? { disabled: !readFailed, busy: !readFailed } : { checked: auto }}
        disabled={auto === null && !readFailed} onPress={auto === null ? refresh : () => void toggleAuto()} style={{ alignSelf: 'flex-start', borderWidth: 1, borderColor: auto ? colors.coral : colors.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
        <Text style={{ color: auto ? colors.coral : colors.muted, fontSize: 13, lineHeight: 18, fontWeight: '900' }}>{auto === null ? (readFailed ? 'Retry auto setting' : 'Checking auto setting…') : auto ? 'Auto festival icon ON' : 'Auto festival icon OFF'}</Text>
      </FeedbackPressable>
      <FlatList
        horizontal
        data={ICONS}
        keyExtractor={([slug]) => slug}
        showsHorizontalScrollIndicator={false}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={5}
        removeClippedSubviews={false}
        contentContainerStyle={{ gap: 12, paddingVertical: 4 }}
        renderItem={({ item: [slug, label] }) => (
          <FeedbackPressable accessibilityRole="button" accessibilityLabel={`${label} app icon`} accessibilityState={{ selected: selected === slug }}
            onPress={() => void choose(slug, label)} style={{ width: 76, alignItems: 'center', gap: 6 }}>
            <FastImage source={appIconSource(slug)} style={{ width: 64, height: 64, borderRadius: 16, borderWidth: selected === slug ? 3 : 1, borderColor: selected === slug ? colors.coral : colors.line }} />
            <Text numberOfLines={1} style={{ color: selected === slug ? colors.coral : colors.muted, fontSize: 11, lineHeight: 15, fontWeight: '800' }}>{label}</Text>
          </FeedbackPressable>
        )}
      />
      {!!message && <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17 }}>{message}</Text>}
    </View>
  );
}
