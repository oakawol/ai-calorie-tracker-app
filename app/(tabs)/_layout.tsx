import React, { useEffect, useRef, useState } from 'react';
import { Redirect, Slot, router, usePathname } from 'expo-router';
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, PanResponder, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Apple, ArrowUpRight, ChartNoAxesCombined, CircleUserRound, Flame, LayoutDashboard, MessagesSquare, Sparkles, X } from 'lucide-react-native';
import PixelAvatar from '../../client/PixelAvatar';
import { useUserPixelSprite } from '../../client/PixelAvatarPicker';
import { useNutrition } from '../../src/store';
import { useAppTheme } from '../../src/theme/ThemeContext';
import { hapticRingTick, hapticScrollEdge, hapticTabSelect } from '../../src/utils/haptics';
import { subscribeChatImmersive } from '../../shared/chatImmersive';
import { headerNavbarMotion, navbarShardMotion, type ChromeMotionPart, type NavbarAnimation } from '../../shared/navbarAnimations';
const TABS = [
  { path: '/', label: 'Home', icon: LayoutDashboard },
  { path: '/log', label: 'Nutrition', icon: Apple },
  { path: '/chat', label: 'Social', icon: MessagesSquare },
  { path: '/progress', label: 'Progress', icon: ChartNoAxesCombined },
] as const;
function chromeAnimatedStyle(progress: Animated.Value, part: ChromeMotionPart) {
  return {
    opacity: progress.interpolate({ inputRange: [0, part.fadeStart, 0.72, 1], outputRange: [1, 1, 0.16, 0] }),
    transform: [
      { perspective: 900 },
      { translateX: progress.interpolate({ inputRange: [0, 0.68, 1], outputRange: [0, part.translateX * -0.07, part.translateX] }) },
      { translateY: progress.interpolate({ inputRange: [0, 0.68, 1], outputRange: [0, part.translateY * -0.07, part.translateY] }) },
      { scale: progress.interpolate({ inputRange: [0, 0.68, 1], outputRange: [1, 1.025, part.scale] }) },
      { rotate: progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${part.rotate}deg`] }) },
      { rotateX: progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${part.rotateX}deg`] }) },
      { rotateY: progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${part.rotateY}deg`] }) },
      { skewX: progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${part.skewX}deg`] }) },
    ],
  };
}
export default function TabLayout() {
  const { width } = useWindowDimensions(); const desktop = width >= 900;
  const insets = useSafeAreaInsets(); const pathname = usePathname(); const n = useNutrition(); const { colors } = useAppTheme();
  const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const activeIndex = Math.max(0, TABS.findIndex(tab => tab.path === cleanPath));
  const { spriteId } = useUserPixelSprite(n.user?.id ?? n.profile.displayName, n.profile.avatarId);
  const [barWidth, setBarWidth] = useState(0);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const pillX = useRef(new Animated.Value(0)).current;
  const immersiveAnim = useRef(new Animated.Value(0)).current;
  const [immersive, setImmersive] = useState(false);
  const [navbarAnimation, setNavbarAnimation] = useState<NavbarAnimation>('shatter');
  const immersiveSeenRef = useRef<boolean | null>(null);
  useEffect(() => {
    let timers: ReturnType<typeof setTimeout>[] = [];
    const unsubscribe = subscribeChatImmersive((next, picked) => {
      setNavbarAnimation(picked);
      setImmersive(next);
      if (immersiveSeenRef.current === null) {
        immersiveSeenRef.current = next;
        immersiveAnim.setValue(next ? 1 : 0);
        return;
      }
      if (immersiveSeenRef.current === next) return;
      immersiveSeenRef.current = next;
      timers.forEach(clearTimeout);
      timers = [];
      AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
        if (immersiveSeenRef.current !== next) return;
        const duration = reduced ? 160 : 1200;
        immersiveAnim.stopAnimation();
        Animated.timing(immersiveAnim, { toValue: next ? 1 : 0, duration, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
        if (reduced) void hapticTabSelect();
        else (next ? [0, 280, 620, 1020] : [0, 240, 560, 920]).forEach((delay, index) => {
          timers.push(setTimeout(() => void hapticScrollEdge(next ? index : 3 - index), delay));
        });
      }).catch(() => {
        immersiveAnim.stopAnimation();
        Animated.timing(immersiveAnim, { toValue: next ? 1 : 0, duration: 1200, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
      });
    });
    return () => { timers.forEach(clearTimeout); unsubscribe(); };
  }, [immersiveAnim]);
  const draggingRef = useRef(false);
  const previewRef = useRef(activeIndex);
  const tabWidth = barWidth > 12 ? (barWidth - 12) / TABS.length : 0;
  useEffect(() => { setPreviewIndex(null); }, [cleanPath]);
  useEffect(() => {
    if (!tabWidth || draggingRef.current) return;
    previewRef.current = activeIndex;
    Animated.spring(pillX, { toValue: activeIndex * tabWidth, damping: 18, stiffness: 220, mass: 0.8, useNativeDriver: true }).start();
  }, [activeIndex, pillX, tabWidth]);
  const movePill = (locationX: number) => {
    if (!tabWidth) return;
    const x = Math.max(0, Math.min((TABS.length - 1) * tabWidth, locationX - 6 - tabWidth / 2));
    pillX.setValue(x);
    const index = Math.max(0, Math.min(TABS.length - 1, Math.round(x / tabWidth)));
    if (index !== previewRef.current) {
      previewRef.current = index;
      setPreviewIndex(index);
      void hapticRingTick();
    }
  };
  const finishPill = (navigate: boolean) => {
    draggingRef.current = false;
    const index = previewRef.current;
    if (tabWidth) Animated.spring(pillX, { toValue: index * tabWidth, damping: 16, stiffness: 260, mass: 0.75, useNativeDriver: true }).start();
    setPreviewIndex(null);
    if (navigate) {
      void hapticTabSelect();
      router.navigate(TABS[index]!.path as never);
    }
  };
  const pillPan = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_event, gesture) => Math.abs(gesture.dx) > 7 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
    onPanResponderGrant: event => { draggingRef.current = true; setPreviewIndex(previewRef.current); movePill(event.nativeEvent.locationX); },
    onPanResponderMove: event => movePill(event.nativeEvent.locationX),
    onPanResponderRelease: () => finishPill(true),
    onPanResponderTerminate: () => finishPill(false),
    onPanResponderTerminationRequest: () => false,
  });
  if (n.ready && !n.profile.onboardingCompleted && n.syncStatus !== 'error') return <Redirect href="/onboarding" />;
  const chromeMotion = headerNavbarMotion(navbarAnimation);
  const current = TABS.find(tab => tab.path === cleanPath) ?? TABS[0];
  const navigation = TABS.map((tab, index) => { const active = previewIndex !== null ? previewIndex === index : cleanPath === tab.path; const Icon = tab.icon;
    return <Pressable key={tab.path} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={tab.label} onPress={() => { if (!active) void hapticTabSelect(); router.navigate(tab.path as never); }}
      style={[styles.navItem, desktop ? styles.desktopNav : styles.mobileNav, active && desktop && { backgroundColor: `${colors.coral}22` }, false]}>
      {active && desktop && <View style={styles.navIndicator} />}
      <Icon color={active ? colors.coral : colors.muted} size={desktop ? 19 : 20} strokeWidth={active ? 2.2 : 1.7} />
      <Text style={{ color: active ? colors.coral : colors.muted, fontSize: desktop ? 13 : 10, fontWeight: active ? '700' : '500' }}>{tab.label}</Text>
    </Pressable>;
  });
  return <View style={{ flex: 1, flexDirection: desktop ? 'row' : 'column', backgroundColor: colors.bg }}>
    {desktop && <View style={[styles.sidebar, { backgroundColor: colors.card, borderRightColor: colors.line }]}>
      <View style={styles.brand}><View style={[styles.mark, { borderColor: colors.coral }]}><View style={[styles.markInner, { backgroundColor: colors.card }]} /></View><Text style={[styles.brandText,{fontSize:21,lineHeight:25,color:colors.text}]}>Oakawol<Text style={{ color: colors.coral }}> Calorie Tracker</Text></Text></View>
      <Text style={[styles.tagline, { color: colors.muted }]}>NUTRITION, IN BALANCE.</Text>
      <View style={{ gap: 8, marginTop: 42 }}>{navigation}</View>
      <View style={{ flex: 1 }} />
      <View style={[styles.sidebarNote, { backgroundColor: colors.cardInner, borderColor: colors.line }]}><Sparkles color={colors.coral} size={18} /><Text style={{ color: colors.text, fontSize: 13, fontWeight: '600', marginTop: 10 }}>A little better, every day.</Text><Text style={{ color: colors.muted, fontSize: 11, lineHeight: 19, marginTop: 7 }}>Build habits that feel as good as your progress looks.</Text><Pressable onPress={() => router.navigate('/progress')} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 15 }}><Text style={{ color: colors.coral, fontSize: 11, fontWeight: '600' }}>See your progress</Text><ArrowUpRight color={colors.coral} size={13} /></Pressable></View>
      <Pressable accessibilityLabel="Open profile" onPress={() => router.navigate('/profile')} style={[styles.profile, { borderTopColor: colors.line }]}><View style={[styles.avatar, { backgroundColor: colors.cardInner }]}><Text style={{ color: colors.coral, fontWeight: '600', fontSize: 12 }}>{n.profile.displayName.slice(0, 2).toUpperCase()}</Text></View><View style={{ flex: 1, gap: 4 }}><Text style={{ color: colors.text, fontSize: 12, fontWeight: '600' }}>{n.user ? n.profile.displayName : 'Your personal space'}</Text><Text style={{ color: colors.muted, fontSize: 10 }}>{n.user ? 'Your account' : 'Local sample diary'}</Text></View><CircleUserRound size={16} color={colors.muted} /></Pressable>
    </View>}
    <View style={{ flex: 1, minWidth: 0, paddingTop: desktop ? 0 : insets.top }}>
      <View style={{ height: desktop ? 72 : 58, overflow: 'hidden' }}>
      <Animated.View pointerEvents={immersive ? 'none' : 'auto'} style={[styles.topbar, { borderBottomColor: colors.line, height: '100%', overflow: 'hidden' }, !desktop && { paddingHorizontal: 16, justifyContent: 'space-between' }, chromeAnimatedStyle(immersiveAnim, chromeMotion.header)]}>
        {desktop ? <Text style={{ color: colors.muted, fontSize: 12 }}>My workspace <Text style={{ color: colors.muted }}>  /  </Text><Text style={{ color: colors.text }}>{current.label}</Text></Text> : <><Text accessibilityRole="header" numberOfLines={1} style={{ color: colors.text, fontWeight: '700', letterSpacing: -.5, fontSize: 17 }}>Oakawol<Text style={{ color: colors.coral }}> Calorie Tracker</Text></Text><View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.cardInner, borderColor: colors.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 }}><Flame color={colors.coral} size={15} /><Text style={{ color: colors.text, fontSize: 13, fontWeight: '900' }}>{n.streak.current}</Text><Text style={{ color: colors.muted, fontSize: 10, fontWeight: '700' }}>{n.streak.current === 1 ? 'day' : 'days'}</Text></View><Pressable accessibilityLabel="Open your profile" onPress={() => router.navigate('/profile' as never)} style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}><PixelAvatar spriteId={spriteId} size={34} bare interactive={false} /></Pressable></View></>}
      </Animated.View>
      {!desktop && <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 58, overflow: 'hidden', zIndex: 30 }}>
        {Array.from({ length: 24 }, (_, i) => {
          const motion = navbarShardMotion(navbarAnimation, i + 30);
          const start = motion.start;
          return <Animated.View key={i} style={{ position: 'absolute', left: `${(i * 41) % 94}%`, top: 6 + ((i * 17) % 38), width: 10 + ((i * 13) % 24), height: 6 + ((i * 11) % 15), borderRadius: motion.radius, borderWidth: 1, borderColor: i % 3 ? '#C98A4B' : colors.coral, backgroundColor: i % 4 === 0 ? '#8A5A2B' : i % 4 === 1 ? colors.card : i % 4 === 2 ? '#F3E2BC' : colors.cardInner, opacity: immersiveAnim.interpolate({ inputRange: [0, start, start + 0.12, 0.92, 1], outputRange: [0, 0, 0.96, 0.72, 0] }), transform: [{ translateY: immersiveAnim.interpolate({ inputRange: [start, 1], outputRange: [0, motion.dy * 0.55], extrapolate: 'clamp' }) }, { translateX: immersiveAnim.interpolate({ inputRange: [start, 1], outputRange: [0, motion.dx], extrapolate: 'clamp' }) }, { rotate: immersiveAnim.interpolate({ inputRange: [start, 1], outputRange: ['0deg', `${motion.rotate}deg`], extrapolate: 'clamp' }) }, { scale: immersiveAnim.interpolate({ inputRange: [start, 1], outputRange: [1, motion.scale], extrapolate: 'clamp' }) }] }} />;
        })}
      </View>}
      </View>
      {n.error && <View style={{ backgroundColor: colors.cardInner, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }}><Text style={{ flex: 1, color: colors.danger, fontSize: 12 }}>{n.error}</Text><Pressable accessibilityLabel="Dismiss error" onPress={n.dismissError}><X size={17} color={colors.danger} /></Pressable></View>}
      <View style={{ flex: 1, width: '100%', maxWidth: 1320, alignSelf: 'center', minHeight: 0 }}>
        {n.ready ? <Slot /> : <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 15 }}><ActivityIndicator color={colors.coral} /><Text style={{ color: colors.muted, fontSize: 13 }}>Getting your diary ready…</Text></View>}
      </View>
      {!desktop && <View pointerEvents="none" style={{ position: 'absolute', left: 16, right: 16, bottom: Math.max(12, insets.bottom), height: 72, overflow: 'hidden', zIndex: 30 }}>
        {Array.from({ length: 30 }, (_, i) => {
          const motion = navbarShardMotion(navbarAnimation, i);
          const start = motion.start;
          const left = ((i * 37) % 94) + '%';
          const shardWidth = 12 + ((i * 13) % 28);
          const shardHeight = 7 + ((i * 11) % 17);
          return <Animated.View key={i} style={{ position: 'absolute', left: left as `${number}%`, bottom: 8 + ((i * 17) % 42), width: shardWidth, height: shardHeight,
            borderRadius: motion.radius, borderWidth: 1, borderColor: i % 3 ? '#C98A4B' : colors.coral,
            backgroundColor: i % 4 === 0 ? '#8A5A2B' : i % 4 === 1 ? colors.card : i % 4 === 2 ? '#F3E2BC' : colors.cardInner,
            opacity: immersiveAnim.interpolate({ inputRange: [0, start, start + 0.12, 0.92, 1], outputRange: [0, 0, 0.96, 0.72, 0] }),
            transform: [
              { translateY: immersiveAnim.interpolate({ inputRange: [start, 1], outputRange: [0, motion.dy], extrapolate: 'clamp' }) },
              { translateX: immersiveAnim.interpolate({ inputRange: [start, 1], outputRange: [0, motion.dx], extrapolate: 'clamp' }) },
              { rotate: immersiveAnim.interpolate({ inputRange: [start, 1], outputRange: ['0deg', `${motion.rotate}deg`], extrapolate: 'clamp' }) },
              { scale: immersiveAnim.interpolate({ inputRange: [start, 1], outputRange: [1, motion.scale], extrapolate: 'clamp' }) },
            ] }} />;
        })}
      </View>}
      {!desktop && <Animated.View pointerEvents={immersive ? 'none' : 'auto'} {...pillPan.panHandlers} accessibilityLabel="Tab bar. Hold and slide to change tabs." onLayout={event => setBarWidth(event.nativeEvent.layout.width)} style={[styles.mobileBar, { bottom: Math.max(12, insets.bottom), backgroundColor: colors.card, borderColor: colors.line }, chromeAnimatedStyle(immersiveAnim, chromeMotion.navbar)]}>
        {tabWidth > 0 && <Animated.View pointerEvents="none" style={[styles.mobilePill, { backgroundColor: `${colors.coral}24`, borderColor: `${colors.coral}55`, width: tabWidth, transform: [{ translateX: pillX }] }]} />}
        {navigation}
      </Animated.View>}
    </View>
  </View>;
}
const styles = StyleSheet.create({
  sidebar: { width: 228, backgroundColor: '#0F0F15', borderRightWidth: 1, borderColor: '#FFFFFF09', padding: 23, paddingTop: 35 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandText: { color: '#F7F5F7', fontSize: 30, letterSpacing: -1.5, fontWeight: '700' },
  mark: { width: 26, height: 31, borderWidth: 5, borderColor: '#FF6B4A', borderRadius: 15, transform: [{ rotate: '30deg' }], alignItems: 'center', justifyContent: 'center' },
  markInner: { width: 5, height: 12, backgroundColor: '#0F0F15', position: 'absolute', top: -5, right: -5 },
  tagline: { color: '#696975', letterSpacing: 1.5, fontSize: 7.5, marginTop: 11, marginLeft: 36 },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  desktopNav: { padding: 14, borderRadius: 9, marginHorizontal: -5 },
  mobileNav: { zIndex: 1, flex: 1, flexDirection: 'column', gap: 4, paddingVertical: 8, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  mobilePill: { position: 'absolute', left: 6, top: 6, bottom: 6, borderRadius: 24, backgroundColor: 'rgba(185, 71, 39, 0.16)', borderWidth: 1, borderColor: 'rgba(185, 71, 39, 0.32)' },
  navIndicator: { position: 'absolute', left: 0, width: 3, height: 16, borderRadius: 3, backgroundColor: '#FF6B4A' },
  sidebarNote: { backgroundColor: '#17151B', borderColor: '#FFFFFF08', borderWidth: 1, borderRadius: 13, padding: 16, marginTop: 30, marginBottom: 27 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingTop: 21, borderTopWidth: 1, borderColor: '#FFFFFF09' },
  avatar: { width: 32, height: 32, borderRadius: 11, backgroundColor: '#302520', alignItems: 'center', justifyContent: 'center' },
  topbar: { height: 72, borderBottomWidth: 1, borderColor: '#FFFFFF09', paddingHorizontal: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  topIcon: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#18181F', borderWidth: 1, borderColor: '#FFFFFF09' },
  mobileBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    padding: 6,
    borderRadius: 32,
    backgroundColor: 'rgba(20, 20, 28, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.45,
    shadowRadius: 24,
    elevation: 16,
    ...(Platform.OS === 'web' ? ({ backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)' } as Record<string, string>) : {}),
  },
});
