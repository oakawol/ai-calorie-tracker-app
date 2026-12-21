import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('startup lazy bridges', () => {
  it('keeps non Home bridges out of the root static import graph', () => {
    const layout = read('app/_layout.tsx');
    // No static import means the module graph is not evaluated during
    // startup at all, not merely mounted late.
    for (const bridge of ['ReminderPrompt', 'UpdatePill', 'WidgetSync', 'VideoUploadBridge', 'GlobalCompanion']) {
      expect(layout).not.toMatch(new RegExp(`^import .*${bridge}`, 'm'));
    }
    expect(layout).toContain("lazyBridge(() => import('../client/ReminderPrompt'), 'reminders')");
    expect(layout).toContain("lazyBridge(() => import('../client/VideoUploadBridge'), 'video uploads')");
    expect(layout).toContain("lazyBridge(() => import('../client/WidgetSync'), 'widget')");
    expect(layout).toContain("lazyBridge(() => import('../client/UpdatePill'), 'updates')");
    expect(layout).toContain("import('../src/components/GlobalCompanion')");
    // A failed bridge import renders nothing instead of crashing Home.
    expect(layout).toContain('Optional startup feature unavailable:');
    expect(layout).toContain('enqueueIdleWork(async () =>');
  });

  it('keeps notifications, headless tasks and splash immediate', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain("import ChatNotificationBridge from '../client/ChatNotificationBridge';");
    expect(layout).toContain('<ChatNotificationBridge />');
    expect(layout).not.toContain('{bridgesReady && <ChatNotificationBridge />}');
    // Headless Android wakes need these defined synchronously.
    expect(layout).toContain("import '../src/services/chatDeliveredTask';");
    expect(layout).toContain("import '../src/services/backgroundSteps';");
    expect(layout).toContain('<SplashOverlay ready={ready} onDismiss={onSplashDismiss} />');
    expect(layout).toContain('<NutritionProvider>');
  });

  it('defers the food catalogue warm up past splash and first scroll', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).not.toContain("from '../src/services/indianFoods'");
    expect(layout).toContain("await import('../src/services/indianFoods')");
    expect(layout).toContain('module.preloadIndianFoods()');
    expect(layout).toContain('if (!bridgesReady) return;');
    // Home mounting the catalogue hook must not parse it at t=0 either.
    const micro = read('client/MicronutrientsCard.tsx');
    expect(micro).toContain('scheduleAfterUiIdle');
    expect(micro).toContain('subscribeBundledFoodsLoaded');
    expect(micro).not.toContain('delayTimer = setTimeout(load, 1400)');
  });

  it('defers only the non urgent chat bridge work', () => {
    const bridge = read('client/ChatNotificationBridge.tsx');
    // Tap, deep link, socket and registration stay immediate.
    expect(bridge).toContain('addNotificationTapListener');
    expect(bridge).toContain('connectRoomSocket');
    expect(bridge).toContain('registerChatNotifications({ ask: Platform.OS === \'android\' })');
    expect(bridge).not.toContain('deferNonUrgent(() => {\n      void registerChatNotifications');
    // Step task registration, festival icon and health milestones wait.
    expect(bridge).toContain('deferNonUrgent(() => {');
    expect(bridge).toContain('void syncBackgroundSteps(stepsGoal, owner);');
    expect(bridge).toContain('void checkSteps();');
  });

  it('loads each Phase One animation only when its kind renders', () => {
    const phase = read('client/PhaseOneAnimation.tsx');
    expect(phase).toContain('const LOADERS');
    expect(phase).toContain('source={sourceFor(kind)}');
    expect(phase).not.toContain('const SOURCES');
    // No animation JSON is required at module evaluation time.
    expect(phase).not.toMatch(/^ {2}\w+: require\(/m);
  });

  it('builds the add sheet on first tap only', () => {
    const floatingAdd = read('client/FloatingAdd.tsx');
    expect(floatingAdd).toContain('const [sheetMounted, setSheetMounted] = useState(false);');
    expect(floatingAdd).toContain('{sheetMounted && <Modal visible={open}');
    // The navbar button itself stays instant.
    expect(floatingAdd).toContain('accessibilityLabel="Add food"');
    expect(floatingAdd).toContain('onPress={openSheet}');
  });
});
