import React, { useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ImageIcon from 'lucide-react-native/icons/image';
import Check from 'lucide-react-native/icons/check';
import Play from 'lucide-react-native/icons/play';
import Sparkles from 'lucide-react-native/icons/sparkles';
import { LinearGradient } from 'expo-linear-gradient';
import AnimatedChatWallpaper, { ChatWallpaperArtwork } from './AnimatedChatWallpaper';
import FastImage from './FastImage';
import { FeedbackPressable, useReducedMotion } from './Motion';
import { PREMIUM_CHAT_THEMES, findChatTheme, premiumBubbleColors, type ChatThemeSpec } from '../shared/chatThemes';
import Svg, { Path } from 'react-native-svg';
import { CHAT_BUBBLE_TAIL_PATH, groupedTextBubbleCorners, showGroupedTextTail } from '../shared/chatBubbleGeometry';
import { type DmChatTheme } from '../shared/chatContrast';
import { selectionWritesShared, type RoomWallpaperPreference, type WallpaperSelection } from '../shared/chatWallpaperPreference';

type Props = {
  visible: boolean; ready: boolean; dm: DmChatTheme; selection: WallpaperSelection | null;
  currentThemeId?: string; currentPhoto?: string | null; currentIsPhoto: boolean; previewAvatar: React.ReactNode; previewTitle: string;
  preference: RoomWallpaperPreference; busy: boolean; error: string;
  fontSize: number; onFontSize: (size: number) => void;
  onSelect: (value: WallpaperSelection | null) => void; onPhoto: () => void;
  onPreference: (value: RoomWallpaperPreference) => void; onConfirm: () => void; onClose: () => void;
};

const GREEN = '#18D9B1';

function PreviewBubble({ own, theme, dm, children }: { own: boolean; theme: ChatThemeSpec | null; dm: DmChatTheme; children: string }) {
  const premium = premiumBubbleColors(theme, own);
  const fill = premium?.background ?? (own ? theme?.txGrad[0] ?? dm.own : theme?.rxBg ?? dm.other);
  const color = premium?.text ?? (own ? theme?.txText ?? dm.ownText : theme?.rxText ?? dm.otherText);
  return <View style={{ alignSelf: own ? 'flex-end' : 'flex-start', maxWidth: '82%', padding: 13, backgroundColor: fill, ...groupedTextBubbleCorners(own, true, true) }}>
    {showGroupedTextTail('text', true, false, false, fill) && <View pointerEvents="none" accessible={false} style={{ position: 'absolute', bottom: -2, width: 12, height: 14, ...(own ? { right: -7 } : { left: -7, transform: [{ scaleX: -1 }] }) }}><Svg width={12} height={14} viewBox="0 0 12 14"><Path d={CHAT_BUBBLE_TAIL_PATH} fill={fill} /></Svg></View>}
    <Text style={{ color, fontSize: 17 }}>{children}</Text>
  </View>;
}

function DimSlider({ value, onChange, disabled, dm }: { value: number; onChange: (value: number) => void; disabled: boolean; dm: DmChatTheme }) {
  const [width, setWidth] = useState(0);
  const select = (x: number) => { if (width > 0 && !disabled) onChange(Math.min(1, Math.max(0, Math.round(x / width * 20) / 20))); };
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
    <Text style={{ color: dm.text, fontSize: 15 }}>Dim wallpaper</Text>
    <View accessible accessibilityRole="adjustable" accessibilityLabel="Dim wallpaper" accessibilityState={{ disabled }}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={e => { if (!disabled) onChange(Math.min(1, Math.max(0, value + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1)))); }}
      onLayout={e => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => !disabled}
      onMoveShouldSetResponder={() => !disabled}
      onResponderGrant={e => select(e.nativeEvent.locationX)}
      onResponderMove={e => select(e.nativeEvent.locationX)}
      style={{ flex: 1, minHeight: 44, justifyContent: 'center', paddingHorizontal: 0 }}>
      <View pointerEvents="none" style={{ height: 5, borderRadius: 3, backgroundColor: dm.line }}>
        <View style={{ width: `${value * 100}%`, height: 5, borderRadius: 3, backgroundColor: GREEN }} />
      </View>
      <View pointerEvents="none" style={{ position: 'absolute', left: Math.max(0, Math.min(width - 24, width * value - 12)), width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: StyleSheet.hairlineWidth, borderColor: dm.line }} />
    </View>
    <Text style={{ color: dm.muted, fontSize: 12, width: 34, textAlign: 'right' }}>{Math.round(value * 100)}%</Text>
  </View>;
}

