import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('direct closed app chat push', () => {
  it('registers native tokens first and keeps Expo only as fallback', () => {
    const source = readFileSync('src/services/chatNotifications.ts', 'utf8');
    expect(source).toContain('getDevicePushTokenAsync');
    expect(source.indexOf('getDevicePushTokenAsync')).toBeLessThan(source.indexOf('getExpoPushTokenAsync'));
    expect(source).toContain("tokenType: 'native' | 'expo'");
    expect(source).toContain('unregisterChatNotifications');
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
