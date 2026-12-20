import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('direct closed app chat push', () => {
  it('registers native tokens first and keeps Expo only as fallback', () => {
    const source = readFileSync('src/services/chatNotifications.ts', 'utf8');
    expect(source).toContain('getDevicePushTokenAsync');
    expect(source.indexOf('getDevicePushTokenAsync')).toBeLessThan(source.indexOf('getExpoPushTokenAsync'));
    expect(source).toContain("tokenType: 'native' | 'expo'");
    expect(source).toContain('unregisterChatNotifications');
    const task = readFileSync('src/services/chatDeliveredTask.ts', 'utf8');
    expect(task).toContain('oakawol-chat-delivered');
    expect(task).toContain('registerTaskAsync');
    expect(source).toContain('registerChatNotificationsOnce');
  });

  it('asks Android permission on signed in open and never re-prompts after denial', () => {
    const bridge = readFileSync('client/ChatNotificationBridge.tsx', 'utf8');
    expect(bridge).toContain("ask: Platform.OS === 'android'");
    const source = readFileSync('src/services/chatNotifications.ts', 'utf8');
    expect(source).toContain("permission.status !== 'denied'");
  });

  it('configures Android Firebase file only when present and iOS push mode', () => {
    const config = readFileSync('app.config.js', 'utf8');
    expect(config).toContain("fs.existsSync(googleServicesFile)");
    expect(config).toContain("googleServicesFile: './google-services.json'");
    expect(config).toContain("'aps-environment'");
    expect(config).toContain("'remote-notification'");
  });

  it('uses the Firebase Android app for this package', () => {
    const firebase = JSON.parse(readFileSync('google-services.json', 'utf8'));
    expect(firebase.project_info.project_id).toBe('oakawol-calorie-tracker');
    expect(firebase.client).toHaveLength(1);
    expect(firebase.client[0].client_info.android_client_info.package_name).toBe('app.reshape.nutrition');
    expect(firebase.client[0].client_info.mobilesdk_app_id).toBe('1:970171759808:android:b6628bbe1992df1dd50125');
  });
});

describe('ntfy companion deep link', () => {
  it('parses exact room links and rejects other schemes', async () => {
    const { parseChatDeepLink } = await import('../shared/chatDeepLink');
    const roomId = '11111111-2222-4333-8444-555555555555';
    expect(parseChatDeepLink(`reshape:///chat?roomId=${roomId}`)).toEqual({ roomId });
    expect(parseChatDeepLink(`reshape://chat?roomId=${roomId}`)).toEqual({ roomId });
    expect(parseChatDeepLink('reshape:///chat')).toEqual({ roomId: null });
    expect(parseChatDeepLink(`oakawol:///chat?roomId=${roomId}`)).toEqual({ roomId });
    expect(parseChatDeepLink(`oakawol://chat?roomId=${roomId}`)).toEqual({ roomId });
    expect(parseChatDeepLink('oakawol:///chat')).toEqual({ roomId: null });
    expect(parseChatDeepLink(`https://example.com/chat?roomId=${roomId}`)).toBeNull();
    expect(parseChatDeepLink('reshape:///profile?roomId=' + roomId)).toBeNull();
  });

  it('bridge handles links and reports foreground open room', () => {
    const bridge = readFileSync('client/ChatNotificationBridge.tsx', 'utf8');
    const socket = readFileSync('src/lib/roomChat.ts', 'utf8');
    expect(bridge).toContain('Linking.getInitialURL');
    expect(bridge).toContain("Linking.addEventListener('url'");
    expect(bridge).toContain('setPendingChatRoom(parsed.roomId, ownerRef.current)');
    expect(bridge).toContain('sendPresenceState');
    expect(socket).toContain("type: 'presence_state'");
  });
});

