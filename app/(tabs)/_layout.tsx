import React, { useEffect, useRef, useState } from 'react';
import { Redirect, Slot, router, usePathname } from 'expo-router';
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, PanResponder, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Apple, ArrowUpRight, ChartNoAxesCombined, CircleUserRound, Flame, LayoutDashboard, MessagesSquare, Sparkles, X } from 'lucide-react-native';
import ProfileAvatar from '../../client/ProfileAvatar';
import ThemeLogo from '../../client/ThemeLogo';
import { useNutrition } from '../../src/store';
import { useAppTheme } from '../../src/theme/ThemeContext';
import { hapticRingTick, hapticScrollEdge, hapticStrongSelection, hapticTabSelect } from '../../src/utils/haptics';
import { subscribeChatFullBleed, subscribeChatImmersive } from '../../shared/chatImmersive';
import { CHAT_CHROME_ANIMATION, chatChromeDurationMs, navbarShardMotion } from '../../shared/navbarAnimations';
import { isTabletLandscape, TABLET_CONTENT_MAX_WIDTH, tabletNavbarLeft, tabletNavbarWidth } from '../../shared/tabletLayout';
const TABS = [
  { path: '/', label: 'Home', accent: 'orange', icon: LayoutDashboard },
  { path: '/log', label: 'Nutrition', accent: 'green', icon: Apple },
  { path: '/chat', label: 'Social', accent: 'purple', icon: MessagesSquare },
  { path: '/progress', label: 'Progress', accent: 'blue', icon: ChartNoAxesCombined },
] as const;
const NAVBAR_CRACKS = [
  { left: '8%', top: 18, width: 54, rotate: '18deg' },
  { left: '24%', top: 34, width: 66, rotate: '-24deg' },
  { left: '43%', top: 14, width: 58, rotate: '31deg' },
  { left: '59%', top: 38, width: 72, rotate: '-16deg' },
  { left: '76%', top: 20, width: 56, rotate: '24deg' },
] as const;
const NAVBAR_SHARDS = Array.from({ length: CHAT_CHROME_ANIMATION.shardCount }, (_, i) => ({
  motion: navbarShardMotion(i),
  left: ((i * 37) % 94) + '%',
  width: 12 + ((i * 13) % 28),
  height: 7 + ((i * 11) % 17),
  bottom: 8 + ((i * 17) % 42),
}));
export default function TabLayout() {
  const { width, height } = useWindowDimensions(); const tabletLandscape = isTabletLandscape(width, height, Platform.OS); const desktop = width >= 900 && !tabletLandscape; const tabletNavbar = { left: tabletNavbarLeft(width), width: tabletNavbarWidth(width) };
  const insets = useSafeAreaInsets(); const pathname = usePathname(); const n = useNutrition(); const { colors } = useAppTheme();
  const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const activeIndex = Math.max(0, TABS.findIndex(tab => tab.path === cleanPath));
  const [barWidth, setBarWidth] = useState(0);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const pillX = useRef(new Animated.Value(0)).current;
  const immersiveAnim = useRef(new Animated.Value(0)).current;
  const [immersive, setImmersive] = useState(false);
  const [fullBleed, setFullBleed] = useState(false);
  useEffect(() => subscribeChatFullBleed(setFullBleed), []);
  const immersiveSeenRef = useRef<boolean | null>(null);
  useEffect(() => {
    let timers: ReturnType<typeof setTimeout>[] = [];
    const unsubscribe = subscribeChatImmersive(next => {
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
      if (!next) {
        // Leaving chat is instant. The header and navbar are already normal
        // with no reverse animation. The back action gives one light haptic.
        immersiveAnim.stopAnimation();
        immersiveAnim.setValue(0);
        return;
      }
      AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
        if (immersiveSeenRef.current !== next) return;
        const duration = chatChromeDurationMs(true, reduced);
        immersiveAnim.stopAnimation();
        Animated.timing(immersiveAnim, { toValue: 1, duration, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
        if (reduced) void hapticTabSelect();
        else [0, 425, 875, 1300].forEach((delay, index) => {
          timers.push(setTimeout(() => void hapticScrollEdge(index), delay));
        });
      }).catch(() => {
        if (immersiveSeenRef.current !== next) return;
        immersiveAnim.stopAnimation();
        Animated.timing(immersiveAnim, { toValue: 1, duration: CHAT_CHROME_ANIMATION.durationMs, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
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
  const current = TABS.find(tab => tab.path === cleanPath) ?? TABS[0];
  const navigation = TABS.map((tab, index) => { const active = previewIndex !== null ? previewIndex === index : cleanPath === tab.path; const Icon = tab.icon; const accent = colors[tab.accent];
    return <Pressable key={tab.path} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={tab.label} onPress={() => { if (!active) void (tabletLandscape ? hapticStrongSelection() : hapticTabSelect()); router.navigate(tab.path as never); }}
      style={[styles.navItem, desktop ? styles.desktopNav : styles.mobileNav, active && desktop && { backgroundColor: colors.cardInner }, false]}>
      {active && desktop && <View style={styles.navIndicator} />}
      <Icon color={active ? accent : colors.muted} size={desktop ? 19 : 20} strokeWidth={active ? 2.2 : 1.7} />
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.15} style={{ color: active ? accent : colors.muted, fontSize: desktop ? 13 : 10, lineHeight: desktop ? 17 : 13, fontWeight: active ? '700' : '500' }}>{tab.label}</Text>
    </Pressable>;
  });
  return <View style={{ flex: 1, flexDirection: desktop ? 'row' : 'column', backgroundColor: colors.bg }}>
    {desktop && <View style={[styles.sidebar, { backgroundColor: colors.card, borderRightColor: colors.line }]}>
      <View style={styles.brand}><ThemeLogo size={34} /><Text style={[styles.brandText,{fontSize:21,lineHeight:25,color:colors.text}]}>Oakawol<Text style={{ color: colors.coral }}> Calorie Tracker</Text></Text></View>
      <Text style={[styles.tagline, { color: colors.muted }]}>NUTRITION, IN BALANCE.</Text>
      <View style={{ gap: 8, marginTop: 42 }}>{navigation}</View>
      <View style={{ flex: 1 }} />
      <View style={[styles.sidebarNote, { backgroundColor: colors.cardInner, borderColor: colors.line }]}><Sparkles color={colors.coral} size={18} /><Text style={{ color: colors.text, fontSize: 13, fontWeight: '600', marginTop: 10 }}>A little better, every day.</Text><Text style={{ color: colors.muted, fontSize: 11, lineHeight: 19, marginTop: 7 }}>Build habits that feel as good as your progress looks.</Text><Pressable onPress={() => router.navigate('/progress')} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 15 }}><Text style={{ color: colors.coral, fontSize: 11, fontWeight: '600' }}>See your progress</Text><ArrowUpRight color={colors.coral} size={13} /></Pressable></View>
      <Pressable accessibilityLabel="Open profile" onPress={() => router.navigate('/profile')} style={[styles.profile, { borderTopColor: colors.line }]}><ProfileAvatar name={n.profile.displayName} userId={n.user?.id} photoUpdatedAt={n.profile.profilePhotoUpdatedAt} localPhotoUri={n.profile.profilePhotoDataUri} size={32} /><View style={{ flex: 1, gap: 4 }}><Text style={{ color: colors.text, fontSize: 12, fontWeight: '600' }}>{n.user ? n.profile.displayName : 'Your personal space'}</Text><Text style={{ color: colors.muted, fontSize: 10 }}>{n.user ? 'Your account' : 'Local sample diary'}</Text></View><CircleUserRound size={16} color={colors.muted} /></Pressable>
    </View>}
    <View style={{ flex: 1, minWidth: 0, paddingTop: desktop ? 0 : insets.top }}>
      <View pointerEvents={immersive ? 'none' : 'auto'} style={{ height: desktop ? 72 : 58, overflow: 'hidden', zIndex: 20, elevation: 20, backgroundColor: 'transparent' }}>
      <Animated.View pointerEvents={immersive ? 'none' : 'auto'} style={[styles.topbar, { borderBottomColor: colors.line, height: '100%', overflow: 'hidden', backgroundColor: colors.bg }, !desktop && { paddingHorizontal: tabletLandscape ? 34 : 16, justifyContent: 'space-between', ...(tabletLandscape ? { width: '100%', maxWidth: TABLET_CONTENT_MAX_WIDTH, alignSelf: 'center' } : {}), opacity: immersiveAnim.interpolate({ inputRange: [0, 0.32, 0.55, 1], outputRange: [1, 0.55, 0, 0] }), transform: [{ translateY: immersiveAnim.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, -64, CHAT_CHROME_ANIMATION.headerTranslateY] }) }] }]}>
        {desktop ? <Text style={{ color: colors.muted, fontSize: 12 }}>My workspace <Text style={{ color: colors.muted }}>  /  </Text><Text style={{ color: colors.text }}>{current.label}</Text></Text> : <><View style={{ width: 34, height: 34, marginRight: 8, flexShrink: 0, flexGrow: 0 }}><ThemeLogo size={34} /></View><Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} maxFontSizeMultiplier={1.15} style={{ flex: 1, minWidth: 0, color: colors.text, fontWeight: '700', letterSpacing: -.5, fontSize: width < 350 ? 14.5 : 17, lineHeight: 23 }}>Oakawol<Text style={{ color: colors.coral }}> Calorie Tracker</Text></Text><View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.cardInner, borderColor: colors.orange, borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5, shadowColor: colors.orange, shadowOpacity: 0.55, shadowRadius: 8, shadowOffset: { width: 0, height: 0 }, elevation: 4 }}><Flame color={colors.orange} fill={colors.orange} size={15} /><Text style={{ color: colors.text, fontSize: 13, fontWeight: '900' }}>{n.streak.current}</Text><Text style={{ color: colors.muted, fontSize: 10, fontWeight: '700' }}>{n.streak.current === 1 ? 'day' : 'days'}</Text></View><Pressable accessibilityLabel="Open your profile" onPress={() => router.navigate('/profile' as never)} style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colors.cardInner, borderColor: colors.line, borderWidth: 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}><ProfileAvatar name={n.profile.displayName} userId={n.user?.id} photoUpdatedAt={n.profile.profilePhotoUpdatedAt} localPhotoUri={n.profile.profilePhotoDataUri} size={34} /></Pressable></View></>}
      </Animated.View>
      </View>
      {n.error && <View style={{ backgroundColor: colors.cardInner, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }}><Text style={{ flex: 1, color: colors.danger, fontSize: 12 }}>{n.error}</Text><Pressable accessibilityLabel="Dismiss error" onPress={n.dismissError}><X size={17} color={colors.danger} /></Pressable></View>}
      <View style={{ flex: 1, width: '100%', maxWidth: tabletLandscape ? TABLET_CONTENT_MAX_WIDTH : 1320, alignSelf: 'center', minHeight: 0, minWidth: 0, marginTop: !desktop && fullBleed ? -(58 + insets.top) : 0, paddingBottom: !desktop && !immersive && !fullBleed ? Math.max(104, insets.bottom + 92) : 0 }}>
        {n.ready ? <Slot /> : <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 15 }}><ActivityIndicator color={colors.coral} /><Text style={{ color: colors.muted, fontSize: 13 }}>Getting your diary ready…</Text></View>}
      </View>
      {!desktop && <View pointerEvents="none" style={{ position: 'absolute', left: tabletLandscape ? tabletNavbar.left : 16, right: tabletLandscape ? undefined : 16, width: tabletLandscape ? tabletNavbar.width : undefined, bottom: Math.max(12, insets.bottom), height: 72, overflow: 'hidden', zIndex: 30 }}>
        {NAVBAR_CRACKS.map((crack, i) => <Animated.View key={`crack-${i}`} style={{ position: 'absolute', left: crack.left as `${number}%`, top: crack.top, width: crack.width, height: 2, borderRadius: 2, backgroundColor: colors.text, opacity: immersiveAnim.interpolate({ inputRange: [0, 0.16, 0.3, 0.52, 1], outputRange: [0, 0, 0.9, 0, 0] }), transform: [{ rotate: crack.rotate }] }} />)}
        {NAVBAR_SHARDS.map((shard, i) => {
          const motion = shard.motion;
          const start = motion.start;
          const left = shard.left;
          const shardWidth = shard.width;
          const shardHeight = shard.height;
          return <Animated.View key={i} style={{ position: 'absolute', left: left as `${number}%`, bottom: shard.bottom, width: shardWidth, height: shardHeight,
            borderRadius: 4, borderWidth: 1, borderColor: colors.line,
            backgroundColor: i % 2 ? colors.card : colors.cardInner,
            opacity: immersiveAnim.interpolate({ inputRange: [0, start, start + 0.12, 0.92, 1], outputRange: [0, 0, 0.96, 0.72, 0] }),
            transform: [
              { translateY: immersiveAnim.interpolate({ inputRange: [start, 1], outputRange: [0, motion.dy], extrapolate: 'clamp' }) },
              { translateX: immersiveAnim.interpolate({ inputRange: [start, 1], outputRange: [0, motion.dx], extrapolate: 'clamp' }) },
              { rotate: immersiveAnim.interpolate({ inputRange: [start, 1], outputRange: ['0deg', `${motion.rotate}deg`], extrapolate: 'clamp' }) },
            ] }} />;
        })}
      </View>}
      {!desktop && <Animated.View pointerEvents={immersive ? 'none' : 'auto'} {...pillPan.panHandlers} accessibilityLabel="Tab bar. Hold and slide to change tabs." onLayout={event => setBarWidth(event.nativeEvent.layout.width)} style={[styles.mobileBar, tabletLandscape && { left: tabletNavbar.left, right: undefined, width: tabletNavbar.width }, { bottom: Math.max(12, insets.bottom), backgroundColor: colors.card, borderColor: colors.line, opacity: immersiveAnim.interpolate({ inputRange: [0, 0.28, 0.52, 1], outputRange: [1, 0.82, 0, 0] }), transform: [{ translateY: immersiveAnim.interpolate({ inputRange: [0, 0.55, 1], outputRange: [0, 18, CHAT_CHROME_ANIMATION.navbarTranslateY] }) }, { scale: immersiveAnim.interpolate({ inputRange: [0, 0.45, 1], outputRange: [1, 0.985, CHAT_CHROME_ANIMATION.navbarScale] }) }] }]}>
        {tabWidth > 0 && <Animated.View pointerEvents="none" style={[styles.mobilePill, { backgroundColor: colors.cardInner, borderColor: colors.line, width: tabWidth, transform: [{ translateX: pillX }] }]} />}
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
  mobilePill: { position: 'absolute', left: 6, top: 6, bottom: 6, borderRadius: 24, borderWidth: 1 },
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
    borderWidth: 1,
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
});
