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
});
