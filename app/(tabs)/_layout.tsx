import { useStableAnimatedValue } from '../../client/useStableAnimatedValue';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Redirect, Tabs, router, useFocusEffect, usePathname } from 'expo-router';
import { Animated, AppState, Easing, PanResponder, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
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
import ThemeLogo from '../../client/ThemeLogo';
import PhaseOneAnimation from '../../client/PhaseOneAnimation';
import FloatingAdd from '../../client/FloatingAdd';
import { FeedbackBanner, FeedbackPressable, MotionPressable, useReducedMotion } from '../../client/Motion';
import { useNutritionPick } from '../../src/store';
import { useAppTheme, type AppPalette } from '../../src/theme/ThemeContext';
import { hapticRingTick, hapticStrongSelection, hapticTabSelect } from '../../src/utils/haptics';
import { getChatFullBleed, getChatImmersive, subscribeChatFullBleed, subscribeChatImmersive } from '../../shared/chatImmersive';
import { CHAT_CHROME_ANIMATION, chatChromeDurationMs } from '../../shared/navbarAnimations';
import { isTabletLandscape, TABLET_CONTENT_MAX_WIDTH, tabletNavbarLeft, tabletNavbarWidth } from '../../shared/tabletLayout';
import { navigationBarLayout } from '../../shared/appSettingsLogic';
import { DEFAULT_APP_ICON_SLUG, type AppIconSlug } from '../../src/data/appIcons';
import { getAppIconState, subscribeAppIconState } from '../../src/services/appIcon';
import { getSocialUnreadRevision, resetSocialUnread, setSocialUnread, subscribeSocialUnread } from '../../shared/socialUnread';
import { getUnreadSummary } from '../../src/lib/roomChat';
import { enqueueIdleWork } from '../../src/utils/uiIdle';
import { loadTabScreen, nextWarmTab, tabScreenLoaded } from '../../client/tabModules';
import { useStartupWarmReady } from '../../client/StartupWarmContext';
import { useMotionLowPower } from '../../client/LottiePlayer';
const TABS = [
  { path: '/', label: 'Home', icon: LayoutDashboard },
  { path: '/log', label: 'Nutrition', icon: Apple },
  { path: '/chat', label: 'Social', icon: MessagesSquare },
  { path: '/progress', label: 'Progress', icon: ChartNoAxesCombined },
  { path: '/profile', label: 'Profile', icon: CircleUserRound },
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
function renderTabNavItems(desktop: boolean, activeIndex: number, previewIndex: number | null, colors: AppPalette, onTabPress: (index: number, wasActive: boolean) => void, socialUnread = 0, profileChrome?: ProfileChromeProps) {
  // Desktop already has its own profile entry in the sidebar footer.
  return (desktop ? TABS.slice(0, -1) : TABS).map((tab, index) => { const active = previewIndex !== null ? previewIndex === index : activeIndex === index; const Icon = tab.icon;
    return <FeedbackPressable key={tab.path} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={tab.label === 'Social' && socialUnread > 0 ? `Social, ${socialUnread} unread` : tab.label} onPress={() => onTabPress(index, active)}
      style={[styles.navItem, desktop ? styles.desktopNav : styles.mobileNav, active && desktop && { backgroundColor: colors.cardInner }]}>
      {active && desktop && <View style={[styles.navIndicator, { backgroundColor: colors.text }]} />}
      <View style={{ position: 'relative' }}>{tab.path === '/profile' && profileChrome ? <ProfileAvatar name={profileChrome.displayName} userId={profileChrome.userId} photoUpdatedAt={profileChrome.photoUpdatedAt} localPhotoUri={profileChrome.localPhotoUri} size={23} /> : <Icon color={active ? colors.text : colors.muted} size={desktop ? 19 : 21} strokeWidth={active ? 2.3 : 1.7} />}{tab.label === 'Social' && socialUnread > 0 && <View style={{ position: 'absolute', top: -8, right: -14, minWidth: 20, height: 20, borderRadius: 999, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.danger, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.card }}><Text style={{ color: colors.onDanger, fontSize: 10, lineHeight: 14, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{socialUnread > 99 ? '99+' : socialUnread}</Text></View>}</View>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.15} style={{ color: active ? colors.text : colors.muted, fontSize: desktop ? 13 : 10.5, lineHeight: desktop ? 17 : 14, fontWeight: active ? '700' : '500', ...(!desktop ? { width: '100%', textAlign: 'center' as const } : {}) }}>{tab.label}</Text>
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
      <View style={styles.brand}><ThemeLogo size={34} iconSlug={iconSlug} /><Text style={[styles.brandText,{fontSize:21,lineHeight:25,color:colors.text}]}>Oakawol<Text style={{ color: colors.muted, fontWeight: '500' }}> Calorie Tracker</Text></Text></View>
      <Text style={[styles.tagline, { color: colors.muted }]}>NUTRITION, IN BALANCE.</Text>
      <View style={{ gap: 8, marginTop: 42 }}>{navigation}</View>
      <View style={{ flex: 1 }} />
      <View style={[styles.sidebarNote, { backgroundColor: colors.cardInner, borderColor: colors.line }]}><Sparkles color={colors.text} size={18} /><Text style={{ color: colors.text, fontSize: 13, fontWeight: '600', marginTop: 10 }}>A little better, every day.</Text><Text style={{ color: colors.muted, fontSize: 11, lineHeight: 19, marginTop: 7 }}>Build habits that feel as good as your progress looks.</Text><FeedbackPressable onPress={() => router.navigate('/progress')} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 15 }}><Text style={{ color: colors.text, fontSize: 11, fontWeight: '600' }}>See your progress</Text><ArrowUpRight color={colors.text} size={13} /></FeedbackPressable></View>
      <FeedbackPressable accessibilityRole="tab" accessibilityState={{ selected: activeIndex === TABS.length - 1 }} accessibilityLabel="Open profile" onPress={() => onTabPress(TABS.length - 1, activeIndex === TABS.length - 1)} style={[styles.profile, { borderTopColor: colors.line }]}><ProfileAvatar name={displayName} userId={userId} photoUpdatedAt={photoUpdatedAt} localPhotoUri={localPhotoUri} size={32} /><View style={{ flex: 1, gap: 4 }}><Text style={{ color: colors.text, fontSize: 12, fontWeight: '600' }}>{hasUser ? displayName : 'Your personal space'}</Text><Text style={{ color: colors.muted, fontSize: 10 }}>{hasUser ? 'Your account' : 'Local sample diary'}</Text></View><CircleUserRound size={16} color={colors.muted} /></FeedbackPressable>
    </View>;
});

const TabHeader = React.memo(function TabHeader({ desktop, tabletLandscape, width, immersive, immersiveAnim, colors, currentLabel, streakCurrent, iconSlug }: {
  desktop: boolean; tabletLandscape: boolean; width: number; immersive: boolean;
  immersiveAnim: Animated.Value; colors: AppPalette;
  currentLabel: string; streakCurrent: number; iconSlug: AppIconSlug;
}) {
  return <>
      <View pointerEvents={immersive ? 'none' : 'auto'} accessibilityElementsHidden={immersive} importantForAccessibility={immersive ? 'no-hide-descendants' : 'auto'} style={{ height: desktop ? 72 : 58, overflow: desktop ? 'hidden' : 'visible', zIndex: 20, elevation: 20, backgroundColor: 'transparent' }}>
      <Animated.View pointerEvents={immersive ? 'none' : 'auto'} style={[styles.topbar, desktop ? { borderBottomColor: colors.line, height: '100%', overflow: 'hidden', backgroundColor: colors.bg } : { height: 52, marginTop: 3, paddingHorizontal: width < 350 ? 14 : 18, borderWidth: 0, borderBottomWidth: 0, backgroundColor: 'transparent', justifyContent: 'space-between', shadowOpacity: 0, elevation: 0, ...(tabletLandscape ? { width: '100%', maxWidth: TABLET_CONTENT_MAX_WIDTH - 68, alignSelf: 'center' } : {}), opacity: immersiveAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }), transform: [{ translateY: immersiveAnim.interpolate({ inputRange: [0, 1], outputRange: [0, CHAT_CHROME_ANIMATION.headerTranslateY] }) }] }]}>
        {desktop ? <Text style={{ color: colors.muted, fontSize: 12 }}>My workspace <Text style={{ color: colors.muted }}>  /  </Text><Text style={{ color: colors.text }}>{currentLabel}</Text></Text> :
          <>
            <View accessibilityRole="header" accessibilityLabel="Oakawol Calorie Tracker" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: width < 350 ? 56 : 64 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%' }}>
                <View style={{ width: 34, height: 34, flexShrink: 0 }}><ThemeLogo size={34} iconSlug={iconSlug} /></View>
                <View style={{ flexShrink: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} maxFontSizeMultiplier={1.15} style={{ color: colors.text, fontWeight: '700', letterSpacing: -.7, fontSize: width < 350 ? 18 : 20, lineHeight: 23 }}>Oakawol</Text>
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.15} style={{ color: colors.muted, fontWeight: '500', letterSpacing: 1.05, fontSize: 8.5, lineHeight: 11 }}>CALORIE TRACKER</Text>
                </View>
              </View>
            </View>
            <View style={{ position: 'absolute', right: width < 350 ? 10 : 18, flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 44, maxWidth: width < 350 ? 56 : 64 }}>
              <PhaseOneAnimation kind="streakFlame" size={23} active={!immersive} loop={false} fallback={<Flame color={colors.orange} fill={colors.orange} size={15} />} />
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} accessibilityLabel={`${streakCurrent} day streak`} style={{ flexShrink: 1, color: colors.text, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{streakCurrent}<Text style={{ color: colors.muted, fontSize: 10, fontWeight: '700' }}>d</Text></Text>
            </View>
          </>}
      </Animated.View>
      </View>
  </>;
});

const MobileTabBar = React.memo(function MobileTabBar({ tabletLandscape, colors, immersive, pillX, tabWidth, activeIndex, previewIndex, onTabPress, panHandlers, onBarLayout, navClassic, navLeft, navRight, navBottom, navBorderRadius, navPadding, navPaddingBottom, tabletNavbarLeftValue, tabletNavbarWidthValue, socialUnread, displayName, userId, photoUpdatedAt, localPhotoUri }: { socialUnread: number;
  tabletLandscape: boolean; colors: AppPalette; immersive: boolean;
  pillX: Animated.Value; tabWidth: number;
  activeIndex: number; previewIndex: number | null;
  onTabPress: (index: number, wasActive: boolean) => void;
  panHandlers: ReturnType<typeof PanResponder.create>['panHandlers'];
  onBarLayout: (width: number) => void;
  navClassic: boolean; navLeft: number; navRight: number; navBottom: number;
  navBorderRadius: number; navPadding: number; navPaddingBottom: number;
  tabletNavbarLeftValue: number; tabletNavbarWidthValue: number;
} & ProfileChromeProps) {
  const navLayout = { classic: navClassic, left: navLeft, right: navRight, bottom: navBottom, borderRadius: navBorderRadius, padding: navPadding, paddingBottom: navPaddingBottom };
  const tabletNavbar = { left: tabletNavbarLeftValue, width: tabletNavbarWidthValue };
  const navigation = renderTabNavItems(false, activeIndex, previewIndex, colors, onTabPress, socialUnread, { displayName, userId, photoUpdatedAt, localPhotoUri });
  // The tab footer must never paint over an active chat, including a
  // native animation restart. The absolute bar stays mounted so its width
  // and selected pill do not reset on returning to Social.
  return <View pointerEvents={immersive ? 'none' : 'auto'} accessibilityElementsHidden={immersive} importantForAccessibility={immersive ? 'no-hide-descendants' : 'auto'} {...panHandlers} accessibilityLabel="Tab bar. Hold and slide to change tabs." onLayout={event => onBarLayout(event.nativeEvent.layout.width)} style={[styles.mobileBar, tabletLandscape && { left: tabletNavbar.left, right: undefined, width: tabletNavbar.width }, { left: tabletLandscape ? tabletNavbar.left : navLayout.left, right: tabletLandscape ? undefined : navLayout.right, bottom: navLayout.bottom, borderRadius: navLayout.borderRadius, padding: navLayout.padding, paddingBottom: navLayout.paddingBottom, borderTopWidth: StyleSheet.hairlineWidth, borderLeftWidth: navLayout.classic && !tabletLandscape ? 0 : StyleSheet.hairlineWidth, borderRightWidth: navLayout.classic && !tabletLandscape ? 0 : StyleSheet.hairlineWidth, borderBottomWidth: navLayout.classic ? 0 : StyleSheet.hairlineWidth, backgroundColor: colors.card, borderColor: colors.line, overflow: 'hidden', opacity: immersive ? 0 : 1 }]}>
        {tabWidth > 0 && (activeIndex >= 0 || previewIndex !== null) && <Animated.View pointerEvents="none" style={[styles.mobilePill, { backgroundColor: colors.cardInner, borderWidth: 0, borderRadius: navLayout.classic ? 14 : 18, bottom: navLayout.paddingBottom, width: tabWidth, transform: [{ translateX: pillX }] }]} />}
        {navigation[0]}
        {navigation[1]}
        <FloatingAdd variant="navbar" />
        {navigation[2]}
        {navigation[3]}
        {navigation[4]}
      </View>;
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
  const { colors } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const navLayout = navigationBarLayout(n.appSettings.navigationStyle, insets.bottom);
  // Six equal slots still leave a 44dp add button on narrow phones.
  const narrowInset = !navLayout.classic && width < 350 ? 8 : navLayout.left;
  const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const activeIndex = TABS.findIndex(tab => tab.path === cleanPath);
  const startupWarmReady = useStartupWarmReady();
  const lowPower = useMotionLowPower();
  // Warm one likely module only after a real ready paint and idle. Never
  // preload/mount a hidden navigator screen or run its effects. A quick
  // tap, sign-out or route change cancels queued work.
  const warmIntent = useRef('');
  const owner = n.user?.id;
  const warmAllowed = startupWarmReady && lowPower === false && n.ready && n.profile.onboardingCompleted;
  const currentWarmIntent = warmAllowed ? JSON.stringify([owner, cleanPath]) : '';
  warmIntent.current = currentWarmIntent;
  useFocusEffect(useCallback(() => {
    if (!currentWarmIntent) return;
    const target = nextWarmTab(cleanPath);
    if (!target) return;
    return enqueueIdleWork(async () => {
      if (warmIntent.current === currentWarmIntent && !tabScreenLoaded(target)) loadTabScreen(target);
    });
  }, [cleanPath, currentWarmIntent]));
  const [barWidth, setBarWidth] = useState(0);
  const [socialUnread, setSocialUnreadState] = useState(0);
  useEffect(() => subscribeSocialUnread(setSocialUnreadState), []);
  useEffect(() => {
    resetSocialUnread();
    if (!owner) { setSocialUnread(0, undefined, 0); return; }
    let alive = true;
    let loading = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    const load = () => {
      if (loading || AppState.currentState !== 'active') return;
      loading = true;
      const revision = getSocialUnreadRevision();
      void getUnreadSummary().then(summary => {
        if (alive) setSocialUnread(summary.total, revision, summary.secretCount);
      }).catch(() => undefined).finally(() => { loading = false; });
    };
    const stopTimer = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const startTimer = () => {
      if (timer !== null) return;
      timer = setInterval(load, 300000);
    };
    if (AppState.currentState === 'active') {
      load();
      startTimer();
    }
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        load();
        startTimer();
      } else {
        stopTimer();
      }
    });
    return () => { alive = false; stopTimer(); sub.remove(); };
  }, [owner]);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const pillX = useStableAnimatedValue(0);
  const pillIntentRef = useRef<{ target: number; reduced: boolean } | null>(null);
  const movePillTo = useCallback((target: number) => {
    // A tap starts the spring before routing; do not restart the same
    // animation when the corresponding route becomes active.
    if (pillIntentRef.current?.target === target && pillIntentRef.current.reduced === reducedMotion) return;
    pillIntentRef.current = { target, reduced: reducedMotion };
    pillX.stopAnimation();
    if (reducedMotion) { pillX.setValue(target); return; }
    Animated.spring(pillX, { toValue: target, damping: 22, stiffness: 260, mass: 0.8, useNativeDriver: true }).start();
  }, [pillX, reducedMotion]);
  // A remounted shell may already be inside a chat. Start from its actual
  // chrome state, not a visible footer and header until passive effects run.
  const [immersive, setImmersive] = useState(getChatImmersive);
  const immersiveAnim = useStableAnimatedValue(immersive ? 1 : 0);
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
  const [fullBleed, setFullBleed] = useState(getChatFullBleed);
  useEffect(() => subscribeChatFullBleed(setFullBleed), []);
  const immersiveSeenRef = useRef<boolean | null>(null);
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  useEffect(() => {
    const unsubscribe = subscribeChatImmersive(next => {
      setImmersive(next);
      if (immersiveSeenRef.current === null) {
        immersiveSeenRef.current = next;
        immersiveAnim.setValue(next ? 1 : 0);
        return;
      }
      if (immersiveSeenRef.current === next) return;
      immersiveSeenRef.current = next;
      immersiveAnim.stopAnimation();
      if (!next) {
        // Leaving chat is instant and never queues a reverse animation.
        immersiveAnim.setValue(0);
        return;
      }
      // Shared Reduce Motion snapshot, no extra asynchronous native
      // query or late reply that can restart a newer entrance animation.
      const duration = chatChromeDurationMs(true, reducedMotionRef.current);
      if (duration === 0) immersiveAnim.setValue(1);
      else Animated.timing(immersiveAnim, { toValue: 1, duration, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
      void hapticTabSelect();
    });
    return () => { immersiveAnim.stopAnimation(); unsubscribe(); };
  }, [immersiveAnim]);
  useEffect(() => {
    if (!reducedMotion || !immersiveSeenRef.current) return;
    immersiveAnim.stopAnimation();
    immersiveAnim.setValue(1);
  }, [immersiveAnim, reducedMotion]);
  const draggingRef = useRef(false);
  const previewRef = useRef(activeIndex);
  const tabWidth = barWidth > 12 ? (barWidth - 12) / totalSlots : 0;
  const tabWidthRef = useRef(tabWidth);
  tabWidthRef.current = tabWidth;
  useEffect(() => { setPreviewIndex(null); }, [cleanPath]);
  useEffect(() => {
    if (!tabWidth || draggingRef.current || activeIndex < 0) return;
    previewRef.current = activeIndex;
    movePillTo(slotForTab(activeIndex) * tabWidth);
  }, [activeIndex, movePillTo, tabWidth]);
  const onTabPress = useCallback((index: number, wasActive: boolean) => {
    // Instant pill and label response on press, before navigation settles.
    previewRef.current = index;
    setPreviewIndex(index);
    if (tabWidthRef.current) movePillTo(slotForTab(index) * tabWidthRef.current);
    if (!wasActive) void (tabletLandscape ? hapticStrongSelection() : hapticTabSelect());
    router.navigate(TABS[index]!.path as never);
  }, [movePillTo, tabletLandscape]);
  const onBarLayout = useCallback((nextWidth: number) => {
    setBarWidth(current => (current === nextWidth ? current : nextWidth));
  }, []);
  const movePill = (locationX: number) => {
    if (!tabWidth) return;
    const x = Math.max(0, Math.min((totalSlots - 1) * tabWidth, locationX - 6 - tabWidth / 2));
    pillIntentRef.current = null;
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
    const index = navigate ? previewRef.current : activeIndex;
    if (index < 0 || index >= TABS.length) { setPreviewIndex(null); return; }
    previewRef.current = index;
    if (tabWidth) movePillTo(slotForTab(index) * tabWidth);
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
  const pillPanRef = useRef<ReturnType<typeof PanResponder.create> | null>(null);
  if (!pillPanRef.current) pillPanRef.current = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_event, gesture) => Math.abs(gesture.dx) > 7 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
    onPanResponderGrant: event => { draggingRef.current = true; setPreviewIndex(previewRef.current); movePillRef.current(event.nativeEvent.locationX); },
    onPanResponderMove: event => movePillRef.current(event.nativeEvent.locationX),
    onPanResponderRelease: () => finishPillRef.current(true),
    onPanResponderTerminate: () => finishPillRef.current(false),
    onPanResponderTerminationRequest: () => false,
  });
  const pillPan = pillPanRef.current;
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
      <TabHeader desktop={desktop} tabletLandscape={tabletLandscape} width={width} immersive={immersive} immersiveAnim={immersiveAnim} colors={colors} currentLabel={currentLabel} streakCurrent={n.streak.current} iconSlug={headerIconSlug} />
      {n.error && <ErrorBannerRow message={n.error} onDismiss={n.dismissError} colors={colors} />}
      <View style={{ flex: 1, width: '100%', maxWidth: tabletLandscape ? TABLET_CONTENT_MAX_WIDTH : 1320, alignSelf: 'center', minHeight: 0, minWidth: 0, marginTop: !desktop && fullBleed ? -(58 + insets.top) : 0, paddingBottom: !desktop && !immersive && !fullBleed ? (navLayout.classic ? 78 + insets.bottom : Math.max(104, insets.bottom + 92)) : 0 }}>
        {n.ready ? <View style={{ flex: 1 }}><TabNavigator bg={colors.bg} /></View> : (
          <View style={{ flex: 1, paddingHorizontal: 18, paddingTop: 22, gap: 16 }}>
            <View style={{ width: '48%', height: 28, borderRadius: 10, backgroundColor: colors.cardInner }} />
            <View style={{ height: 148, borderRadius: 24, backgroundColor: colors.cardInner }} />
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1, height: 112, borderRadius: 22, backgroundColor: colors.cardInner }} />
              <View style={{ flex: 1, height: 112, borderRadius: 22, backgroundColor: colors.cardInner }} />
            </View>
            <Text style={{ color: colors.muted, fontSize: 12.5, textAlign: 'center', marginTop: 4 }}>Getting your diary ready…</Text>
          </View>
        )}
      </View>
      {!desktop && <MobileTabBar socialUnread={socialUnread} tabletLandscape={tabletLandscape} colors={colors} immersive={immersive || fullBleed} pillX={pillX} tabWidth={tabWidth} activeIndex={activeIndex} previewIndex={previewIndex} onTabPress={onTabPress} panHandlers={pillPan.panHandlers} onBarLayout={onBarLayout} navClassic={navLayout.classic} navLeft={narrowInset} navRight={narrowInset} navBottom={navLayout.bottom} navBorderRadius={navLayout.borderRadius} navPadding={navLayout.padding} navPaddingBottom={navLayout.paddingBottom} tabletNavbarLeftValue={tabletNavbarLeft(width)} tabletNavbarWidthValue={tabletNavbarWidth(width)} {...profileChrome} />}
      {desktop && <FloatingAdd variant="floating" />}
    </View>
  </View>;
}
const styles = StyleSheet.create({
  sidebar: { width: 228, backgroundColor: '#0F0F15', borderRightWidth: 1, borderColor: '#FFFFFF09', padding: 23, paddingTop: 35 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandText: { color: '#F7F5F7', fontSize: 30, letterSpacing: -1.5, fontWeight: '700' },
  tagline: { color: '#696975', letterSpacing: 1.5, fontSize: 7.5, marginTop: 11, marginLeft: 36 },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  desktopNav: { padding: 14, borderRadius: 9, marginHorizontal: -5 },
  mobileNav: { zIndex: 1, flex: 1, minWidth: 0, flexDirection: 'column', gap: 3, minHeight: 48, paddingVertical: 6, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  mobilePill: { position: 'absolute', left: 6, top: 6, bottom: 6, borderRadius: 18 },
  navIndicator: { position: 'absolute', left: 0, width: 3, height: 16, borderRadius: 3 },
  sidebarNote: { backgroundColor: '#17151B', borderColor: '#FFFFFF08', borderWidth: 1, borderRadius: 13, padding: 16, marginTop: 30, marginBottom: 27 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingTop: 21, borderTopWidth: 1, borderColor: '#FFFFFF09' },
  topbar: { height: 72, borderBottomWidth: 1, borderColor: '#FFFFFF09', paddingHorizontal: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  mobileBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    padding: 6,
    borderRadius: 32,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
});
