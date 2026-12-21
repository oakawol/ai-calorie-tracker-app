import { useStableAnimatedValue } from '../../client/useStableAnimatedValue';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Redirect, Tabs, router, usePathname } from 'expo-router';
import { AccessibilityInfo, Animated, AppState, Easing, PanResponder, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Apple from 'lucide-react-native/icons/apple';
import ArrowUpRight from 'lucide-react-native/icons/arrow-up-right';
import ChartNoAxesCombined from 'lucide-react-native/icons/chart-no-axes-combined';
import CircleUserRound from 'lucide-react-native/icons/circle-user-round';
import Flame from 'lucide-react-native/icons/flame';
import LayoutDashboard from 'lucide-react-native/icons/layout-dashboard';
import MessagesSquare from 'lucide-react-native/icons/messages-square';
import Sparkles from 'lucide-react-native/icons/sparkles';
import X from 'lucide-react-native/icons/x';
import ProfileAvatar from '../../client/ProfileAvatar';
import GuardedBlurView from '../../client/GuardedBlurView';
import ThemeLogo from '../../client/ThemeLogo';
import PhaseOneAnimation from '../../client/PhaseOneAnimation';
import FloatingAdd from '../../client/FloatingAdd';
import { FeedbackBanner, FeedbackPressable, MotionPressable, PopValue } from '../../client/Motion';
import { useNutritionPick } from '../../src/store';
import { useAppTheme, type AppPalette } from '../../src/theme/ThemeContext';
import { hapticRingTick, hapticStrongSelection, hapticTabSelect } from '../../src/utils/haptics';
import { subscribeChatFullBleed, subscribeChatImmersive } from '../../shared/chatImmersive';
import { CHAT_CHROME_ANIMATION, chatChromeDurationMs } from '../../shared/navbarAnimations';
import { isTabletLandscape, TABLET_CONTENT_MAX_WIDTH, tabletNavbarLeft, tabletNavbarWidth } from '../../shared/tabletLayout';
import { navigationBarLayout } from '../../shared/appSettingsLogic';
import { DEFAULT_APP_ICON_SLUG, type AppIconSlug } from '../../src/data/appIcons';
import { getAppIconState, subscribeAppIconState } from '../../src/services/appIcon';
import { getSocialUnreadRevision, resetSocialUnread, setSocialUnread, subscribeSocialUnread } from '../../shared/socialUnread';
import { getUnreadSummary } from '../../src/lib/roomChat';
const TABS = [
  { path: '/', label: 'Home', accent: 'orange', icon: LayoutDashboard },
  { path: '/log', label: 'Nutrition', accent: 'green', icon: Apple },
  { path: '/chat', label: 'Social', accent: 'purple', icon: MessagesSquare },
  { path: '/progress', label: 'Progress', accent: 'blue', icon: ChartNoAxesCombined },
] as const;
const totalSlots = TABS.length + 1;
const slotForTab = (index: number) => (index >= 2 ? index + 1 : index);

/**
 * Tab shell performance notes.
 *
 * The diary data object gets a new identity on every diary change, so this
 * layout rerenders often. The header, navbar, sidebar and the Tabs navigator
 * itself are memo components fed only primitive props (plus the stable
 * palette object and stable callbacks), so a diary change rerenders this
 * thin shell only and never the chrome or the mounted tab screens.
 *
 * Visited tabs stay attached while hidden (detachInactiveScreens false)
 * with freeze still off, because freezing historically broke touches.
 * Hidden loop animations gate themselves on focus instead. Switching back
 * to a visited tab is then a visibility flip, not a remount.
 */
function renderTabNavItems(desktop: boolean, activeIndex: number, previewIndex: number | null, colors: AppPalette, onTabPress: (index: number, wasActive: boolean) => void, socialUnread = 0) {
  return TABS.map((tab, index) => { const active = previewIndex !== null ? previewIndex === index : activeIndex === index; const Icon = tab.icon; const accent = colors[tab.accent];
    return <FeedbackPressable key={tab.path} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={tab.label === 'Social' && socialUnread > 0 ? `Social, ${socialUnread} unread` : tab.label} onPress={() => onTabPress(index, active)}
      style={[styles.navItem, desktop ? styles.desktopNav : styles.mobileNav, active && desktop && { backgroundColor: colors.cardInner }]}>
      {active && desktop && <View style={[styles.navIndicator, { backgroundColor: accent }]} />}
      <View style={{ position: 'relative' }}><PopValue trigger={active ? `${tab.path}:active` : `${tab.path}:idle`}><Icon color={active ? accent : colors.muted} size={desktop ? 19 : 20} strokeWidth={active ? 2.2 : 1.7} /></PopValue>{tab.label === 'Social' && socialUnread > 0 && <View style={{ position: 'absolute', top: -8, right: -14, minWidth: 20, height: 20, borderRadius: 999, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F97316', shadowColor: '#F97316', shadowOpacity: Platform.OS === 'android' ? 0 : 0.85, shadowRadius: 8, shadowOffset: { width: 0, height: 0 }, elevation: Platform.OS === 'android' ? 0 : 6 }}><Text style={{ color: '#FFFFFF', fontSize: 11, lineHeight: 14, fontWeight: '900' }}>{socialUnread > 99 ? '99+' : socialUnread}</Text></View>}</View>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.15} style={{ color: active ? accent : colors.muted, fontSize: desktop ? 13 : 10, lineHeight: desktop ? 17 : 13, fontWeight: active ? '700' : '500' }}>{tab.label}</Text>
    </FeedbackPressable>;
  });
}

type ProfileChromeProps = {
  displayName: string;
  userId: string | undefined;
  photoUpdatedAt: number | undefined;
  localPhotoUri: string | undefined;
};

const DesktopSidebar = React.memo(function DesktopSidebar({ colors, activeIndex, previewIndex, onTabPress, hasUser, iconSlug, displayName, userId, photoUpdatedAt, localPhotoUri, socialUnread }: { socialUnread: number;
  colors: AppPalette; activeIndex: number; previewIndex: number | null; iconSlug: AppIconSlug;
  onTabPress: (index: number, wasActive: boolean) => void; hasUser: boolean;
} & ProfileChromeProps) {
  const navigation = renderTabNavItems(true, activeIndex, previewIndex, colors, onTabPress, socialUnread);
  return <View style={[styles.sidebar, { backgroundColor: colors.card, borderRightColor: colors.line }]}>
      <View style={styles.brand}><ThemeLogo size={34} iconSlug={iconSlug} /><Text style={[styles.brandText,{fontSize:21,lineHeight:25,color:colors.text}]}>Oakawol<Text style={{ color: colors.coral }}> Calorie Tracker</Text></Text></View>
      <Text style={[styles.tagline, { color: colors.muted }]}>NUTRITION, IN BALANCE.</Text>
      <View style={{ gap: 8, marginTop: 42 }}>{navigation}</View>
      <View style={{ flex: 1 }} />
      <View style={[styles.sidebarNote, { backgroundColor: colors.cardInner, borderColor: colors.line }]}><Sparkles color={colors.coral} size={18} /><Text style={{ color: colors.text, fontSize: 13, fontWeight: '600', marginTop: 10 }}>A little better, every day.</Text><Text style={{ color: colors.muted, fontSize: 11, lineHeight: 19, marginTop: 7 }}>Build habits that feel as good as your progress looks.</Text><FeedbackPressable onPress={() => router.navigate('/progress')} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 15 }}><Text style={{ color: colors.coral, fontSize: 11, fontWeight: '600' }}>See your progress</Text><ArrowUpRight color={colors.coral} size={13} /></FeedbackPressable></View>
      <FeedbackPressable accessibilityLabel="Open profile" onPress={() => router.navigate('/profile')} style={[styles.profile, { borderTopColor: colors.line }]}><ProfileAvatar name={displayName} userId={userId} photoUpdatedAt={photoUpdatedAt} localPhotoUri={localPhotoUri} size={32} /><View style={{ flex: 1, gap: 4 }}><Text style={{ color: colors.text, fontSize: 12, fontWeight: '600' }}>{hasUser ? displayName : 'Your personal space'}</Text><Text style={{ color: colors.muted, fontSize: 10 }}>{hasUser ? 'Your account' : 'Local sample diary'}</Text></View><CircleUserRound size={16} color={colors.muted} /></FeedbackPressable>
    </View>;
});

const TabHeader = React.memo(function TabHeader({ desktop, tabletLandscape, width, immersive, immersiveAnim, isDark, colors, currentLabel, streakCurrent, iconSlug, displayName, userId, photoUpdatedAt, localPhotoUri }: {
  desktop: boolean; tabletLandscape: boolean; width: number; immersive: boolean;
  immersiveAnim: Animated.Value; isDark: boolean; colors: AppPalette;
  currentLabel: string; streakCurrent: number; iconSlug: AppIconSlug;
} & ProfileChromeProps) {
  return <>
      <View pointerEvents={immersive ? 'none' : 'auto'} accessibilityElementsHidden={immersive} importantForAccessibility={immersive ? 'no-hide-descendants' : 'auto'} style={{ height: desktop ? 72 : 58, overflow: desktop ? 'hidden' : 'visible', zIndex: 20, elevation: 20, backgroundColor: 'transparent' }}>
      <Animated.View pointerEvents={immersive ? 'none' : 'auto'} style={[styles.topbar, desktop ? { borderBottomColor: colors.line, height: '100%', overflow: 'hidden', backgroundColor: colors.bg } : { height: 52, marginTop: 3, marginHorizontal: 12, paddingHorizontal: 10, borderRadius: 26, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.10)', backgroundColor: 'transparent', justifyContent: 'space-between', shadowColor: '#000000', shadowOpacity: Platform.OS === 'android' ? 0 : 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: Platform.OS === 'android' ? 0 : 4, ...(tabletLandscape ? { width: '100%', maxWidth: TABLET_CONTENT_MAX_WIDTH - 68, alignSelf: 'center' } : {}), opacity: immersiveAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }), transform: [{ translateY: immersiveAnim.interpolate({ inputRange: [0, 1], outputRange: [0, CHAT_CHROME_ANIMATION.headerTranslateY] }) }] }]}>
        {!desktop && (immersive ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.card }]} /> : <GuardedBlurView intensity={65} tint={isDark ? 'dark' : 'light'} fallbackColor={isDark ? 'rgba(18,18,24,0.82)' : 'rgba(255,255,255,0.88)'} />)}
        {desktop ? <Text style={{ color: colors.muted, fontSize: 12 }}>My workspace <Text style={{ color: colors.muted }}>  /  </Text><Text style={{ color: colors.text }}>{currentLabel}</Text></Text> : <><View style={{ width: 34, height: 34, marginRight: 8, flexShrink: 0, flexGrow: 0 }}><ThemeLogo size={34} iconSlug={iconSlug} /></View><View accessibilityRole="header" accessibilityLabel="Oakawol Calorie Tracker" style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} maxFontSizeMultiplier={1.15} style={{ color: colors.text, fontWeight: '800', letterSpacing: -.5, fontSize: width < 350 ? 14.5 : 16.5, lineHeight: 19 }}>Oakawol<Text style={{ color: colors.coral }}> Calorie</Text></Text><Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={{ color: colors.muted, fontWeight: '800', letterSpacing: 2.4, fontSize: 8.5, lineHeight: 11 }}>TRACKER</Text></View><View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: isDark ? 'rgba(255,138,61,0.14)' : 'rgba(232,93,4,0.10)', borderColor: isDark ? 'rgba(255,138,61,0.35)' : 'rgba(232,93,4,0.28)', borderWidth: StyleSheet.hairlineWidth, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 }}><PhaseOneAnimation kind="streakFlame" size={23} active={!immersive} fallback={<Flame color={colors.orange} fill={colors.orange} size={15} />} /><Text accessibilityLabel={`${streakCurrent} day streak`} style={{ color: colors.text, fontSize: 13, fontWeight: '900' }}>{streakCurrent}<Text style={{ color: colors.muted, fontSize: 10, fontWeight: '700' }}>d</Text></Text></View><FeedbackPressable accessibilityLabel="Open your profile" hitSlop={6} onPress={() => router.navigate('/profile' as never)} style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)', borderColor: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.12)', borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}><ProfileAvatar name={displayName} userId={userId} photoUpdatedAt={photoUpdatedAt} localPhotoUri={localPhotoUri} size={34} /></FeedbackPressable></View></>}
      </Animated.View>
      </View>
  </>;
});

