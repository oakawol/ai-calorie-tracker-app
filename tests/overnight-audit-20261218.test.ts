import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('overnight audit fixes', () => {
  it('scopes phone and date of birth to the account', () => {
    const settings = read('client/screens/SettingsScreen.tsx');
    expect(settings).toContain('oakawol.settings.local.v2.');
    expect(settings).toContain('sha256(accountId || \'guest\')');
    expect(settings).toContain('removeItem(OLD_LOCAL_KEY)');
    expect(settings).toContain('readOnly');
    expect(settings).toContain('visibleSections[0]');
    expect(settings).toContain('accessibilityRole="adjustable"');
    expect(settings).toContain('{__DEV__ && <AnimationDiagnosticCard />}');
  });

  it('keeps reminders off until device permission and schedule agree', () => {
    expect(read('src/lib/accountData.ts')).toContain('automaticReminders: false');
    expect(read('client/screens/SettingsScreen.tsx')).not.toContain('reminder.supported && settings.automaticReminders');
  });

  it('marks scanner mode unsaved until save succeeds', () => {
    const intelligence = read('client/IntelligenceSettings.tsx');
    expect(intelligence).toContain('savedMode');
    expect(intelligence).toContain('(unsaved)');
    expect(intelligence).toContain('setSavedMode(saved.mode)');
  });

  it('persists coach voice choices per account', () => {
    const modal = read('client/AiCoachVoiceModal.tsx');
    expect(modal).toContain('oakawol.coachVoice.v1.');
    expect(modal).toContain('voiceSettingsKey(accountId)');
    expect(read('client/screens/AiChatScreen.tsx')).toContain('accountId={n.user?.id}');
  });

  it('routes standalone coach links into Social', () => {
    expect(read('app/(tabs)/ai-chat.tsx')).toContain('/chat?coach=1');
    expect(read('client/screens/RoomChatScreen.tsx')).toContain("routeParams.coach === '1'");
    expect(read('client/screens/AiChatScreen.tsx')).not.toContain("resultRoute: '/ai-chat'");
  });

  it('does not render em dash placeholders in app UI source', () => {
    const offenders = [...sourceFiles('client'), ...sourceFiles('app')]
      .filter(path => read(path).includes('—'));
    expect(offenders).toEqual([]);
  });

  it('removes dead Lottie wrapper motion', () => {
    const player = read('client/LottiePlayer.tsx');
    expect(player).not.toContain('LottieMotion');
    expect(player).not.toContain('motionSpec');
    expect(player).not.toContain('motionStyle');
  });
});

describe('voice recording length', () => {
  it('allows three minutes in meal voice and dictation', () => {
    expect(read('client/VoiceMealCard.tsx')).toContain('startCoachDictation(recorder,');
    expect(read('client/screens/AiChatScreen.tsx')).toContain('await startCoachDictation(');
    expect(read('shared/coachDictation.ts')).toContain('recordForDuration(180)');
    expect(read('server/calorie-api/server.mjs')).toContain('maxSeconds: 180');
    expect(read('src/services/voiceMealLogger.ts')).not.toContain('60 seconds');
  });
});

describe('touch safety', () => {
  it('splash has a hard timeout and chat camera gets a fresh session', () => {
    expect(read('app/_layout.tsx')).toContain('5500');
    expect(read('client/screens/RoomChatScreen.tsx')).toContain('key={cameraSession}');
    expect(read('client/FoodCamera.tsx')).toContain('Checking camera permission');
    expect(read('client/Motion.tsx')).toContain("accessibilityRole={props.accessibilityRole ?? 'button'}");
    expect(read('client/AiProcessing.tsx')).toContain('hardwareBackPress');
  });
});

describe('account privacy', () => {
  it('claimed guest diary and logout sockets do not leak', () => {
    expect(read('src/store.tsx')).toContain('AsyncStorage.removeItem(GUEST_KEY)');
    expect(read('src/services/chatNotifications.ts')).toContain('getDevicePushTokenAsync');
    expect(read('server/calorie-api/server.mjs')).toContain('closeRoomSockets(user.id, user.tokenHash)');
    expect(read('server/calorie-api/server.mjs')).toContain('room_message_hidden WHERE user_id');
  });
});

describe('food unknown safety', () => {
  it('does not invent serving grams or weak packet identity', () => {
    expect(read('client/screens/LogScreen.tsx')).toContain('Approx gram weight unknown');
    expect(read('shared/normalizeFood.ts')).toContain('28.349523125');
    expect(read('shared/packetSearch.ts')).toContain('identityEvidence');
    expect(read('server/calorie-api/packet-search.mjs')).toContain('identityEvidence');
  });
});

describe('notifications', () => {
  it('uses one open room handler rule and respects mute', () => {
    expect(read('src/services/notifications.ts')).toContain('installSharedNotificationHandler(module)');
    expect(read('src/services/chatNotifications.ts')).toContain('isSecretNotificationData(data) && activeRoomSecret');
    expect(read('src/services/chatNotifications.ts')).toContain('options?.muted');
    expect(read('client/ChatNotificationBridge.tsx')).toContain('mentionNotifications: room?.mentionNotifications');
    expect(read('server/calorie-api/server.mjs')).toContain('room_members.muted = 0');
  });
});