function Tile({ theme, size, selected, disabled, dm, onPress }: { theme: ChatThemeSpec; size: number; selected: boolean; disabled: boolean; dm: DmChatTheme; onPress: () => void }) {
  return <FeedbackPressable accessibilityRole="button" accessibilityLabel={`Wallpaper ${theme.label}`} accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress}
    style={{ width: size, height: size * 1.08, borderRadius: 14, borderWidth: selected ? 2 : StyleSheet.hairlineWidth, borderColor: selected ? GREEN : dm.line, overflow: 'hidden', backgroundColor: theme.bgColors[0] }}>
    <ChatWallpaperArtwork theme={theme} thumbnail />
    <LinearGradient colors={['transparent', 'rgba(0,0,0,0.76)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 45 }} />
    {(selected || theme.animated) && <View pointerEvents="none" style={{ position: 'absolute', top: 6, right: 6, width: 26, height: 26, borderRadius: 13, backgroundColor: selected ? GREEN : 'rgba(0,0,0,0.56)', borderWidth: StyleSheet.hairlineWidth, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
      {selected ? <Check size={17} color="#081711" /> : <Play size={13} color="#FFFFFF" fill="#FFFFFF" />}
    </View>}
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={{ position: 'absolute', bottom: 8, left: 7, right: 7, color: '#FFFFFF', fontSize: 13, fontWeight: '600' }}>{theme.label}</Text>
  </FeedbackPressable>;
}

export default function ChatWallpaperPicker(props: Props) {
  const { dm, selection, currentThemeId, preference, busy, error } = props;
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const gridWidth = Math.min(width, 580) - 32;
  const size = Math.max(1, Math.floor((gridWidth - 16) / 3));
  const previewTheme = selection?.kind === 'preset' ? findChatTheme(selection.id) : selection?.kind === 'shared' ? findChatTheme(currentThemeId) : null;
  const photo = selection?.kind === 'photo' ? `data:image/jpeg;base64,${selection.base64}` : selection?.kind === 'shared' ? props.currentPhoto : null;
  const closes = () => { if (busy) return; if (selection) props.onSelect(null); else props.onClose(); };
  const pill = { flex: 1, minHeight: 46, borderRadius: 999, backgroundColor: dm.surfaceStrong, borderWidth: StyleSheet.hairlineWidth, borderColor: dm.line, flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'center' as const, gap: 8, paddingHorizontal: 8 };
  return <Modal visible={props.visible} presentationStyle="fullScreen" animationType={reducedMotion ? 'none' : 'slide'} onRequestClose={closes}>
    {props.visible && <View style={{ flex: 1, backgroundColor: dm.bg, paddingTop: insets.top, paddingBottom: insets.bottom }}>
      {!props.ready ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 }}>
        <ActivityIndicator color={dm.accent} />
        <FeedbackPressable onPress={props.onClose} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: dm.text }}>Cancel</Text></FeedbackPressable>
      </View> : selection ? <>
        <View style={{ flex: 1, overflow: 'hidden', backgroundColor: previewTheme?.bgColors[0] ?? dm.bg }}>
          {previewTheme && <AnimatedChatWallpaper theme={previewTheme} paused={busy || reducedMotion || !preference.animation} dimness={preference.dimness} staticOnly={reducedMotion || !preference.animation} />}
          {photo && <><FastImage uri={photo} style={StyleSheet.absoluteFill} resizeMode="cover" /><View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000000', opacity: preference.dimness * 0.65 }]} /></>}
          <ScrollView contentContainerStyle={{ padding: 16, gap: 18, minHeight: 250 }}>
            <View style={{ alignItems: 'center', gap: 5, paddingHorizontal: 48 }}>
              <FeedbackPressable accessibilityLabel="Back to wallpapers" disabled={busy} onPress={closes} style={{ position: 'absolute', left: 0, top: 0, width: 48, height: 48, borderRadius: 24, backgroundColor: dm.surfaceStrong, borderWidth: StyleSheet.hairlineWidth, borderColor: dm.line, alignItems: 'center', justifyContent: 'center' }}><ChevronLeft size={26} color={dm.text} /></FeedbackPressable>
              <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: dm.surfaceStrong, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>{props.previewAvatar}</View>
              <Text numberOfLines={1} style={{ maxWidth: '100%', color: dm.text, backgroundColor: dm.surfaceStrong, borderRadius: 18, paddingVertical: 7, paddingHorizontal: 15, fontWeight: '700', textAlign: 'center' }}>{props.previewTitle}</Text>
            </View>
            <Text style={{ alignSelf: 'center', backgroundColor: dm.surfaceStrong, color: dm.muted, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 }}>Sample conversation</Text>
            <PreviewBubble own theme={previewTheme} dm={dm}>This wallpaper looks amazing! Want to use it in our chat?</PreviewBubble>
            <PreviewBubble own={false} theme={previewTheme} dm={dm}>Yes! Calm, colorful, and not distracting.</PreviewBubble>
            {selection.kind === 'shared' && props.currentIsPhoto && !photo && <Text style={{ alignSelf: 'center', color: dm.text, backgroundColor: dm.surfaceStrong, padding: 10, borderRadius: 12 }}>The shared photo will load after you apply.</Text>}
          </ScrollView>
        </View>
        <View style={{ backgroundColor: dm.surfaceStrong, borderTopWidth: StyleSheet.hairlineWidth, borderColor: dm.line, padding: 16, borderTopLeftRadius: 24, borderTopRightRadius: 24, gap: 8 }}>
          {selection.kind !== 'clean' && <>
            <DimSlider value={preference.dimness} disabled={busy} dm={dm} onChange={dimness => props.onPreference({ ...preference, dimness })} />
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: dm.line }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
              <Text style={{ color: dm.text, fontSize: 15 }}>Animation{reducedMotion ? ' (Reduce Motion)' : ''}</Text>
              <Switch accessibilityLabel="Wallpaper animation" disabled={busy || reducedMotion || !previewTheme} value={!!previewTheme && !reducedMotion && preference.animation} trackColor={{ false: dm.line, true: GREEN }} onValueChange={animation => props.onPreference({ ...preference, animation })} />
            </View>
          </>}
          {!!error && <Text accessibilityRole="alert" style={{ color: dm.danger }}>{error}</Text>}
          <FeedbackPressable accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy, busy }} onPress={props.onConfirm} style={{ minHeight: 52, backgroundColor: GREEN, borderRadius: 999, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.65 : 1 }}>
            {busy ? <ActivityIndicator color="#001B14" /> : <Text style={{ color: '#001B14', fontSize: 17, fontWeight: '800' }}>{selectionWritesShared(selection) ? 'Apply for everyone' : 'Apply on this device'}</Text>}
          </FeedbackPressable>
          <Text style={{ color: dm.muted, textAlign: 'center', fontSize: 12 }}>{selectionWritesShared(selection) ? 'Updates the shared wallpaper. Personal Clean, dimness and motion settings stay local.' : 'Only your display changes. The shared wallpaper stays the same.'}</Text>
          <FeedbackPressable accessibilityRole="button" disabled={busy} onPress={props.onClose} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: dm.text, fontWeight: '600' }}>Cancel</Text></FeedbackPressable>
        </View>
      </> : <ScrollView contentContainerStyle={{ padding: 16, gap: 18, maxWidth: 580, width: '100%', alignSelf: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <FeedbackPressable accessibilityLabel="Close wallpaper picker" disabled={busy} onPress={props.onClose} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: dm.surfaceStrong, borderWidth: StyleSheet.hairlineWidth, borderColor: dm.line, alignItems: 'center', justifyContent: 'center' }}><ChevronLeft size={26} color={dm.text} /></FeedbackPressable>
          <View style={{ flex: 1 }}><Text style={{ color: dm.text, fontSize: 24, fontWeight: '800' }}>Chat wallpaper</Text><Text style={{ color: dm.muted, fontSize: 13 }}>Shared with everyone in this chat</Text></View>
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <FeedbackPressable disabled={busy} accessibilityLabel="Clean wallpaper on this device" accessibilityState={{ selected: preference.mode === 'clean' }} onPress={() => props.onSelect({ kind: 'clean' })} style={pill}><Sparkles size={21} color={dm.text} /><Text style={{ color: dm.text, fontWeight: '600' }}>Clean</Text></FeedbackPressable>
          <FeedbackPressable disabled={busy} accessibilityLabel="Choose photo" onPress={props.onPhoto} style={pill}><ImageIcon size={21} color={dm.text} /><Text style={{ color: dm.text, fontWeight: '600' }}>Choose photo</Text>{busy && <ActivityIndicator color={dm.accent} />}</FeedbackPressable>
        </View>
        {!!error && <Text accessibilityRole="alert" style={{ color: dm.danger }}>{error}</Text>}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {PREMIUM_CHAT_THEMES.map(theme => <Tile key={theme.id} theme={theme} size={size} selected={preference.mode === 'shared' && currentThemeId === theme.id} disabled={busy} dm={dm} onPress={() => props.onSelect({ kind: 'preset', id: theme.id })} />)}
        </View>
        <FeedbackPressable disabled={busy} onPress={() => props.onSelect({ kind: 'shared' })} style={{ ...pill, flex: undefined }}><Text style={{ color: dm.text, fontWeight: '600' }}>Show shared background on this device</Text></FeedbackPressable>
        <Text style={{ color: dm.text, fontSize: 15, fontWeight: '700' }}>Font size (this device)</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {[{ label: 'Small', size: 14 }, { label: 'Medium', size: 16 }, { label: 'Large', size: 18 }].map(item => <FeedbackPressable key={item.size} disabled={busy} accessibilityLabel={`Font size ${item.label}`} accessibilityState={{ selected: props.fontSize === item.size }} onPress={() => props.onFontSize(item.size)} style={{ ...pill, backgroundColor: props.fontSize === item.size ? dm.accent : dm.surfaceStrong }}>
            <Text style={{ color: props.fontSize === item.size ? dm.accentText : dm.text, fontSize: item.size }}>{item.label}</Text>
          </FeedbackPressable>)}
        </View>
      </ScrollView>}
    </View>}
  </Modal>;
}