const MobileTabBar = React.memo(function MobileTabBar({ tabletLandscape, colors, isDark, immersive, immersiveAnim, pillX, tabWidth, activeIndex, previewIndex, onTabPress, panHandlers, onBarLayout, navClassic, navLeft, navRight, navBottom, navBorderRadius, navPadding, navPaddingBottom, tabletNavbarLeftValue, tabletNavbarWidthValue, socialUnread }: { socialUnread: number;
  tabletLandscape: boolean; colors: AppPalette; isDark: boolean; immersive: boolean;
  immersiveAnim: Animated.Value; pillX: Animated.Value; tabWidth: number;
  activeIndex: number; previewIndex: number | null;
  onTabPress: (index: number, wasActive: boolean) => void;
  panHandlers: ReturnType<typeof PanResponder.create>['panHandlers'];
  onBarLayout: (width: number) => void;
  navClassic: boolean; navLeft: number; navRight: number; navBottom: number;
  navBorderRadius: number; navPadding: number; navPaddingBottom: number;
  tabletNavbarLeftValue: number; tabletNavbarWidthValue: number;
}) {
  const navLayout = { classic: navClassic, left: navLeft, right: navRight, bottom: navBottom, borderRadius: navBorderRadius, padding: navPadding, paddingBottom: navPaddingBottom };
  const tabletNavbar = { left: tabletNavbarLeftValue, width: tabletNavbarWidthValue };
  const navigation = renderTabNavItems(false, activeIndex, previewIndex, colors, onTabPress, socialUnread);
  return <Animated.View pointerEvents={immersive ? 'none' : 'auto'} accessibilityElementsHidden={immersive} importantForAccessibility={immersive ? 'no-hide-descendants' : 'auto'} {...panHandlers} accessibilityLabel="Tab bar. Hold and slide to change tabs." onLayout={event => onBarLayout(event.nativeEvent.layout.width)} style={[styles.mobileBar, tabletLandscape && { left: tabletNavbar.left, right: undefined, width: tabletNavbar.width }, { left: tabletLandscape ? tabletNavbar.left : navLayout.left, right: tabletLandscape ? undefined : navLayout.right, bottom: navLayout.bottom, borderRadius: navLayout.borderRadius, padding: navLayout.padding, paddingBottom: navLayout.paddingBottom, borderTopWidth: 1, borderLeftWidth: navLayout.classic && !tabletLandscape ? 0 : 1, borderRightWidth: navLayout.classic && !tabletLandscape ? 0 : 1, borderBottomWidth: navLayout.classic ? 0 : 1, backgroundColor: 'transparent', borderColor: colors.line, overflow: 'hidden', opacity: immersiveAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }), transform: [{ translateY: immersiveAnim.interpolate({ inputRange: [0, 1], outputRange: [0, CHAT_CHROME_ANIMATION.navbarTranslateY] }) }] }]}>
        {immersive ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.card }]} /> : <GuardedBlurView intensity={65} tint={isDark ? 'dark' : 'light'} fallbackColor={colors.card} />}
        {tabWidth > 0 && (activeIndex >= 0 || previewIndex !== null) && <Animated.View pointerEvents="none" style={[styles.mobilePill, { backgroundColor: isDark ? 'rgba(255,255,255,0.11)' : 'rgba(15,23,42,0.07)', borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.08)', borderWidth: StyleSheet.hairlineWidth, borderRadius: navLayout.classic ? 18 : 24, width: tabWidth, transform: [{ translateX: pillX }] }]} />}
        {navigation[0]}
        {navigation[1]}
        <FloatingAdd variant="navbar" />
        {navigation[2]}
        {navigation[3]}
      </Animated.View>;
});

const TabNavigator = React.memo(function TabNavigator({ bg }: { bg: string }) {
  return <Tabs tabBar={() => null} backBehavior="history" detachInactiveScreens={false} screenOptions={{ headerShown: false, freezeOnBlur: false, lazy: true, animation: 'none', sceneStyle: { backgroundColor: bg } }}><Tabs.Screen name="index" options={{ title: 'Home' }} /><Tabs.Screen name="log" options={{ title: 'Nutrition' }} /><Tabs.Screen name="chat" options={{ title: 'Social' }} /><Tabs.Screen name="progress" options={{ title: 'Progress' }} /><Tabs.Screen name="profile" options={{ title: 'Profile' }} /><Tabs.Screen name="ai-chat" options={{ title: 'AI Coach' }} /></Tabs>;
});

const ErrorBannerRow = React.memo(function ErrorBannerRow({ message, onDismiss, colors }: {
  message: string; onDismiss: () => void; colors: AppPalette;
}) {
  return <View style={{ paddingHorizontal: 12, paddingTop: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={{ flex: 1 }}><FeedbackBanner kind="error" message={message} /></View><MotionPressable accessibilityLabel="Dismiss error" onPress={onDismiss} style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cardInner }}><X size={17} color={colors.danger} /></MotionPressable></View>;
});

export default function TabLayout() {
  const { width, height } = useWindowDimensions(); const tabletLandscape = isTabletLandscape(width, height, Platform.OS); const desktop = width >= 900 && !tabletLandscape;
  const insets = useSafeAreaInsets(); const pathname = usePathname();
  // Narrow shell reads only. The data object identity changes on every diary
  // change, so only primitives from it are passed into the memo chrome below.
  const n = useNutritionPick(['appSettings', 'profile', 'streak', 'error', 'ready', 'syncStatus', 'user', 'dismissError']);
  const { colors, isDark } = useAppTheme();
  const navLayout = navigationBarLayout(n.appSettings.navigationStyle, insets.bottom);
  const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const activeIndex = TABS.findIndex(tab => tab.path === cleanPath);
  const [barWidth, setBarWidth] = useState(0);
  const [socialUnread, setSocialUnreadState] = useState(0);
  useEffect(() => subscribeSocialUnread(setSocialUnreadState), []);
  useEffect(() => { resetSocialUnread(); if (!n.user) { setSocialUnread(0, undefined, 0); return; } let alive = true; let loading = false; const load = () => { if (loading || AppState.currentState !== 'active') return; loading = true; const revision = getSocialUnreadRevision(); void getUnreadSummary().then(summary => { if (alive) setSocialUnread(summary.total, revision, summary.secretCount); }).catch(() => undefined).finally(() => { loading = false; }); }; load(); const timer = setInterval(load, 300000); const sub = AppState.addEventListener('change', state => { if (state === 'active') load(); }); return () => { alive = false; clearInterval(timer); sub.remove(); }; }, [n.user?.id]);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const pillX = useStableAnimatedValue(0);
  const immersiveAnim = useStableAnimatedValue(0);
  const [immersive, setImmersive] = useState(false);
  const [headerIconSlug, setHeaderIconSlug] = useState<AppIconSlug>(DEFAULT_APP_ICON_SLUG);
  useEffect(() => {
    let alive = true;
    const refreshIcon = () => {
      getAppIconState().then(state => { if (alive) setHeaderIconSlug(state.current); }).catch(() => undefined);
    };
    refreshIcon();
    const unsubscribe = subscribeAppIconState(refreshIcon);
    const sub = AppState.addEventListener('change', state => { if (state === 'active') refreshIcon(); });
    return () => { alive = false; unsubscribe(); sub.remove(); };
  }, []);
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
        void hapticTabSelect();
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
  const tabWidth = barWidth > 12 ? (barWidth - 12) / totalSlots : 0;
  const tabWidthRef = useRef(tabWidth);
  tabWidthRef.current = tabWidth;
  useEffect(() => { setPreviewIndex(null); }, [cleanPath]);
  useEffect(() => {
    if (!tabWidth || draggingRef.current || activeIndex < 0) return;
    previewRef.current = activeIndex;
    Animated.spring(pillX, { toValue: slotForTab(activeIndex) * tabWidth, damping: 18, stiffness: 220, mass: 0.8, useNativeDriver: true }).start();
  }, [activeIndex, pillX, tabWidth]);
  const onTabPress = useCallback((index: number, wasActive: boolean) => {
    // Instant pill and label response on press, before navigation settles.
    previewRef.current = index;
    setPreviewIndex(index);
    if (tabWidthRef.current) Animated.spring(pillX, { toValue: slotForTab(index) * tabWidthRef.current, damping: 18, stiffness: 220, mass: 0.8, useNativeDriver: true }).start();
    if (!wasActive) void (tabletLandscape ? hapticStrongSelection() : hapticTabSelect());
    router.navigate(TABS[index]!.path as never);
  }, [pillX, tabletLandscape]);
  const onBarLayout = useCallback((nextWidth: number) => {
    setBarWidth(current => (current === nextWidth ? current : nextWidth));
  }, []);
  const movePill = (locationX: number) => {
    if (!tabWidth) return;
    const x = Math.max(0, Math.min((totalSlots - 1) * tabWidth, locationX - 6 - tabWidth / 2));
    pillX.setValue(x);
    const rawSlot = Math.max(0, Math.min(totalSlots - 1, Math.round(x / tabWidth)));
    const index = rawSlot === 2 ? (x / tabWidth < 2 ? 1 : 2) : rawSlot > 2 ? rawSlot - 1 : rawSlot;
    if (index !== previewRef.current) {
      previewRef.current = index;
      setPreviewIndex(index);
      void hapticRingTick();
    }
  };
  const finishPill = (navigate: boolean) => {
    draggingRef.current = false;
    const index = previewRef.current;
    if (tabWidth) Animated.spring(pillX, { toValue: slotForTab(index) * tabWidth, damping: 16, stiffness: 260, mass: 0.75, useNativeDriver: true }).start();
    // Keep the preview on the chosen tab until the route lands, so the label
    // never flickers back to the old tab. The cleanPath effect clears it.
    setPreviewIndex(navigate ? index : null);
    if (navigate) {
      void hapticTabSelect();
      router.navigate(TABS[index]!.path as never);
    }
  };
  const movePillRef = useRef(movePill);
  const finishPillRef = useRef(finishPill);
  movePillRef.current = movePill;
  finishPillRef.current = finishPill;
  const pillPan = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_event, gesture) => Math.abs(gesture.dx) > 7 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
    onPanResponderGrant: event => { draggingRef.current = true; setPreviewIndex(previewRef.current); movePillRef.current(event.nativeEvent.locationX); },
    onPanResponderMove: event => movePillRef.current(event.nativeEvent.locationX),
    onPanResponderRelease: () => finishPillRef.current(true),
    onPanResponderTerminate: () => finishPillRef.current(false),
    onPanResponderTerminationRequest: () => false,
  })).current;
  if (n.ready && !n.profile.onboardingCompleted && n.syncStatus !== 'error') return <Redirect href="/onboarding" />;
  const currentLabel = (TABS.find(tab => tab.path === cleanPath) ?? TABS[0]).label;
  const profileChrome = {
    displayName: n.profile.displayName,
    userId: n.user?.id,
    photoUpdatedAt: n.profile.profilePhotoUpdatedAt,
    localPhotoUri: n.profile.profilePhotoDataUri,
  };
  return <View style={{ flex: 1, flexDirection: desktop ? 'row' : 'column', backgroundColor: colors.bg }}>
    {desktop && <DesktopSidebar socialUnread={socialUnread} colors={colors} activeIndex={activeIndex} previewIndex={previewIndex} onTabPress={onTabPress} hasUser={Boolean(n.user)} iconSlug={headerIconSlug} {...profileChrome} />}
    <View style={{ flex: 1, minWidth: 0, paddingTop: desktop ? 0 : insets.top }}>
      <TabHeader desktop={desktop} tabletLandscape={tabletLandscape} width={width} immersive={immersive} immersiveAnim={immersiveAnim} isDark={isDark} colors={colors} currentLabel={currentLabel} streakCurrent={n.streak.current} iconSlug={headerIconSlug} {...profileChrome} />
      {n.error && <ErrorBannerRow message={n.error} onDismiss={n.dismissError} colors={colors} />}
      <View style={{ flex: 1, width: '100%', maxWidth: tabletLandscape ? TABLET_CONTENT_MAX_WIDTH : 1320, alignSelf: 'center', minHeight: 0, minWidth: 0, marginTop: !desktop && fullBleed ? -(58 + insets.top) : 0, paddingBottom: !desktop && !immersive && !fullBleed ? (navLayout.classic ? 78 + insets.bottom : Math.max(104, insets.bottom + 92)) : 0 }}>
        {n.ready ? <View style={{ flex: 1 }}><TabNavigator bg={colors.bg} /></View> : (
          <View style={{ flex: 1, paddingHorizontal: 18, paddingTop: 22, gap: 16 }}>
            <View style={{ width: '48%', height: 28, borderRadius: 10, backgroundColor: isDark ? 'rgba(255,255,255,0.065)' : 'rgba(15,23,42,0.05)' }} />
            <View style={{ height: 148, borderRadius: 24, backgroundColor: isDark ? 'rgba(255,255,255,0.065)' : 'rgba(15,23,42,0.05)' }} />
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1, height: 112, borderRadius: 22, backgroundColor: isDark ? 'rgba(255,255,255,0.065)' : 'rgba(15,23,42,0.05)' }} />
              <View style={{ flex: 1, height: 112, borderRadius: 22, backgroundColor: isDark ? 'rgba(255,255,255,0.065)' : 'rgba(15,23,42,0.05)' }} />
            </View>
            <Text style={{ color: colors.muted, fontSize: 12.5, textAlign: 'center', marginTop: 4 }}>Getting your diary ready…</Text>
          </View>
        )}
      </View>
      {!desktop && <MobileTabBar socialUnread={socialUnread} tabletLandscape={tabletLandscape} colors={colors} isDark={isDark} immersive={immersive} immersiveAnim={immersiveAnim} pillX={pillX} tabWidth={tabWidth} activeIndex={activeIndex} previewIndex={previewIndex} onTabPress={onTabPress} panHandlers={pillPan.panHandlers} onBarLayout={onBarLayout} navClassic={navLayout.classic} navLeft={navLayout.left} navRight={navLayout.right} navBottom={navLayout.bottom} navBorderRadius={navLayout.borderRadius} navPadding={navLayout.padding} navPaddingBottom={navLayout.paddingBottom} tabletNavbarLeftValue={tabletNavbarLeft(width)} tabletNavbarWidthValue={tabletNavbarWidth(width)} />}
      {desktop && <FloatingAdd variant="floating" />}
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
  navIndicator: { position: 'absolute', left: 0, width: 3, height: 16, borderRadius: 3 },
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