describe('approved ntfy Settings card', () => {
  it('matches preview copy and keeps private values masked', () => {
    const card = readFileSync('client/NtfyAlertsCard.tsx', 'utf8');
    expect(card).toContain('iPhone closed app alerts');
    expect(card).toContain('Install ntfy');
    expect(card).toContain('Copy details');
    expect(card).toContain('Send a test');
    expect(card).toContain('https://calorie.oakawol.online');
    expect(card).toContain('PRIVATE USERNAME');
    expect(card).toContain('PRIVATE PASSWORD');
    expect(card).toContain('PRIVATE TOPIC');
    expect(card).toContain('Use another server');
    expect(card).toContain('Open App Store');
    expect(card).toContain('Send test alert');
    expect(card).toContain('New private details');
    expect(card).toContain('Disconnect');
    expect(card).not.toContain('{details.password}');
    expect(card).not.toContain('{details.topic}');
    expect(card).not.toContain('{details.username}');
  });

  it('keeps Android on proper alerts with no companion setup', () => {
    const card = readFileSync('client/NtfyAlertsCard.tsx', 'utf8');
    expect(card).toContain('Android chat alerts');
    expect(card).toContain('No companion app is needed here');
    expect(card).toContain('Same Settings look. Same tap to open room.');
    expect(card.indexOf("Platform.OS === 'android'")).toBeLessThan(card.indexOf('iPhone closed app alerts'));
  });
});


describe('android closed app delivered receipt', () => {
  it('parses every Expo background payload shape', async () => {
    const { parseChatDeliveredAck } = await import('../shared/chatDeliveredAck');
    const roomId = '11111111-2222-4333-8444-555555555555';
    expect(parseChatDeliveredAck({ data: { roomId, createdAt: '123456' } }))
      .toEqual({ roomId, createdAt: 123456 });
    expect(parseChatDeliveredAck({ data: { data: JSON.stringify({ roomId, createdAt: 123457 }) } }))
      .toEqual({ roomId, createdAt: 123457 });
    expect(parseChatDeliveredAck({ notification: { request: { content: { data: { roomId, createdAt: 123458 } } } } }))
      .toEqual({ roomId, createdAt: 123458 });
    expect(parseChatDeliveredAck({ data: { dataString: JSON.stringify({ roomId, createdAt: 123459 }) } }))
      .toEqual({ roomId, createdAt: 123459 });
    expect(parseChatDeliveredAck({ collapseKey: 'chat', data: { ackType: 'chat-delivered', roomId, createdAt: '123460' }, notification: null }))
      .toEqual({ roomId, createdAt: 123460 });
    expect(parseChatDeliveredAck({ data: { roomId: 'not-a-room', createdAt: 123456 } })).toBeNull();
    expect(parseChatDeliveredAck({ data: { roomId } })).toBeNull();
  });

  it('retries failed receipts and registers the task before token push', () => {
    const source = readFileSync('src/services/chatNotifications.ts', 'utf8');
    const task = readFileSync('src/services/chatDeliveredTask.ts', 'utf8');
    const layout = readFileSync('app/_layout.tsx', 'utf8');
    expect(task).toContain('flushPendingDeliveredAcks');
    expect(task).toContain('queuePendingDelivered');
    expect(task).toContain("import * as TaskManager from 'expo-task-manager'");
    expect(task).toContain('TaskManager.defineTask(CHAT_DELIVERED_TASK');
    expect(task).not.toContain("await import('expo-task-manager')");
    expect(layout.indexOf("import '../src/services/chatDeliveredTask'")).toBeLessThan(layout.indexOf("import React"));
    expect(source).toContain('await ensureChatDeliveredTask()');
    expect(source).toContain('addNotificationReceivedListener');
    const push = readFileSync('server/calorie-api/push.mjs', 'utf8');
    expect(push).toContain('fcmDeliveredPayload');
    expect(push).toContain('ackOnly');
    const server = readFileSync('server/calorie-api/server.mjs', 'utf8');
    expect(server).toContain('ackOnly: !visible');
  });
});
